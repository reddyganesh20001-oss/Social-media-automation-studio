import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type GenerateContentParameters,
  type GenerateContentResponse,
  type Schema,
} from '@google/genai';
import type {
  PreviewPlatformId,
  SoloBreakdown,
  SoloEditorAnswers,
  VoiceChatTurn,
  VoiceDimensionKey,
  VoiceDimensions,
  VoiceProfileRecord,
  VoiceSliders,
  VoiceStarterAnswers,
} from '@/shared/contracts';
import {
  formatPlatformTargetGuide,
  synthesizeVoiceInstructions,
  VOICE_CONFIDENCE_THRESHOLD,
  VOICE_MAX_CHAT_TURNS,
} from './voiceDefaults';

import { validateConfiguredModel } from '@/server/generation/modelConfig';

export function getSoloModelName(): string {
  return validateConfiguredModel(
    process.env.GEMINI_SOLO_MODEL || 'gemini-3.1-flash-lite',
    'GEMINI_SOLO_MODEL'
  );
}

export function getSoloFallbackModelName(primaryModel = getSoloModelName()): string {
  return primaryModel === 'gemini-3.1-flash-lite'
    ? 'gemini-3.5-flash-lite'
    : 'gemini-3.1-flash-lite';
}

let soloAiSingleton: GoogleGenAI | null = null;

export function getSoloGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment secrets.');
  }
  if (!soloAiSingleton) {
    soloAiSingleton = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return soloAiSingleton;
}

export class SoloAiError extends Error {
  public readonly statusCode: number;
  public readonly isRateLimit: boolean;
  public readonly isTransient: boolean;
  public readonly model: string;
  public readonly retryDelaySec?: number;

  constructor(params: {
    message: string;
    statusCode: number;
    isRateLimit: boolean;
    isTransient: boolean;
    model: string;
    retryDelaySec?: number;
  }) {
    super(params.message);
    this.name = 'SoloAiError';
    this.statusCode = params.statusCode;
    this.isRateLimit = params.isRateLimit;
    this.isTransient = params.isTransient;
    this.model = params.model;
    this.retryDelaySec = params.retryDelaySec;
  }
}

export function summarizeGeminiError(
  err: unknown,
  model?: string
): {
  message: string;
  statusCode: number;
  isRateLimit: boolean;
  isTransient: boolean;
  retryDelaySec?: number;
} {
  if (err instanceof SoloAiError) {
    return {
      message: err.message,
      statusCode: err.statusCode,
      isRateLimit: err.isRateLimit,
      isTransient: err.isTransient,
      retryDelaySec: err.retryDelaySec,
    };
  }

  const raw = err instanceof Error ? err.message : String(err || 'Upstream Gemini call failed.');
  let parsedMessage = raw;
  let parsedCode: number | undefined;
  let parsedStatus = '';
  let retryDelaySec: number | undefined;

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
        if (typeof parsed.error.code === 'number') parsedCode = parsed.error.code;
        if (typeof parsed.error.status === 'string') parsedStatus = parsed.error.status;
        if (typeof parsed.error.message === 'string' && parsed.error.message.trim()) {
          parsedMessage = parsed.error.message.split('\n')[0].trim();
        }
        const retryDetail = parsed.error.details?.find((d) => typeof d.retryDelay === 'string');
        if (retryDetail?.retryDelay) {
          const secMatch = retryDetail.retryDelay.match(/(\d+(?:\.\d+)?)/);
          if (secMatch) retryDelaySec = Math.max(1, Math.ceil(Number(secMatch[1])));
        }
      }
    }
  } catch {
    // Keep sanitized text fallback if payload isn't valid JSON
  }

  const isContextLimit =
    /exceeds the maximum number of tokens|token limit|token window|context length|1,?048,?576|1M token|video.*too long|multi-hour|duration.*exceed/i.test(
      raw
    );
  const isTimeout = /timed out|ETIMEDOUT|AbortError|DEADLINE_EXCEEDED/i.test(raw);
  const isRateLimit =
    parsedCode === 429 ||
    parsedStatus === 'RESOURCE_EXHAUSTED' ||
    /"code"\s*:\s*429|RESOURCE_EXHAUSTED|rate limit|quota/i.test(raw);
  const isOverloaded =
    parsedCode === 503 ||
    parsedStatus === 'UNAVAILABLE' ||
    /"code"\s*:\s*503|UNAVAILABLE|high demand|overloaded/i.test(raw);
  const isNetworkTransient = /ECONNRESET|ENOTFOUND|EAI_AGAIN|fetch failed|500|INTERNAL/i.test(raw);
  const isTransient = isTimeout || isOverloaded || isNetworkTransient;
  const modelLabel = model ? ` on ${model}` : '';

  if (isContextLimit) {
    return {
      message: `Video exceeds the 1M token window${modelLabel}. Paste the transcript or key notes to continue.`,
      statusCode: 400,
      isRateLimit: false,
      isTransient: false,
      retryDelaySec,
    };
  }

  if (isRateLimit) {
    const waitHint = retryDelaySec ? ` Wait ~${retryDelaySec}s before retrying.` : ' Wait a moment and retry.';
    return {
      message: `Gemini rate limit or quota reached${modelLabel}.${waitHint}`,
      statusCode: 429,
      isRateLimit: true,
      isTransient: true,
      retryDelaySec,
    };
  }

  if (isOverloaded) {
    return {
      message: `Gemini is experiencing temporary high demand (503 UNAVAILABLE)${modelLabel}. Please retry in a moment.`,
      statusCode: 503,
      isRateLimit: false,
      isTransient: true,
      retryDelaySec,
    };
  }

  if (isTimeout) {
    return {
      message: `Gemini request timed out${modelLabel}. For long or multi-hour videos, paste the transcript or key notes, or retry in a moment.`,
      statusCode: 504,
      isRateLimit: false,
      isTransient: true,
      retryDelaySec,
    };
  }

  const compact = parsedMessage.replace(/\s+/g, ' ').trim();
  return {
    message: compact.length > 220 ? `${compact.slice(0, 217)}...` : compact,
    statusCode: parsedCode && parsedCode >= 400 ? parsedCode : 502,
    isRateLimit: false,
    isTransient: isNetworkTransient,
    retryDelaySec,
  };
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

