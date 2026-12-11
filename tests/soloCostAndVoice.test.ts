import { describe, expect, it } from 'vitest';
import { getProductionModels, validateConfiguredModel } from '@/server/generation/modelConfig';
import {
  buildCycleTelemetry,
  calculateCycleCost,
  estimateGeminiCostUsd,
} from '@/server/solo/costLedger';
import {
  combineCumulativeUsageTotals,
  formatDurationMs,
  formatInr,
  formatUsd,
  summarizeSessionCycles,
} from '@/shared/telemetryFormat';
import { validateHttpUrlFormat } from '@/shared/linkValidation';
import {
  getSoloFallbackModelName,
  getSoloModelName,
  summarizeGeminiError,
} from '@/server/solo/soloAi';
import { classifyExtractionFailure } from '@/server/solo/sourceFallback';
import {
  buildDefaultVoiceProfile,
  buildStyleSummaryFallback,
  deriveVoiceProfileName,
  extractBannedTermsFromPetPeeves,
  formatStyleSummaryBullets,
  hasCalibratedVoiceProfile,
  parseIngestedPosts,
  synthesizeVoiceInstructions,
} from '@/server/solo/voiceDefaults';
import { buildPlatformSystemPrompt } from '@/server/generation/prompts';
import { buildSelfRepairPrompt } from '@/server/validation/selfRepair';
import {
  decodeStructuredBriefColumns,
  encodeStructuredBriefColumns,
} from '@/server/solo/briefEncoding';

