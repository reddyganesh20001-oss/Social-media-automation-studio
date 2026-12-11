import { describe, expect, it } from 'vitest';
import { DEFAULT_SYNTHETIC_MEDIA_DISCLOSURE } from '@/shared/contracts';
import {
  appendSyntheticMediaDisclosure,
  detectPaywallFromHttpAndHtml,
} from '@/server/compliance/syntheticDisclosure';
import {
  buildChatContextWindow,
  buildChatSystemInstruction,
  compactThoughtSummary,
  extractUrlsFromPrompt,
  normalizeChatModel,
  normalizeChatThinkingLevel,
} from '@/server/chat/chatService';
import {
  buildDynamicInitialSteps,
  buildDynamicProgressSteps,
  sanitizeThoughtSummary,
} from '@/shared/chatThoughtHelpers';
import {
  decodeDraftMediaPrompt,
  encodeDraftMediaPrompt,
} from '@/server/media/draftMediaLink';
import { buildDefaultVoiceProfile } from '@/server/solo/voiceDefaults';

describe('Paywall Guardrails, India IT Rules Disclosure & Chat Windowing', () => {
  it('detects gated HTTP statuses, login/subscribe redirects, and Schema.org paywall markers without bypassing', () => {
    const http402 = detectPaywallFromHttpAndHtml({
      status: 402,
      initialUrl: 'https://example.com/essay',
      finalUrl: 'https://example.com/essay',
      htmlOrText: '',
      isHtml: true,
    });
    expect(http402.paywallDetected).toBe(true);
    expect(http402.reason).toContain('402');

    const loginRedirect = detectPaywallFromHttpAndHtml({
      status: 200,
      initialUrl: 'https://news.example.com/deep-dive',
      finalUrl: 'https://news.example.com/subscribe?returnUrl=%2Fdeep-dive',
      htmlOrText: '<html><body>Subscribe now</body></html>',
      isHtml: true,
    });
    expect(loginRedirect.paywallDetected).toBe(true);
    expect(loginRedirect.reason?.toLowerCase()).toContain('subscription');

    const schemaOrgPaywall = detectPaywallFromHttpAndHtml({
      status: 200,
      initialUrl: 'https://example.com/paid-story',
      finalUrl: 'https://example.com/paid-story',
      htmlOrText:
        '<script type="application/ld+json">{"@type":"NewsArticle","isAccessibleForFree": false}</script><p>Short teaser.</p>',
      isHtml: true,
    });
    expect(schemaOrgPaywall.paywallDetected).toBe(true);
    expect(schemaOrgPaywall.reason).toContain('isAccessibleForFree');

    const bannerOnly = detectPaywallFromHttpAndHtml({
      status: 200,
      initialUrl: 'https://example.com/sub-post',
      finalUrl: 'https://example.com/sub-post',
      htmlOrText: '<div>This post is for paid subscribers only.</div>',
      isHtml: true,
      strippedPlainText: 'This post is for paid subscribers only. Subscribe to continue reading.',
    });
    expect(bannerOnly.paywallDetected).toBe(true);

    const http429 = detectPaywallFromHttpAndHtml({
      status: 429,
      initialUrl: 'https://example.com/rate-limited',
      finalUrl: 'https://example.com/rate-limited',
      htmlOrText: 'Too many requests',
      isHtml: true,
    });
    expect(http429.paywallDetected).toBe(true);
    expect(http429.reason).toContain('429');

    const botChallenge = detectPaywallFromHttpAndHtml({
      status: 200,
      initialUrl: 'https://example.com/gated',
      finalUrl: 'https://example.com/gated',
      htmlOrText: '<html><head><title>Just a moment...</title></head><body>Enable JavaScript and cookies to continue</body></html>',
      isHtml: true,
    });
    expect(botChallenge.paywallDetected).toBe(true);

    const emptyHtml = detectPaywallFromHttpAndHtml({
      status: 200,
      initialUrl: 'https://example.com/empty',
      finalUrl: 'https://example.com/empty',
      htmlOrText: '<html><body><script>window.__DATA__={};</script><div id="app"></div></body></html>',
      isHtml: true,
    });
    expect(emptyHtml.paywallDetected).toBe(true);

    const openPublicArticle = detectPaywallFromHttpAndHtml({
      status: 200,
      initialUrl: 'https://example.com/open-essay',
      finalUrl: 'https://example.com/open-essay',
      htmlOrText: `<article><h1>Open Essay</h1><p>${'Detailed public technical notes. '.repeat(20)}</p></article>`,
      isHtml: true,
    });
    expect(openPublicArticle.paywallDetected).toBe(false);
  });

  it('appends synthetic media disclosure idempotently when enabled and leaves disabled drafts clean', () => {
    const body = 'Measured cold-start drop after moving heavy dependencies out of the hot path.';

    expect(appendSyntheticMediaDisclosure(body, 'linkedin', false)).toBe(body);

    const once = appendSyntheticMediaDisclosure(body, 'linkedin', true);
    expect(once).toContain(DEFAULT_SYNTHETIC_MEDIA_DISCLOSURE);
    expect(once).toBe(`${body}\n\n${DEFAULT_SYNTHETIC_MEDIA_DISCLOSURE}`);

    const twice = appendSyntheticMediaDisclosure(once, 'linkedin', true);
    expect(twice).toBe(once);

    const custom = appendSyntheticMediaDisclosure(body, 'x', true, 'Disclosure: AI-assisted draft.');
    expect(custom).toBe(`${body}\n\nDisclosure: AI-assisted draft.`);
  });

  it('round-trips synthetic media disclosure + image asset inside fallback mediaPrompt encoding', () => {
    const encoded = encodeDraftMediaPrompt(
      'Editorial header diagram',
      {
        id: 'img_1',
        url: '/api/v1/media/asset/img_1',
        fileName: 'chart.png',
        mimeType: 'image/png',
        sizeBytes: 2048,
      },
      {
        syntheticMediaDisclosure: true,
        disclosureLabel: DEFAULT_SYNTHETIC_MEDIA_DISCLOSURE,
      }
    );

    const decoded = decodeDraftMediaPrompt(encoded);
    expect(decoded.mediaPrompt).toBe('Editorial header diagram');
    expect(decoded.imageAsset?.fileName).toBe('chart.png');
    expect(decoded.syntheticMediaDisclosure).toBe(true);
    expect(decoded.disclosureLabel).toBe(DEFAULT_SYNTHETIC_MEDIA_DISCLOSURE);
  });

  it('manages rolling chat context windowing, voice rule injection, and URL extraction cleanly', () => {
    expect(normalizeChatModel('gemini-4-neon')).toBe('gemini-4-neon');
    expect(normalizeChatModel('unknown')).toBe('gemini-4-hydrogen');
    expect(normalizeChatThinkingLevel('XHIGH')).toBe('XHIGH');
    expect(normalizeChatThinkingLevel('invalid', 'LOW')).toBe('LOW');

    const urls = extractUrlsFromPrompt(
      'Compare https://example.com/a, and https://example.com/b. Also https://example.com/c!'
    );
    expect(urls).toEqual(['https://example.com/a', 'https://example.com/b']);

    const compact = compactThoughtSummary('## Context\n\n**Checking** `sources` now.', 'fallback');
    expect(compact).toBe('Context Checking sources now.');

    const shortHistory = Array.from({ length: 6 }, (_, i) => ({
      role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `Turn ${i + 1}`,
    }));
    const shortWindow = buildChatContextWindow(shortHistory);
    expect(shortWindow.needsSummaryRefresh).toBe(false);
    expect(shortWindow.recentMessages).toHaveLength(6);

    const longHistory = Array.from({ length: 12 }, (_, i) => ({
      role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `Detailed turn ${i + 1}: ` + 'x'.repeat(250),
    }));
    const longWindow = buildChatContextWindow(longHistory, null);
    expect(longWindow.olderToSummarize).toHaveLength(6);
    expect(longWindow.recentMessages).toHaveLength(6);
    expect(longWindow.needsSummaryRefresh).toBe(true);

    const profile = {
      ...buildDefaultVoiceProfile('ws_test'),
      name: 'Direct Creator Voice',
      voiceLocked: true,
    };
    const instruction = buildChatSystemInstruction(profile, '- Focused on latency benchmarks.');
    expect(instruction).toContain('Direct Creator Voice');
    expect(instruction).toContain('ROLLING SESSION CONTEXT');
    expect(instruction).toContain('Never reproduce full articles word-for-word');
  });

  it('derives genuine progressive thinking steps without fabricated future stages and scrubs leaked calibration dumps', () => {
    const noUrlSteps = buildDynamicInitialSteps(
      'Suggest 3 contrarian angles for indie restaurant owners this week.',
      { thinkingLabel: 'High' }
    );
    expect(noUrlSteps).toHaveLength(1);
    expect(noUrlSteps[0].id).toBe('reasoning');
    expect(noUrlSteps[0].label).toBe('Reasoning (High)...');
    expect(noUrlSteps[0].summary).toContain('High thinking depth');
    expect(noUrlSteps.some((s) => /Checking sources/i.test(s.label))).toBe(false);

    const urlSteps = buildDynamicInitialSteps(
      'Summarize https://stripe.com/blog/billing-architecture for my newsletter'
    );
    expect(urlSteps).toHaveLength(1);
    expect(urlSteps[0].id).toBe('source_fetch');
    expect(urlSteps[0].label).toBe('Reading stripe.com...');
    expect(urlSteps[0].summary).toContain('stripe.com');

    const scrubbed = sanitizeThoughtSummary(
      'NICHE FOCUS: Fintech\nTARGET READER: Founders\nTONE PROFILE: Directness=80, Warmth=40\nComparing actual unit economics between interchange and wallet fees.',
      'fallback'
    );
    expect(scrubbed).toBe('Comparing actual unit economics between interchange and wallet fees.');
    expect(scrubbed).not.toContain('NICHE FOCUS');
    expect(scrubbed).not.toContain('TONE PROFILE');

    const dynamicPreAnswer = buildDynamicProgressSteps({
      toolSteps: [],
      rawThoughts:
        '**Evaluating Angle Tradeoffs**\nTesting two openings around restaurant food-cost shrinkage.\n\n**Structuring the Takeaway**\nKeeping the close focused on weekly prep audits.',
      prompt: 'Suggest 3 contrarian angles for indie restaurant owners.',
      answerStarted: false,
    });
    expect(dynamicPreAnswer).toHaveLength(2);
    expect(dynamicPreAnswer[0].label).toBe('Evaluating Angle Tradeoffs');
    expect(dynamicPreAnswer[0].summary).toContain('restaurant food-cost shrinkage');
    expect(dynamicPreAnswer[1].label).toBe('Structuring the Takeaway...');
    expect(dynamicPreAnswer[1].status).toBe('active');

    const dynamicStreaming = buildDynamicProgressSteps({
      toolSteps: [],
      rawThoughts:
        '**Evaluating Angle Tradeoffs**\nTesting two openings around restaurant food-cost shrinkage.',
      prompt: 'Suggest 3 contrarian angles for indie restaurant owners.',
      answerStarted: true,
    });
    expect(dynamicStreaming[0].status).toBe('completed');
    expect(dynamicStreaming[dynamicStreaming.length - 1]).toMatchObject({
      id: 'response',
      label: 'Streaming response...',
      status: 'active',
    });
  });
});