async function invokeSoloGenerateContent(params: {
  primaryModel?: string;
  fallbackModel?: string;
  label: string;
  timeoutMs?: number;
  buildRequest: (model: string) => GenerateContentParameters;
}): Promise<{ response: GenerateContentResponse; usedModel: string; durationMs: number }> {
  const ai = getSoloGeminiClient();
  const primaryModel = params.primaryModel || getSoloModelName();
  const fallbackModel = params.fallbackModel ?? getSoloFallbackModelName(primaryModel);
  const timeoutMs = params.timeoutMs ?? 28000;
  const startedAt = performance.now();

  const modelsToTry =
    fallbackModel && fallbackModel !== primaryModel ? [primaryModel, fallbackModel] : [primaryModel];

  let lastError: unknown;
  let lastModel = primaryModel;

  for (let mIdx = 0; mIdx < modelsToTry.length; mIdx += 1) {
    const model = modelsToTry[mIdx];
    const maxAttempts = mIdx === 0 ? 2 : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const elapsedMs = performance.now() - startedAt;
      const remainingBudget = Math.max(timeoutMs - elapsedMs, 6000);
      lastModel = model;

      try {
        const response = await withTimeout(
          ai.models.generateContent(params.buildRequest(model)),
          remainingBudget,
          `${params.label} (${model})`
        );
        return {
          response,
          usedModel: model,
          durationMs: Math.round(performance.now() - startedAt),
        };
      } catch (err) {
        lastError = err;
        const info = summarizeGeminiError(err, model);
        const retryable = info.isRateLimit || info.isTransient;
        if (!retryable) {
          throw new SoloAiError({ ...info, model });
        }

        const hasMoreOnSameModel = attempt + 1 < maxAttempts;
        const hasFallbackModel = mIdx + 1 < modelsToTry.length;
        if ((hasMoreOnSameModel || hasFallbackModel) && performance.now() - startedAt < timeoutMs - 2500) {
          const baseDelay = hasMoreOnSameModel ? 900 * (attempt + 1) : 600;
          const delayMs = info.retryDelaySec
            ? Math.min(Math.max(baseDelay, 600), info.retryDelaySec * 1000, 2500)
            : baseDelay;
          await new Promise((r) => setTimeout(r, delayMs));
        }
      }
    }
  }

  const finalInfo = summarizeGeminiError(lastError, lastModel);
  throw new SoloAiError({ ...finalInfo, model: lastModel });
}

export interface UsageTokens {
  model: string;
  tokensIn: number;
  tokensOut: number;
  thoughtTokens?: number;
  groundingQueries?: number;
  durationMs?: number;
}

const CALIBRATION_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    profileName: { type: Type.STRING },
    sliders: {
      type: Type.OBJECT,
      properties: {
        directness: { type: Type.INTEGER },
        technicalDepth: { type: Type.INTEGER },
        warmth: { type: Type.INTEGER },
        punchiness: { type: Type.INTEGER },
      },
      required: ['directness', 'technicalDepth', 'warmth', 'punchiness'],
    },
    keepLines: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    suggestedBannedTerms: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: ['profileName', 'sliders', 'keepLines', 'suggestedBannedTerms'],
};

const BRIEF_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    takeaway: { type: Type.STRING },
    angle: { type: Type.STRING },
  },
  required: ['takeaway', 'angle'],
};

const BREAKDOWN_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    overview: { type: Type.STRING },
    takeaways: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    drawbacks: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    suggestedAngles: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: ['overview', 'takeaways', 'drawbacks', 'suggestedAngles'],
};

const DRAFT_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    body: { type: Type.STRING },
  },
  required: ['body'],
};

function clampSlider(val: unknown, fallback: number): number {
  const num = typeof val === 'number' && Number.isFinite(val) ? val : fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

export async function calibrateVoiceFromSamples(
  samplesText: string,
  currentProfile: VoiceProfileRecord
): Promise<{
  profileName: string;
  sliders: VoiceSliders;
  keepLines: string[];
  suggestedBannedTerms: string[];
  usage: UsageTokens;
}> {
  const prompt = [
    'Analyze the following real sample posts or notes written by this creator.',
    'Infer numeric tone sliders (0-100) for directness, technicalDepth, warmth, and punchiness.',
    'Extract 2 to 4 short high-signal verbatim phrases or sentence patterns worth keeping (keepLines), plus a short label for the voice profile.',
    'Keep "suggestedBannedTerms" as an empty array [] unless the creator explicitly asked to ban specific words.',
    '',
    'SAMPLE POSTS:',
    samplesText.slice(0, 8000),
  ].join('\n');

  const { response, usedModel, durationMs } = await invokeSoloGenerateContent({
    label: 'Voice calibration',
    buildRequest: (model) => ({
      model,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: CALIBRATION_SCHEMA,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        maxOutputTokens: 2048,
      },
    }),
  });

  const text = response.text?.trim();
  if (!text) {
    throw new Error('Gemini returned an empty voice calibration response.');
  }

  const model = usedModel;

  const parsed = JSON.parse(text) as {
    profileName?: string;
    sliders?: Partial<VoiceSliders>;
    keepLines?: string[];
    suggestedBannedTerms?: string[];
  };

  const tokensIn = response.usageMetadata?.promptTokenCount ?? 0;
  const tokensOut = response.usageMetadata?.candidatesTokenCount ?? 0;
  const thoughtTokens = response.usageMetadata?.thoughtsTokenCount ?? 0;

  return {
    profileName: (parsed.profileName || currentProfile.name).slice(0, 60),
    sliders: {
      directness: clampSlider(parsed.sliders?.directness, currentProfile.sliders.directness),
      technicalDepth: clampSlider(
        parsed.sliders?.technicalDepth,
        currentProfile.sliders.technicalDepth
      ),
      warmth: clampSlider(parsed.sliders?.warmth, currentProfile.sliders.warmth),
      punchiness: clampSlider(parsed.sliders?.punchiness, currentProfile.sliders.punchiness),
    },
    keepLines: Array.isArray(parsed.keepLines)
      ? parsed.keepLines
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 8)
          .slice(0, 4)
      : [],
    suggestedBannedTerms: Array.isArray(parsed.suggestedBannedTerms)
      ? parsed.suggestedBannedTerms
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 1)
          .slice(0, 8)
      : [],
    usage: { model, tokensIn, tokensOut, thoughtTokens, durationMs },
  };
}

const VALID_DIMENSION_KEYS: VoiceDimensionKey[] = [
  'hook_style',
  'stance_skepticism',
  'structure_cadence',
  'taboo_boundaries',
];

function sanitizeResolvedDimensions(raw: unknown): VoiceDimensionKey[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw.filter((item): item is VoiceDimensionKey =>
        VALID_DIMENSION_KEYS.includes(item as VoiceDimensionKey)
      )
    )
  );
}

