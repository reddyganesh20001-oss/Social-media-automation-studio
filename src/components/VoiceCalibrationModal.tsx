'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ClipboardPaste,
  FileUp,
  Loader2,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  X,
} from 'lucide-react';
import type { CycleTelemetry, UsageLogSummary, VoiceProfileRecord } from '@/shared/contracts';
import { buildAuthHeaders } from '@/lib/auth/clientAuth';
import {
  extractBannedTermsFromPetPeeves,
  formatStyleSummaryBullets,
} from '@/server/solo/voiceDefaults';

interface VoiceCalibrationModalProps {
  open: boolean;
  voiceProfile: VoiceProfileRecord;
  databaseConfigured: boolean;
  schemaReady: boolean;
  authToken?: string | null;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onClose: () => void;
  onApprovedAndLocked?: () => void;
  onOpenDeepChat?: () => void;
  onUpdateVoiceProfile: (next: VoiceProfileRecord) => void;
  onAppendUsage: (entry?: UsageLogSummary['recent'][number] | null) => void;
  onRecordCycle?: (cycle?: CycleTelemetry | null) => void;
  onNotify: (msg: string) => void;
}

type MobileTab = 'calibrate' | 'sample';
type IngestMode = 'paste' | 'file' | 'clipboard';

const TONE_QUICK_OPTIONS = ['Direct', 'Analytical', 'Candid', 'Conversational', 'Warm'];
const PACING_QUICK_OPTIONS = [
  'Short punchy lines',
  'Compact paragraphs',
  'Story-led opening',
  'Takeaways + caveats',
];

function toggleDescriptor(current: string, option: string): string {
  const parts = current
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const exists = parts.some((p) => p.toLowerCase() === option.toLowerCase());
  if (exists) {
    return parts.filter((p) => p.toLowerCase() !== option.toLowerCase()).join(', ');
  }
  return [...parts, option].join(', ');
}

function hasDescriptor(current: string, option: string): boolean {
  return current
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .includes(option.toLowerCase());
}

