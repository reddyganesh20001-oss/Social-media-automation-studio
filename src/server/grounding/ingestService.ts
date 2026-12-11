import crypto from 'node:crypto';
import type { ExtractedContent, SourceKind } from '@/shared/contracts';
import { assertSafeExternalUrl, safeExternalFetch } from './urlGuard';
import { decodeHtmlEntities, sanitizeTechnicalText } from './markdownSanitizer';
import {
  extractArxivPayload,
  extractGitHubRawReadme,
  extractPostHogHandbookArticle,
} from './blogExtractors';
import { detectPaywallFromHttpAndHtml } from '@/server/compliance/syntheticDisclosure';

export class PaywallBlockedError extends Error {
  public readonly reason: string;
  public readonly host: string;
  public readonly statusCode?: number;

  constructor(params: { reason: string; host: string; statusCode?: number }) {
    super(
      `${params.host} appears gated or paywalled (${params.reason}). Paste your own notes or permitted excerpts instead.`
    );
    this.name = 'PaywallBlockedError';
    this.reason = params.reason;
    this.host = params.host;
    this.statusCode = params.statusCode;
  }
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const extractCache = new Map<string, { expiresAt: number; data: ExtractedContent }>();
const inFlight = new Map<string, Promise<ExtractedContent>>();

function sha256Short(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex').slice(0, 24);
}

function classifyAndNormalizeUrl(rawUrl: string): {
  normalizedUrl: string;
  sourceKind: SourceKind;
} {
  const u = new URL(rawUrl.trim());
  const host = u.hostname.toLowerCase();

  if (host === 'arxiv.org' || host === 'www.arxiv.org') {
    const pdfMatch = u.pathname.match(/^\/pdf\/([0-9]+\.[0-9]+)(?:v\d+)?(?:\.pdf)?$/i);
    if (pdfMatch) {
      return { normalizedUrl: `https://arxiv.org/abs/${pdfMatch[1]}`, sourceKind: 'arxiv' };
    }
    return { normalizedUrl: u.toString(), sourceKind: 'arxiv' };
  }

  if (host === 'github.com' || host === 'www.github.com') {
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts.length === 2) {
      return {
        normalizedUrl: `https://raw.githubusercontent.com/${parts[0]}/${parts[1]}/HEAD/README.md`,
        sourceKind: 'github',
      };
    }
    return { normalizedUrl: u.toString(), sourceKind: 'github' };
  }

  if (host === 'raw.githubusercontent.com') {
    return { normalizedUrl: u.toString(), sourceKind: 'github' };
  }

  if (host.includes('youtube.com') || host === 'youtu.be') {
    return { normalizedUrl: u.toString(), sourceKind: 'youtube' };
  }

  return { normalizedUrl: u.toString(), sourceKind: 'blog' };
}