const INGEST_VOICE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    profileName: { type: Type.STRING },
    dimensions: {
      type: Type.OBJECT,
      properties: {
        hookStyle: { type: Type.STRING },
        stanceSkepticism: { type: Type.STRING },
        structureCadence: { type: Type.STRING },
        tabooBoundaries: { type: Type.STRING },
      },
      required: ['hookStyle', 'stanceSkepticism', 'structureCadence', 'tabooBoundaries'],
    },
    resolvedDimensions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    voiceConfidence: { type: Type.INTEGER },
    styleSummary: { type: Type.STRING },
    sliders: {
      type: Type.OBJECT,
      properties: {
        directness: { type: Type.INTEGER },
        technicalDepth: { type: Type.INTEGER },
        warmth: { type: Type.INTEGER },
        punchiness: { type: Type.INTEGER },
      },
      required: ['directness', 'technicalDepth', 'warmth', 'punchiness'],
    },
    keepLines: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    suggestedBannedTerms: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: [
    'profileName',
    'dimensions',
    'resolvedDimensions',
    'voiceConfidence',
    'styleSummary',
    'sliders',
    'keepLines',
    'suggestedBannedTerms',
  ],
};

const ADAPTIVE_CHAT_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    assistantMessage: { type: Type.STRING },
    extractedNiche: { type: Type.STRING },
    extractedTargetReader: { type: Type.STRING },
    extractedPetPeeves: { type: Type.STRING },
    suggestedBannedTerms: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    targetDimensions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    dimensions: {
      type: Type.OBJECT,
      properties: {
        hookStyle: { type: Type.STRING },
        stanceSkepticism: { type: Type.STRING },
        structureCadence: { type: Type.STRING },
        tabooBoundaries: { type: Type.STRING },
      },
      required: ['hookStyle', 'stanceSkepticism', 'structureCadence', 'tabooBoundaries'],
    },
    resolvedDimensions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    voiceConfidence: { type: Type.INTEGER },
    styleSummary: { type: Type.STRING },
    readyForSample: { type: Type.BOOLEAN },
  },
  required: [
    'assistantMessage',
    'extractedNiche',
    'extractedTargetReader',
    'extractedPetPeeves',
    'suggestedBannedTerms',
    'targetDimensions',
    'dimensions',
    'resolvedDimensions',
    'voiceConfidence',
    'styleSummary',
    'readyForSample',
  ],
};

const VOICE_SAMPLE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    samplePost: { type: Type.STRING },
    styleSummary: { type: Type.STRING },
    dimensions: {
      type: Type.OBJECT,
      properties: {
        hookStyle: { type: Type.STRING },
        stanceSkepticism: { type: Type.STRING },
        structureCadence: { type: Type.STRING },
        tabooBoundaries: { type: Type.STRING },
      },
      required: ['hookStyle', 'stanceSkepticism', 'structureCadence', 'tabooBoundaries'],
    },
  },
  required: ['samplePost', 'styleSummary', 'dimensions'],
};

export async function ingestPastPostsForVoice(input: {
  posts: string[];
  starterAnswers: VoiceStarterAnswers;
  currentProfile: VoiceProfileRecord;
}): Promise<{
  profileName: string;
  dimensions: VoiceDimensions;
  resolvedDimensions: VoiceDimensionKey[];
  voiceConfidence: number;
  styleSummary: string;
  sliders: VoiceSliders;
  keepLines: string[];
  suggestedBannedTerms: string[];
  usage: UsageTokens;
}> {

  const numberedPosts = input.posts
    .slice(0, 12)
    .map((p, idx) => `[POST ${idx + 1}]\n${p.slice(0, 1600)}`)
    .join('\n\n');

  const prompt = [
    'You are calibrating a workspace writing voice strictly from the creator’s OWN past social posts and starter preferences.',
    'Do NOT invent facts. Only infer style patterns supported by the creator-supplied posts.',
    'Evaluate the 4 voice dimensions:',
    '  1. "hook_style" -> dimensions.hookStyle (how they open: metric, contrarian claim, story, concrete observation)',
    '  2. "stance_skepticism" -> dimensions.stanceSkepticism (candid critique vs optimistic, practitioner vs strategist)',
    '  3. "structure_cadence" -> dimensions.structureCadence (sentence length, paragraph spacing, lists vs prose)',
    '  4. "taboo_boundaries" -> dimensions.tabooBoundaries (phrases, tone clichés, emoji/hashtag rules to avoid)',
    'For "resolvedDimensions", include ONLY keys among ["hook_style", "stance_skepticism", "structure_cadence", "taboo_boundaries"] where the posts show strong, consistent evidence.',
    'Set "voiceConfidence" (0-100): >= 75 ONLY if >= 5 consistent posts clearly resolve all 4 dimensions without contradiction; otherwise < 75 so targeted follow-up questions can resolve gaps.',
    'Write "styleSummary" as 2-3 clear plain-English sentences summarizing how the studio will write for this creator.',
    'Extract 2-4 crisp verbatim phrases in "keepLines". Only include "suggestedBannedTerms" if EXPLICIT PET PEEVES specifies words to avoid; otherwise return an empty array []. NEVER invent generic cliches.',
    '',
    `PRIMARY NICHE: ${input.starterAnswers.primaryNiche || 'Unspecified'}`,
    `TARGET READER: ${input.starterAnswers.targetReader || 'Unspecified'}`,
    `EXPLICIT PET PEEVES: ${input.starterAnswers.petPeeves || 'None specified'}`,
    '',
    `CREATOR_OWN_POSTS (${input.posts.length} provided):`,
    numberedPosts,
  ].join('\n');

  const { response, usedModel: model, durationMs } = await invokeSoloGenerateContent({
    label: 'Voice post ingestion',
    buildRequest: (modelName) => ({
      model: modelName,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: INGEST_VOICE_SCHEMA,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        maxOutputTokens: 2560,
      },
    }),
  });

  const text = response.text?.trim();
  if (!text) {
    throw new Error('Gemini returned an empty response while analyzing past posts.');
  }

  const parsed = JSON.parse(text) as {
    profileName?: string;
    dimensions?: Partial<VoiceDimensions>;
    resolvedDimensions?: unknown;
    voiceConfidence?: unknown;
    styleSummary?: string;
    sliders?: Partial<VoiceSliders>;
    keepLines?: string[];
    suggestedBannedTerms?: string[];
  };

  let resolvedDimensions = sanitizeResolvedDimensions(parsed.resolvedDimensions);
  let confidence = clampSlider(parsed.voiceConfidence, 45);
  // Enforce calibration discipline: < 3 posts cannot auto-skip adaptive chat
  if (input.posts.length < 3) {
    confidence = Math.min(confidence, 64);
  }
  if (confidence >= VOICE_CONFIDENCE_THRESHOLD && resolvedDimensions.length < 4) {
    confidence = 70;
  }

  return {
    profileName: (parsed.profileName || currentProfileNameFallback(input)).slice(0, 60),
    dimensions: {
      hookStyle: (parsed.dimensions?.hookStyle || '').trim(),
      stanceSkepticism: (parsed.dimensions?.stanceSkepticism || '').trim(),
      structureCadence: (parsed.dimensions?.structureCadence || '').trim(),
      tabooBoundaries: (parsed.dimensions?.tabooBoundaries || '').trim(),
    },
    resolvedDimensions,
    voiceConfidence: confidence,
    styleSummary: (parsed.styleSummary || '').trim(),
    sliders: {
      directness: clampSlider(parsed.sliders?.directness, input.currentProfile.sliders.directness),
      technicalDepth: clampSlider(
        parsed.sliders?.technicalDepth,
        input.currentProfile.sliders.technicalDepth
      ),
      warmth: clampSlider(parsed.sliders?.warmth, input.currentProfile.sliders.warmth),
      punchiness: clampSlider(parsed.sliders?.punchiness, input.currentProfile.sliders.punchiness),
    },
    keepLines: Array.isArray(parsed.keepLines)
      ? parsed.keepLines.filter((x): x is string => typeof x === 'string' && x.trim().length > 8).slice(0, 4)
      : [],
    suggestedBannedTerms: Array.isArray(parsed.suggestedBannedTerms)
      ? parsed.suggestedBannedTerms
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 1)
          .slice(0, 8)
      : [],
    usage: {
      model,
      tokensIn: response.usageMetadata?.promptTokenCount ?? 0,
      tokensOut: response.usageMetadata?.candidatesTokenCount ?? 0,
      thoughtTokens: response.usageMetadata?.thoughtsTokenCount ?? 0,
      durationMs,
    },
  };
}

