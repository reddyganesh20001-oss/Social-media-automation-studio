import { ThinkingLevel, type Content } from '@google/genai';
import type { Prisma } from '@prisma/client';
import {
  hasChatAndComplianceSchema,
  isDatabaseConfigured,
  withWorkspaceTx,
} from '@/lib/db/prisma';
import { getProductionGeminiClient } from '@/server/generation/modelConfig';
import { buildCycleTelemetry, recordUsageLog } from '@/server/solo/costLedger';
import { ingestSoloSourceWithFallback } from '@/server/solo/sourceFallback';
import { summarizeGeminiError } from '@/server/solo/soloAi';
import { synthesizeVoiceInstructions } from '@/server/solo/voiceDefaults';
import {
  buildDynamicInitialSteps,
  buildDynamicProgressSteps,
  extractPromptUrls,
  safeHostLabel,
  sanitizeThoughtSummary,
} from '@/shared/chatThoughtHelpers';
import type {
  ChatMessageRecord,
  ChatModelId,
  ChatSessionRecord,
  ChatThinkingLevel,
  CycleTelemetry,
  ThoughtStep,
  VoiceProfileRecord,
} from '@/shared/contracts';

export function normalizeChatModel(raw?: unknown): ChatModelId {
  return raw === 'gemini-4-neon' ? 'gemini-4-neon' : 'gemini-4-hydrogen';
}

export function normalizeChatThinkingLevel(
  raw?: unknown,
  fallback: ChatThinkingLevel = 'LOW'
): ChatThinkingLevel {
  if (raw === 'LOW' || raw === 'MEDIUM' || raw === 'HIGH' || raw === 'XHIGH') {
    return raw;
  }
  return fallback;
}

export function toSdkThinkingLevel(level: ChatThinkingLevel): ThinkingLevel {
  switch (level) {
    case 'LOW':
      return ThinkingLevel.LOW;
    case 'MEDIUM':
      return ThinkingLevel.MEDIUM;
    case 'HIGH':
      return ThinkingLevel.HIGH;
    case 'XHIGH':
      return ThinkingLevel.XHIGH;
  }
}

export function extractUrlsFromPrompt(prompt: string): string[] {
  return extractPromptUrls(prompt);
}

export function compactThoughtSummary(rawThought: string, fallback: string): string {
  return sanitizeThoughtSummary(rawThought, fallback);
}

export function createInitialThoughtSteps(prompt = ''): ThoughtStep[] {
  return buildDynamicInitialSteps(prompt);
}

export interface ContextWindowResult {
  olderToSummarize: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>;
  recentMessages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>;
  needsSummaryRefresh: boolean;
}

/**
 * Pure helper splitting long conversation histories into a rolling older window
 * and a verbatim recent tail (last 6 turns) so voice constraints stay crisp and
 * token usage remains bounded on long sessions.
 */
export function buildChatContextWindow(
  history: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>,
  existingSummary?: string | null
): ContextWindowResult {
  const clean = history.filter(
    (m) => (m.role === 'user' || m.role === 'assistant') && m.content.trim().length > 0
  );
  if (clean.length <= 8) {
    return {
      olderToSummarize: [],
      recentMessages: clean,
      needsSummaryRefresh: false,
    };
  }
  const olderToSummarize = clean.slice(0, -6);
  const recentMessages = clean.slice(-6);
  const totalOlderChars = olderToSummarize.reduce((acc, m) => acc + m.content.length, 0);
  const needsSummaryRefresh =
    olderToSummarize.length >= 3 &&
    (!existingSummary || !existingSummary.trim() || totalOlderChars > 1800);
  return {
    olderToSummarize,
    recentMessages,
    needsSummaryRefresh,
  };
}