export default function VoiceCalibrationModal({
  open,
  voiceProfile,
  databaseConfigured,
  schemaReady,
  authToken,
  theme = 'light',
  onToggleTheme,
  onClose,
  onApprovedAndLocked,
  onOpenDeepChat,
  onUpdateVoiceProfile,
  onAppendUsage,
  onRecordCycle,
  onNotify,
}: VoiceCalibrationModalProps) {
  const adaptive = voiceProfile.voiceProfileJson;
  const [mobileTab, setMobileTab] = useState<MobileTab>('calibrate');

  // Structured fields — empty by default until user enters inputs or past posts
  const [nicheInput, setNicheInput] = useState(adaptive.starterAnswers.primaryNiche || '');
  const [audienceInput, setAudienceInput] = useState(adaptive.starterAnswers.targetReader || '');
  const [toneInput, setToneInput] = useState(adaptive.dimensions.stanceSkepticism || '');
  const [pacingInput, setPacingInput] = useState(adaptive.dimensions.structureCadence || '');

  // Phrases to Avoid — hidden completely unless user opens or has items
  const [showAvoidField, setShowAvoidField] = useState(
    () =>
      voiceProfile.bannedTerms.length > 0 ||
      Boolean(adaptive.starterAnswers.petPeeves?.trim())
  );
  const [avoidInput, setAvoidInput] = useState(() => {
    if (adaptive.starterAnswers.petPeeves?.trim()) {
      return adaptive.starterAnswers.petPeeves.trim();
    }
    if (voiceProfile.bannedTerms.length > 0) {
      return voiceProfile.bannedTerms.join(', ');
    }
    return '';
  });

  // Sample posts dropzone state
  const [ingestMode, setIngestMode] = useState<IngestMode>('paste');
  const [rawPostsText, setRawPostsText] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wasOpenRef = useRef(false);
  const hydratedProfileIdRef = useRef<string | null>(null);

  // Sync local field buffers only when modal opens or switches workspace profile
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    const openedJustNow = !wasOpenRef.current;
    const profileSwitched = hydratedProfileIdRef.current !== voiceProfile.id;
    if (!openedJustNow && !profileSwitched) return;

    wasOpenRef.current = true;
    hydratedProfileIdRef.current = voiceProfile.id;

    setNicheInput(adaptive.starterAnswers.primaryNiche || '');
    setAudienceInput(adaptive.starterAnswers.targetReader || '');
    setToneInput(adaptive.dimensions.stanceSkepticism || '');
    setPacingInput(adaptive.dimensions.structureCadence || '');
    const nextAvoid =
      adaptive.starterAnswers.petPeeves?.trim() ||
      (voiceProfile.bannedTerms.length > 0 ? voiceProfile.bannedTerms.join(', ') : '');
    setAvoidInput(nextAvoid);
    setShowAvoidField(Boolean(nextAvoid) || voiceProfile.bannedTerms.length > 0);
    setError(null);
  }, [
    open,
    voiceProfile.id,
    adaptive.starterAnswers.primaryNiche,
    adaptive.starterAnswers.targetReader,
    adaptive.starterAnswers.petPeeves,
    adaptive.dimensions.stanceSkepticism,
    adaptive.dimensions.structureCadence,
    voiceProfile.bannedTerms,
  ]);

  const isDirtyFields =
    nicheInput.trim() !== (adaptive.starterAnswers.primaryNiche || '').trim() ||
    audienceInput.trim() !== (adaptive.starterAnswers.targetReader || '').trim() ||
    toneInput.trim() !== (adaptive.dimensions.stanceSkepticism || '').trim() ||
    pacingInput.trim() !== (adaptive.dimensions.structureCadence || '').trim() ||
    avoidInput.trim() !==
      (
        adaptive.starterAnswers.petPeeves?.trim() ||
        (voiceProfile.bannedTerms.length > 0 ? voiceProfile.bannedTerms.join(', ') : '')
      ).trim();

  // Debounced auto-save whenever user edits any voice calibration field
  useEffect(() => {
    if (!open || !isDirtyFields || busy) return;
    const starterPayload = {
      primaryNiche: nicheInput.trim(),
      targetReader: audienceInput.trim(),
      petPeeves: avoidInput.trim(),
    };
    const dimsPayload = {
      ...adaptive.dimensions,
      stanceSkepticism: toneInput.trim(),
      structureCadence: pacingInput.trim(),
      tabooBoundaries: avoidInput.trim(),
    };
    const bannedPayload = extractBannedTermsFromPetPeeves(avoidInput.trim());

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await fetch('/api/v1/solo/voice', {
            method: 'POST',
            headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              action: 'save',
              starterAnswers: starterPayload,
              dimensions: dimsPayload,
              bannedTerms: bannedPayload,
              voiceProfile: !databaseConfigured || !schemaReady ? voiceProfile : undefined,
            }),
          });
          const data = (await res.json().catch(() => null)) as {
            ok?: boolean;
            voiceProfile?: VoiceProfileRecord;
          } | null;
          if (res.ok && data?.ok && data.voiceProfile) {
            onUpdateVoiceProfile(data.voiceProfile);
          }
        } catch {
          // Non-fatal auto-save retry on next edit or close
        }
      })();
    }, 550);

    return () => window.clearTimeout(timer);
  }, [
    open,
    isDirtyFields,
    busy,
    nicheInput,
    audienceInput,
    toneInput,
    pacingInput,
    avoidInput,
    adaptive.dimensions,
    authToken,
    databaseConfigured,
    schemaReady,
    voiceProfile,
    onUpdateVoiceProfile,
  ]);

  const flushAndClose = () => {
    if (isDirtyFields && !busy) {
      const starterPayload = {
        primaryNiche: nicheInput.trim(),
        targetReader: audienceInput.trim(),
        petPeeves: avoidInput.trim(),
      };
      const dimsPayload = {
        ...adaptive.dimensions,
        stanceSkepticism: toneInput.trim(),
        structureCadence: pacingInput.trim(),
        tabooBoundaries: avoidInput.trim(),
      };
      const bannedPayload = extractBannedTermsFromPetPeeves(avoidInput.trim());

      void fetch('/api/v1/solo/voice', {
        method: 'POST',
        keepalive: true,
        headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'save',
          starterAnswers: starterPayload,
          dimensions: dimsPayload,
          bannedTerms: bannedPayload,
          voiceProfile: !databaseConfigured || !schemaReady ? voiceProfile : undefined,
        }),
      })
        .then((res) => res.json().catch(() => null))
        .then((data: { ok?: boolean; voiceProfile?: VoiceProfileRecord } | null) => {
          if (data?.ok && data.voiceProfile) {
            onUpdateVoiceProfile(data.voiceProfile);
          }
        })
        .catch(() => {});
    }
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') flushAndClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!open) return null;

  const callVoicePost = async (payload: Record<string, unknown>) => {
    const res = await fetch('/api/v1/solo/voice', {
      method: 'POST',
      headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        ...payload,
        voiceProfile: !databaseConfigured || !schemaReady ? voiceProfile : undefined,
      }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      voiceProfile?: VoiceProfileRecord;
      usageEntry?: UsageLogSummary['recent'][number];
      telemetry?: CycleTelemetry;
      postsAnalyzed?: number;
      error?: string;
    } | null;

    if (!res.ok || !data?.ok || !data.voiceProfile) {
      throw new Error(data?.error || `Voice calibration failed (HTTP ${res.status}).`);
    }

    onUpdateVoiceProfile(data.voiceProfile);
    if (data.usageEntry) onAppendUsage(data.usageEntry);
    if (data.telemetry) onRecordCycle?.(data.telemetry);
    return data;
  };

  const currentStarterPayload = {
    primaryNiche: nicheInput.trim(),
    targetReader: audienceInput.trim(),
    petPeeves: avoidInput.trim(),
  };

  const currentDimensionsPayload = {
    ...adaptive.dimensions,
    stanceSkepticism: toneInput.trim(),
    structureCadence: pacingInput.trim(),
    tabooBoundaries: avoidInput.trim(),
  };

  const currentBannedTerms = extractBannedTermsFromPetPeeves(avoidInput.trim());

  const hasInputs = Boolean(
    nicheInput.trim() ||
      audienceInput.trim() ||
      toneInput.trim() ||
      pacingInput.trim() ||
      rawPostsText.trim()
  );

  const hasSample = Boolean(adaptive.liveSamplePost.trim());

  const summaryBullets =
    adaptive.styleSummary.trim() || hasInputs
      ? formatStyleSummaryBullets(
          adaptive.styleSummary,
          currentDimensionsPayload,
          currentStarterPayload
        )
      : [];

  const handleClipboardPaste = async () => {
    setError(null);
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        setError('Clipboard appears empty. Paste 3–12 past posts below instead.');
        return;
      }
      setRawPostsText(clip);
      setIngestMode('clipboard');
    } catch {
      setError('Clipboard permission blocked—paste directly into the box instead.');
      setIngestMode('paste');
    }
  };

  const readDroppedOrSelectedFile = (file: File) => {
    setUploadedFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawPostsText(reader.result);
        setIngestMode('file');
      }
    };
    reader.readAsText(file);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    readDroppedOrSelectedFile(file);
    e.target.value = '';
  };

  const handleAnalyzePastPosts = async () => {
    if (rawPostsText.trim().length < 20 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const data = await callVoicePost({
        action: 'ingest',
        skipChat: true,
        ingestionMode: ingestMode,
        rawPostsText,
        fileName: ingestMode === 'file' ? uploadedFileName : undefined,
        starterAnswers: currentStarterPayload,
        dimensions: currentDimensionsPayload,
        bannedTerms: currentBannedTerms,
      });
      setRawPostsText('');
      setUploadedFileName('');
      setMobileTab('sample');
      onNotify(`Learned voice patterns from ${data.postsAnalyzed ?? 'your'} past posts.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not analyze past posts.');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateOrRefreshSample = async () => {
    if (busy) return;
    const topic =
      nicheInput.trim() ||
      adaptive.sampleTopic ||
      toneInput.trim() ||
      audienceInput.trim() ||
      pacingInput.trim();
    if (!topic) {
      setError('Enter your niche, tone, or drop past posts first to generate a live sample.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await callVoicePost({
        action: 'sample',
        sampleTopic: topic,
        starterAnswers: currentStarterPayload,
        dimensions: currentDimensionsPayload,
        bannedTerms: currentBannedTerms,
      });
      setMobileTab('sample');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate sample.');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestTweak = async () => {
    if (busy) return;
    const hasUnsavedInputs = Boolean(
      nicheInput.trim() ||
        audienceInput.trim() ||
        toneInput.trim() ||
        pacingInput.trim() ||
        avoidInput.trim()
    );
    if (hasUnsavedInputs) {
      setBusy(true);
      try {
        await callVoicePost({
          action: 'sync',
          starterAnswers: currentStarterPayload,
          dimensions: currentDimensionsPayload,
          bannedTerms: currentBannedTerms,
        });
      } catch {
        // Optimistically preserve entered fields in local state before routing to Chat
        onUpdateVoiceProfile({
          ...voiceProfile,
          voiceLocked: false,
          bannedTerms: currentBannedTerms,
          voiceProfileJson: {
            ...adaptive,
            starterAnswers: currentStarterPayload,
            dimensions: currentDimensionsPayload,
          },
        });
      } finally {
        setBusy(false);
      }
    }
    onClose();
    onOpenDeepChat?.();
  };

  const handleApproveAndLock = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await callVoicePost({
        action: 'lock',
        starterAnswers: currentStarterPayload,
        dimensions: currentDimensionsPayload,
        bannedTerms: currentBannedTerms,
      });
      onNotify(`Voice locked: ${nicheInput.trim() || voiceProfile.name}`);
      onClose();
      onApprovedAndLocked?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to approve & lock voice.');
    } finally {
      setBusy(false);
    }
  };

  const canLock =
    hasSample ||
    Boolean(nicheInput.trim()) ||
    Boolean(toneInput.trim()) ||
    Boolean(audienceInput.trim()) ||
    Boolean(pacingInput.trim());

  const sampleParagraphs = hasSample
    ? adaptive.liveSamplePost
        .split(/\n\s*\n/)
        .map((p) => p.trim())
        .filter(Boolean)
    : [];

  const visibleAvoidTerms = showAvoidField ? currentBannedTerms : [];

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[var(--ink-primary)]/30 dark:bg-[#0D0F13]/75 lg:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="calibration-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) flushAndClose();
      }}
    >
      <section className="relative z-10 w-full h-[100dvh] lg:h-[min(700px,calc(100dvh-2rem))] lg:max-h-[calc(100dvh-2rem)] max-w-6xl bg-[var(--bg-surface)] text-[var(--ink-primary)] lg:rounded-lg border-0 lg:border lg:border-[var(--border-hairline)] lg:studio-modal-shadow overflow-hidden flex flex-col studio-settle-200">
        {/* Modal Header */}
        <header className="px-4 lg:px-8 h-14 lg:h-auto lg:py-4 shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-4 min-w-0">
            <h1
              id="calibration-title"
              className="font-display text-[18px] leading-[24px] lg:text-[22px] lg:leading-[28px] font-semibold text-[var(--ink-primary)] truncate"
            >
              Voice Calibration
            </h1>
            <span className="hidden lg:inline text-[13px] leading-[18px] text-[var(--ink-secondary)] whitespace-nowrap">
              Define your calibration inputs or drop past posts · Preview live before locking
            </span>
          </div>

          <div className="flex items-center gap-1.5 lg:gap-2 shrink-0">
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label="Toggle color theme"
                className="inline-flex items-center justify-center w-9 h-9 lg:w-8 lg:h-8 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-inset)] studio-transition cursor-pointer"
              >
                {theme === 'dark' ? (
                  <Sun className="w-4 h-4" />
                ) : (
                  <Moon className="w-4 h-4" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={flushAndClose}
              aria-label="Close voice calibration"
              className="inline-flex items-center justify-center w-9 h-9 lg:w-8 lg:h-8 rounded text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-inset)] studio-transition cursor-pointer"
            >
              <X className="w-[18px] h-[18px]" />
            </button>
          </div>
        </header>

        {/* Mobile (390px) 2-Tab Switcher */}
        <div
          role="tablist"
          aria-label="Voice calibration views"
          className="grid grid-cols-2 lg:hidden border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 shrink-0"
        >
          <button
            role="tab"
            type="button"
            aria-selected={mobileTab === 'calibrate'}
            onClick={() => setMobileTab('calibrate')}
            className={`py-2 border-b-2 -mb-px text-[14px] leading-[20px] font-bold text-center studio-transition cursor-pointer ${
              mobileTab === 'calibrate'
                ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]'
                : 'border-transparent text-[var(--ink-secondary)]'
            }`}
          >
            Voice Inputs
          </button>
          <button
            role="tab"
            type="button"
            aria-selected={mobileTab === 'sample'}
            onClick={() => setMobileTab('sample')}
            className={`py-2 border-b-2 -mb-px text-[14px] leading-[20px] font-bold text-center studio-transition cursor-pointer ${
              mobileTab === 'sample'
                ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]'
                : 'border-transparent text-[var(--ink-secondary)]'
            }`}
          >
            Live Sample
          </button>
        </div>

        {/* Split-Pane Body (Zero Chat Stream Inside Calibration) */}
        <div className="flex-1 min-h-0 grid grid-cols-1 grid-rows-[minmax(0,1fr)] lg:grid-cols-12 overflow-hidden">
          {/* Left Pane: Empty-by-default Calibration Options + Past-Posts Dropzone */}
          <div
            className={`lg:col-span-6 lg:border-r border-[var(--border-hairline)] flex-col justify-between min-h-0 h-full overflow-hidden bg-[var(--bg-surface)] ${
              mobileTab === 'calibrate' ? 'flex' : 'hidden lg:flex'
            }`}
          >
            <div className="flex-1 min-h-0 overflow-y-auto p-4 lg:p-6 flex flex-col gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-bold text-[var(--ink-primary)]">Niche</span>
                  <input
                    type="text"
                    value={nicheInput}
                    onChange={(e) => setNicheInput(e.target.value)}
                    placeholder="What topics do you cover?"
                    className="w-full rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 py-2 text-[13px] leading-[19px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-bold text-[var(--ink-primary)]">
                    Target Audience
                  </span>
                  <input
                    type="text"
                    value={audienceInput}
                    onChange={(e) => setAudienceInput(e.target.value)}
                    placeholder="Who reads your posts?"
                    className="w-full rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 py-2 text-[13px] leading-[19px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                </label>
              </div>

              {/* Tone & Attitude + Clickable Neutral Calibration Options */}
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="calibration-tone-input"
                  className="text-[12px] font-bold text-[var(--ink-primary)]"
                >
                  Tone &amp; Attitude
                </label>
                <input
                  id="calibration-tone-input"
                  type="text"
                  value={toneInput}
                  onChange={(e) => setToneInput(e.target.value)}
                  placeholder="How should your voice sound?"
                  className="w-full rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 py-2 text-[13px] leading-[19px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {TONE_QUICK_OPTIONS.map((option) => {
                    const selected = hasDescriptor(toneInput, option);
                    return (
                      <button
                        key={option}
                        type="button"
                        onClick={() => setToneInput((curr) => toggleDescriptor(curr, option))}
                        className={`px-2.5 py-1 rounded border text-[11px] font-medium studio-transition cursor-pointer ${
                          selected
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)] text-[var(--accent-tint-ink)] font-bold'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-inset)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:border-[var(--border-control)]'
                        }`}
                      >
                        {option}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Structure / Pacing + Clickable Neutral Calibration Options */}
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="calibration-pacing-input"
                  className="text-[12px] font-bold text-[var(--ink-primary)]"
                >
                  Structure / Pacing
                </label>
                <input
                  id="calibration-pacing-input"
                  type="text"
                  value={pacingInput}
                  onChange={(e) => setPacingInput(e.target.value)}
                  placeholder="Preferred rhythm or paragraph style?"
                  className="w-full rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 py-2 text-[13px] leading-[19px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {PACING_QUICK_OPTIONS.map((option) => {
                    const selected = hasDescriptor(pacingInput, option);
                    return (
                      <button
                        key={option}
                        type="button"
                        onClick={() => setPacingInput((curr) => toggleDescriptor(curr, option))}
                        className={`px-2.5 py-1 rounded border text-[11px] font-medium studio-transition cursor-pointer ${
                          selected
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)] text-[var(--accent-tint-ink)] font-bold'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-inset)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:border-[var(--border-control)]'
                        }`}
                      >
                        {option}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Phrases to Avoid: Completely hidden unless creator opts to add items */}
              {!showAvoidField ? (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowAvoidField(true)}
                    className="inline-flex items-center gap-1 text-[12px] font-bold text-[var(--ink-secondary)] hover:text-[var(--accent-primary)] studio-transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add phrases to avoid (optional)</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="calibration-avoid-input"
                      className="text-[12px] font-bold text-[var(--ink-primary)]"
                    >
                      Phrases to Avoid
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setAvoidInput('');
                        setShowAvoidField(false);
                      }}
                      className="text-[11px] font-bold text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                    >
                      Hide
                    </button>
                  </div>
                  <input
                    id="calibration-avoid-input"
                    type="text"
                    value={avoidInput}
                    onChange={(e) => setAvoidInput(e.target.value)}
                    placeholder="Comma-separated phrases or habits to exclude…"
                    className="w-full rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 py-2 text-[13px] leading-[19px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                </div>
              )}

              {/* Sample Posts Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) readDroppedOrSelectedFile(file);
                }}
                className={`rounded-md border border-dashed p-3.5 flex flex-col gap-2.5 studio-transition ${
                  dragActive
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)]/35'
                    : 'border-[var(--border-control)] bg-[var(--bg-inset)]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] font-bold text-[var(--ink-primary)]">
                    Sample Posts (optional)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[11px] font-bold text-[var(--ink-primary)] cursor-pointer hover:bg-[var(--bg-elevated)]">
                      <FileUp className="w-3 h-3" />
                      <span>Upload</span>
                      <input
                        type="file"
                        accept=".txt,.csv,.json,text/plain,text/csv,application/json"
                        onChange={handleFileUpload}
                        className="sr-only"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleClipboardPaste()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[11px] font-bold text-[var(--ink-primary)] cursor-pointer hover:bg-[var(--bg-elevated)]"
                    >
                      <ClipboardPaste className="w-3 h-3" />
                      <span>Paste</span>
                    </button>
                  </div>
                </div>

                {uploadedFileName && (
                  <div className="font-mono text-[11px] text-[var(--accent-primary)] truncate">
                    Loaded: {uploadedFileName}
                  </div>
                )}

                <textarea
                  rows={4}
                  aria-label="Sample posts"
                  value={rawPostsText}
                  onChange={(e) => setRawPostsText(e.target.value)}
                  placeholder="Drop a .txt/.csv/.json export or paste past posts here…"
                  className="w-full px-3 py-2 rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] text-[13px] leading-[19px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--accent-primary)] resize-y"
                />

                {rawPostsText.trim().length > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] tabular-nums text-[var(--ink-muted)]">
                      {rawPostsText.trim().length.toLocaleString()} chars
                    </span>
                    <button
                      type="button"
                      disabled={busy || rawPostsText.trim().length < 20}
                      onClick={() => void handleAnalyzePastPosts()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[12px] font-bold disabled:opacity-45 studio-transition cursor-pointer"
                    >
                      {busy && <Loader2 className="w-3 h-3 animate-spin" />}
                      <span>Analyze Sample Posts</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3 py-2 text-[12px] text-[var(--status-error)]">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
            </div>

            {/* Direct Preview Trigger Bar (Replaces inline calibration chat) */}
            <div className="px-4 py-3 lg:px-6 lg:py-4 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] flex items-center justify-between gap-3 shrink-0">
              <span className="text-[12px] text-[var(--ink-secondary)] truncate">
                {busy
                  ? 'Generating live sample & style summary…'
                  : hasInputs
                    ? 'Ready to render sample directly from your options'
                    : 'Enter inputs or drop past posts above'}
              </span>
              <button
                type="button"
                disabled={busy || !canLock}
                onClick={() => void handleGenerateOrRefreshSample()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded border border-[var(--accent-primary)] bg-[var(--accent-tint)] text-[12px] font-bold text-[var(--accent-tint-ink)] hover:opacity-90 disabled:opacity-45 studio-transition cursor-pointer shrink-0 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                <span>{hasSample ? 'Refresh Sample' : 'Generate Live Sample'}</span>
              </button>
            </div>
          </div>

          {/* Right Pane: Blank/Placeholder until Inputs or Samples -> Live Sample Post + Style Summary */}
          <div
            className={`lg:col-span-6 bg-[var(--bg-inset)] flex-col justify-between min-h-0 h-full overflow-hidden ${
              mobileTab === 'sample' ? 'flex flex-1' : 'hidden lg:flex'
            }`}
          >
            <div className="flex-1 min-h-0 overflow-y-auto p-4 lg:p-8 flex flex-col gap-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-[15px] leading-[22px] font-semibold text-[var(--ink-primary)]">
                  Live Sample Post
                </h2>
                <div className="flex items-center gap-3">
                  {hasSample && (
                    <span className="font-mono text-[12px] leading-[16px] font-medium tabular-nums text-[var(--ink-secondary)]">
                      {adaptive.liveSamplePost.length.toLocaleString()} chars
                    </span>
                  )}
                  {hasInputs && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleGenerateOrRefreshSample()}
                      className="inline-flex items-center gap-1 text-[12px] font-bold text-[var(--accent-primary)] hover:underline disabled:opacity-45 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${busy ? 'animate-spin' : ''}`} />
                      <span>{hasSample ? 'Regenerate' : 'Generate Sample'}</span>
                    </button>
                  )}
                </div>
              </div>

              {hasSample ? (
                <article className="rounded-md bg-[var(--bg-elevated)] dark:bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 lg:p-6 flex flex-col gap-3.5">
                  {sampleParagraphs.map((para, idx) => (
                    <p
                      key={idx}
                      className="text-[14px] leading-[21px] text-[var(--ink-primary)] text-pretty whitespace-pre-wrap"
                    >
                      {para}
                    </p>
                  ))}
                </article>
              ) : (
                <div className="rounded-md border border-dashed border-[var(--border-control)] bg-[var(--bg-surface)] p-6 text-[14px] leading-[21px] text-[var(--ink-secondary)]">
                  Fill your calibration options or drop sample posts on the left, then click{' '}
                  <strong className="text-[var(--ink-primary)]">Generate Live Sample</strong> to
                  preview a post written in your voice.
                </div>
              )}

              <div className="flex flex-col gap-2 pt-1">
                <h2 className="font-display text-[15px] leading-[22px] font-semibold text-[var(--ink-primary)]">
                  Style Summary
                </h2>
                {summaryBullets.length > 0 ? (
                  <ul className="flex flex-col gap-1.5 text-[13px] lg:text-[14px] leading-[19px] lg:leading-[21px] text-[var(--ink-secondary)]">
                    {summaryBullets.map((line, idx) => (
                      <li key={idx} className="flex items-baseline gap-2">
                        <span className="font-mono text-[12px] text-[var(--accent-primary)]">
                          ·
                        </span>
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[13px] leading-[19px] text-[var(--ink-muted)]">
                    Your plain-English style summary stays blank until you enter calibration
                    inputs or attach sample posts.
                  </p>
                )}

                {visibleAvoidTerms.length > 0 && (
                  <p className="pt-1 font-mono text-[12px] text-[var(--ink-muted)]">
                    Avoiding: {visibleAvoidTerms.join(', ')}
                  </p>
                )}
              </div>
            </div>

            {/* Pinned 2-Action Footer: Request Tweak (routes to Chat) + Approve & Lock Voice */}
            <footer className="px-4 py-3 lg:px-8 lg:py-4 border-t border-[var(--border-hairline)] bg-[var(--bg-inset)] flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 lg:gap-3 shrink-0">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRequestTweak()}
                className="w-full sm:w-auto min-h-[42px] lg:min-h-[38px] inline-flex items-center justify-center px-4 py-2 rounded border border-[var(--border-control)] bg-[var(--bg-surface)] text-[var(--ink-primary)] text-[14px] leading-[20px] font-bold hover:bg-[var(--bg-elevated)] disabled:opacity-45 studio-transition cursor-pointer whitespace-nowrap"
              >
                Request Tweak
              </button>

              <button
                type="button"
                disabled={busy || !canLock}
                onClick={() => void handleApproveAndLock()}
                className="w-full sm:w-auto min-h-[42px] lg:min-h-[38px] inline-flex items-center justify-center gap-2 px-6 py-2 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[14px] leading-[20px] font-bold disabled:opacity-45 studio-transition cursor-pointer whitespace-nowrap"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Approve &amp; Lock Voice</span>
              </button>
            </footer>
          </div>
        </div>
      </section>
    </div>
  );
}