function currentProfileNameFallback(input: {
  starterAnswers: VoiceStarterAnswers;
  currentProfile: VoiceProfileRecord;
}): string {
  const niche = input.starterAnswers.primaryNiche.trim();
  if (niche) {
    return `${niche.split(/[,/]/)[0].trim().slice(0, 36)} Studio Voice`;
  }
  return input.currentProfile.name;
}

export async function runAdaptiveVoiceChatTurn(input: {
  starterAnswers: VoiceStarterAnswers;
  chatTurns: VoiceChatTurn[];
  userReply?: string;
  currentProfile: VoiceProfileRecord;
  turnCount: number;
}): Promise<{
  assistantMessage: string;
  extractedNiche: string;
  extractedTargetReader: string;
  extractedPetPeeves: string;
  suggestedBannedTerms: string[];
  targetDimensions: VoiceDimensionKey[];
  dimensions: VoiceDimensions;
  resolvedDimensions: VoiceDimensionKey[];
  voiceConfidence: number;
  styleSummary: string;
  completed: boolean;
  readyForSample: boolean;
  usage: UsageTokens;
}> {
  const currentAdaptive = input.currentProfile.voiceProfileJson;

  const transcript = [
    ...input.chatTurns.map((t) => `${t.role === 'assistant' ? 'INTERVIEWER' : 'CREATOR'}: ${t.content}`),
    ...(input.userReply?.trim() ? [`CREATOR: ${input.userReply.trim()}`] : []),
  ].join('\n');

  const prompt = [
    'You are running a natural, zero-fluff voice calibration conversation in a split-pane studio.',
    'On the right pane, the creator sees a live sample post and plain-English style summary update as soon as you know enough.',
    'Your goals:',
    '1. Extract "extractedNiche" (what they write about) and "extractedTargetReader" (who reads it) directly from the creator’s message if not already known. Also extract "extractedPetPeeves" and any exact banned phrases into "suggestedBannedTerms" ONLY when the creator explicitly mentions words or styles they hate (never invent banned clichés!).',
    '2. Track the 4 tone dimensions: "hook_style" (dimensions.hookStyle), "stance_skepticism" (dimensions.stanceSkepticism), "structure_cadence" (dimensions.structureCadence), and "taboo_boundaries" (dimensions.tabooBoundaries).',
    '3. Keep questions short and natural—ask 1 focused question at a time targeting only what is missing (niche/reader if still unknown, or hook/tone/boundaries).',
    `4. This is turn ${input.turnCount + 1} of maximum ${VOICE_MAX_CHAT_TURNS}.`,
    '5. Set "readyForSample": true as soon as you have a clear niche AND enough tone/reader signal to draft a realistic sample post on the right pane (or if turn >= 2). When ready, write "styleSummary" as 3 crisp plain-English sentences (hook, cadence/stance, boundaries) and tell the creator in "assistantMessage" to review the live sample on the right and request any tweaks or approve.',
    '',
    `CURRENT PRIMARY NICHE: ${input.starterAnswers.primaryNiche || 'Unknown yet'}`,
    `CURRENT TARGET READER: ${input.starterAnswers.targetReader || 'Unknown yet'}`,
    `CURRENT PET PEEVES: ${input.starterAnswers.petPeeves || 'None mentioned'}`,
    `CURRENT RESOLVED DIMENSIONS: ${currentAdaptive.resolvedDimensions.join(', ') || 'None yet'}`,
    `KNOWN HOOK STYLE: ${currentAdaptive.dimensions.hookStyle || 'Unknown'}`,
    `KNOWN STANCE & SKEPTICISM: ${currentAdaptive.dimensions.stanceSkepticism || 'Unknown'}`,
    `KNOWN STRUCTURE & CADENCE: ${currentAdaptive.dimensions.structureCadence || 'Unknown'}`,
    `KNOWN TABOO BOUNDARIES: ${currentAdaptive.dimensions.tabooBoundaries || 'Unknown'}`,
    '',
    transcript ? `CONVERSATION SO FAR:\n${transcript}` : 'No messages yet — ask about their niche, reader, and writing preferences.',
  ].join('\n');

  const { response, usedModel: model, durationMs } = await invokeSoloGenerateContent({
    label: 'Adaptive voice chat',
    buildRequest: (modelName) => ({
      model: modelName,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: ADAPTIVE_CHAT_SCHEMA,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        maxOutputTokens: 2048,
      },
    }),
  });

  const text = response.text?.trim();
  if (!text) {
    throw new Error('Gemini returned an empty calibration chat turn.');
  }

  const parsed = JSON.parse(text) as {
    assistantMessage?: string;
    extractedNiche?: string;
    extractedTargetReader?: string;
    extractedPetPeeves?: string;
    suggestedBannedTerms?: unknown;
    targetDimensions?: unknown;
    dimensions?: Partial<VoiceDimensions>;
    resolvedDimensions?: unknown;
    voiceConfidence?: unknown;
    styleSummary?: string;
    readyForSample?: unknown;
  };

  const resolvedDimensions = sanitizeResolvedDimensions(parsed.resolvedDimensions);
  const nextTurnCount = input.turnCount + 1;
  const reachedCap = nextTurnCount >= VOICE_MAX_CHAT_TURNS;
  let confidence = clampSlider(parsed.voiceConfidence, 55);
  if (reachedCap) {
    confidence = Math.max(confidence, VOICE_CONFIDENCE_THRESHOLD);
  }
  const completed =
    reachedCap || (confidence >= VOICE_CONFIDENCE_THRESHOLD && resolvedDimensions.length >= 4);
  const extractedNiche = (parsed.extractedNiche || input.starterAnswers.primaryNiche || '').trim();
  const extractedTargetReader = (
    parsed.extractedTargetReader ||
    input.starterAnswers.targetReader ||
    ''
  ).trim();
  const extractedPetPeeves = (
    parsed.extractedPetPeeves ||
    input.starterAnswers.petPeeves ||
    ''
  ).trim();
  const readyForSample =
    Boolean(parsed.readyForSample) || completed || (Boolean(extractedNiche) && nextTurnCount >= 2);

  return {
    assistantMessage:
      (parsed.assistantMessage || '').trim() ||
      (readyForSample
        ? 'I generated a sample post on the right based on your tone. Tell me what to adjust, or approve to lock your voice.'
        : 'Got it. How do you usually open your best posts, and what phrases or tone habits do you never want in your drafts?'),
    extractedNiche,
    extractedTargetReader,
    extractedPetPeeves,
    suggestedBannedTerms: Array.isArray(parsed.suggestedBannedTerms)
      ? parsed.suggestedBannedTerms
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 1)
          .map((x) => x.trim().slice(0, 60))
          .slice(0, 8)
      : [],
    targetDimensions: sanitizeResolvedDimensions(parsed.targetDimensions),
    dimensions: {
      hookStyle: (parsed.dimensions?.hookStyle || currentAdaptive.dimensions.hookStyle || '').trim(),
      stanceSkepticism: (
        parsed.dimensions?.stanceSkepticism ||
        currentAdaptive.dimensions.stanceSkepticism ||
        ''
      ).trim(),
      structureCadence: (
        parsed.dimensions?.structureCadence ||
        currentAdaptive.dimensions.structureCadence ||
        ''
      ).trim(),
      tabooBoundaries: (
        parsed.dimensions?.tabooBoundaries ||
        currentAdaptive.dimensions.tabooBoundaries ||
        ''
      ).trim(),
    },
    resolvedDimensions:
      completed && resolvedDimensions.length < 4 ? [...VALID_DIMENSION_KEYS] : resolvedDimensions,
    voiceConfidence: confidence,
    styleSummary: (parsed.styleSummary || currentAdaptive.styleSummary || '').trim(),
    completed,
    readyForSample,
    usage: {
      model,
      tokensIn: response.usageMetadata?.promptTokenCount ?? 0,
      tokensOut: response.usageMetadata?.candidatesTokenCount ?? 0,
      thoughtTokens: response.usageMetadata?.thoughtsTokenCount ?? 0,
      durationMs,
    },
  };
}