function extractTitleFromPayload(raw: string, isHtml: boolean, finalUrl: URL): string {
  if (isHtml) {
    const og =
      raw.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ??
      raw.match(/<meta[^>]+name=["']citation_title["'][^>]+content=["']([^"']+)["']/i)?.[1] ??
      raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
    if (og) {
      return decodeHtmlEntities(og.replace(/\s+/g, ' ').trim()).slice(0, 180);
    }
  } else {
    const mdHeading =
      raw.match(/^#{1,2}\s+(.+)$/m)?.[1] ?? raw.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
    if (mdHeading) {
      return mdHeading
        .replace(/<[^>]+>/g, '')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .trim()
        .slice(0, 180);
    }
  }
  return `${finalUrl.hostname}${finalUrl.pathname}`.slice(0, 180);
}

export async function ingestCanonicalSource(input: {
  url?: string;
  rawMarkdown?: string;
  titleHint?: string;
}): Promise<ExtractedContent> {
  const startMs = performance.now();
  const rawMd = typeof input.rawMarkdown === 'string' ? input.rawMarkdown.trim() : '';
  const rawUrl = typeof input.url === 'string' ? input.url.trim() : '';

  if (!rawUrl && rawMd) {
    if (rawMd.length < 40) {
      throw new Error('Raw technical markdown input must be at least 40 characters.');
    }
    const sanitized = sanitizeTechnicalText(rawMd, false, 12000);
    const derivedTitle =
      input.titleHint?.trim() ||
      sanitized.cleanMarkdown
        .split('\n')
        .find((line) => line.trim().length > 3)
        ?.replace(/^#+\s*/, '') ||
      'Technical Engineering Note';

    return {
      sourceId: sha256Short(sanitized.cleanMarkdown),
      inputType: 'raw_markdown',
      sourceKind: 'raw_markdown',
      canonicalUrl: '',
      domain: 'raw-input',
      title: derivedTitle.slice(0, 180),
      cleanMarkdown: sanitized.cleanMarkdown,
      rawCharCount: sanitized.rawCharCount,
      cleanCharCount: sanitized.cleanMarkdown.length,
      urlsStrippedCount: sanitized.urlsStrippedCount,
      extractedAtIso: new Date().toISOString(),
      extractLatencyMs: Math.round(performance.now() - startMs),
      cached: false,
    };
  }

  if (!rawUrl) {
    throw new Error('Provide either a valid http(s) URL or raw technical markdown.');
  }

  await assertSafeExternalUrl(rawUrl);
  const { normalizedUrl, sourceKind } = classifyAndNormalizeUrl(rawUrl);

  const cached = extractCache.get(normalizedUrl);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      ...cached.data,
      extractLatencyMs: Math.round(performance.now() - startMs),
      cached: true,
    };
  }

  const existingPromise = inFlight.get(normalizedUrl);
  if (existingPromise) return existingPromise;

  const task = (async (): Promise<ExtractedContent> => {
    const { response, finalUrl, text } = await safeExternalFetch(normalizedUrl, {
      timeoutMs: 8000,
      maxBytes: 2.5 * 1024 * 1024,
      maxRedirects: 4,
      headers: {
        'User-Agent': 'aistudio-build',
        Accept: 'text/html,text/markdown,text/plain,application/xhtml+xml;q=0.9',
      },
    });

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const isHtml =
      contentType.includes('text/html') ||
      contentType.includes('application/xhtml+xml') ||
      /<html\b/i.test(text);

    const earlyPaywall = detectPaywallFromHttpAndHtml({
      status: response.status,
      initialUrl: normalizedUrl,
      finalUrl: finalUrl.toString(),
      htmlOrText: text,
      isHtml,
    });
    if (earlyPaywall.paywallDetected) {
      throw new PaywallBlockedError({
        reason: earlyPaywall.reason || 'Protected or subscriber-only source',
        host: finalUrl.hostname.replace(/^www\./, ''),
        statusCode: response.status,
      });
    }

    if (!response.ok) {
      throw new Error(`Upstream HTTP ${response.status} while fetching ${finalUrl.hostname}.`);
    }

    if (finalUrl.hostname.endsWith('posthog.com') && isHtml) {
      const ph = extractPostHogHandbookArticle(text);
      const result: ExtractedContent = {
        sourceId: sha256Short(`${finalUrl.toString()}::${ph.cleanMarkdown}`),
        inputType: 'url',
        sourceKind: 'blog',
        canonicalUrl: rawUrl,
        domain: 'posthog.com',
        title: input.titleHint?.trim() || ph.title,
        cleanMarkdown: ph.cleanMarkdown,
        rawCharCount: text.length,
        cleanCharCount: ph.cleanMarkdown.length,
        urlsStrippedCount: ph.urlsStrippedCount,
        extractedAtIso: new Date().toISOString(),
        extractLatencyMs: Math.round(performance.now() - startMs),
        cached: false,
      };
      extractCache.set(normalizedUrl, { expiresAt: Date.now() + CACHE_TTL_MS, data: result });
      return result;
    }

    if (sourceKind === 'github' && !isHtml) {
      const gh = extractGitHubRawReadme(text, finalUrl.pathname);
      if (gh.cleanMarkdown.length < 80) {
        throw new Error(
          `Extracted GitHub README too short (${gh.cleanMarkdown.length} chars) from ${finalUrl.hostname}.`
        );
      }
      const result: ExtractedContent = {
        sourceId: sha256Short(`${finalUrl.toString()}::${gh.cleanMarkdown}`),
        inputType: 'url',
        sourceKind: 'github',
        canonicalUrl: rawUrl,
        domain: 'github.com',
        title: input.titleHint?.trim() || gh.title,
        cleanMarkdown: gh.cleanMarkdown,
        rawCharCount: text.length,
        cleanCharCount: gh.cleanMarkdown.length,
        urlsStrippedCount: gh.urlsStrippedCount,
        extractedAtIso: new Date().toISOString(),
        extractLatencyMs: Math.round(performance.now() - startMs),
        cached: false,
      };
      extractCache.set(normalizedUrl, { expiresAt: Date.now() + CACHE_TTL_MS, data: result });
      return result;
    }

    let payloadToSanitize = text;
    let specializedTitle: string | undefined;

    if (sourceKind === 'arxiv' && isHtml) {
      const arxiv = extractArxivPayload(text);
      payloadToSanitize = arxiv.bodyHtml;
      specializedTitle = arxiv.title;
    }

    const sanitized = sanitizeTechnicalText(payloadToSanitize, isHtml, 12000);
    const bodyPaywall = detectPaywallFromHttpAndHtml({
      status: response.status,
      initialUrl: normalizedUrl,
      finalUrl: finalUrl.toString(),
      htmlOrText: text,
      isHtml,
      strippedPlainText: sanitized.cleanMarkdown,
    });
    if (bodyPaywall.paywallDetected) {
      throw new PaywallBlockedError({
        reason: bodyPaywall.reason || 'Incomplete article body behind a sign-in or paywall',
        host: finalUrl.hostname.replace(/^www\./, ''),
        statusCode: response.status,
      });
    }
    if (sanitized.cleanMarkdown.length < 80) {
      throw new Error(
        `Extracted content too short (${sanitized.cleanMarkdown.length} chars) from ${finalUrl.hostname}.`
      );
    }

    const title =
      input.titleHint?.trim() ||
      specializedTitle ||
      extractTitleFromPayload(text, isHtml, finalUrl);

    const result: ExtractedContent = {
      sourceId: sha256Short(`${finalUrl.toString()}::${sanitized.cleanMarkdown}`),
      inputType: 'url',
      sourceKind,
      canonicalUrl: rawUrl,
      domain: finalUrl.hostname.replace(/^www\./, ''),
      title: title.slice(0, 180),
      cleanMarkdown: sanitized.cleanMarkdown,
      rawCharCount: sanitized.rawCharCount,
      cleanCharCount: sanitized.cleanMarkdown.length,
      urlsStrippedCount: sanitized.urlsStrippedCount,
      extractedAtIso: new Date().toISOString(),
      extractLatencyMs: Math.round(performance.now() - startMs),
      cached: false,
    };

    extractCache.set(normalizedUrl, { expiresAt: Date.now() + CACHE_TTL_MS, data: result });
    return result;
  })();

  inFlight.set(normalizedUrl, task);
  try {
    return await task;
  } finally {
    inFlight.delete(normalizedUrl);
  }
}
