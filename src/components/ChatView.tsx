'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Lock,
  MessageSquarePlus,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  ChatMessageRecord,
  ChatModelId,
  ChatSessionRecord,
  ChatThinkingLevel,
  CycleTelemetry,
  SoloToMultiHandoff,
  ThoughtStep,
  VoiceProfileRecord,
} from '@/shared/contracts';
import { buildAuthHeaders } from '@/lib/auth/clientAuth';
import { buildDynamicInitialSteps } from '@/shared/chatThoughtHelpers';
import { formatDurationMs, formatInr, formatUsd } from '@/shared/telemetryFormat';

interface ChatViewProps {
  workspaceId: string;
  authToken: string | null;
  databaseConfigured: boolean;
  voiceProfile: VoiceProfileRecord;
  onOpenCalibrationModal: () => void;
  onApproveAndLockVoice: () => void;
  onSendToStudio: (handoff: SoloToMultiHandoff) => void;
  onRecordCycle?: (cycle?: CycleTelemetry | null) => void;
  onNotify: (msg: string) => void;
}

const LOCAL_CHAT_STORAGE_PREFIX = 'editorial_studio_chat_sessions_v1_';

const MODEL_OPTIONS: Array<{ id: ChatModelId; label: string; hint: string }> = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', hint: 'Fast routine drafting' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon', hint: 'Deep reasoning & synthesis' },
];

const THINKING_OPTIONS: Array<{ id: ChatThinkingLevel; label: string }> = [
  { id: 'LOW', label: 'Low' },
  { id: 'MEDIUM', label: 'Medium' },
  { id: 'HIGH', label: 'High' },
  { id: 'XHIGH', label: 'X-High' },
];

function formatModelLabel(model?: ChatModelId | null): string {
  return model === 'gemini-4-neon' ? 'Gemini 4 Neon' : 'Gemini 4 Hydrogen';
}

function formatThinkingLabel(level?: ChatThinkingLevel | null): string {
  switch (level) {
    case 'XHIGH':
      return 'X-High';
    case 'HIGH':
      return 'High';
    case 'MEDIUM':
      return 'Medium';
    default:
      return 'Low';
  }
}

interface ThinkingAccordionProps {
  steps: ThoughtStep[];
  elapsedMs: number;
  isStreaming: boolean;
  activeStepLabel: string;
}