export async function generateVoiceLockSample(input: {
  topic: string;
  revisionNote?: string;
  currentProfile: VoiceProfileRecord;
}): Promise<{
  samplePost: string;
  styleSummary: string;
  dimensions: VoiceDimensions;
  usage: UsageTokens;
}> {
  const v = input.currentProfile.voiceProfileJson;

  const prompt = [
    'Generate ONE realistic, ready-to-publish sample social post on the creator’s niche topic to verify voice calibration before locking.',
    'Strictly apply the calibrated voice instructions, niche focus, target reader, and only any user-specified banned phrases.',
    'Do NOT invent fake proprietary metrics or use hashtags, emojis, Markdown headers, or generic filler.',
    'Also produce an updated plain-English "styleSummary" with 3 concise sentences covering hook, cadence/stance, and boundaries so the user can inspect how the studio writes for them.',
    input.revisionNote?.trim()
      ? `USER REVISION REQUEST FOR THIS SAMPLE & VOICE: ${input.revisionNote.trim()}`
      : '',
    '',
    synthesizeVoiceInstructions(input.currentProfile),
    '',
    `SAMPLE TOPIC IN USER NICHE: ${input.topic.trim()}`,
    `CURRENT STYLE SUMMARY: ${v.styleSummary || 'Not yet summarized.'}`,
  ]
    .filter(Boolean)
    .join('\n');

  const { response, usedModel: model, durationMs } = await invokeSoloGenerateContent({
    label: 'Voice lock sample',
    buildRequest: (modelName) => ({
      model: modelName,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: VOICE_SAMPLE_SCHEMA,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        maxOutputTokens: 2048,
      },
    }),
  });

  const text = response.text?.trim();
  if (!text) {
    throw new Error('Gemini returned an empty calibration sample.');
  }

  const parsed = JSON.parse(text) as {
    samplePost?: string;
    styleSummary?: string;
    dimensions?: Partial<VoiceDimensions>;
  };

  const samplePost = (parsed.samplePost || '').trim();
  if (!samplePost) {
    throw new Error('Calibration sample generation failed to return post text.');
  }

  return {
    samplePost,
    styleSummary: (parsed.styleSummary || v.styleSummary || '').trim(),
    dimensions: {
      hookStyle: (parsed.dimensions?.hookStyle || v.dimensions.hookStyle || '').trim(),
      stanceSkepticism: (
        parsed.dimensions?.stanceSkepticism ||
        v.dimensions.stanceSkepticism ||
        ''
      ).trim(),
      structureCadence: (
        parsed.dimensions?.structureCadence ||
        v.dimensions.structureCadence ||
        ''
      ).trim(),
      tabooBoundaries: (
        parsed.dimensions?.tabooBoundaries ||
        v.dimensions.tabooBoundaries ||
        ''
      ).trim(),
    },
    usage: {
      model,
      tokensIn: response.usageMetadata?.promptTokenCount ?? 0,
      tokensOut: response.usageMetadata?.candidatesTokenCount ?? 0,
      thoughtTokens: response.usageMetadata?.thoughtsTokenCount ?? 0,
      durationMs,
    },
  };
}

