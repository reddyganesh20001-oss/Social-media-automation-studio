import { detectPaywallFromHttpAndHtml } from '@/server/compliance/syntheticDisclosure';
import { validateHttpUrlFormat } from '@/shared/linkValidation';
import { assertSafeExternalUrl, safeExternalFetch } from './urlGuard';

export interface LinkVerificationResult {
  ok: boolean;
  validFormat: boolean;
  normalizedUrl: string;
  reachable: boolean;
  paywallDetected: boolean;
  blocked: boolean;
  statusCode?: number;
  reason?: string;
}

const LINK_CHECK_TTL_MS = 3 * 60 * 1000;
const linkCheckCache = new Map<string, { expiresAt: number; result: LinkVerificationResult }>();

export async function verifyExternalLink(
  rawUrl: string | null | undefined,
  options?: {
    skipCache?: boolean;
    timeoutMs?: number;
  }
): Promise<LinkVerificationResult> {
  const formatCheck = validateHttpUrlFormat(rawUrl);
  if (!formatCheck.normalizedUrl) {
    return {
      ok: true,
      validFormat: true,
      normalizedUrl: '',
      reachable: true,
      paywallDetected: false,
      blocked: false,
    };
  }

  if (!formatCheck.ok) {
    return {
      ok: false,
      validFormat: false,
      normalizedUrl: formatCheck.normalizedUrl,
      reachable: false,
      paywallDetected: false,
      blocked: false,
      reason: formatCheck.error,
    };
  }

  const cacheKey = formatCheck.normalizedUrl.toLowerCase();
  if (!options?.skipCache) {
    const cached = linkCheckCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result;
    }
  }

  try {
    await assertSafeExternalUrl(formatCheck.normalizedUrl);
  } catch (err) {
    const reason =
      err instanceof Error ? err.message : 'Link points to a restricted or invalid host.';
    return {
      ok: false,
      validFormat: false,
      normalizedUrl: formatCheck.normalizedUrl,
      reachable: false,
      paywallDetected: false,
      blocked: true,
      reason,
    };
  }

  try {
    const { response, finalUrl, text } = await safeExternalFetch(formatCheck.normalizedUrl, {
      timeoutMs: options?.timeoutMs ?? 4500,
      maxBytes: 256_000,
      maxRedirects: 4,
      headers: {
        'User-Agent': 'aistudio-build',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
      },
    });

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const isHtml =
      contentType.includes('text/html') ||
      contentType.includes('application/xhtml+xml') ||
      /<html\b/i.test(text);

    const paywall = detectPaywallFromHttpAndHtml({
      status: response.status,
      initialUrl: formatCheck.normalizedUrl,
      finalUrl: finalUrl.toString(),
      htmlOrText: text,
      isHtml,
    });

    let result: LinkVerificationResult;
    if (paywall.paywallDetected) {
      result = {
        ok: false,
        validFormat: true,
        normalizedUrl: formatCheck.normalizedUrl,
        reachable: response.ok,
        paywallDetected: true,
        blocked: true,
        statusCode: response.status,
        reason: paywall.reason || 'Source appears paywalled or login-gated.',
      };
    } else if (!response.ok) {
      result = {
        ok: false,
        validFormat: true,
        normalizedUrl: formatCheck.normalizedUrl,
        reachable: false,
        paywallDetected: false,
        blocked: true,
        statusCode: response.status,
        reason: `Destination returned HTTP ${response.status}.`,
      };
    } else {
      result = {
        ok: true,
        validFormat: true,
        normalizedUrl: formatCheck.normalizedUrl,
        reachable: true,
        paywallDetected: false,
        blocked: false,
        statusCode: response.status,
      };
    }

    linkCheckCache.set(cacheKey, { expiresAt: Date.now() + LINK_CHECK_TTL_MS, result });
    return result;
  } catch (err) {
    const reason =
      err instanceof Error ? err.message : 'Unable to reach destination URL.';
    return {
      ok: false,
      validFormat: true,
      normalizedUrl: formatCheck.normalizedUrl,
      reachable: false,
      paywallDetected: false,
      blocked: true,
      reason,
    };
  }
}

export const verifyFirstCommentLink = verifyExternalLink;