export async function refreshRollingSummary(input: {
  olderMessages: Array<{ role: string; content: string }>;
  previousSummary?: string | null;
  voiceProfile: VoiceProfileRecord;
}): Promise<{ summary: string; tokensIn: number; tokensOut: number }> {
  const ai = getProductionGeminiClient();
  const transcript = input.olderMessages
    .slice(-14)
    .map((m) => `${m.role === 'user' ? 'Creator' : 'Studio'}: ${m.content.slice(0, 600)}`)
    .join('\n');

  const prompt = [
    'Summarize the earlier conversation turns below into 3-5 concise factual bullet points for session memory.',
    'Capture decisions, source titles/links, audience tweaks, and tone feedback while preserving the locked voice rules.',
    input.previousSummary?.trim() ? `PREVIOUS SUMMARY:\n${input.previousSummary.trim()}` : '',
    `RECENTLY ROLLED TURNS:\n${transcript}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction: `Preserve voice profile: ${input.voiceProfile.name}. Return crisp bullet points only.`,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  return {
    summary: (response.text || input.previousSummary || '').trim().slice(0, 1600),
    tokensIn: response.usageMetadata?.promptTokenCount ?? 0,
    tokensOut: response.usageMetadata?.candidatesTokenCount ?? 0,
  };
}

export function buildChatSystemInstruction(
  voiceProfile: VoiceProfileRecord,
  rollingSummary?: string | null
): string {
  const voiceBlock = synthesizeVoiceInstructions(voiceProfile);
  return [
    'You are Editorial Studio, a focused human-in-the-loop drafting & voice calibration collaborator.',
    'Follow these editorial and compliance rules on every turn:',
    '1. Always embody the creator’s locked voice instructions below—strictly honor their Niche Focus, Target Reader expertise level, Tone & Attitude, Structure & Pacing, and any avoided/banned terms. Adapt framing, vocabulary, and examples authentically to their niche.',
    '2. When referencing external articles or reports, synthesize original takeaways and commentary in the creator’s voice. Never reproduce full articles word-for-word, and always credit/link back to the original source URL when citing specific facts.',
    '3. Never attempt to bypass paywalls or login walls; if a source is gated, politely ask the creator to paste their own notes or permitted excerpts instead.',
    '4. Never use purple/cliché hype filler. Write crisp, direct prose ready for human review (never publish automatically).',
    '5. In your reasoning and visible response, reason directly from the creator’s prompt, sources, and audience—never echo or dump raw profile metadata headers (such as "VOICE PROFILE:", "NICHE FOCUS:", or "TONE PROFILE:").',
    '',
    '=== LOCKED CREATOR VOICE PROFILE ===',
    voiceBlock,
    rollingSummary?.trim()
      ? `\n=== ROLLING SESSION CONTEXT ===\n${rollingSummary.trim()}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function listWorkspaceChatSessions(
  workspaceId: string
): Promise<{ schemaReady: boolean; sessions: ChatSessionRecord[] }> {
  if (!isDatabaseConfigured() || !(await hasChatAndComplianceSchema())) {
    return { schemaReady: false, sessions: [] };
  }

  try {
    const rows = await withWorkspaceTx(workspaceId, async (tx) => {
      return tx.chatSession.findMany({
        where: { workspaceId },
        orderBy: { updatedAt: 'desc' },
        take: 20,
        include: {
          messages: {
            orderBy: { createdAt: 'asc' },
            take: 80,
          },
        },
      });
    });

    const sessions: ChatSessionRecord[] = rows.map((s) => ({
      id: s.id,
      workspaceId: s.workspaceId,
      title: s.title,
      voiceProfileId: s.voiceProfileId,
      rollingSummary: s.rollingSummary,
      activeModel: normalizeChatModel(s.activeModel),
      activeThinkingLevel: normalizeChatThinkingLevel(s.activeThinkingLevel, 'LOW'),
      messages: s.messages.map((m) => ({
        id: m.id,
        sessionId: m.sessionId,
        role: m.role === 'user' || m.role === 'system' ? m.role : 'assistant',
        content: m.content,
        model: m.model ? normalizeChatModel(m.model) : undefined,
        thinkingLevel: m.thinkingLevel
          ? normalizeChatThinkingLevel(m.thinkingLevel, 'LOW')
          : undefined,
        thoughtSteps: Array.isArray(m.thoughtStepsJson)
          ? (m.thoughtStepsJson as unknown as ThoughtStep[])
          : undefined,
        durationMs: m.durationMs ?? undefined,
        tokensIn: m.tokensIn,
        tokensOut: m.tokensOut,
        thoughtTokens: m.thoughtTokens,
        costUsd: m.costUsd,
        stopped: m.stopped,
        createdAtIso: m.createdAt.toISOString(),
      })),
      createdAtIso: s.createdAt.toISOString(),
      updatedAtIso: s.updatedAt.toISOString(),
    }));

    return { schemaReady: true, sessions };
  } catch {
    return { schemaReady: false, sessions: [] };
  }
}

export async function deleteWorkspaceChatSession(
  workspaceId: string,
  sessionId?: string
): Promise<boolean> {
  if (!isDatabaseConfigured() || !(await hasChatAndComplianceSchema())) {
    return false;
  }
  await withWorkspaceTx(workspaceId, async (tx) => {
    if (sessionId) {
      await tx.chatSession.deleteMany({
        where: { id: sessionId, workspaceId },
      });
    } else {
      await tx.chatSession.deleteMany({ where: { workspaceId } });
    }
  });
  return true;
}

export interface StreamChatCallbacks {
  onStep: (steps: ThoughtStep[], activeLabel: string, elapsedMs: number) => void;
  onToken: (delta: string) => void;
  onTelemetry: (cycle: CycleTelemetry) => void;
  onDone: (payload: {
    session: ChatSessionRecord;
    userMessage: ChatMessageRecord;
    assistantMessage: ChatMessageRecord;
    telemetry: CycleTelemetry;
  }) => void;
  onError: (message: string, statusCode?: number) => void;
}

export async function runStreamingChatTurn(
  input: {
    workspaceId: string;
    userId?: string | null;
    sessionId?: string;
    sessionTitle?: string;
    userMessageText: string;
    history: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>;
    rollingSummary?: string | null;
    model?: ChatModelId;
    thinkingLevel?: ChatThinkingLevel;
    voiceProfile: VoiceProfileRecord;
    signal?: AbortSignal;
  },
  callbacks: StreamChatCallbacks
): Promise<void> {
  const startedAt = performance.now();
  const model = normalizeChatModel(input.model);
  const thinkingLevel = normalizeChatThinkingLevel(input.thinkingLevel, 'LOW');
  const thinkingLabel =
    thinkingLevel === 'XHIGH'
      ? 'X-High'
      : thinkingLevel === 'HIGH'
        ? 'High'
        : thinkingLevel === 'MEDIUM'
          ? 'Medium'
          : 'Low';
  let rollingSummary = input.rollingSummary || null;
  const window = buildChatContextWindow(input.history, rollingSummary);
  const olderTurnCount = window.needsSummaryRefresh ? window.olderToSummarize.length : 0;

  const toolSteps: ThoughtStep[] = [];
  let currentSteps = buildDynamicInitialSteps(input.userMessageText, {
    olderTurnCount,
    thinkingLabel,
  });
  const elapsed = () => Math.round(performance.now() - startedAt);

  callbacks.onStep([...currentSteps], currentSteps[0]?.label || `Reasoning (${thinkingLabel})...`, elapsed());

  // Dynamic Tool Step 1 (only when prompt contains a URL)
  let sourceContextBlock = '';
  const urls = extractPromptUrls(input.userMessageText);
  if (urls.length > 0) {
    const host = safeHostLabel(urls[0]);
    try {
      const outcome = await ingestSoloSourceWithFallback({ url: urls[0] });
      if (input.signal?.aborted) {
        toolSteps.push({
          id: 'source_fetch',
          label: `Stopped reading ${host}`,
          status: 'completed',
          summary: `Request stopped while checking ${host}.`,
        });
      } else if (outcome.paywallDetected || outcome.status !== 'READY') {
        toolSteps.push({
          id: 'source_fetch',
          label: `Checked ${host} (gated)`,
          status: 'completed',
          summary:
            outcome.paywallReason ||
            `${host} appears paywalled or login-gated — asking creator for pasted excerpts.`,
        });
        sourceContextBlock = `SOURCE NOTICE (${urls[0]}): ${outcome.fallbackMessage || 'Source is gated or unreadable.'} Do NOT fabricate or bypass the paywall; ask the creator to paste permitted notes or excerpts.`;
      } else {
        toolSteps.push({
          id: 'source_fetch',
          label: `Read ${host}`,
          status: 'completed',
          summary: `Extracted "${outcome.title.slice(0, 72)}" (${outcome.rawText.length.toLocaleString()} chars) from ${host}.`,
        });
        sourceContextBlock = `GROUNDED SOURCE (${outcome.url || urls[0]} — cite/credit this link when referencing facts):\nTITLE: ${outcome.title}\nEXCERPT:\n${outcome.rawText.slice(0, 7500)}`;
      }
    } catch (urlErr) {
      const errMsg = urlErr instanceof Error ? urlErr.message : 'Invalid source URL.';
      toolSteps.push({
        id: 'source_fetch',
        label: `Blocked ${host}`,
        status: 'completed',
        summary: `Skipped unreachable or disallowed URL (${errMsg}).`,
      });
      sourceContextBlock = `URL VALIDATION NOTICE: ${errMsg}. Ask the creator for a public URL or pasted notes.`;
    }

    currentSteps = buildDynamicProgressSteps({
      toolSteps,
      rawThoughts: '',
      prompt: input.userMessageText,
      answerStarted: false,
      thinkingLabel,
    });
    callbacks.onStep(
      [...currentSteps],
      currentSteps.find((s) => s.status === 'active')?.label || `Reasoning (${thinkingLabel})...`,
      elapsed()
    );
  }

  if (input.signal?.aborted) {
    return finalizeAbortedTurn(
      input,
      model,
      thinkingLevel,
      currentSteps,
      '',
      elapsed(),
      callbacks
    );
  }

  let extraTokensIn = 0;
  let extraTokensOut = 0;

  if (window.needsSummaryRefresh && process.env.GEMINI_API_KEY?.trim()) {
    try {
      const summaryResult = await refreshRollingSummary({
        olderMessages: window.olderToSummarize,
        previousSummary: rollingSummary,
        voiceProfile: input.voiceProfile,
      });
      if (summaryResult.summary) {
        rollingSummary = summaryResult.summary;
        extraTokensIn += summaryResult.tokensIn;
        extraTokensOut += summaryResult.tokensOut;
        toolSteps.push({
          id: 'thread_memory',
          label: `Reviewed ${window.olderToSummarize.length} earlier turns`,
          status: 'completed',
          summary: `Condensed ${window.olderToSummarize.length} earlier thread turns into session continuity context.`,
        });
        currentSteps = buildDynamicProgressSteps({
          toolSteps,
          rawThoughts: '',
          prompt: input.userMessageText,
          answerStarted: false,
          thinkingLabel,
        });
        callbacks.onStep(
          [...currentSteps],
          currentSteps.find((s) => s.status === 'active')?.label || `Reasoning (${thinkingLabel})...`,
          elapsed()
        );
      }
    } catch {
      // Non-fatal: continue with direct recent messages
    }
  }

  const systemInstruction = buildChatSystemInstruction(input.voiceProfile, rollingSummary);
  const contents: Content[] = [
    ...window.recentMessages.map((m) => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: m.content }],
    })),
    {
      role: 'user',
      parts: [
        {
          text: sourceContextBlock
            ? `${input.userMessageText}\n\n[${sourceContextBlock}]`
            : input.userMessageText,
        },
      ],
    },
  ];

  let accumulatedContent = '';
  let accumulatedThoughts = '';
  let answerStarted = false;
  let tokensIn = extraTokensIn;
  let tokensOut = extraTokensOut;
  let thoughtTokens = 0;
  let stopped = false;

  try {
    const ai = getProductionGeminiClient();
    const responseStream = await ai.models.generateContentStream({
      model,
      contents,
      config: {
        systemInstruction,
        thinkingConfig: {
          includeThoughts: true,
          thinkingLevel: toSdkThinkingLevel(thinkingLevel),
        },
        abortSignal: input.signal,
      },
    });

    for await (const chunk of responseStream) {
      if (input.signal?.aborted) {
        stopped = true;
        break;
      }

      if (chunk.usageMetadata) {
        tokensIn = extraTokensIn + (chunk.usageMetadata.promptTokenCount ?? 0);
        tokensOut = extraTokensOut + (chunk.usageMetadata.candidatesTokenCount ?? 0);
        thoughtTokens = chunk.usageMetadata.thoughtsTokenCount ?? 0;
      }

      const parts = chunk.candidates?.[0]?.content?.parts || [];
      let chunkAnswerDelta = '';
      let chunkThoughtDelta = '';

      for (const part of parts) {
        const textPart = typeof part.text === 'string' ? part.text : '';
        if (!textPart) continue;
        if ((part as { thought?: boolean }).thought) {
          chunkThoughtDelta += textPart;
        } else {
          chunkAnswerDelta += textPart;
        }
      }

      // Fallback in case chunk.text has content when parts don't split cleanly
      if (!chunkAnswerDelta && !chunkThoughtDelta && typeof chunk.text === 'string' && chunk.text) {
        chunkAnswerDelta = chunk.text;
      }

      if (chunkThoughtDelta) {
        accumulatedThoughts += chunkThoughtDelta;
        currentSteps = buildDynamicProgressSteps({
          toolSteps,
          rawThoughts: accumulatedThoughts,
          prompt: input.userMessageText,
          answerStarted,
          thinkingLabel,
        });
        const activeLabel =
          currentSteps.find((s) => s.status === 'active')?.label || `Reasoning (${thinkingLabel})...`;
        callbacks.onStep([...currentSteps], activeLabel, elapsed());
      }

      if (chunkAnswerDelta) {
        if (!answerStarted) {
          answerStarted = true;
          currentSteps = buildDynamicProgressSteps({
            toolSteps,
            rawThoughts: accumulatedThoughts,
            prompt: input.userMessageText,
            answerStarted: true,
            thinkingLabel,
          });
          const activeLabel =
            currentSteps.find((s) => s.status === 'active')?.label || 'Streaming response...';
          callbacks.onStep([...currentSteps], activeLabel, elapsed());
        }
        accumulatedContent += chunkAnswerDelta;
        callbacks.onToken(chunkAnswerDelta);
      }
    }
  } catch (err) {
    if (input.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      stopped = true;
    } else {
      const info = summarizeGeminiError(err, model);
      callbacks.onError(info.message, info.statusCode);
      return;
    }
  }

  const finalDurationMs = elapsed();
  if (stopped) {
    await finalizeAbortedTurn(
      input,
      model,
      thinkingLevel,
      currentSteps,
      accumulatedContent,
      finalDurationMs,
      callbacks,
      { tokensIn, tokensOut, thoughtTokens, rollingSummary }
    );
    return;
  }

  const wordCount = accumulatedContent.trim().split(/\s+/).filter(Boolean).length;
  const modelLabel = model === 'gemini-4-neon' ? 'Gemini 4 Neon' : 'Gemini 4 Hydrogen';
  const thoughtSummaryNote = thoughtTokens > 0 ? ` · ${thoughtTokens.toLocaleString()} reasoning tok` : '';
  const finalSteps = buildDynamicProgressSteps({
    toolSteps,
    rawThoughts: accumulatedThoughts,
    prompt: input.userMessageText,
    answerStarted: true,
    completed: true,
    thinkingLabel,
    finalSummary: `Delivered ${wordCount} words via ${modelLabel} (${thinkingLabel} thinking${thoughtSummaryNote}).`,
  });
  callbacks.onStep([...finalSteps], 'Completed', finalDurationMs);

  const groundingQueries = urls.length > 0 ? 1 : 0;
  const telemetry = buildCycleTelemetry({
    actionType: 'studio_chat',
    label: model === 'gemini-4-neon' ? 'Chat (Gemini 4 Neon)' : 'Chat (Gemini 4 Hydrogen)',
    model,
    durationMs: finalDurationMs,
    tokensIn,
    tokensOut,
    thoughtTokens,
    groundingQueries,
  });

  await recordUsageLog(input.workspaceId, {
    userId: input.userId ?? null,
    actionType: 'studio_chat',
    model,
    tokensIn,
    tokensOut,
    thoughtTokens,
    groundingQueries,
    durationMs: finalDurationMs,
    estimatedCost: telemetry.costUsd,
  });

  callbacks.onTelemetry(telemetry);

  const persisted = await persistChatTurn({
    workspaceId: input.workspaceId,
    sessionId: input.sessionId,
    sessionTitle:
      input.sessionTitle ||
      input.userMessageText.replace(/https?:\/\/\S+/g, '').trim().slice(0, 64) ||
      'Editorial Thread',
    voiceProfile: input.voiceProfile,
    rollingSummary,
    model,
    thinkingLevel,
    userMessageText: input.userMessageText,
    assistantText: accumulatedContent,
    thoughtSteps: finalSteps,
    durationMs: finalDurationMs,
    tokensIn,
    tokensOut,
    thoughtTokens,
    costUsd: telemetry.costUsd,
    costInr: telemetry.costInr,
    stopped: false,
  });

  callbacks.onDone({
    ...persisted,
    telemetry,
  });
}

