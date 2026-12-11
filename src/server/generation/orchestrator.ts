import { ThinkingLevel } from '@google/genai';
import {
  SLIDE_ROLE_BY_INDEX,
  SLIDE_WORD_LIMITS,
  type CarouselSlideBlueprint,
  type ExtractedContent,
  type GateViolation,
  type GenerationMeta,
  type LinkedInPostPayload,
  type PlatformId,
  type ThreadsPostPayload,
  type XPostPayload,
} from '@/shared/contracts';
import {
  countWords,
  validateCarouselPack,
  validateLinkedInCandidate,
  validateThreadsCandidate,
  validateXCandidate,
} from '@/server/validation/qualityGate';
import { buildSelfRepairPrompt } from '@/server/validation/selfRepair';
import { buildCycleTelemetry } from '@/server/solo/costLedger';
import {
  getPlatformModelConfig,
  getProductionGeminiClient,
  getProductionModels,
} from './modelConfig';
import {
  buildPlatformSystemPrompt,
} from './prompts';
import {
  CAROUSEL_ONLY_SCHEMA,
  LINKEDIN_RESPONSE_SCHEMA,
  LINKEDIN_TEXT_ONLY_SCHEMA,
  THREADS_RESPONSE_SCHEMA,
  X_RESPONSE_SCHEMA,
} from './schemas';

export class UpstreamGenerationError extends Error {
  public readonly statusCode: number;
  public readonly errorCode: GenerationMeta['errorCode'];
  public readonly model: string;
  public readonly latencyMs: number;

