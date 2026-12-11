import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { PlatformId } from '@/shared/contracts';

const RETIRED_MODEL_PATTERNS = [
  /^gemini-1\.5-/i,
  /^gemini-2\.0-/i,
  /^gemini-2\.5-/i,
  /^gemini-pro$/i,
];

export function validateConfiguredModel(raw: string, label: string): string {
  const clean = raw.trim();
  if (!clean) {
    throw new Error(`${label} cannot be empty.`);
  }
  if (RETIRED_MODEL_PATTERNS.some((re) => re.test(clean))) {
    throw new Error(
      `Retired Gemini model configured for ${label}: "${clean}". Gemini 1.5/2.0/2.5 models are disabled; use gemini-3.1-flash-lite, gemini-3.5-flash-lite, gemini-3.8-flash, or gemini-4-hydrogen.`
    );
  }
  return clean;
}

export function getProductionModels() {
  const fast = validateConfiguredModel(
    process.env.GEMINI_FAST_MODEL || 'gemini-3.1-flash-lite',
    'GEMINI_FAST_MODEL'
  );
  const pro = validateConfiguredModel(
    process.env.GEMINI_PRO_MODEL || 'gemini-3.8-flash',
    'GEMINI_PRO_MODEL'
  );
  return { fast, pro } as const;
}

export function getPlatformModelConfig(platform: PlatformId): {
  model: string;
  thinkingLevel: ThinkingLevel;
  timeoutMs: number;
} {
  const { fast, pro } = getProductionModels();
  if (platform === 'x') {
    return {
      model: fast,
      thinkingLevel: ThinkingLevel.LOW,
      timeoutMs: Number(process.env.GEMINI_X_TIMEOUT_MS) || 25000,
    };
  }
  if (platform === 'threads') {
    return {
      model: fast,
      thinkingLevel: ThinkingLevel.LOW,
      timeoutMs: Number(process.env.GEMINI_THREADS_TIMEOUT_MS) || 28000,
    };
  }
  const rawLinkedinThinking = (process.env.GEMINI_LINKEDIN_THINKING_LEVEL || '').trim().toUpperCase();
  const linkedinThinking =
    rawLinkedinThinking === 'MEDIUM'
      ? ThinkingLevel.MEDIUM
      : rawLinkedinThinking === 'HIGH'
        ? ThinkingLevel.HIGH
        : ThinkingLevel.LOW;
  const defaultLinkedinTimeout = process.env.VERCEL ? 56000 : 75000;
  return {
    model: pro,
    thinkingLevel: linkedinThinking,
    timeoutMs: Number(process.env.GEMINI_LINKEDIN_TIMEOUT_MS) || defaultLinkedinTimeout,
  };
}

let singletonAi: GoogleGenAI | null = null;

export function getProductionGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing in server environment secrets.');
  }
  if (!singletonAi) {
    singletonAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return singletonAi;
}