describe('Solo Loop Cost Ledger, Voice Synthesis & Dead-End Fallback', () => {
  it('calculates bounded cost estimates for usage_logs', () => {
    const cost = estimateGeminiCostUsd('gemini-4-hydrogen', 2000, 500);
    expect(cost).toBeGreaterThan(0);
    expect(cost).toBeLessThan(0.01);
    expect(estimateGeminiCostUsd('gemini-4-hydrogen', 0, 0)).toBe(0);
  });

  it('initializes clean-slate default voice profiles and synthesizes user-provided rules cleanly', () => {
    const clean = buildDefaultVoiceProfile('ws_test');
    expect(clean.name).toBe('Personal Voice');
    expect(clean.bannedTerms).toEqual([]);
    expect(clean.examples).toEqual([]);
    expect(clean.calibrationAnswers).toEqual([]);
    expect(clean.voiceLocked).toBe(false);

    const profile = {
      ...clean,
      bannedTerms: ['game-changer', 'synergy'],
      examples: [
        {
          id: 'ex_1',
          excerpt: 'P99 latency jumped from 18ms to 140ms when connection pooling saturated.',
          sentiment: 'KEEP' as const,
        },
        {
          id: 'ex_2',
          excerpt: 'Unlock the next level of cloud synergy today!',
          sentiment: 'AVOID' as const,
        },
      ],
      voiceProfileJson: {
        ...clean.voiceProfileJson!,
        starterAnswers: {
          primaryNiche: 'Distributed inference infrastructure',
          targetReader: 'Staff ML systems engineers',
          petPeeves: 'Fake urgency, "game-changer", emoji bullets',
        },
        styleSummary:
          'Direct engineering notes grounded in measured latency tradeoffs. Opens with concrete bottlenecks. Avoids hype phrases.',
        dimensions: {
          hookStyle: 'Metric-first failure mode',
          stanceSkepticism: 'Pragmatic, calls out memory bottlenecks',
          structureCadence: 'Short 2-sentence paragraphs',
          tabooBoundaries: 'Never use hashtags or filler',
        },
        resolvedDimensions: ['hookStyle', 'stanceSkepticism', 'structureCadence', 'tabooBoundaries'],
      },
    };

    const promptBlock = synthesizeVoiceInstructions(profile);
    expect(promptBlock).toContain('Personal Voice');
    expect(promptBlock).toContain('NICHE FOCUS: Distributed inference infrastructure');
    expect(promptBlock).toContain('TARGET READER: Staff ML systems engineers');
    expect(promptBlock).toContain('STYLE & PROMPT SUMMARY: Direct engineering notes');
    expect(promptBlock).toContain('HOOK STYLE: Metric-first failure mode');
    expect(promptBlock).toContain('LINES/STYLE TO KEEP:');
    expect(promptBlock).toContain('LINES/STYLE TO AVOID:');
    expect(promptBlock).toContain('STRICTLY BANNED WORDS/PHRASES: game-changer, synergy');

    const bullets = formatStyleSummaryBullets(
      profile.voiceProfileJson!.styleSummary,
      profile.voiceProfileJson!.dimensions,
      profile.voiceProfileJson!.starterAnswers
    );
    expect(bullets).toHaveLength(3);
    expect(bullets[0]).toContain('Direct engineering notes');

    expect(hasCalibratedVoiceProfile(clean)).toBe(false);
    expect(hasCalibratedVoiceProfile(profile)).toBe(true);
    expect(deriveVoiceProfileName('B2B Healthcare Ops', 'Personal Voice')).toBe(
      'B2B Healthcare Ops Voice'
    );
    const summaryFallback = buildStyleSummaryFallback(
      {
        primaryNiche: 'Clinical supply chain',
        targetReader: 'Hospital operations directors',
        petPeeves: 'revolutionary',
      },
      {
        hookStyle: 'Metric contradiction',
        stanceSkepticism: 'Candid & practical',
        structureCadence: 'Tight 2-sentence blocks',
        tabooBoundaries: 'revolutionary',
      },
      ['revolutionary']
    );
    expect(summaryFallback).toContain('Clinical supply chain');
    expect(summaryFallback).toContain('Hospital operations directors');
    expect(summaryFallback).toContain('Excludes: revolutionary');
  });

  it('enforces custom calibrated niche and tone in Studio prompts and self-repair instead of hardcoded tech persona', () => {
    const customVoice = buildDefaultVoiceProfile('ws_finance');
    customVoice.name = 'Consumer Fintech Voice';
    customVoice.voiceLocked = true;
    customVoice.bannedTerms = ['disruptive', 'synergy'];
    customVoice.voiceProfileJson = {
      ...customVoice.voiceProfileJson,
      starterAnswers: {
        primaryNiche: 'Consumer personal finance & UPI credit workflows',
        targetReader: 'First-time salaried investors in India',
        petPeeves: 'disruptive, synergy',
      },
      dimensions: {
        hookStyle: 'Everyday rupee math mistake',
        stanceSkepticism: 'Warm, grounded, zero jargon',
        structureCadence: 'Short 1-2 line paragraphs',
        tabooBoundaries: 'disruptive, synergy',
      },
    };

    const instructions = synthesizeVoiceInstructions(customVoice);
    const xSystemPrompt = buildPlatformSystemPrompt({
      platform: 'x',
      voiceInstructions: instructions,
      customBanned: customVoice.bannedTerms,
    });
    expect(xSystemPrompt).toContain('Consumer personal finance & UPI credit workflows');
    expect(xSystemPrompt).toContain('First-time salaried investors in India');
    expect(xSystemPrompt).toContain('Warm, grounded, zero jargon');
    expect(xSystemPrompt).not.toContain('Principal AI Systems Architect');

    const repairPrompt = buildSelfRepairPrompt({
      platform: 'linkedin',
      previousJson: { post: 'Short draft' },
      violations: [
        {
          code: 'CHAR_UNDERFLOW',
          platform: 'linkedin',
          message: 'Too short',
        },
      ],
      sourceTitle: 'UPI Credit Guide',
      cleanMarkdown: 'Monthly credit card fees add 18% cost when carried past due dates.',
      voiceInstructions: instructions,
      customBanned: customVoice.bannedTerms,
    });
    expect(repairPrompt).not.toContain('Principal AI Systems Architect');
    expect(repairPrompt).toContain('Consumer personal finance & UPI credit workflows');
    expect(repairPrompt).toContain('CUSTOM BANNED TERMS TO EXCLUDE: disruptive, synergy');
  });

  it('parses past creator posts cleanly from JSON, CSV, and --- delimited plain text', () => {
    const jsonPosts = parseIngestedPosts(
      JSON.stringify([
        { post: 'First architectural post about connection pooling under burst traffic.' },
        { text: 'Second engineering note explaining why retries amplify tail latency.' },
      ]),
      'posts.json'
    );
    expect(jsonPosts).toHaveLength(2);
    expect(jsonPosts[0]).toContain('connection pooling');

    const csvPosts = parseIngestedPosts(
      'date,post,likes\n2026-01-01,"Measured cold start drop from 900ms to 180ms after trimming bundle.",42\n2026-01-02,"Why row-level security needs pooling-safe session scoped transactions.",31',
      'export.csv'
    );
    expect(csvPosts).toHaveLength(2);
    expect(csvPosts[1]).toContain('pooling-safe');

    const txtPosts = parseIngestedPosts(
      'First concise observation on queue backpressure limits.\n---\nSecond field note comparing streaming vs batch decoding.',
      'notes.txt'
    );
    expect(txtPosts).toHaveLength(2);

    const banned = extractBannedTermsFromPetPeeves('"game-changer", fake urgency, emoji bullets');
    expect(banned).toContain('game-changer');
    expect(banned).toContain('fake urgency');
  });

  it('maps blocked URLs and YouTube pages to actionable fallback statuses instead of dead ends', () => {
    const yt = classifyExtractionFailure('https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'blocked');
    expect(yt.status).toBe('NEEDS_PASTE');
    expect(yt.friendlyMessage.toLowerCase()).toContain('transcript');

    const paywall = classifyExtractionFailure('https://example.com/post', 'Upstream HTTP 403');
    expect(paywall.status).toBe('BLOCKED_FALLBACK');
    expect(paywall.friendlyMessage.toLowerCase()).toContain('paste');
  });

  it('round-trips structured breakdown and editor answers cleanly and falls back on legacy rows', () => {
    const encoded = encodeStructuredBriefColumns({
      breakdown: {
        overview: 'KV cache pressure dominates batch inference.',
        takeaways: [{ id: 'tk_1', text: 'PagedAttention slashes fragmentation.', selected: true }],
        drawbacks: [{ id: 'db_1', text: 'Adds block-table indirection.', selected: true }],
        suggestedAngles: ['Lead with why memory fragmentation stalls throughput.'],
      },
      editorAnswers: {
        selectedAngle: 'Lead with why memory fragmentation stalls throughput.',
        customAngle: '',
        targetAudience: 'Inference infra engineers',
        trimNote: 'Skip introductory LLM hype',
        includeCarousel: true,
      },
    });

    const decoded = decodeStructuredBriefColumns(encoded);
    expect(decoded.breakdown.overview).toBe('KV cache pressure dominates batch inference.');
    expect(decoded.breakdown.takeaways).toHaveLength(1);
    expect(decoded.breakdown.drawbacks[0].selected).toBe(true);
    expect(decoded.editorAnswers.includeCarousel).toBe(true);
    expect(decoded.focusNote).toBe('Skip introductory LLM hype');

    const legacyDecoded = decodeStructuredBriefColumns({
      takeaway: 'Legacy concise takeaway',
      angle: 'Legacy angle',
      focusNote: 'Legacy focus note',
    });
    expect(legacyDecoded.breakdown.overview).toBe('Legacy concise takeaway');
    expect(legacyDecoded.breakdown.takeaways[0].text).toBe('Legacy concise takeaway');
    expect(legacyDecoded.editorAnswers.selectedAngle).toBe('Legacy angle');
    expect(legacyDecoded.editorAnswers.includeCarousel).toBe(false);
  });

  it('defaults solo/fast/pro routing to low-cost Gemini 3 models unless Gemini 4 is explicitly configured', () => {
    const prevFast = process.env.GEMINI_FAST_MODEL;
    const prevPro = process.env.GEMINI_PRO_MODEL;
    const prevSolo = process.env.GEMINI_SOLO_MODEL;

    try {
      delete process.env.GEMINI_FAST_MODEL;
      delete process.env.GEMINI_PRO_MODEL;
      delete process.env.GEMINI_SOLO_MODEL;

      const models = getProductionModels();
      expect(models.fast).toBe('gemini-3.1-flash-lite');
      expect(models.pro).toBe('gemini-3.8-flash');
      expect(models.fast).not.toMatch(/^gemini-4/i);
      expect(models.pro).not.toMatch(/^gemini-4/i);

      expect(getSoloModelName()).toBe('gemini-3.1-flash-lite');
      expect(getSoloFallbackModelName('gemini-3.1-flash-lite')).toBe('gemini-3.5-flash-lite');

      expect(validateConfiguredModel('gemini-3.1-flash-lite', 'TEST')).toBe('gemini-3.1-flash-lite');
      expect(validateConfiguredModel('gemini-3.5-flash-lite', 'TEST')).toBe('gemini-3.5-flash-lite');
      expect(validateConfiguredModel('gemini-3.8-flash', 'TEST')).toBe('gemini-3.8-flash');
      expect(validateConfiguredModel('gemini-4-hydrogen', 'TEST')).toBe('gemini-4-hydrogen');
      expect(() => validateConfiguredModel('gemini-2.5-flash', 'TEST')).toThrow(/Retired Gemini model/i);

      process.env.GEMINI_SOLO_MODEL = 'gemini-4-hydrogen';
      expect(getSoloModelName()).toBe('gemini-4-hydrogen');
      expect(getSoloFallbackModelName('gemini-4-hydrogen')).toBe('gemini-3.1-flash-lite');
    } finally {
      if (prevFast === undefined) delete process.env.GEMINI_FAST_MODEL;
      else process.env.GEMINI_FAST_MODEL = prevFast;
      if (prevPro === undefined) delete process.env.GEMINI_PRO_MODEL;
      else process.env.GEMINI_PRO_MODEL = prevPro;
      if (prevSolo === undefined) delete process.env.GEMINI_SOLO_MODEL;
      else process.env.GEMINI_SOLO_MODEL = prevSolo;
    }
  });

  it('surfaces clear transcript/notes guidance when multi-hour videos exceed 1M token window or time out', () => {
    const tokenGuard = summarizeGeminiError(
      new Error('The input token count (1204500) exceeds the maximum number of tokens allowed (1048576).'),
      'gemini-3.1-flash-lite'
    );
    expect(tokenGuard.statusCode).toBe(400);
    expect(tokenGuard.isTransient).toBe(false);
    expect(tokenGuard.message).toContain('1M token window');

    const ytTokenFallback = classifyExtractionFailure(
      'https://www.youtube.com/watch?v=longvideo123',
      tokenGuard.message
    );
    expect(ytTokenFallback.status).toBe('NEEDS_PASTE');
    expect(ytTokenFallback.friendlyMessage).toContain('1M token window');
    expect(ytTokenFallback.friendlyMessage.toLowerCase()).toContain('transcript');

    const ytTimeoutFallback = classifyExtractionFailure(
      'https://www.youtube.com/watch?v=longvideo123',
      'YouTube video analysis timed out after 42000ms.'
    );
    expect(ytTimeoutFallback.status).toBe('NEEDS_PASTE');
    expect(ytTimeoutFallback.friendlyMessage).toContain('1M token window');
    expect(ytTimeoutFallback.friendlyMessage.toLowerCase()).toContain('key notes');
  });

  it('calculates immediate per-cycle USD/INR costs with thoughtTokens, grounding queries, and env overrides', () => {
    const prevRate = process.env.USD_TO_INR_RATE;
    const prevGrounding = process.env.GEMINI_GROUNDING_COST_PER_QUERY_USD;

    try {
      delete process.env.USD_TO_INR_RATE;
      delete process.env.GEMINI_GROUNDING_COST_PER_QUERY_USD;

      // gemini-3.1-flash-lite: $0.10 / 1M in, $0.40 / 1M out
      const tokenOnly = calculateCycleCost({
        model: 'gemini-3.1-flash-lite',
        tokensIn: 1000,
        tokensOut: 500,
        thoughtTokens: 500,
        groundingQueries: 0,
      });
      // (1000*0.1 + 1000*0.4)/1e6 = 0.0005 USD -> * 85.5 = 0.0428 INR
      expect(tokenOnly.tokenCostUsd).toBeCloseTo(0.0005, 6);
      expect(tokenOnly.groundingCostUsd).toBe(0);
      expect(tokenOnly.costUsd).toBeCloseTo(0.0005, 6);
      expect(tokenOnly.costInr).toBeCloseTo(0.0428, 4);

      const grounded = calculateCycleCost({
        model: 'gemini-3.1-flash-lite',
        tokensIn: 1000,
        tokensOut: 500,
        groundingQueries: 2,
      });
      expect(grounded.groundingCostUsd).toBeCloseTo(0.07, 6);
      expect(grounded.costUsd).toBeCloseTo(0.0703, 6);
      expect(grounded.costInr).toBeCloseTo(0.0703 * 85.5, 4);

      process.env.USD_TO_INR_RATE = '90';
      process.env.GEMINI_GROUNDING_COST_PER_QUERY_USD = '0.02';

      const cycle = buildCycleTelemetry({
        actionType: 'FEED_REFRESH',
        label: 'Feed Refresh',
        model: 'gemini-3.1-flash-lite',
        durationMs: 1450,
        tokensIn: 2000,
        tokensOut: 1000,
        thoughtTokens: 250,
        groundingQueries: 1,
      });
      expect(cycle.actionType).toBe('FEED_REFRESH');
      expect(cycle.durationMs).toBe(1450);
      expect(cycle.groundingQueries).toBe(1);
      // tokenCostUsd = (2000*0.1 + 1250*0.4)/1e6 = 0.0007; grounding = 0.02 -> 0.0207 * 90 = 1.863
      expect(cycle.costUsd).toBeCloseTo(0.0207, 6);
      expect(cycle.costInr).toBeCloseTo(1.863, 3);

      const summary = summarizeSessionCycles([cycle, cycle]);
      expect(summary.cycleCount).toBe(2);
      expect(summary.totalDurationMs).toBe(2900);
      expect(summary.totalTokensIn).toBe(4000);
      expect(summary.totalTokensOut).toBe(2500);
      expect(summary.totalGroundingQueries).toBe(2);
      expect(summary.totalCostUsd).toBeCloseTo(0.0414, 6);
      expect(summary.totalCostInr).toBeCloseTo(3.726, 3);

      expect(formatUsd(0)).toBe('$0.00');
      expect(formatUsd(0.0005)).toBe('$0.0005');
      expect(formatInr(0)).toBe('₹0.00');
      expect(formatInr(1.863)).toBe('₹1.86');
      expect(formatDurationMs(850)).toBe('850ms');
      expect(formatDurationMs(1450)).toBe('1.45s');
    } finally {
      if (prevRate === undefined) delete process.env.USD_TO_INR_RATE;
      else process.env.USD_TO_INR_RATE = prevRate;
      if (prevGrounding === undefined) delete process.env.GEMINI_GROUNDING_COST_PER_QUERY_USD;
      else process.env.GEMINI_GROUNDING_COST_PER_QUERY_USD = prevGrounding;
    }
  });

  it('merges persisted cumulative DB usage with post-reload session cycles and validates public first-comment URLs', () => {
    const dbBaseline = {
      totalRuns: 3,
      totalTokensIn: 5000,
      totalTokensOut: 1200,
      totalThoughtTokens: 300,
      totalGroundingQueries: 1,
      totalDurationMs: 4200,
      totalEstimatedCostUsd: 0.038,
      totalEstimatedCostInr: 3.249,
      recent: [],
    };

    const onReload = combineCumulativeUsageTotals(dbBaseline, []);
    expect(onReload.cycleCount).toBe(3);
    expect(onReload.totalTokensIn).toBe(5000);
    expect(onReload.totalTokensOut).toBe(1500);
    expect(onReload.totalCostUsd).toBeCloseTo(0.038, 6);
    expect(onReload.totalCostInr).toBeCloseTo(3.249, 3);

    const newCycle = buildCycleTelemetry({
      actionType: 'studio_chat',
      label: 'Chat',
      model: 'gemini-4-hydrogen',
      durationMs: 1000,
      tokensIn: 1000,
      tokensOut: 500,
      thoughtTokens: 100,
      groundingQueries: 0,
    });
    const combined = combineCumulativeUsageTotals(dbBaseline, [newCycle]);
    expect(combined.cycleCount).toBe(4);
    expect(combined.totalTokensIn).toBe(6000);
    expect(combined.totalTokensOut).toBe(2100);
    expect(combined.totalDurationMs).toBe(5200);
    expect(combined.totalCostUsd).toBeCloseTo(0.038 + newCycle.costUsd, 6);

    expect(validateHttpUrlFormat('').ok).toBe(true);
    expect(validateHttpUrlFormat('https://arxiv.org/abs/2407.08608').ok).toBe(true);
    expect(validateHttpUrlFormat('not a valid link').ok).toBe(false);
    expect(validateHttpUrlFormat('javascript:alert(1)').ok).toBe(false);
    expect(validateHttpUrlFormat('http://localhost:3000/test').ok).toBe(false);
    expect(validateHttpUrlFormat('http://127.0.0.1/secret').ok).toBe(false);
    expect(validateHttpUrlFormat('https://user:pass@example.com').ok).toBe(false);
  });
});