  constructor(params: {
    message: string;
    statusCode: number;
    errorCode: GenerationMeta['errorCode'];
    model: string;
    latencyMs: number;
  }) {
    super(params.message);
    this.name = 'UpstreamGenerationError';
    this.statusCode = params.statusCode;
    this.errorCode = params.errorCode;
    this.model = params.model;
    this.latencyMs = params.latencyMs;
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${timeoutMs}ms.`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface VoiceGenerationContext {
  voiceInstructions?: string;
  selectedHighlights?: string[];
  directionHint?: string;
}

function buildSourceUserPrompt(
  extracted: ExtractedContent,
  voiceContext?: VoiceGenerationContext
): string {
  const highlights =
    voiceContext?.selectedHighlights && voiceContext.selectedHighlights.length > 0
      ? `\nSELECTED TAKEAWAYS & TRADEOFFS TO EMPHASIZE:\n${voiceContext.selectedHighlights
          .map((item) => `- ${item}`)
          .join('\n')}`
      : '';
  const direction = voiceContext?.directionHint?.trim()
    ? `\nEDITORIAL ANGLE / FOCUS: ${voiceContext.directionHint.trim()}`
    : '';
  const voiceBlock = voiceContext?.voiceInstructions?.trim()
    ? `\nCREATOR CALIBRATED VOICE RULES (STRICTLY FOLLOW):\n${voiceContext.voiceInstructions.trim()}`
    : '';

  return `SOURCE TITLE: ${extracted.title}
SOURCE DOMAIN: ${extracted.domain}
SOURCE KIND: ${extracted.sourceKind}
CANONICAL URL (route strictly to reply_link / first_comment_link, NEVER inside post body): ${extracted.canonicalUrl || 'None (raw creator notes)'}${voiceBlock}${direction}${highlights}

SOURCE MATERIAL:
"""
${extracted.cleanMarkdown.slice(0, 9500)}
"""`;
}

function getPlatformPromptAndSchema(
  platform: PlatformId,
  options?: {
    includeCarousel?: boolean;
    carouselOnly?: boolean;
    voiceInstructions?: string;
    customBanned?: string[];
  }
) {
  const systemInstruction = buildPlatformSystemPrompt({
    platform,
    includeCarousel: options?.includeCarousel,
    carouselOnly: options?.carouselOnly,
    voiceInstructions: options?.voiceInstructions,
    customBanned: options?.customBanned,
  });
  if (platform === 'x') {
    return { systemInstruction, responseSchema: X_RESPONSE_SCHEMA };
  }
  if (platform === 'threads') {
    return { systemInstruction, responseSchema: THREADS_RESPONSE_SCHEMA };
  }
  if (options?.carouselOnly) {
    return { systemInstruction, responseSchema: CAROUSEL_ONLY_SCHEMA };
  }
  if (options?.includeCarousel === false) {
    return { systemInstruction, responseSchema: LINKEDIN_TEXT_ONLY_SCHEMA };
  }
  return { systemInstruction, responseSchema: LINKEDIN_RESPONSE_SCHEMA };
}

function formatUpstreamGeminiError(err: unknown, model: string): {
  message: string;
  isTimeout: boolean;
  isRateLimit: boolean;
} {
  const raw = err instanceof Error ? err.message : 'Upstream Gemini call failed.';
  const isTimeout = /timed out/i.test(raw);
  let parsedMessage = raw;
  let retryDelayText = '';
  let isRateLimit = /"code"\s*:\s*429|RESOURCE_EXHAUSTED|rate limit|quota/i.test(raw);

  try {
    const jsonStart = raw.indexOf('{');
    if (jsonStart !== -1) {
      const parsed = JSON.parse(raw.slice(jsonStart)) as {
        error?: {
          code?: number;
          status?: string;
          message?: string;
          details?: Array<{ retryDelay?: string }>;
        };
      };
      if (parsed?.error) {
        if (parsed.error.code === 429 || parsed.error.status === 'RESOURCE_EXHAUSTED') {
          isRateLimit = true;
        }
        if (typeof parsed.error.message === 'string' && parsed.error.message.trim()) {
          parsedMessage = parsed.error.message.split('\n')[0].trim();
        }
        const retryDetail = parsed.error.details?.find((d) => typeof d.retryDelay === 'string');
        if (retryDetail?.retryDelay) {
          retryDelayText = retryDetail.retryDelay;
        }
      }
    }
  } catch {
    // Keep raw message if not JSON
  }

  if (isRateLimit) {
    const suffix = retryDelayText ? ` Retry delay: ${retryDelayText}.` : '';
    return {
      message: `Gemini quota/rate limit reached on ${model}. Click Retry in a moment (or set GEMINI_PRO_MODEL=gemini-3.1-flash-lite in Secrets for higher quota).${suffix}`,
      isTimeout: false,
      isRateLimit: true,
    };
  }

  return {
    message: parsedMessage.length > 280 ? `${parsedMessage.slice(0, 277)}...` : parsedMessage,
    isTimeout,
    isRateLimit: false,
  };
}

interface GeminiJsonResult {
  data: Record<string, unknown>;
  usedModel: string;
  tokensIn: number;
  tokensOut: number;
  thoughtTokens: number;
}

async function invokeGeminiJson(params: {
  platform: PlatformId;
  userPrompt: string;
  startedAt: number;
  thinkingOverride?: ThinkingLevel;
  modelOverride?: string;
  timeoutOverrideMs?: number;
  includeCarousel?: boolean;
  carouselOnly?: boolean;
  voiceInstructions?: string;
  customBanned?: string[];
}): Promise<GeminiJsonResult> {
  const { model: defaultModel, thinkingLevel, timeoutMs: defaultTimeoutMs } = getPlatformModelConfig(
    params.platform
  );
  const model = params.modelOverride ?? defaultModel;
  const timeoutMs = params.timeoutOverrideMs ?? defaultTimeoutMs;
  const { systemInstruction, responseSchema } = getPlatformPromptAndSchema(params.platform, {
    includeCarousel: params.includeCarousel,
    carouselOnly: params.carouselOnly,
    voiceInstructions: params.voiceInstructions,
    customBanned: params.customBanned,
  });
  const ai = getProductionGeminiClient();
  const effectiveThinkingLevel = params.thinkingOverride ?? thinkingLevel;

  let response;
  const maxAttempts = 3;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const remainingBudget = Math.max(timeoutMs - (performance.now() - params.startedAt), 5000);
      response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: params.userPrompt,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema,
            ...(params.platform === 'linkedin' ? { maxOutputTokens: 8192 } : {}),
            thinkingConfig: {
              thinkingLevel: effectiveThinkingLevel,
            },
          },
        }),
        remainingBudget,
        `Gemini ${params.platform} generation`
      );
      break;
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      const isTransient503Or500 =
        /"code"\s*:\s*50[03]|UNAVAILABLE|high demand|overloaded|INTERNAL/i.test(rawMsg);
      const isRateLimit429 =
        /"code"\s*:\s*429|RESOURCE_EXHAUSTED|rate limit|quota/i.test(rawMsg);
      const isRetryable = isTransient503Or500 || isRateLimit429;
      const elapsedMs = performance.now() - params.startedAt;
      if (attempt + 1 < maxAttempts && isRetryable && elapsedMs < timeoutMs - 4000) {
        const delayMs = isRateLimit429 ? 1400 * (attempt + 1) : 1000 * (attempt + 1);
        await new Promise((r) => setTimeout(r, Math.min(delayMs, 2800)));
        continue;
      }
      const formatted = formatUpstreamGeminiError(err, model);
      throw new UpstreamGenerationError({
        message: formatted.message,
        statusCode: formatted.isTimeout ? 504 : formatted.isRateLimit ? 429 : 502,
        errorCode: formatted.isTimeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_ERROR',
        model,
        latencyMs: Math.round(performance.now() - params.startedAt),
      });
    }
  }

  if (!response) {
    throw new UpstreamGenerationError({
      message: `Gemini (${model}) did not return a response for ${params.platform}.`,
      statusCode: 502,
      errorCode: 'UPSTREAM_ERROR',
      model,
      latencyMs: Math.round(performance.now() - params.startedAt),
    });
  }

  // Fail loud (HTTP 502, degraded: true) on empty candidate parts
  const parts = response.candidates?.[0]?.content?.parts;
  const rawText = (response.text ?? '').trim();
  if (!Array.isArray(parts) || parts.length === 0 || !rawText) {
    throw new UpstreamGenerationError({
      message: `Gemini (${model}) returned empty candidate parts for ${params.platform}.`,
      statusCode: 502,
      errorCode: 'EMPTY_RESPONSE',
      model,
      latencyMs: Math.round(performance.now() - params.startedAt),
    });
  }

  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Parsed JSON root is not an object.');
    }
    return {
      data: parsed as Record<string, unknown>,
      usedModel: model,
      tokensIn: response.usageMetadata?.promptTokenCount ?? 0,
      tokensOut: response.usageMetadata?.candidatesTokenCount ?? 0,
      thoughtTokens: response.usageMetadata?.thoughtsTokenCount ?? 0,
    };
  } catch (err) {
    throw new UpstreamGenerationError({
      message: `Gemini (${model}) returned malformed JSON for ${params.platform}: ${
        err instanceof Error ? err.message : 'Parse error'
      }`,
      statusCode: 502,
      errorCode: 'SCHEMA_INVALID',
      model,
      latencyMs: Math.round(performance.now() - params.startedAt),
    });
  }
}

function validateByPlatform(
  platform: PlatformId,
  candidate: Record<string, unknown>,
  customBanned: string[],
  includeCarousel = true
): GateViolation[] {
  if (platform === 'x') {
    return validateXCandidate({ post: String(candidate.post || '') }, customBanned);
  }
  if (platform === 'threads') {
    return validateThreadsCandidate(
      {
        post: String(candidate.post || ''),
        topic_tag: String(candidate.topic_tag || ''),
      },
      customBanned
    );
  }
  return validateLinkedInCandidate(
    {
      post: String(candidate.post || ''),
      includeCarousel,
      carousel_pack: includeCarousel
        ? (candidate.carousel_pack as Partial<LinkedInPostPayload['carousel_pack']>)
        : undefined,
    },
    customBanned
  );
}

export async function generateXDraft(
  extracted: ExtractedContent,
  customBanned: string[] = [],
  voiceContext?: VoiceGenerationContext
): Promise<XPostPayload> {
  const startedAt = performance.now();
  const { model } = getPlatformModelConfig('x');

  const firstRes = await invokeGeminiJson({
    platform: 'x',
    userPrompt: buildSourceUserPrompt(extracted, voiceContext),
    startedAt,
    voiceInstructions: voiceContext?.voiceInstructions,
    customBanned,
  });
  let candidate = firstRes.data;
  let totalTokensIn = firstRes.tokensIn;
  let totalTokensOut = firstRes.tokensOut;
  let totalThoughtTokens = firstRes.thoughtTokens;

  let violations = validateByPlatform('x', candidate, customBanned);
  let repairAttempted = false;
  let repairedSuccessfully = false;

  if (violations.length > 0) {
    repairAttempted = true;
    const repairPrompt = buildSelfRepairPrompt({
      platform: 'x',
      previousJson: candidate,
      violations,
      sourceTitle: extracted.title,
      cleanMarkdown: extracted.cleanMarkdown,
      voiceInstructions: voiceContext?.voiceInstructions,
      customBanned,
    });
    try {
      const repairRes = await invokeGeminiJson({
        platform: 'x',
        userPrompt: repairPrompt,
        startedAt,
        thinkingOverride: ThinkingLevel.LOW,
        voiceInstructions: voiceContext?.voiceInstructions,
        customBanned,
      });
      totalTokensIn += repairRes.tokensIn;
      totalTokensOut += repairRes.tokensOut;
      totalThoughtTokens += repairRes.thoughtTokens;
      const repairedViolations = validateByPlatform('x', repairRes.data, customBanned);
      if (repairedViolations.length <= violations.length) {
        candidate = repairRes.data;
        violations = repairedViolations;
      }
      repairedSuccessfully = violations.length === 0;
    } catch {
      repairedSuccessfully = false;
    }
  }

  const post = String(candidate.post || '').trim();
  const paragraphs = post
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const lastBlock = paragraphs[paragraphs.length - 1] || '';
  const latencyMs = Math.round(performance.now() - startedAt);

  const meta: GenerationMeta = {
    platform: 'x',
    model,
    latencyMs,
    repairAttempted,
    repairedSuccessfully,
    degraded: violations.length > 0,
    errorCode: violations.length > 0 ? 'QUALITY_GATE_FAILED' : undefined,
    errorMessage:
      violations.length > 0
        ? `X draft still has ${violations.length} quality gate violation(s) after 1 self-repair pass.`
        : undefined,
    violations,
    passedQualityGate: violations.length === 0,
    generatedAtIso: new Date().toISOString(),
    telemetry: buildCycleTelemetry({
      actionType: 'generate_x',
      label: 'X Post Draft',
      model,
      durationMs: latencyMs,
      tokensIn: totalTokensIn,
      tokensOut: totalTokensOut,
      thoughtTokens: totalThoughtTokens,
      groundingQueries: 0,
    }),
  };

  return {
    platform: 'x',
    post,
    char_count: post.length,
    paragraph_count: paragraphs.length,
    closing_question_chars: lastBlock.length,
    reply_link: String(candidate.reply_link || extracted.canonicalUrl || '').trim(),
    suggested_media_type: 'single_image',
    media_aspect_ratio: '16:9',
    media_prompt_or_notes: String(candidate.media_prompt_or_notes || '').trim(),
    meta,
  };
}

export async function generateThreadsDraft(
  extracted: ExtractedContent,
  customBanned: string[] = [],
  voiceContext?: VoiceGenerationContext
): Promise<ThreadsPostPayload> {
  const startedAt = performance.now();
  const { model } = getPlatformModelConfig('threads');

  const firstRes = await invokeGeminiJson({
    platform: 'threads',
    userPrompt: buildSourceUserPrompt(extracted, voiceContext),
    startedAt,
    voiceInstructions: voiceContext?.voiceInstructions,
    customBanned,
  });
  let candidate = firstRes.data;
  let totalTokensIn = firstRes.tokensIn;
  let totalTokensOut = firstRes.tokensOut;
  let totalThoughtTokens = firstRes.thoughtTokens;

  let violations = validateByPlatform('threads', candidate, customBanned);
  let repairAttempted = false;
  let repairedSuccessfully = false;

  if (violations.length > 0) {
    repairAttempted = true;
    const repairPrompt = buildSelfRepairPrompt({
      platform: 'threads',
      previousJson: candidate,
      violations,
      sourceTitle: extracted.title,
      cleanMarkdown: extracted.cleanMarkdown,
      voiceInstructions: voiceContext?.voiceInstructions,
      customBanned,
    });
    try {
      const repairRes = await invokeGeminiJson({
        platform: 'threads',
        userPrompt: repairPrompt,
        startedAt,
        thinkingOverride: ThinkingLevel.LOW,
        voiceInstructions: voiceContext?.voiceInstructions,
        customBanned,
      });
      totalTokensIn += repairRes.tokensIn;
      totalTokensOut += repairRes.tokensOut;
      totalThoughtTokens += repairRes.thoughtTokens;
      const repairedViolations = validateByPlatform('threads', repairRes.data, customBanned);
      if (repairedViolations.length <= violations.length) {
        candidate = repairRes.data;
        violations = repairedViolations;
      }
      repairedSuccessfully = violations.length === 0;
    } catch {
      repairedSuccessfully = false;
    }
  }

  const post = String(candidate.post || '').trim();
  const rawMedia = String(candidate.suggested_media_type || '').trim();
  const suggestedMedia: 'single_image' | 'carousel_images' =
    rawMedia === 'carousel_images' ? 'carousel_images' : 'single_image';
  const latencyMs = Math.round(performance.now() - startedAt);

  const meta: GenerationMeta = {
    platform: 'threads',
    model,
    latencyMs,
    repairAttempted,
    repairedSuccessfully,
    degraded: violations.length > 0,
    errorCode: violations.length > 0 ? 'QUALITY_GATE_FAILED' : undefined,
    errorMessage:
      violations.length > 0
        ? `Threads draft still has ${violations.length} quality gate violation(s) after 1 self-repair pass.`
        : undefined,
    violations,
    passedQualityGate: violations.length === 0,
    generatedAtIso: new Date().toISOString(),
    telemetry: buildCycleTelemetry({
      actionType: 'generate_threads',
      label: 'Threads Draft',
      model,
      durationMs: latencyMs,
      tokensIn: totalTokensIn,
      tokensOut: totalTokensOut,
      thoughtTokens: totalThoughtTokens,
      groundingQueries: 0,
    }),
  };

  return {
    platform: 'threads',
    post,
    char_count: post.length,
    topic_tag: String(candidate.topic_tag || '').trim(),
    reply_link: String(candidate.reply_link || extracted.canonicalUrl || '').trim(),
    suggested_media_type: suggestedMedia,
    media_aspect_ratio: '1:1',
    media_prompt_or_notes: String(candidate.media_prompt_or_notes || '').trim(),
    meta,
  };
}

function normalizeCarouselPack(rawPack: {
  document_title?: string;
  slides?: Array<{ slide_num?: number; role?: string; title?: string; content?: string }>;
}): NonNullable<LinkedInPostPayload['carousel_pack']> {
  const normalizedSlides: CarouselSlideBlueprint[] = (
    Array.isArray(rawPack.slides) ? rawPack.slides : []
  )
    .slice(0, 7)
    .map((s, idx) => {
      const slideNum = (idx + 1) as 1 | 2 | 3 | 4 | 5 | 6 | 7;
      const title = String(s.title || '').trim();
      const content = String(s.content || '').trim();
      const maxWords = SLIDE_WORD_LIMITS[slideNum] ?? 35;
      return {
        slide_num: slideNum,
        role: SLIDE_ROLE_BY_INDEX[slideNum] ?? 'mechanism',
        title,
        content,
        word_count: countWords(`${title} ${content}`),
        max_words: maxWords,
      };
    });

  return {
    document_title: String(rawPack.document_title || '').trim(),
    aspect_ratio: '4:5 (1080x1350)',
    theme: {
      background: '#0F172A',
      foreground: '#F8FAFC',
      accent: '#06B6D4',
    },
    slides: normalizedSlides,
  };
}

export async function generateLinkedInDraft(
  extracted: ExtractedContent,
  customBanned: string[] = [],
  options?: { includeCarousel?: boolean; voiceContext?: VoiceGenerationContext }
): Promise<LinkedInPostPayload> {
  const includeCarousel = Boolean(options?.includeCarousel);
  const startedAt = performance.now();
  const { model, timeoutMs } = getPlatformModelConfig('linkedin');
  const { fast } = getProductionModels();
  let usedModel = model;

  const userPrompt = buildSourceUserPrompt(extracted, options?.voiceContext);
  let candidate: Record<string, unknown>;
  let totalTokensIn = 0;
  let totalTokensOut = 0;
  let totalThoughtTokens = 0;

  try {
    const primaryTimeoutMs = fast !== model ? Math.min(Math.max(timeoutMs - 20000, 25000), 38000) : timeoutMs;
    const res = await invokeGeminiJson({
      platform: 'linkedin',
      userPrompt,
      startedAt,
      timeoutOverrideMs: primaryTimeoutMs,
      includeCarousel,
      voiceInstructions: options?.voiceContext?.voiceInstructions,
      customBanned,
    });
    candidate = res.data;
    totalTokensIn += res.tokensIn;
    totalTokensOut += res.tokensOut;
    totalThoughtTokens += res.thoughtTokens;
  } catch (primaryErr) {
    const shouldFailoverToFast =
      fast !== model &&
      primaryErr instanceof UpstreamGenerationError &&
      (primaryErr.errorCode === 'UPSTREAM_TIMEOUT' ||
        primaryErr.statusCode === 429 ||
        primaryErr.statusCode >= 500);
    if (!shouldFailoverToFast) {
      throw primaryErr;
    }
    usedModel = fast;
    const res = await invokeGeminiJson({
      platform: 'linkedin',
      userPrompt,
      startedAt,
      modelOverride: fast,
      thinkingOverride: ThinkingLevel.LOW,
      timeoutOverrideMs: timeoutMs,
      includeCarousel,
      voiceInstructions: options?.voiceContext?.voiceInstructions,
      customBanned,
    });
    candidate = res.data;
    totalTokensIn += res.tokensIn;
    totalTokensOut += res.tokensOut;
    totalThoughtTokens += res.thoughtTokens;
  }

  let violations = validateByPlatform('linkedin', candidate, customBanned, includeCarousel);
  let repairAttempted = false;
  let repairedSuccessfully = false;

  if (violations.length > 0) {
    repairAttempted = true;
    const repairPrompt = buildSelfRepairPrompt({
      platform: 'linkedin',
      previousJson: candidate,
      violations,
      sourceTitle: extracted.title,
      cleanMarkdown: extracted.cleanMarkdown,
      voiceInstructions: options?.voiceContext?.voiceInstructions,
      customBanned,
    });
    try {
      const repaired = await invokeGeminiJson({
        platform: 'linkedin',
        userPrompt: repairPrompt,
        startedAt,
        modelOverride: fast,
        thinkingOverride: ThinkingLevel.LOW,
        timeoutOverrideMs: timeoutMs,
        includeCarousel,
        voiceInstructions: options?.voiceContext?.voiceInstructions,
        customBanned,
      });
      totalTokensIn += repaired.tokensIn;
      totalTokensOut += repaired.tokensOut;
      totalThoughtTokens += repaired.thoughtTokens;
      const repairedViolations = validateByPlatform('linkedin', repaired.data, customBanned, includeCarousel);
      if (repairedViolations.length <= violations.length) {
        candidate = repaired.data;
        violations = repairedViolations;
      }
      repairedSuccessfully = violations.length === 0;
    } catch {
      repairedSuccessfully = false;
    }
  }

  const post = String(candidate.post || '').trim();
  const paragraphs = post
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const hook = paragraphs[0] || '';

  const carouselPack = includeCarousel
    ? normalizeCarouselPack(
        (candidate.carousel_pack || {}) as {
          document_title?: string;
          slides?: Array<{ slide_num?: number; role?: string; title?: string; content?: string }>;
        }
      )
    : undefined;

  const latencyMs = Math.round(performance.now() - startedAt);
  const meta: GenerationMeta = {
    platform: 'linkedin',
    model: usedModel,
    latencyMs,
    repairAttempted,
    repairedSuccessfully,
    degraded: violations.length > 0,
    errorCode: violations.length > 0 ? 'QUALITY_GATE_FAILED' : undefined,
    errorMessage:
      violations.length > 0
        ? `LinkedIn draft still has ${violations.length} quality gate violation(s) after 1 self-repair pass.`
        : undefined,
    violations,
    passedQualityGate: violations.length === 0,
    generatedAtIso: new Date().toISOString(),
    telemetry: buildCycleTelemetry({
      actionType: 'generate_linkedin',
      label: includeCarousel ? 'LinkedIn + Carousel' : 'LinkedIn Post',
      model: usedModel,
      durationMs: latencyMs,
      tokensIn: totalTokensIn,
      tokensOut: totalTokensOut,
      thoughtTokens: totalThoughtTokens,
      groundingQueries: 0,
    }),
  };

  const rawFirstComment = String(candidate.first_comment_link || extracted.canonicalUrl || '').trim();

  return {
    platform: 'linkedin',
    post,
    hook_char_count: hook.length,
    total_char_count: post.length,
    paragraph_count: paragraphs.length,
    first_comment_link: rawFirstComment || null,
    suggested_media_type: carouselPack ? 'pdf_carousel' : 'none',
    ...(carouselPack ? { carousel_pack: carouselPack } : {}),
    meta,
  };
}

export async function generateLinkedInCarouselOnly(
  extracted: ExtractedContent,
  customBanned: string[] = [],
  voiceContext?: VoiceGenerationContext
): Promise<{
  carousel_pack: NonNullable<LinkedInPostPayload['carousel_pack']>;
  meta: GenerationMeta;
}> {
  const startedAt = performance.now();
  const { fast } = getProductionModels();
  const { model, timeoutMs } = getPlatformModelConfig('linkedin');
  let usedModel = model;

  const userPrompt = buildSourceUserPrompt(extracted, voiceContext);
  let candidate: Record<string, unknown>;
  let totalTokensIn = 0;
  let totalTokensOut = 0;
  let totalThoughtTokens = 0;

  try {
    const primaryTimeoutMs =
      fast !== model ? Math.min(Math.max(timeoutMs - 20000, 25000), 38000) : timeoutMs;
    const res = await invokeGeminiJson({
      platform: 'linkedin',
      userPrompt,
      startedAt,
      timeoutOverrideMs: primaryTimeoutMs,
      carouselOnly: true,
      voiceInstructions: voiceContext?.voiceInstructions,
      customBanned,
    });
    candidate = res.data;
    totalTokensIn += res.tokensIn;
    totalTokensOut += res.tokensOut;
    totalThoughtTokens += res.thoughtTokens;
  } catch (primaryErr) {
    const shouldFailoverToFast =
      fast !== model &&
      primaryErr instanceof UpstreamGenerationError &&
      (primaryErr.errorCode === 'UPSTREAM_TIMEOUT' ||
        primaryErr.statusCode === 429 ||
        primaryErr.statusCode >= 500);
    if (!shouldFailoverToFast) {
      throw primaryErr;
    }
    usedModel = fast;
    const res = await invokeGeminiJson({
      platform: 'linkedin',
      userPrompt,
      startedAt,
      modelOverride: fast,
      thinkingOverride: ThinkingLevel.LOW,
      timeoutOverrideMs: timeoutMs,
      carouselOnly: true,
      voiceInstructions: voiceContext?.voiceInstructions,
      customBanned,
    });
    candidate = res.data;
    totalTokensIn += res.tokensIn;
    totalTokensOut += res.tokensOut;
    totalThoughtTokens += res.thoughtTokens;
  }

  let violations = validateCarouselPack(
    candidate.carousel_pack as Partial<LinkedInPostPayload['carousel_pack']>,
    customBanned
  );
  let repairAttempted = false;
  let repairedSuccessfully = false;

  if (violations.length > 0) {
    repairAttempted = true;
    const repairPrompt = buildSelfRepairPrompt({
      platform: 'linkedin',
      previousJson: candidate,
      violations,
      sourceTitle: extracted.title,
      cleanMarkdown: extracted.cleanMarkdown,
      voiceInstructions: voiceContext?.voiceInstructions,
      customBanned,
    });
    try {
      const repaired = await invokeGeminiJson({
        platform: 'linkedin',
        userPrompt: repairPrompt,
        startedAt,
        modelOverride: fast,
        thinkingOverride: ThinkingLevel.LOW,
        timeoutOverrideMs: timeoutMs,
        carouselOnly: true,
        voiceInstructions: voiceContext?.voiceInstructions,
        customBanned,
      });
      totalTokensIn += repaired.tokensIn;
      totalTokensOut += repaired.tokensOut;
      totalThoughtTokens += repaired.thoughtTokens;
      const repairedViolations = validateCarouselPack(
        repaired.data.carousel_pack as Partial<LinkedInPostPayload['carousel_pack']>,
        customBanned
      );
      if (repairedViolations.length <= violations.length) {
        candidate = repaired.data;
        violations = repairedViolations;
      }
      repairedSuccessfully = violations.length === 0;
    } catch {
      repairedSuccessfully = false;
    }
  }

  const carouselPack = normalizeCarouselPack(
    (candidate.carousel_pack || {}) as {
      document_title?: string;
      slides?: Array<{ slide_num?: number; role?: string; title?: string; content?: string }>;
    }
  );

  const latencyMs = Math.round(performance.now() - startedAt);
  return {
    carousel_pack: carouselPack,
    meta: {
      platform: 'linkedin',
      model: usedModel,
      latencyMs,
      repairAttempted,
      repairedSuccessfully,
      degraded: violations.length > 0,
      errorCode: violations.length > 0 ? 'QUALITY_GATE_FAILED' : undefined,
      errorMessage:
        violations.length > 0
          ? `Carousel still has ${violations.length} quality gate violation(s) after self-repair.`
          : undefined,
      violations,
      passedQualityGate: violations.length === 0,
      generatedAtIso: new Date().toISOString(),
      telemetry: buildCycleTelemetry({
        actionType: 'generate_carousel',
        label: '7-Slide PDF Carousel',
        model: usedModel,
        durationMs: latencyMs,
        tokensIn: totalTokensIn,
        tokensOut: totalTokensOut,
        thoughtTokens: totalThoughtTokens,
        groundingQueries: 0,
      }),
    },
  };
}

/**
 * Maps 502/503/504 to HTTP 500 ONLY when behind the AI Studio preview reverse proxy
 * (whose nginx config intercepts 502/503/504 and replaces JSON error payloads with warmup.html).
 * Direct callers, Vercel, and Cloud Run still receive the literal 502/504 status.
 */
export function resolveProxySafeErrorStatus(request: Request, rawStatus: number): number {
  const forwardedHost = (request.headers.get('x-forwarded-host') || '').toLowerCase();
  const isPreviewProxy =
    forwardedHost.startsWith('ais-dev-') ||
    forwardedHost.startsWith('ais-pre-') ||
    forwardedHost.endsWith('.proxy.googlers.com');

  if (isPreviewProxy && (rawStatus === 502 || rawStatus === 503 || rawStatus === 504)) {
    return 500;
  }
  return rawStatus;
}

export function buildDegradedErrorResponse(platform: PlatformId, err: unknown, request?: Request) {
  if (err instanceof UpstreamGenerationError) {
    const status = request
      ? resolveProxySafeErrorStatus(request, err.statusCode)
      : err.statusCode;
    return {
      status,
      body: {
        platform,
        degraded: true,
        upstreamStatus: err.statusCode,
        error: err.message,
        meta: {
          platform,
          model: err.model,
          latencyMs: err.latencyMs,
          repairAttempted: false,
          repairedSuccessfully: false,
          degraded: true,
          errorCode: err.errorCode,
          errorMessage: err.message,
          violations: [
            {
              code: 'UPSTREAM_ERROR',
              platform,
              message: err.message,
            },
          ],
          passedQualityGate: false,
          generatedAtIso: new Date().toISOString(),
        } satisfies GenerationMeta,
      },
    };
  }

  const message = err instanceof Error ? err.message : 'Unexpected generation failure.';
  const status = request ? resolveProxySafeErrorStatus(request, 502) : 502;
  return {
    status,
    body: {
      platform,
      degraded: true,
      upstreamStatus: 502,
      error: message,
      meta: {
        platform,
        model: 'unconfigured',
        latencyMs: 0,
        repairAttempted: false,
        repairedSuccessfully: false,
        degraded: true,
        errorCode: 'UPSTREAM_ERROR',
        errorMessage: message,
        violations: [
          {
            code: 'UPSTREAM_ERROR',
            platform,
            message,
          },
        ],
        passedQualityGate: false,
        generatedAtIso: new Date().toISOString(),
      } satisfies GenerationMeta,
    },
  };
}