export async function generateSoloBreakdown(input: {
  sourceTitle: string;
  sourceText: string;
  voiceProfile: VoiceProfileRecord;
  directionHint?: string;
}): Promise<{
  breakdown: SoloBreakdown;
  usage: UsageTokens;
}> {
  const fnStartedAt = performance.now();
  const primaryModel = getSoloModelName();
  const fallbackModel = getSoloFallbackModelName(primaryModel);

  const prompt = [
    'Analyze this source for a solo creator/builder before drafting.',
    'Produce FOUR concise, strictly source-grounded sections:',
    '1. "overview": 2 tight factual sentences explaining what the source builds, proves, or claims.',
    '2. "takeaways": 3 to 5 crisp standalone insights or verified numbers from the source (1 concise sentence each).',
    '3. "drawbacks": 2 to 4 candid caveats, trade-offs, operational limits, missing benchmarks, or blind spots in the source.',
    '4. "suggestedAngles": 3 distinct post hook/angle directions tailored to this creator voice.',
    'Zero marketing hype, zero banned cliches, zero fabricated claims.',
    '',
    synthesizeVoiceInstructions(input.voiceProfile),
    input.directionHint?.trim() ? `USER FOCUS NOTE: ${input.directionHint.trim()}` : '',
    '',
    `SOURCE TITLE: ${input.sourceTitle}`,
    'SOURCE TEXT:',
    input.sourceText.slice(0, 9500),
  ]
    .filter(Boolean)
    .join('\n');

  const runAttempt = async (modelToUse: string) => {
    const { response, usedModel } = await invokeSoloGenerateContent({
      primaryModel: modelToUse,
      fallbackModel: modelToUse === primaryModel ? fallbackModel : undefined,
      label: 'Source breakdown generation',
      timeoutMs: 32000,
      buildRequest: (m) => ({
        model: m,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: BREAKDOWN_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          maxOutputTokens: 3072,
        },
      }),
    });

    const text = response.text?.trim();
    if (!text) {
      throw new SoloAiError({
        message: 'Gemini returned an empty source breakdown response.',
        statusCode: 502,
        isRateLimit: false,
        isTransient: true,
        model: usedModel,
      });
    }

    let parsed: {
      overview?: string;
      takeaways?: string[];
      drawbacks?: string[];
      suggestedAngles?: string[];
    };
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new SoloAiError({
        message: 'Source breakdown JSON was truncated or malformed.',
        statusCode: 502,
        isRateLimit: false,
        isTransient: true,
        model: usedModel,
      });
    }

    return { response, usedModel, parsed };
  };

  let attemptResult;
  try {
    attemptResult = await runAttempt(primaryModel);
  } catch (err) {
    if (
      err instanceof SoloAiError &&
      err.isTransient &&
      fallbackModel &&
      fallbackModel !== err.model
    ) {
      attemptResult = await runAttempt(fallbackModel);
    } else {
      throw err;
    }
  }

  const { response, usedModel, parsed } = attemptResult;

  const overview = (parsed.overview || '').trim();
  const rawTakeaways = Array.isArray(parsed.takeaways)
    ? parsed.takeaways.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 5)
    : [];
  const rawDrawbacks = Array.isArray(parsed.drawbacks)
    ? parsed.drawbacks.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 4)
    : [];
  const rawAngles = Array.isArray(parsed.suggestedAngles)
    ? parsed.suggestedAngles.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 4)
    : [];

  if (!overview || rawTakeaways.length === 0) {
    throw new SoloAiError({
      message: 'Source breakdown failed to extract an overview and key takeaways.',
      statusCode: 502,
      isRateLimit: false,
      isTransient: false,
      model: usedModel,
    });
  }

  return {
    breakdown: {
      overview,
      takeaways: rawTakeaways.map((t, idx) => ({
        id: `tk_${idx + 1}`,
        text: t,
        selected: idx < 2,
      })),
      drawbacks: rawDrawbacks.map((d, idx) => ({
        id: `db_${idx + 1}`,
        text: d,
        selected: idx === 0,
      })),
      suggestedAngles: rawAngles,
    },
    usage: {
      model: usedModel,
      tokensIn: response.usageMetadata?.promptTokenCount ?? 0,
      tokensOut: response.usageMetadata?.candidatesTokenCount ?? 0,
      thoughtTokens: response.usageMetadata?.thoughtsTokenCount ?? 0,
      durationMs: Math.round(performance.now() - fnStartedAt),
    },
  };
}

export async function generateSoloBrief(input: {
  sourceTitle: string;
  sourceText: string;
  voiceProfile: VoiceProfileRecord;
  directionHint?: string;
}): Promise<{
  takeaway: string;
  angle: string;
  usage: UsageTokens;
}> {
  const prompt = [
    'You are preparing a pre-drafting 3-4 line brief for a solo creator or builder.',
    'Produce TWO compact fields:',
    '1. "takeaway": 1-2 tight factual sentences grounded strictly in the provided source text (what happened / what matters / exact numbers if present). Zero hype.',
    '2. "angle": 1-2 tight sentences proposing the sharpest post framing for this creator.',
    'Combined, takeaway + angle must read cleanly in 3-4 short lines.',
    '',
    synthesizeVoiceInstructions(input.voiceProfile),
    input.directionHint?.trim() ? `USER FOCUS REQUEST: ${input.directionHint.trim()}` : '',
    '',
    `SOURCE TITLE: ${input.sourceTitle}`,
    'SOURCE TEXT:',
    input.sourceText.slice(0, 9000),
  ]
    .filter(Boolean)
    .join('\n');

  const { response, usedModel, durationMs } = await invokeSoloGenerateContent({
    label: 'Solo brief generation',
    buildRequest: (model) => ({
      model,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: BRIEF_SCHEMA,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        maxOutputTokens: 1200,
      },
    }),
  });

  const text = response.text?.trim();
  if (!text) {
    throw new Error('Gemini returned an empty brief response.');
  }

  const parsed = JSON.parse(text) as { takeaway?: string; angle?: string };
  const takeaway = (parsed.takeaway || '').trim();
  const angle = (parsed.angle || '').trim();
  if (!takeaway || !angle) {
    throw new Error('Brief generation failed to produce both takeaway and angle.');
  }

  return {
    takeaway,
    angle,
    usage: {
      model: usedModel,
      tokensIn: response.usageMetadata?.promptTokenCount ?? 0,
      tokensOut: response.usageMetadata?.candidatesTokenCount ?? 0,
      thoughtTokens: response.usageMetadata?.thoughtsTokenCount ?? 0,
      durationMs,
    },
  };
}

function findMatchedBannedTerms(body: string, bannedTerms: string[]): string[] {
  const lower = body.toLowerCase();
  return bannedTerms.filter((term) => {
    const clean = term.trim().toLowerCase();
    return clean.length > 0 && lower.includes(clean);
  });
}