async function finalizeAbortedTurn(
  input: {
    workspaceId: string;
    userId?: string | null;
    sessionId?: string;
    sessionTitle?: string;
    userMessageText: string;
    rollingSummary?: string | null;
    voiceProfile: VoiceProfileRecord;
  },
  model: ChatModelId,
  thinkingLevel: ChatThinkingLevel,
  steps: ThoughtStep[],
  accumulatedContent: string,
  durationMs: number,
  callbacks: StreamChatCallbacks,
  usage?: {
    tokensIn: number;
    tokensOut: number;
    thoughtTokens: number;
    rollingSummary: string | null;
  }
): Promise<void> {
  const finalSteps: ThoughtStep[] = steps.map((s) =>
    s.status === 'active'
      ? { ...s, status: 'completed', summary: 'Stopped before completion.' }
      : s
  );
  callbacks.onStep(finalSteps, 'Stopped', durationMs);

  const telemetry = buildCycleTelemetry({
    actionType: 'studio_chat_stopped',
    label: 'Chat (Stopped)',
    model,
    durationMs,
    tokensIn: usage?.tokensIn ?? 0,
    tokensOut: usage?.tokensOut ?? 0,
    thoughtTokens: usage?.thoughtTokens ?? 0,
  });

  if ((usage?.tokensIn ?? 0) > 0 || (usage?.tokensOut ?? 0) > 0 || (usage?.thoughtTokens ?? 0) > 0) {
    await recordUsageLog(input.workspaceId, {
      userId: input.userId ?? null,
      actionType: 'studio_chat_stopped',
      model,
      tokensIn: usage?.tokensIn ?? 0,
      tokensOut: usage?.tokensOut ?? 0,
      thoughtTokens: usage?.thoughtTokens ?? 0,
      durationMs,
      estimatedCost: telemetry.costUsd,
    });
  }

  callbacks.onTelemetry(telemetry);

  const persisted = await persistChatTurn({
    workspaceId: input.workspaceId,
    sessionId: input.sessionId,
    sessionTitle:
      input.sessionTitle ||
      input.userMessageText.trim().slice(0, 64) ||
      'Editorial Thread',
    voiceProfile: input.voiceProfile,
    rollingSummary: usage?.rollingSummary ?? input.rollingSummary ?? null,
    model,
    thinkingLevel,
    userMessageText: input.userMessageText,
    assistantText: accumulatedContent,
    thoughtSteps: finalSteps,
    durationMs,
    tokensIn: usage?.tokensIn ?? 0,
    tokensOut: usage?.tokensOut ?? 0,
    thoughtTokens: usage?.thoughtTokens ?? 0,
    costUsd: telemetry.costUsd,
    costInr: telemetry.costInr,
    stopped: true,
  });

  callbacks.onDone({
    ...persisted,
    telemetry,
  });
}

