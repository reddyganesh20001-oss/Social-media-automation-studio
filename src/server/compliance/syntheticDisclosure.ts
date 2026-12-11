import {
  DEFAULT_SYNTHETIC_MEDIA_DISCLOSURE,
  type PlatformId,
} from '@/shared/contracts';

export function normalizeDisclosureLabel(customLabel?: string | null): string {
  const clean = typeof customLabel === 'string' ? customLabel.trim() : '';
  return clean || DEFAULT_SYNTHETIC_MEDIA_DISCLOSURE;
}

/**
 * Idempotently appends a synthetic / AI-assisted media disclosure tag (India IT Rules alignment)
 * to a draft before external publishing or scheduling.
 */
export function appendSyntheticMediaDisclosure(
  postBody: string,
  _platform: PlatformId,
  enabled?: boolean,
  customLabel?: string | null
): string {
  const trimmedBody = (postBody || '').trim();
  if (!enabled || !trimmedBody) {
    return trimmedBody;
  }

  const label = normalizeDisclosureLabel(customLabel);
  const lowerBody = trimmedBody.toLowerCase();
  const lowerLabel = label.toLowerCase();

  if (
    lowerBody.includes(lowerLabel) ||
    /(?:^|\n)disclosure:\s*created or adapted with ai assistance\.?/i.test(trimmedBody)
  ) {
    return trimmedBody;
  }

  return `${trimmedBody}\n\n${label}`;
}

const GATED_PATH_REGEX =
  /\/(login|signin|sign-in|subscribe|paywall|checkout|membership|account\/login|auth\/)/i;

const PAYWALL_TEXT_PATTERNS = [
  /this post is for paid subscribers/i,
  /subscribe to continue reading/i,
  /create a free account to continue/i,
  /sign in to read(?: the full)?/i,
  /members-only story/i,
  /already a subscriber\??\s*sign in/i,
  /you(?:'|’)ve reached your free article limit/i,
  /unlock this (?:article|post|story)/i,
  /become a paying subscriber/i,
  /for subscribers only/i,
];

const PAYWALL_HTML_MARKERS = [
  /itemprop=["']isAccessibleForFree["'][^>]*content=["']false["']/i,
  /content=["']false["'][^>]*itemprop=["']isAccessibleForFree["']/i,
  /"isAccessibleForFree"\s*:\s*(?:false|"false"|0)/i,
  /<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*(?:login|signin|sign-in|subscribe|paywall|membership)[^"']*["']/i,
  /class=["'][^"']*(?:paywall-container|subscriber-only|piano-offer|tp-modal|meteredContent)[^"']*["']/i,
];

const BOT_CHALLENGE_PATTERNS = [
  /cf-browser-verification/i,
  /just a moment\.\.\./i,
  /enable javascript and cookies to continue/i,
  /checking your browser before accessing/i,
  /verify you are human/i,
  /please complete the security check/i,
];

export interface PaywallDetectionInput {
  status: number;
  initialUrl: string;
  finalUrl: string;
  htmlOrText: string;
  isHtml: boolean;
  strippedPlainText?: string;
}

export interface PaywallDetectionResult {
  paywallDetected: boolean;
  reason?: string;
}

/**
 * Programmatically detects paywalled, login-gated, rate-limited, or bot-blocked sources so
 * the workspace never attempts to bypass gates and immediately invites user-pasted excerpts.
 */
export function detectPaywallFromHttpAndHtml(
  input: PaywallDetectionInput
): PaywallDetectionResult {
  if (
    input.status === 401 ||
    input.status === 402 ||
    input.status === 403 ||
    input.status === 429 ||
    input.status === 451 ||
    input.status === 999
  ) {
    const reason =
      input.status === 429
        ? 'Source blocked automated reading (HTTP 429 rate limit or bot gate).'
        : input.status === 451
          ? 'Source is unavailable due to legal or regional access restrictions (HTTP 451).'
          : input.status === 999
            ? 'Source blocked automated reading (HTTP 999 anti-bot wall).'
            : `Source requires sign-in or paid access (HTTP ${input.status}).`;
    return {
      paywallDetected: true,
      reason,
    };
  }

  try {
    const initial = new URL(input.initialUrl);
    const final = new URL(input.finalUrl);
    const redirected = initial.pathname !== final.pathname || initial.hostname !== final.hostname;
    const gateQuery = /returnUrl=|redirect=|next=|subscribe=|paywall=/i.test(final.search);
    if (GATED_PATH_REGEX.test(final.pathname) && (redirected || gateQuery || !GATED_PATH_REGEX.test(initial.pathname))) {
      return {
        paywallDetected: true,
        reason: 'Source redirected to a sign-in or subscription gate.',
      };
    }
  } catch {
    // Ignore URL parse error here; urlGuard handles invalid URLs separately
  }

  const raw = input.htmlOrText || '';
  if (input.isHtml) {
    if (PAYWALL_HTML_MARKERS.some((re) => re.test(raw))) {
      return {
        paywallDetected: true,
        reason: 'Page metadata marks this article as subscriber-only (isAccessibleForFree: false).',
      };
    }
  }

  const withoutNonVisible = raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ');

  const visibleText = (input.strippedPlainText ?? withoutNonVisible.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

  if (
    (input.isHtml && BOT_CHALLENGE_PATTERNS.some((re) => re.test(raw))) ||
    (visibleText.length < 3000 && BOT_CHALLENGE_PATTERNS.some((re) => re.test(visibleText)))
  ) {
    return {
      paywallDetected: true,
      reason: 'Source returned an automated bot or browser verification challenge.',
    };
  }

  const hasPaywallCopy = PAYWALL_TEXT_PATTERNS.some((re) => re.test(visibleText));
  if (hasPaywallCopy && visibleText.length < 2200) {
    return {
      paywallDetected: true,
      reason: 'Article body appears gated behind a subscriber or sign-in prompt.',
    };
  }

  if (input.isHtml && visibleText.length < 180 && /sign in|subscribe|log in|membership/i.test(visibleText)) {
    return {
      paywallDetected: true,
      reason: 'Incomplete article body behind a login or subscription prompt.',
    };
  }

  if (input.isHtml && visibleText.length < 60) {
    return {
      paywallDetected: true,
      reason: 'Source returned an empty or script-gated page with no readable article text.',
    };
  }

  return { paywallDetected: false };
}