export async function generateSoloDraft(input: {
  sourceTitle: string;
  sourceText: string;
  takeaway: string;
  angle: string;
  focusNote?: string;
  breakdown?: SoloBreakdown;
  editorAnswers?: SoloEditorAnswers;
  platform: PreviewPlatformId;
  voiceProfile: VoiceProfileRecord;
  mediaContextNote?: string;
}): Promise<{
  body: string;
  usage: UsageTokens;
}> {

  const likedTakeaways =
    input.breakdown?.takeaways.filter((t) => t.selected).map((t) => `- ${t.text}`) ?? [];
  const addressedDrawbacks =
    input.breakdown?.drawbacks.filter((d) => d.selected).map((d) => `- ${d.text}`) ?? [];
  const chosenAngle =
    input.editorAnswers?.customAngle?.trim() ||
    input.editorAnswers?.selectedAngle?.trim() ||
    input.angle;
  const audienceLine = input.editorAnswers?.targetAudience?.trim();
  const trimLine = input.editorAnswers?.trimNote?.trim() || input.focusNote?.trim();

  const basePrompt = [
    'Write a ready-to-publish social post grounded strictly in the editorial breakdown, user selections, editor answers, and source excerpt.',
    'Do not invent benchmarks, numbers, or claims absent from the source.',
    'Never output Markdown headings (#), bold asterisks (**), or banned phrases.',
    '',
    formatPlatformTargetGuide(input.platform),
    '',
    synthesizeVoiceInstructions(input.voiceProfile),
    '',
    `OVERVIEW: ${input.breakdown?.overview?.trim() || input.takeaway}`,
    likedTakeaways.length > 0 ? `LIKED TAKEAWAYS TO FEATURE:\n${likedTakeaways.join('\n')}` : '',
    addressedDrawbacks.length > 0
      ? `DRAWBACKS / CAVEATS TO ADDRESS CANDIDLY:\n${addressedDrawbacks.join('\n')}`
      : '',
    `CHOSEN HOOK / ANGLE: ${chosenAngle}`,
    audienceLine ? `TARGET AUDIENCE: ${audienceLine}` : '',
    trimLine ? `WHAT TO KEEP / TRIM: ${trimLine}` : '',
    input.mediaContextNote?.trim()
      ? `ATTACHED MEDIA CONTEXT (reference naturally if helpful): ${input.mediaContextNote.trim()}`
      : '',
    '',
    `SOURCE TITLE: ${input.sourceTitle}`,
    'SOURCE EXCERPT:',
    input.sourceText.slice(0, 7000),
  ]
    .filter(Boolean)
    .join('\n');

  const fnStartedAt = performance.now();
  const { response: first, usedModel: model } = await invokeSoloGenerateContent({
    label: 'Solo draft generation',
    buildRequest: (modelName) => ({
      model: modelName,
      contents: basePrompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: DRAFT_SCHEMA,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        maxOutputTokens: 2400,
      },
    }),
  });

  const firstText = first.text?.trim();
  if (!firstText) {
    throw new Error('Gemini returned an empty draft.');
  }

  let body = (JSON.parse(firstText) as { body?: string }).body?.trim() || '';
  let tokensIn = first.usageMetadata?.promptTokenCount ?? 0;
  let tokensOut = first.usageMetadata?.candidatesTokenCount ?? 0;
  let thoughtTokens = first.usageMetadata?.thoughtsTokenCount ?? 0;

  if (!body) {
    throw new Error('Draft response did not contain post body text.');
  }

  const hits = findMatchedBannedTerms(body, input.voiceProfile.bannedTerms);
  if (hits.length > 0) {
    const repairPrompt = [
      `Rewrite the draft below to remove these banned terms: ${hits.join(', ')}.`,
      'Preserve the exact meaning, voice, and length limits.',
      '',
      'DRAFT TO FIX:',
      body,
    ].join('\n');

    const { response: repair } = await invokeSoloGenerateContent({
      primaryModel: model,
      label: 'Solo draft banned-term repair',
      buildRequest: (modelName) => ({
        model: modelName,
        contents: repairPrompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: DRAFT_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          maxOutputTokens: 2400,
        },
      }),
    });
    const repairText = repair.text?.trim();
    if (repairText) {
      const repairedBody = (JSON.parse(repairText) as { body?: string }).body?.trim();
      if (repairedBody) body = repairedBody;
    }
    tokensIn += repair.usageMetadata?.promptTokenCount ?? 0;
    tokensOut += repair.usageMetadata?.candidatesTokenCount ?? 0;
    thoughtTokens += repair.usageMetadata?.thoughtsTokenCount ?? 0;
  }

  return {
    body,
    usage: {
      model,
      tokensIn,
      tokensOut,
      thoughtTokens,
      durationMs: Math.round(performance.now() - fnStartedAt),
    },
  };
}

