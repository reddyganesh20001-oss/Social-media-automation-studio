import type { ExtractedContent, SourceExtractStatus } from '@/shared/contracts';
import { ingestCanonicalSource, PaywallBlockedError } from '@/server/grounding/ingestService';
import { safeExternalFetch } from '@/server/grounding/urlGuard';
import { analyzeYouTubeVideoWithGemini, type UsageTokens } from '@/server/solo/soloAi';
import { extractYouTubeVideoId, isYouTubeUrl } from '@/server/solo/youtubeParser';

export interface SoloSourceOutcome {
  status: SourceExtractStatus;
  title: string;
  url: string | null;
  rawText: string;
  fallbackMessage?: string;
  paywallDetected?: boolean;
  paywallReason?: string;
  extracted?: ExtractedContent;
  durationMs: number;
  usage?: UsageTokens;
}

function compactFailureDetail(raw: string): string {
  const trimmed = (raw || '').replace(/\s+/g, ' ').trim();
  if (!trimmed) return 'automated extraction failed';
  return trimmed.length > 140 ? `${trimmed.slice(0, 137)}...` : trimmed;
}

export function classifyExtractionFailure(
  rawUrl: string,
  errMessage: string
): { status: 'BLOCKED_FALLBACK' | 'NEEDS_PASTE'; friendlyMessage: string } {
  let host = 'this page';
  let isYouTube = false;
  try {
    const parsed = new URL(rawUrl);
    host = parsed.hostname.replace(/^www\./, '');
    isYouTube = host.includes('youtube.com') || host === 'youtu.be';
  } catch {
    // Use generic host label
  }

  const detail = compactFailureDetail(errMessage);

  if (isYouTube) {
    if (
      /1M token|token window|exceeds the maximum number of tokens|token limit|1,?048,?576|context length|video.*too long|multi-hour|duration.*exceed/i.test(
        errMessage
      )
    ) {
      return {
        status: 'NEEDS_PASTE',
        friendlyMessage: `This multi-hour video exceeds the 1M token window (${detail}). Paste the transcript or key notes below to generate your brief immediately.`,
      };
    }
    if (/timed out|timeout|ETIMEDOUT|DEADLINE_EXCEEDED/i.test(errMessage)) {
      return {
        status: 'NEEDS_PASTE',
        friendlyMessage: `YouTube video analysis timed out (long or multi-hour videos can exceed the 1M token window or processing limit). Paste the transcript or key notes below to continue immediately.`,
      };
    }
    if (/429|RESOURCE_EXHAUSTED|rate limit|quota/i.test(errMessage)) {
      return {
        status: 'NEEDS_PASTE',
        friendlyMessage: `YouTube video analysis hit a rate limit (${detail}). Wait a moment and retry, or paste the video transcript or notes below to continue immediately.`,
      };
    }
    if (/503|UNAVAILABLE|high demand|overloaded/i.test(errMessage)) {
      return {
        status: 'NEEDS_PASTE',
        friendlyMessage: `YouTube video analysis hit temporary high demand (${detail}). Retry in a moment, or paste the video transcript or notes below to continue immediately.`,
      };
    }
    if (/restricted|uncaptioned|blocked|permission|private|unavailable/i.test(errMessage)) {
      return {
        status: 'NEEDS_PASTE',
        friendlyMessage: `YouTube video extraction failed (${detail}). Restricted or uncaptioned video pages often block automated reading—paste the video transcript, key quotes, or takeaways below to continue immediately.`,
      };
    }
    return {
      status: 'NEEDS_PASTE',
      friendlyMessage: `YouTube video analysis failed (${detail}). Paste the video transcript, key quotes, or your takeaways below to generate your brief immediately.`,
    };
  }

  if (/401|402|403|429|451|999|blocked|paywall|captcha|bot|challenge|timed out/i.test(errMessage)) {
    return {
      status: 'BLOCKED_FALLBACK',
      friendlyMessage: `${host} blocked automated reading or timed out (${detail}). Paste the paragraph, article excerpt, or quick bullet notes below so you never hit a dead end.`,
    };
  }

  if (/too short|insufficient body|empty/i.test(errMessage)) {
    return {
      status: 'NEEDS_PASTE',
      friendlyMessage: `${host} returned too little readable text (often a JavaScript-rendered app or login wall). Paste the key paragraphs or notes below to keep moving.`,
    };
  }

  return {
    status: 'BLOCKED_FALLBACK',
    friendlyMessage: `Could not cleanly read ${host} automatically (${detail}). Paste the excerpt or key points below to continue directly into your brief.`,
  };
}