function ThinkingAnalysisAccordion({
  steps,
  elapsedMs,
  isStreaming,
  activeStepLabel,
}: ThinkingAccordionProps) {
  const [expanded, setExpanded] = useState(false);

  if (steps.length === 0 && !isStreaming) return null;

  const displayLabel = isStreaming
    ? activeStepLabel || steps.find((s) => s.status === 'active')?.label || 'Working...'
    : 'Thinking & Analysis';

  const durationSec = `${(Math.max(100, elapsedMs) / 1000).toFixed(1)}s`;

  return (
    <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-inset)] overflow-hidden studio-transition">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-surface)]/60 studio-transition cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {expanded ? (
            <span className="font-display text-[12px] font-semibold text-[var(--ink-primary)] truncate">
              Thinking &amp; Analysis
            </span>
          ) : (
            <>
              {isStreaming && (
                <span className="inline-flex items-center gap-1 shrink-0" aria-hidden="true">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-primary)] studio-thinking-dot studio-thinking-dot-1" />
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-primary)] studio-thinking-dot studio-thinking-dot-2" />
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-primary)] studio-thinking-dot studio-thinking-dot-3" />
                </span>
              )}
              <span className="text-[12px] font-medium text-[var(--ink-secondary)] truncate">
                {displayLabel}
              </span>
            </>
          )}
        </div>

        <span className="inline-flex items-center gap-1.5 shrink-0 font-mono text-[11px] tabular-nums text-[var(--ink-muted)]">
          <span>{durationSec}</span>
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5 text-[var(--ink-secondary)]" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-[var(--ink-secondary)]" />
          )}
        </span>
      </button>

      {expanded && (
        <div className="px-4 pb-3.5 pt-2.5 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]/70">
          <ol className="flex flex-col">
            {steps.map((step, index) => {
              const isLast = index === steps.length - 1;
              const isDone = step.status === 'completed';
              const isActive = step.status === 'active';

              return (
                <li key={step.id} className="flex gap-3">
                  <div className="flex flex-col items-center shrink-0">
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                        isDone
                          ? 'bg-[var(--accent-primary)] text-white'
                          : isActive
                            ? 'border-2 border-[var(--accent-primary)] bg-[var(--bg-surface)]'
                            : 'border border-[var(--border-control)] bg-[var(--bg-surface)]'
                      }`}
                    >
                      {isDone ? (
                        <Check className="w-2.5 h-2.5 stroke-[2.5]" />
                      ) : isActive ? (
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-primary)]" />
                      ) : null}
                    </span>

                    {!isLast && (
                      <span
                        aria-hidden="true"
                        className={`w-[1.5px] flex-1 min-h-[14px] ${
                          isDone
                            ? 'bg-[var(--accent-primary)]'
                            : isActive
                              ? 'bg-[var(--accent-primary)]/50'
                              : 'bg-[var(--border-hairline)]'
                        }`}
                      />
                    )}
                  </div>

                  <div className={`flex flex-col gap-0.5 min-w-0 ${!isLast ? 'pb-3.5' : 'pb-0.5'}`}>
                    <span
                      className={`text-[12px] leading-[17px] font-bold ${
                        isDone || isActive
                          ? 'text-[var(--ink-primary)]'
                          : 'text-[var(--ink-muted)]'
                      }`}
                    >
                      {step.label}
                    </span>
                    <p className="text-[12px] leading-[17px] text-[var(--ink-secondary)]">
                      {step.summary}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}

export default function ChatView({
  workspaceId,
  authToken,
  databaseConfigured,
  voiceProfile,
  onOpenCalibrationModal,
  onApproveAndLockVoice,
  onSendToStudio,
  onRecordCycle,
  onNotify,
}: ChatViewProps) {
  const [sessions, setSessions] = useState<ChatSessionRecord[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [loadingSessions, setLoadingSessions] = useState(true);

  const [selectedModel, setSelectedModel] = useState<ChatModelId>('gemini-4-hydrogen');
  const [selectedThinking, setSelectedThinking] = useState<ChatThinkingLevel>('LOW');
  const [selectorOpen, setSelectorOpen] = useState(false);

  const [promptInput, setPromptInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamSteps, setStreamSteps] = useState<ThoughtStep[]>([]);
  const [streamActiveLabel, setStreamActiveLabel] = useState('');
  const [streamElapsedMs, setStreamElapsedMs] = useState(0);
  const [streamAnswer, setStreamAnswer] = useState('');
  const [pendingUserPrompt, setPendingUserPrompt] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<{ message: string; retryPrompt: string } | null>(
    null
  );

  const abortRef = useRef<AbortController | null>(null);
  const selectorRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId]
  );

  // Close selector menu on outside click or Escape
  useEffect(() => {
    if (!selectorOpen) return;
    const onDown = (e: MouseEvent) => {
      if (selectorRef.current && !selectorRef.current.contains(e.target as Node)) {
        setSelectorOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectorOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [selectorOpen]);

  // Hydrate persisted sessions
  useEffect(() => {
    let cancelled = false;
    const storageKey = `${LOCAL_CHAT_STORAGE_PREFIX}${workspaceId}`;

    const readLocal = (): ChatSessionRecord[] => {
      try {
        const raw = localStorage.getItem(storageKey);
        if (!raw) return [];
        const parsed = JSON.parse(raw) as unknown;
        return Array.isArray(parsed) ? (parsed as ChatSessionRecord[]) : [];
      } catch {
        return [];
      }
    };

    const hydrate = async () => {
      setLoadingSessions(true);
      const localSessions = readLocal();
      if (!databaseConfigured) {
        if (!cancelled) {
          setSessions(localSessions);
          setActiveSessionId(localSessions[0]?.id ?? null);
          setLoadingSessions(false);
        }
        return;
      }

      try {
        const res = await fetch('/api/v1/chat', {
          headers: buildAuthHeaders(authToken),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          schemaReady?: boolean;
          sessions?: ChatSessionRecord[];
        } | null;

        if (cancelled) return;
        if (res.ok && data?.ok && data.schemaReady && Array.isArray(data.sessions)) {
          const list = data.sessions;
          setSessions(list);
          setActiveSessionId(list[0]?.id ?? null);
        } else {
          setSessions(localSessions);
          setActiveSessionId(localSessions[0]?.id ?? null);
        }
      } catch {
        if (!cancelled) {
          setSessions(localSessions);
          setActiveSessionId(localSessions[0]?.id ?? null);
        }
      } finally {
        if (!cancelled) setLoadingSessions(false);
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [workspaceId, authToken, databaseConfigured]);

  // Persist sessions locally as fallback cache
  useEffect(() => {
    if (loadingSessions) return;
    try {
      localStorage.setItem(
        `${LOCAL_CHAT_STORAGE_PREFIX}${workspaceId}`,
        JSON.stringify(sessions.slice(0, 15))
      );
    } catch {
      // Ignore quota errors
    }
  }, [sessions, workspaceId, loadingSessions]);

  // Scroll cleanly on new messages
  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeSession?.messages.length, streamAnswer, streaming]);

  // Live elapsed timer during thinking/streaming
  useEffect(() => {
    if (!streaming) {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }
    const started = performance.now();
    timerRef.current = window.setInterval(() => {
      setStreamElapsedMs(Math.round(performance.now() - started));
    }, 100);
    return () => {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [streaming]);

  const handleStopStream = () => {
    abortRef.current?.abort();
  };

  const startNewThread = () => {
    if (streaming) return;
    setActiveSessionId(null);
    setStreamError(null);
    setStreamAnswer('');
    setStreamSteps([]);
    composerRef.current?.focus();
  };

  const handleDeleteThread = async (sessionId: string) => {
    if (streaming) return;
    setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    if (activeSessionId === sessionId) {
      setActiveSessionId(null);
    }
    if (databaseConfigured && !sessionId.startsWith('cs_')) {
      try {
        await fetch(`/api/v1/chat?sessionId=${encodeURIComponent(sessionId)}`, {
          method: 'DELETE',
          headers: buildAuthHeaders(authToken),
        });
      } catch {
        // Non-blocking
      }
    }
  };

  const submitPrompt = async (rawPrompt: string) => {
    const cleanPrompt = rawPrompt.trim();
    if (!cleanPrompt || streaming) return;

    setStreamError(null);
    setPromptInput('');
    setStreaming(true);
    setPendingUserPrompt(cleanPrompt);
    setStreamAnswer('');
    setStreamElapsedMs(0);
    const initialSteps = buildDynamicInitialSteps(cleanPrompt, {
      olderTurnCount:
        (activeSession?.messages.length ?? 0) > 8
          ? (activeSession?.messages.length ?? 0) - 6
          : 0,
      thinkingLabel: formatThinkingLabel(selectedThinking),
    });
    setStreamActiveLabel(initialSteps[0]?.label || `Reasoning (${formatThinkingLabel(selectedThinking)})...`);
    setStreamSteps(initialSteps);

    const controller = new AbortController();
    abortRef.current = controller;

    const existingMessages = activeSession?.messages ?? [];
    const historyPayload = existingMessages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => ({ role: m.role, content: m.content }));

    try {
      const res = await fetch('/api/v1/chat', {
        method: 'POST',
        headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
        signal: controller.signal,
        body: JSON.stringify({
          sessionId: activeSession?.id,
          sessionTitle: activeSession?.title,
          message: cleanPrompt,
          history: historyPayload,
          rollingSummary: activeSession?.rollingSummary,
          model: selectedModel,
          thinkingLevel: selectedThinking,
          voiceProfile,
        }),
      });

      if (!res.ok || !res.body) {
        const errData = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errData?.error || `Chat request failed (HTTP ${res.status}).`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      type DoneSsePayload = {
        session: ChatSessionRecord;
        userMessage: ChatMessageRecord;
        assistantMessage: ChatMessageRecord;
        telemetry?: CycleTelemetry;
      };
      let completedPayload: DoneSsePayload | null = null;
      let sseErrorMessage: string | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

        let sepIdx: number;
        while ((sepIdx = buffer.indexOf('\n\n')) !== -1) {
          const rawBlock = buffer.slice(0, sepIdx);
          buffer = buffer.slice(sepIdx + 2);

          let eventName = 'message';
          const dataLines: string[] = [];
          for (const line of rawBlock.split('\n')) {
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trim());
            }
          }
          if (dataLines.length === 0) continue;

          try {
            const payload = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
            if (eventName === 'step') {
              if (Array.isArray(payload.steps)) {
                setStreamSteps(payload.steps as ThoughtStep[]);
              }
              if (typeof payload.activeLabel === 'string') {
                setStreamActiveLabel(payload.activeLabel);
              }
              if (typeof payload.elapsedMs === 'number') {
                setStreamElapsedMs(payload.elapsedMs);
              }
            } else if (eventName === 'token' && typeof payload.delta === 'string') {
              setStreamAnswer((prev) => prev + payload.delta);
            } else if (eventName === 'telemetry' && payload.cycle) {
              onRecordCycle?.(payload.cycle as CycleTelemetry);
            } else if (eventName === 'done') {
              completedPayload = payload as unknown as DoneSsePayload;
            } else if (eventName === 'error' && typeof payload.message === 'string') {
              sseErrorMessage = payload.message;
            }
          } catch {
            // Ignore partial/malformed SSE chunk
          }
        }
      }

      if (sseErrorMessage) {
        throw new Error(sseErrorMessage);
      }

      const finalDone = completedPayload;
      if (finalDone?.session) {
        const nextSession = finalDone.session;
        setSessions((prev) => {
          const base = prev.find((s) => s.id === nextSession.id);
          // When DB fallback returns only the new turn messages, merge cleanly onto base messages
          const mergedMessages =
            nextSession.messages.length >= (base?.messages.length ?? 0) + 2
              ? nextSession.messages
              : [...(base?.messages ?? []), finalDone.userMessage, finalDone.assistantMessage];

          const merged: ChatSessionRecord = {
            ...nextSession,
            messages: mergedMessages,
          };
          return [merged, ...prev.filter((s) => s.id !== merged.id && s.id !== activeSession?.id)];
        });
        setActiveSessionId(nextSession.id);
      }
    } catch (err) {
      const isAborted =
        controller.signal.aborted || (err instanceof Error && err.name === 'AbortError');
      if (isAborted) {
        const nowIso = new Date().toISOString();
        const fallbackId = activeSession?.id || `cs_${Date.now()}`;
        const stoppedUser: ChatMessageRecord = {
          id: `cm_u_${Date.now()}`,
          sessionId: fallbackId,
          role: 'user',
          content: cleanPrompt,
          createdAtIso: nowIso,
        };
        const stoppedAssistant: ChatMessageRecord = {
          id: `cm_a_${Date.now() + 1}`,
          sessionId: fallbackId,
          role: 'assistant',
          content: streamAnswer,
          model: selectedModel,
          thinkingLevel: selectedThinking,
          thoughtSteps: streamSteps.map((s) =>
            s.status === 'active'
              ? { ...s, status: 'completed', summary: 'Stopped before completion.' }
              : s
          ),
          durationMs: streamElapsedMs,
          stopped: true,
          createdAtIso: nowIso,
        };
        setSessions((prev) => {
          const existing = prev.find((s) => s.id === fallbackId);
          const next: ChatSessionRecord = existing
            ? {
                ...existing,
                messages: [...existing.messages, stoppedUser, stoppedAssistant],
                updatedAtIso: nowIso,
              }
            : {
                id: fallbackId,
                workspaceId,
                title: cleanPrompt.slice(0, 64),
                voiceProfileId: voiceProfile.id,
                lockedVoiceName: voiceProfile.name,
                activeModel: selectedModel,
                activeThinkingLevel: selectedThinking,
                messages: [stoppedUser, stoppedAssistant],
                createdAtIso: nowIso,
                updatedAtIso: nowIso,
              };
          return [next, ...prev.filter((s) => s.id !== next.id)];
        });
        setActiveSessionId(fallbackId);
      } else {
        setStreamError({
          message: err instanceof Error ? err.message : 'Unable to complete response.',
          retryPrompt: cleanPrompt,
        });
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
      setPendingUserPrompt(null);
      setStreamAnswer('');
    }
  };

  const handleSendToStudio = (assistantText: string) => {
    const cleanText = assistantText.trim();
    if (!cleanText) return;
    onSendToStudio({
      id: `chat_handoff_${Date.now()}`,
      sourceTitle: activeSession?.title || 'Draft from Chat',
      sourceText: cleanText,
      preselectCarousel: false,
    });
    onNotify('Loaded chat draft into Studio.');
  };

  const messages = activeSession?.messages ?? [];
  const adaptiveVoice = voiceProfile.voiceProfileJson;
  const calibrationContextRows = [
    adaptiveVoice.starterAnswers.primaryNiche
      ? { label: 'Niche', value: adaptiveVoice.starterAnswers.primaryNiche }
      : null,
    adaptiveVoice.starterAnswers.targetReader
      ? { label: 'Audience', value: adaptiveVoice.starterAnswers.targetReader }
      : null,
    adaptiveVoice.dimensions.stanceSkepticism
      ? { label: 'Tone', value: adaptiveVoice.dimensions.stanceSkepticism }
      : null,
    adaptiveVoice.dimensions.structureCadence
      ? { label: 'Pacing', value: adaptiveVoice.dimensions.structureCadence }
      : null,
    voiceProfile.bannedTerms.length > 0
      ? { label: 'Avoid', value: voiceProfile.bannedTerms.join(', ') }
      : null,
  ].filter((row): row is { label: string; value: string } => Boolean(row));

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[var(--bg-canvas)]">
      {/* Sub-header strip: Voice Tuning State + Calibration / Lock + Thread Actions */}
      <div className="shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[var(--accent-primary)]/35 bg-[var(--accent-tint)] text-[var(--accent-tint-ink)] text-[12px] font-bold truncate">
            {voiceProfile.voiceLocked ? (
              <Lock className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
            ) : (
              <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
            )}
            <span className="truncate">
              {voiceProfile.voiceLocked
                ? `Locked: ${voiceProfile.name}`
                : `Tuning Tone: ${voiceProfile.name}`}
            </span>
          </span>
          <button
            type="button"
            onClick={onOpenCalibrationModal}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[12px] font-bold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-inset)] studio-transition cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Calibration Fields</span>
          </button>
          <button
            type="button"
            onClick={onApproveAndLockVoice}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[12px] font-bold studio-transition cursor-pointer"
          >
            <Lock className="w-3 h-3" />
            <span>Approve &amp; Lock Voice</span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {sessions.length > 0 && (
            <div className="hidden sm:flex items-center gap-1.5">
              <label htmlFor="chat-thread-select" className="sr-only">
                Select thread
              </label>
              <select
                id="chat-thread-select"
                value={activeSession?.id || ''}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setActiveSessionId(nextId || null);
                  setStreamError(null);
                  const found = sessions.find((s) => s.id === nextId);
                  if (found) {
                    setSelectedModel(found.activeModel);
                    setSelectedThinking(found.activeThinkingLevel);
                  }
                }}
                disabled={streaming}
                className="h-8 max-w-[200px] px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[12px] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
              >
                <option value="">New Thread</option>
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
              {activeSession && (
                <button
                  type="button"
                  onClick={() => void handleDeleteThread(activeSession.id)}
                  disabled={streaming}
                  aria-label="Delete current thread"
                  className="inline-flex items-center justify-center w-8 h-8 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-muted)] hover:text-[var(--status-error)] hover:bg-[var(--bg-inset)] cursor-pointer disabled:opacity-45"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={startNewThread}
            disabled={streaming}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[12px] font-bold text-[var(--ink-primary)] hover:bg-[var(--bg-inset)] studio-transition cursor-pointer disabled:opacity-45"
          >
            <MessageSquarePlus className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
            <span>New Thread</span>
          </button>
        </div>
      </div>

      {/* Scrollable Message Canvas */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 lg:px-8 py-6">
        <div className="max-w-3xl mx-auto flex flex-col gap-6">
          {messages.length === 0 && !streaming && !pendingUserPrompt && (
            <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 flex flex-col gap-4">
              <div>
                <h2 className="font-display text-[20px] leading-[26px] font-semibold text-[var(--ink-primary)]">
                  Editorial Chat &amp; Deep Tone Tuning
                </h2>
                <p className="mt-1 text-[14px] leading-[21px] text-[var(--ink-secondary)]">
                  Refine your tone rules, explore angles, or paste public links for attributed commentary without re-entering calibration fields. When you&apos;re happy with the voice, click Approve &amp; Lock Voice above.
                </p>
                {(adaptiveVoice.styleSummary || calibrationContextRows.length > 0) && (
                  <p className="mt-2.5 text-[12px] leading-[18px] text-[var(--ink-secondary)] border-l-2 border-[var(--accent-primary)] pl-3">
                    {adaptiveVoice.styleSummary ||
                      `Active voice context: ${calibrationContextRows
                        .map((r) => `${r.label} — ${r.value}`)
                        .join(' · ')}`}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                {[
                  'Make my hooks sharper and cut any cautious hedging.',
                  'Draft a LinkedIn take + X post from my angle notes.',
                  'Suggest 3 contrarian angles for my target audience this week.',
                ].map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => void submitPrompt(starter)}
                    className="px-3 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] hover:border-[var(--accent-primary)] text-[12px] font-medium text-[var(--ink-primary)] text-left studio-transition cursor-pointer"
                  >
                    {starter}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex flex-col items-end gap-1">
                  <span className="text-[11px] font-bold text-[var(--ink-secondary)]">You</span>
                  <div className="rounded-md bg-[var(--accent-button)] text-white px-4 py-2.5 max-w-[85%] text-[14px] leading-[21px] whitespace-pre-wrap">
                    {msg.content}
                  </div>
                </div>
              );
            }

            return (
              <div key={msg.id} className="flex flex-col items-start gap-2.5">
                <span className="text-[11px] font-bold text-[var(--ink-secondary)]">
                  Editorial Studio
                </span>

                {msg.thoughtSteps && msg.thoughtSteps.length > 0 && (
                  <div className="w-full">
                    <ThinkingAnalysisAccordion
                      steps={msg.thoughtSteps}
                      elapsedMs={msg.durationMs ?? 0}
                      isStreaming={false}
                      activeStepLabel="Completed"
                    />
                  </div>
                )}

                {msg.content.trim() && (
                  <div className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3.5 text-[14px] leading-[22px] text-[var(--ink-primary)] whitespace-pre-wrap">
                    {msg.content}
                  </div>
                )}

                {msg.stopped && (
                  <div className="w-full flex items-center justify-between gap-3 rounded border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-3 py-2 text-[12px] text-[var(--status-warning)]">
                    <span>Response stopped before completion — your prompt is preserved.</span>
                    <button
                      type="button"
                      onClick={() => {
                        const prevUser = messages
                          .slice(0, messages.indexOf(msg))
                          .reverse()
                          .find((m) => m.role === 'user');
                        if (prevUser) void submitPrompt(prevUser.content);
                      }}
                      className="inline-flex items-center gap-1 font-bold underline cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Retry</span>
                    </button>
                  </div>
                )}

                <div className="w-full flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
                  <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                    {msg.model && <span>{formatModelLabel(msg.model)}</span>}
                    {msg.thinkingLevel && <span>· {formatThinkingLabel(msg.thinkingLevel)}</span>}
                    {typeof msg.durationMs === 'number' && msg.durationMs > 0 && (
                      <span>· {formatDurationMs(msg.durationMs)}</span>
                    )}
                    {((msg.tokensIn ?? 0) > 0 || (msg.tokensOut ?? 0) > 0) && (
                      <span>
                        · {((msg.tokensIn ?? 0) + (msg.tokensOut ?? 0) + (msg.thoughtTokens ?? 0)).toLocaleString()} tok
                      </span>
                    )}
                    {typeof msg.costUsd === 'number' && msg.costUsd > 0 && (
                      <span>
                        · {formatUsd(msg.costUsd)} / {formatInr(msg.costInr ?? msg.costUsd * 85.5)}
                      </span>
                    )}
                  </div>

                  {msg.content.trim() && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(msg.content);
                          onNotify('Copied response to clipboard.');
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-inset)] font-bold studio-transition cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPromptInput('Tighten this for X under 280 characters without losing the core claim.');
                          composerRef.current?.focus();
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-inset)] font-bold studio-transition cursor-pointer"
                      >
                        <span>Refine</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSendToStudio(msg.content)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--accent-primary)]/40 bg-[var(--accent-tint)] text-[var(--accent-tint-ink)] hover:opacity-90 font-bold studio-transition cursor-pointer"
                      >
                        <span>Send to Studio</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* Active Streaming Turn */}
          {(streaming || pendingUserPrompt) && (
            <div className="flex flex-col gap-4">
              {pendingUserPrompt && (
                <div className="flex flex-col items-end gap-1">
                  <span className="text-[11px] font-bold text-[var(--ink-secondary)]">You</span>
                  <div className="rounded-md bg-[var(--accent-button)] text-white px-4 py-2.5 max-w-[85%] text-[14px] leading-[21px] whitespace-pre-wrap">
                    {pendingUserPrompt}
                  </div>
                </div>
              )}

              <div className="flex flex-col items-start gap-2.5">
                <span className="text-[11px] font-bold text-[var(--ink-secondary)]">
                  Editorial Studio
                </span>

                <div className="w-full">
                  <ThinkingAnalysisAccordion
                    steps={streamSteps}
                    elapsedMs={streamElapsedMs}
                    isStreaming={streaming}
                    activeStepLabel={streamActiveLabel}
                  />
                </div>

                {streamAnswer && (
                  <div className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3.5 text-[14px] leading-[22px] text-[var(--ink-primary)] whitespace-pre-wrap">
                    {streamAnswer}
                  </div>
                )}
              </div>
            </div>
          )}

          {streamError && (
            <div className="rounded border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-4 py-3 flex items-center justify-between gap-3 text-[13px] text-[var(--status-error)]">
              <div className="flex items-start gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{streamError.message}</span>
              </div>
              <button
                type="button"
                onClick={() => void submitPrompt(streamError.retryPrompt)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-current font-bold text-[12px] shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>
      </div>

      {/* Bottom Composer Bar */}
      <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 lg:px-8 py-4 shrink-0">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitPrompt(promptInput);
          }}
          className="max-w-3xl mx-auto"
        >
          <div className="rounded-md border border-[var(--border-control)] bg-[var(--bg-elevated)] p-2.5 flex flex-col gap-2 focus-within:border-[var(--accent-primary)] studio-transition">
            <textarea
              ref={composerRef}
              rows={2}
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (!streaming) void submitPrompt(promptInput);
                }
              }}
              aria-label="Message Editorial Studio"
              placeholder="Paste a public link, brainstorm an angle, or refine your tone rules..."
              className="w-full border-0 bg-transparent px-1.5 py-1 text-[14px] leading-[21px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:ring-0 resize-none"
            />

            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--border-hairline)]">
              {/* Bottom-Left: Model · Thinking Selector */}
              <div className="relative" ref={selectorRef}>
                <button
                  type="button"
                  disabled={streaming}
                  onClick={() => setSelectorOpen((v) => !v)}
                  aria-expanded={selectorOpen}
                  aria-label="Select model and thinking level"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-inset)] text-[12px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] studio-transition cursor-pointer disabled:opacity-50"
                >
                  <span className="font-bold text-[var(--ink-primary)]">
                    {formatModelLabel(selectedModel)}
                  </span>
                  <span className="text-[var(--ink-muted)]">·</span>
                  <span>{formatThinkingLabel(selectedThinking)}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
                </button>

                {selectorOpen && (
                  <div
                    role="dialog"
                    aria-label="Model and thinking options"
                    className="absolute left-0 bottom-full mb-2 w-72 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] dark:bg-[var(--bg-surface)] studio-modal-shadow z-40 p-3 flex flex-col gap-3"
                  >
                    <div className="flex flex-col gap-1">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">
                        Model
                      </span>
                      {MODEL_OPTIONS.map((opt) => {
                        const active = selectedModel === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setSelectedModel(opt.id);
                            }}
                            className={`w-full px-2.5 py-1.5 rounded text-left flex items-center justify-between gap-2 studio-transition cursor-pointer ${
                              active
                                ? 'bg-[var(--accent-tint)] text-[var(--accent-tint-ink)]'
                                : 'hover:bg-[var(--bg-inset)] text-[var(--ink-primary)]'
                            }`}
                          >
                            <div className="flex flex-col">
                              <span className="text-[12px] font-bold">{opt.label}</span>
                              <span className="text-[11px] text-[var(--ink-secondary)]">
                                {opt.hint}
                              </span>
                            </div>
                            {active && (
                              <Check className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <div className="border-t border-[var(--border-hairline)] pt-2.5 flex flex-col gap-1.5">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">
                        Thinking Depth
                      </span>
                      <div className="grid grid-cols-4 gap-1">
                        {THINKING_OPTIONS.map((lvl) => {
                          const active = selectedThinking === lvl.id;
                          return (
                            <button
                              key={lvl.id}
                              type="button"
                              onClick={() => {
                                setSelectedThinking(lvl.id);
                                setSelectorOpen(false);
                              }}
                              className={`px-2 py-1.5 rounded text-[11px] font-bold border studio-transition cursor-pointer ${
                                active
                                  ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)] text-[var(--accent-tint-ink)]'
                                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                              }`}
                            >
                              {lvl.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Bottom-Right: Send / Stop Button */}
              {streaming ? (
                <button
                  type="button"
                  onClick={handleStopStream}
                  aria-label="Stop response"
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[12px] font-bold studio-transition cursor-pointer shrink-0"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!promptInput.trim()}
                  aria-label="Send message"
                  className="inline-flex items-center justify-center w-8 h-8 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white disabled:opacity-45 studio-transition cursor-pointer shrink-0"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