export async function analyzeYouTubeVideoWithGemini(input: {
  youtubeUrl: string;
  titleHint?: string;
}): Promise<{
  title: string;
  transcriptNotes: string;
  usage: UsageTokens;
}> {
  const videoPrompt = [
    'Watch/analyze this YouTube video carefully.',
    'Produce a JSON object with:',
    '- "title": Clear concise title of the video.',
    '- "summary": 2-3 factual sentences summarizing the core argument.',
    '- "keyPoints": 5 to 8 concrete takeaways, metrics, quotes, or technical trade-offs covered in the video.',
    '- "caveats": 2 to 3 candid limitations or caveats mentioned or implied.',
    'Stay strictly grounded in the video audio and visuals. Never invent numbers.',
  ].join('\n');

  const VIDEO_SCHEMA: Schema = {
    type: Type.OBJECT,
    properties: {
      title: { type: Type.STRING },
      summary: { type: Type.STRING },
      keyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
      caveats: { type: Type.ARRAY, items: { type: Type.STRING } },
    },
    required: ['title', 'summary', 'keyPoints', 'caveats'],
  };

  const { response, usedModel: model, durationMs } = await invokeSoloGenerateContent({
    label: 'YouTube video analysis',
    timeoutMs: 42000,
    buildRequest: (modelName) => ({
      model: modelName,
      contents: [
        {
          role: 'user',
          parts: [
            {
              fileData: {
                fileUri: input.youtubeUrl,
              },
            },
            { text: videoPrompt },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: VIDEO_SCHEMA,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        maxOutputTokens: 4096,
      },
    }),
  });

  const rawText = response.text?.trim();
  if (!rawText) {
    throw new SoloAiError({
      message: 'Gemini returned an empty YouTube analysis response.',
      statusCode: 502,
      isRateLimit: false,
      isTransient: true,
      model,
    });
  }

  let parsed: {
    title?: string;
    summary?: string;
    keyPoints?: string[];
    caveats?: string[];
  };
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new SoloAiError({
      message: 'YouTube analysis JSON response was truncated or malformed.',
      statusCode: 502,
      isRateLimit: false,
      isTransient: true,
      model,
    });
  }

  const title = (parsed.title || input.titleHint || 'YouTube Video').trim().slice(0, 180);
  const summary = (parsed.summary || '').trim();
  const points = Array.isArray(parsed.keyPoints)
    ? parsed.keyPoints.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  const caveats = Array.isArray(parsed.caveats)
    ? parsed.caveats.map((x) => String(x || '').trim()).filter(Boolean)
    : [];

  if (!summary && points.length === 0) {
    throw new SoloAiError({
      message: 'Gemini could not extract grounded content from this YouTube video.',
      statusCode: 422,
      isRateLimit: false,
      isTransient: false,
      model,
    });
  }

  const transcriptNotes = [
    `# ${title}`,
    '',
    summary,
    '',
    points.length > 0 ? 'Key Takeaways:\n' + points.map((p) => `- ${p}`).join('\n') : '',
    '',
    caveats.length > 0 ? 'Caveats & Tradeoffs:\n' + caveats.map((c) => `- ${c}`).join('\n') : '',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    title,
    transcriptNotes,
    usage: {
      model,
      tokensIn: response.usageMetadata?.promptTokenCount ?? 0,
      tokensOut: response.usageMetadata?.candidatesTokenCount ?? 0,
      thoughtTokens: response.usageMetadata?.thoughtsTokenCount ?? 0,
      durationMs,
    },
  };
}

export interface RawDiscoveredStory {
  title: string;
  url: string;
  summary: string;
  publishedAtLabel: string;
}

export async function fetchNicheDiscoveryFeed(input: {
  niche: string;
  targetReader?: string;
  existingUrls: string[];
}): Promise<{
  stories: RawDiscoveredStory[];
  usage: UsageTokens;
}> {
  const cleanNiche = input.niche.trim() || 'software engineering, developer tools, AI systems';
  const excludeList = input.existingUrls.slice(0, 20).join('\n');

  const prompt = [
    `Use Google Search to find 7 fresh, high-signal recent articles, engineering blogs, research notes, or technical YouTube talks relevant to this editorial niche: "${cleanNiche}".`,
    input.targetReader?.trim() ? `Target reader: ${input.targetReader.trim()}` : '',
    excludeList ? `Exclude these already-shown URLs:\n${excludeList}` : '',
    '',
    'Return ONLY a valid JSON array (no markdown fences outside JSON) of objects with fields:',
    '- "title": Clean headline (max 110 chars)',
    '- "url": Direct canonical https:// URL from your grounded search results',
    '- "summary": 1-2 crisp factual sentences explaining why practitioners care',
    '- "publishedAtLabel": Short label like "Today", "2d ago", or "May 2026"',
    'Every URL must be a real, grounded article or video page found in Google Search.',
  ]
    .filter(Boolean)
    .join('\n');

  const { response, usedModel: model, durationMs } = await invokeSoloGenerateContent({
    label: 'For You discovery search grounding',
    timeoutMs: 32000,
    buildRequest: (modelName) => ({
      model: modelName,
      contents: prompt,
      config: {
        tools: [{ googleSearch: {} }],
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        maxOutputTokens: 2400,
      },
    }),
  });

  const text = (response.text || '').trim();
  const stories: RawDiscoveredStory[] = [];
  const seenUrls = new Set(input.existingUrls.map((u) => u.trim().toLowerCase()));

  // Inspect groundingChunks as authoritative fallback/verification source
  const groundingMetadata = response.candidates?.[0]?.groundingMetadata;
  const groundingChunks = groundingMetadata?.groundingChunks ?? [];
  const webSearchQueries = groundingMetadata?.webSearchQueries ?? [];
  const groundingQueries = webSearchQueries.length > 0 ? webSearchQueries.length : 1;

  const groundedUrls = new Map<string, string>();
  for (const chunk of groundingChunks) {
    const uri = chunk?.web?.uri?.trim();
    const gTitle = chunk?.web?.title?.trim();
    if (uri && /^https?:\/\//i.test(uri)) {
      groundedUrls.set(uri.toLowerCase(), gTitle || uri);
    }
  }

  let parsedList: Array<Partial<RawDiscoveredStory>> = [];
  if (text) {
    const jsonMatch = text.match(/\[[\s\S]*\]/);
    if (jsonMatch) {
      try {
        const arr = JSON.parse(jsonMatch[0]);
        if (Array.isArray(arr)) parsedList = arr;
      } catch {
        // Fall back to groundingChunks below
      }
    }
  }

  for (const item of parsedList) {
    const rawUrl = typeof item.url === 'string' ? item.url.trim() : '';
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    const summary = typeof item.summary === 'string' ? item.summary.trim() : '';
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl) || !title) continue;
    const key = rawUrl.toLowerCase();
    if (seenUrls.has(key)) continue;
    seenUrls.add(key);
    stories.push({
      title: title.slice(0, 140),
      url: rawUrl,
      summary: (summary || 'Grounded industry update relevant to your niche.').slice(0, 260),
      publishedAtLabel:
        typeof item.publishedAtLabel === 'string' && item.publishedAtLabel.trim()
          ? item.publishedAtLabel.trim().slice(0, 24)
          : 'Recent',
    });
    if (stories.length >= 7) break;
  }

  // If JSON parsing yielded fewer than 3 items, supplement cleanly from groundingChunks
  if (stories.length < 3) {
    for (const chunk of groundingChunks) {
      const uri = chunk?.web?.uri?.trim();
      const title = chunk?.web?.title?.trim();
      if (!uri || !/^https?:\/\//i.test(uri)) continue;
      const key = uri.toLowerCase();
      if (seenUrls.has(key)) continue;
      seenUrls.add(key);
      stories.push({
        title: (title || new URL(uri).hostname).slice(0, 140),
        url: uri,
        summary: `Source grounded via Google Search for ${cleanNiche}.`,
        publishedAtLabel: 'Recent',
      });
      if (stories.length >= 7) break;
    }
  }

  return {
    stories,
    usage: {
      model,
      tokensIn: response.usageMetadata?.promptTokenCount ?? 0,
      tokensOut: response.usageMetadata?.candidatesTokenCount ?? 0,
      thoughtTokens: response.usageMetadata?.thoughtsTokenCount ?? 0,
      groundingQueries,
      durationMs,
    },
  };
}

