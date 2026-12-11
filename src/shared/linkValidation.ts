export interface LinkFormatValidationResult {
  ok: boolean;
  normalizedUrl: string;
  error?: string;
}

const PRIVATE_OR_LOCAL_IPV4_RE =
  /^(127\.|10\.|192\.168\.|169\.254\.|0\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|172\.(1[6-9]|2\d|3[01])\.)/;

/**
 * Validates optional first-comment / reply URLs on both client and server.
 * Empty values are permitted because a first-comment link is optional.
 * Any non-empty input must be a valid public http:// or https:// URL.
 */
export function validateHttpUrlFormat(rawInput: string | null | undefined): LinkFormatValidationResult {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return { ok: true, normalizedUrl: '' };
  }

  if (/\s/.test(trimmed)) {
    return {
      ok: false,
      normalizedUrl: trimmed,
      error: 'First comment link must be a valid URL without spaces (for example https://example.com/post).',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      normalizedUrl: trimmed,
      error: 'First comment link must be a valid URL starting with https:// or http://.',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      ok: false,
      normalizedUrl: trimmed,
      error: 'First comment link must use https:// or http://.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      normalizedUrl: trimmed,
      error: 'First comment link cannot contain embedded credentials.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    PRIVATE_OR_LOCAL_IPV4_RE.test(host) ||
    !host.includes('.')
  ) {
    return {
      ok: false,
      normalizedUrl: trimmed,
      error: 'First comment link must point to a public internet domain (for example https://example.com).',
    };
  }

  return {
    ok: true,
    normalizedUrl: parsed.toString(),
  };
}