async function persistChatTurn(input: {
  workspaceId: string;
  sessionId?: string;
  sessionTitle: string;
  voiceProfile: VoiceProfileRecord;
  rollingSummary: string | null;
  model: ChatModelId;
  thinkingLevel: ChatThinkingLevel;
  userMessageText: string;
  assistantText: string;
  thoughtSteps: ThoughtStep[];
  durationMs: number;
  tokensIn: number;
  tokensOut: number;
  thoughtTokens: number;
  costUsd: number;
  costInr: number;
  stopped: boolean;
}): Promise<{
  session: ChatSessionRecord;
  userMessage: ChatMessageRecord;
  assistantMessage: ChatMessageRecord;
}> {
  const nowIso = new Date().toISOString();
  const fallbackSessionId = input.sessionId || `cs_${Date.now()}`;
  const fallbackUserMsg: ChatMessageRecord = {
    id: `cm_u_${Date.now()}`,
    sessionId: fallbackSessionId,
    role: 'user',
    content: input.userMessageText,
    createdAtIso: nowIso,
  };
  const fallbackAssistantMsg: ChatMessageRecord = {
    id: `cm_a_${Date.now() + 1}`,
    sessionId: fallbackSessionId,
    role: 'assistant',
    content: input.assistantText,
    model: input.model,
    thinkingLevel: input.thinkingLevel,
    thoughtSteps: input.thoughtSteps,
    durationMs: input.durationMs,
    tokensIn: input.tokensIn,
    tokensOut: input.tokensOut,
    thoughtTokens: input.thoughtTokens,
    costUsd: input.costUsd,
    costInr: input.costInr,
    stopped: input.stopped,
    createdAtIso: nowIso,
  };

  const fallbackSession: ChatSessionRecord = {
    id: fallbackSessionId,
    workspaceId: input.workspaceId,
    title: input.sessionTitle,
    voiceProfileId: input.voiceProfile.id,
    lockedVoiceName: input.voiceProfile.name,
    rollingSummary: input.rollingSummary,
    activeModel: input.model,
    activeThinkingLevel: input.thinkingLevel,
    messages: [fallbackUserMsg, fallbackAssistantMsg],
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };

  if (!isDatabaseConfigured() || !(await hasChatAndComplianceSchema())) {
    return {
      session: fallbackSession,
      userMessage: fallbackUserMsg,
      assistantMessage: fallbackAssistantMsg,
    };
  }

  try {
    return await withWorkspaceTx(input.workspaceId, async (tx) => {
      let existingSession =
        input.sessionId && !input.sessionId.startsWith('cs_')
          ? await tx.chatSession.findFirst({
              where: { id: input.sessionId, workspaceId: input.workspaceId },
              select: { id: true },
            })
          : null;

      const verifiedVoice = input.voiceProfile.id
        ? await tx.voiceProfile.findFirst({
            where: { id: input.voiceProfile.id, workspaceId: input.workspaceId },
            select: { id: true },
          })
        : null;
      const safeVoiceProfileId = verifiedVoice?.id ?? null;

      if (!existingSession) {
        existingSession = await tx.chatSession.create({
          data: {
            workspaceId: input.workspaceId,
            voiceProfileId: safeVoiceProfileId,
            title: input.sessionTitle,
            rollingSummary: input.rollingSummary,
            activeModel: input.model,
            activeThinkingLevel: input.thinkingLevel,
          },
          select: { id: true },
        });
      } else {
        await tx.chatSession.update({
          where: { id: existingSession.id },
          data: {
            voiceProfileId: safeVoiceProfileId,
            rollingSummary: input.rollingSummary,
            activeModel: input.model,
            activeThinkingLevel: input.thinkingLevel,
          },
        });
      }

      const dbUserMsg = await tx.chatMessage.create({
        data: {
          sessionId: existingSession.id,
          workspaceId: input.workspaceId,
          role: 'user',
          content: input.userMessageText,
        },
      });

      const dbAssistantMsg = await tx.chatMessage.create({
        data: {
          sessionId: existingSession.id,
          workspaceId: input.workspaceId,
          role: 'assistant',
          content: input.assistantText,
          model: input.model,
          thinkingLevel: input.thinkingLevel,
          thoughtStepsJson: input.thoughtSteps as unknown as Prisma.InputJsonValue,
          durationMs: input.durationMs,
          tokensIn: input.tokensIn,
          tokensOut: input.tokensOut,
          thoughtTokens: input.thoughtTokens,
          costUsd: input.costUsd,
          stopped: input.stopped,
        },
      });

      const fullSession = await tx.chatSession.findUniqueOrThrow({
        where: { id: existingSession.id },
        include: {
          messages: {
            orderBy: { createdAt: 'asc' },
            take: 80,
          },
        },
      });

      const session: ChatSessionRecord = {
        id: fullSession.id,
        workspaceId: fullSession.workspaceId,
        title: fullSession.title,
        voiceProfileId: fullSession.voiceProfileId,
        lockedVoiceName: input.voiceProfile.name,
        rollingSummary: fullSession.rollingSummary,
        activeModel: normalizeChatModel(fullSession.activeModel),
        activeThinkingLevel: normalizeChatThinkingLevel(
          fullSession.activeThinkingLevel,
          'LOW'
        ),
        messages: fullSession.messages.map((m) => ({
          id: m.id,
          sessionId: m.sessionId,
          role: m.role === 'user' || m.role === 'system' ? m.role : 'assistant',
          content: m.content,
          model: m.model ? normalizeChatModel(m.model) : undefined,
          thinkingLevel: m.thinkingLevel
            ? normalizeChatThinkingLevel(m.thinkingLevel, 'LOW')
            : undefined,
          thoughtSteps: Array.isArray(m.thoughtStepsJson)
            ? (m.thoughtStepsJson as unknown as ThoughtStep[])
            : undefined,
          durationMs: m.durationMs ?? undefined,
          tokensIn: m.tokensIn,
          tokensOut: m.tokensOut,
          thoughtTokens: m.thoughtTokens,
          costUsd: m.costUsd,
          costInr: m.costUsd ? Number((m.costUsd * 85.5).toFixed(4)) : 0,
          stopped: m.stopped,
          createdAtIso: m.createdAt.toISOString(),
        })),
        createdAtIso: fullSession.createdAt.toISOString(),
        updatedAtIso: fullSession.updatedAt.toISOString(),
      };

      return {
        session,
        userMessage: {
          id: dbUserMsg.id,
          sessionId: dbUserMsg.sessionId,
          role: 'user',
          content: dbUserMsg.content,
          createdAtIso: dbUserMsg.createdAt.toISOString(),
        },
        assistantMessage: {
          id: dbAssistantMsg.id,
          sessionId: dbAssistantMsg.sessionId,
          role: 'assistant',
          content: dbAssistantMsg.content,
          model: input.model,
          thinkingLevel: input.thinkingLevel,
          thoughtSteps: input.thoughtSteps,
          durationMs: input.durationMs,
          tokensIn: input.tokensIn,
          tokensOut: input.tokensOut,
          thoughtTokens: input.thoughtTokens,
          costUsd: input.costUsd,
          costInr: input.costInr,
          stopped: input.stopped,
          createdAtIso: dbAssistantMsg.createdAt.toISOString(),
        },
      };
    });
  } catch {
    return {
      session: fallbackSession,
      userMessage: fallbackUserMsg,
      assistantMessage: fallbackAssistantMsg,
    };
  }
}