async function fetchYouTubeOEmbedTitle(youtubeUrl: string): Promise<string | null> {
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(youtubeUrl)}&format=json`;
    const { response, text } = await safeExternalFetch(oembedUrl, {
      timeoutMs: 3000,
      maxBytes: 128_000,
      headers: { 'User-Agent': 'aistudio-build' },
    });
    if (!response.ok) return null;
    const parsed = JSON.parse(text) as { title?: string };
    return typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : null;
  } catch {
    return null;
  }
}

export async function ingestSoloSourceWithFallback(input: {
  url?: string;
  rawText?: string;
  titleHint?: string;
}): Promise<SoloSourceOutcome> {
  const startedAt = performance.now();
  const cleanText = typeof input.rawText === 'string' ? input.rawText.trim() : '';
  const cleanUrl = typeof input.url === 'string' ? input.url.trim() : '';

  if (cleanText && !cleanUrl) {
    const extracted = await ingestCanonicalSource({
      rawMarkdown: cleanText,
      titleHint: input.titleHint,
    });
    return {
      status: 'READY',
      title: extracted.title,
      url: null,
      rawText: extracted.cleanMarkdown,
      extracted,
      durationMs: Math.round(performance.now() - startedAt),
    };
  }

  // Native YouTube video input via Gemini when no manual transcript/notes were provided
  if (cleanUrl && !cleanText && isYouTubeUrl(cleanUrl)) {
    const videoId = extractYouTubeVideoId(cleanUrl);
    const oembedTitle = await fetchYouTubeOEmbedTitle(cleanUrl);
    const bestTitleHint = input.titleHint?.trim() || oembedTitle || undefined;

    try {
      const analyzed = await analyzeYouTubeVideoWithGemini({
        youtubeUrl: cleanUrl,
        titleHint: bestTitleHint,
      });
      const extracted = await ingestCanonicalSource({
        rawMarkdown: analyzed.transcriptNotes,
        titleHint: analyzed.title,
      });
      return {
        status: 'READY',
        title: analyzed.title,
        url: cleanUrl,
        rawText: analyzed.transcriptNotes,
        extracted: {
          ...extracted,
          sourceKind: 'youtube',
          canonicalUrl: cleanUrl,
          domain: 'youtube.com',
          sourceId: videoId ? `yt_${videoId}` : extracted.sourceId,
        },
        durationMs: Math.round(performance.now() - startedAt),
        usage: analyzed.usage,
      };
    } catch (ytErr) {
      const msg = ytErr instanceof Error ? ytErr.message : 'Unable to process YouTube video.';
      const fallback = classifyExtractionFailure(cleanUrl, msg);
      return {
        status: fallback.status,
        title: bestTitleHint || 'YouTube Video Notes',
        url: cleanUrl,
        rawText: '',
        fallbackMessage: fallback.friendlyMessage,
        durationMs: Math.round(performance.now() - startedAt),
      };
    }
  }

  // If both URL and fallback pasted notes were provided, treat pasted notes as authoritative context for that URL
  if (cleanUrl && cleanText) {
    const extracted = await ingestCanonicalSource({
      rawMarkdown: cleanText,
      titleHint: input.titleHint || cleanUrl,
    });
    return {
      status: 'READY',
      title: extracted.title,
      url: cleanUrl,
      rawText: extracted.cleanMarkdown,
      extracted: {
        ...extracted,
        canonicalUrl: cleanUrl,
        sourceKind: isYouTubeUrl(cleanUrl) ? 'youtube' : extracted.sourceKind,
      },
      durationMs: Math.round(performance.now() - startedAt),
    };
  }

  try {
    const extracted = await ingestCanonicalSource({
      url: cleanUrl,
      titleHint: input.titleHint,
    });
    return {
      status: 'READY',
      title: extracted.title,
      url: cleanUrl,
      rawText: extracted.cleanMarkdown,
      extracted,
      durationMs: Math.round(performance.now() - startedAt),
    };
  } catch (err) {
    if (err instanceof PaywallBlockedError) {
      return {
        status: 'BLOCKED_FALLBACK',
        title: input.titleHint?.trim() || cleanUrl,
        url: cleanUrl,
        rawText: '',
        paywallDetected: true,
        paywallReason: err.reason,
        fallbackMessage: `${err.host} is paywalled or blocked (${err.reason}). Editorial Studio never bypasses gated sites—paste your own notes or permitted excerpts below to draft from this source.`,
        durationMs: Math.round(performance.now() - startedAt),
      };
    }

    const msg = err instanceof Error ? err.message : 'Unable to read source URL.';
    // Preserve hard validation rejection for invalid URL syntax or private/internal SSRF targets
    if (/private|loopback|protocol|invalid url|valid http/i.test(msg)) {
      throw err;
    }
    const fallback = classifyExtractionFailure(cleanUrl, msg);
    const looksPaywalled =
      /401|402|403|429|451|999|paywall|subscriber|login|sign in|captcha|bot|blocked|challenge/i.test(
        msg
      );
    return {
      status: fallback.status,
      title: input.titleHint?.trim() || cleanUrl,
      url: cleanUrl,
      rawText: '',
      ...(looksPaywalled
        ? { paywallDetected: true, paywallReason: compactFailureDetail(msg) }
        : {}),
      fallbackMessage: fallback.friendlyMessage,
      durationMs: Math.round(performance.now() - startedAt),
    };
  }
}
