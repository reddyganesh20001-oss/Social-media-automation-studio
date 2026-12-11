'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  ImagePlus,
  Link2,
  Loader2,
  Lock,
  RefreshCw,
  Unlock,
  X,
} from 'lucide-react';
import {
  DEFAULT_SYNTHETIC_MEDIA_DISCLOSURE,
  type CarouselBlueprint,
  type CycleTelemetry,
  type ExtractedContent,
  type GenerationMeta,
  type LinkedInPostPayload,
  type PlatformId,
  type PreviewPlatformId,
  type SoloBreakdown,
  type SoloBriefRecord,
  type SoloSourceRecord,
  type SoloToMultiHandoff,
  type ThreadsPostPayload,
  type UploadedImageAsset,
  type VoiceProfileRecord,
  type WorkspaceDraftRecord,
  type XPostPayload,
} from '@/shared/contracts';
import {
  formatDurationMs,
  formatInr,
  formatUsd,
  summarizeSessionCycles,
} from '@/shared/telemetryFormat';
import {
  validateLinkedInCandidate,
  validateThreadsCandidate,
  validateXCandidate,
} from '@/server/validation/qualityGate';
import { buildAuthHeaders } from '@/lib/auth/clientAuth';
import { validateHttpUrlFormat } from '@/shared/linkValidation';
import CarouselPreviewer from './CarouselPreviewer';
import PlatformReadPreview from './PlatformReadPreview';

interface StudioViewProps {
  workspaceId: string;
  workspaceName: string;
  creatorHandle: string;
  brandSlug?: string;
  databaseConfigured: boolean;
  schemaReady: boolean;
  authToken?: string | null;
  voiceProfile: VoiceProfileRecord;
  handoff?: SoloToMultiHandoff | null;
  onConsumeHandoff?: () => void;
  onOpenVoiceModal: () => void;
  onStageDraft: (draft: WorkspaceDraftRecord, context?: { articleId?: string }) => void;
  onDraftPersisted?: () => void;
  onBriefUpdated?: () => void;
  onRecordCycle?: (cycle?: CycleTelemetry | null) => void;
  onNotify: (message: string) => void;
}

type CardPhase = 'idle' | 'loading' | 'ready' | 'degraded' | 'error';

interface PlatformCardState<T> {
  phase: CardPhase;
  data: T | null;
  errorMessage: string | null;
  meta?: GenerationMeta;
}

const SCOPED_PREVIEW_PLATFORMS: PreviewPlatformId[] = [
  'x_free',
  'x_premium',
  'threads',
  'linkedin',
];

function createInitialCardState<T>(): PlatformCardState<T> {
  return {
    phase: 'idle',
    data: null,
    errorMessage: null,
    meta: undefined,
  };
}

function buildManualMeta(platform: PlatformId): GenerationMeta {
  return {
    platform,
    model: 'manual',
    latencyMs: 0,
    repairAttempted: false,
    repairedSuccessfully: false,
    degraded: false,
    violations: [],
    passedQualityGate: true,
    generatedAtIso: new Date().toISOString(),
  };
}

function looksLikeUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  if (/^https?:\/\//i.test(trimmed)) return true;
  return /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/.*)?$/i.test(trimmed);
}

function isYouTubeLink(value: string): boolean {
  return /(?:youtube\.com|youtu\.be|youtube-nocookie\.com)/i.test(value);
}

function safeExtractDomain(url?: string | null): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return 'editorial.local';
  try {
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return new URL(normalized).hostname.replace(/^www\./, '');
  } catch {
    return 'editorial.local';
  }
}

function buildExtractedFromSource(
  source: SoloSourceRecord,
  extractLatencyMs = 0
): ExtractedContent {
  const url = (source.url || '').trim();
  const text = source.rawText.trim();
  const isYt = url ? isYouTubeLink(url) : false;
  return {
    sourceId: source.id,
    inputType: url ? 'url' : 'raw_markdown',
    sourceKind: isYt ? 'youtube' : url ? 'blog' : 'raw_markdown',
    canonicalUrl: url,
    domain: url ? safeExtractDomain(url) : 'workspace.notes',
    title: source.title || 'Source Notes',
    cleanMarkdown: text,
    rawCharCount: text.length,
    cleanCharCount: text.length,
    urlsStrippedCount: 0,
    extractedAtIso: source.createdAtIso || new Date().toISOString(),
    extractLatencyMs,
    cached: false,
  };
}

export default function StudioView({
  workspaceId,
  workspaceName,
  creatorHandle,
  brandSlug,
  databaseConfigured,
  schemaReady,
  authToken,
  voiceProfile,
  handoff,
  onConsumeHandoff,
  onOpenVoiceModal,
  onStageDraft,
  onDraftPersisted,
  onBriefUpdated,
  onRecordCycle,
  onNotify,
}: StudioViewProps) {
  // Top input bar & source brief state
  const [sourceInput, setSourceInput] = useState('');
  const [rawNotesInput, setRawNotesInput] = useState('');
  const [rawNotesOpen, setRawNotesOpen] = useState(false);
  const [titleHint, setTitleHint] = useState('');
  const [analyzingSource, setAnalyzingSource] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);

  const [activeSource, setActiveSource] = useState<SoloSourceRecord | null>(null);
  const [activeBrief, setActiveBrief] = useState<SoloBriefRecord | null>(null);
  const [breakdown, setBreakdown] = useState<SoloBreakdown | null>(null);
  const [briefExpanded, setBriefExpanded] = useState(true);
  const [extracted, setExtracted] = useState<ExtractedContent | null>(null);
  const [lastCycleTelemetry, setLastCycleTelemetry] = useState<CycleTelemetry | null>(null);
  const [runCycles, setRunCycles] = useState<CycleTelemetry[]>([]);

  // Platform drafting & preview state
  const [activeTab, setActiveTab] = useState<PlatformId>('linkedin');
  const [previewPlatform, setPreviewPlatform] = useState<PreviewPlatformId>('linkedin');
  const [mobilePane, setMobilePane] = useState<'editor' | 'preview'>('editor');
  const [allPlatforms, setAllPlatforms] = useState(true);

  const [xCard, setXCard] = useState<PlatformCardState<XPostPayload>>(createInitialCardState);
  const [threadsCard, setThreadsCard] =
    useState<PlatformCardState<ThreadsPostPayload>>(createInitialCardState);
  const [linkedinCard, setLinkedinCard] =
    useState<PlatformCardState<LinkedInPostPayload>>(createInitialCardState);

  // Media photo upload & opt-in LinkedIn 7-slide carousel state
  const [uploadedImage, setUploadedImage] = useState<UploadedImageAsset | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [wantCarousel, setWantCarousel] = useState(false);
  const [carouselLoading, setCarouselLoading] = useState(false);
  const [carouselError, setCarouselError] = useState<string | null>(null);
  const [syntheticMediaDisclosure, setSyntheticMediaDisclosure] = useState(false);

  const [stagedNotice, setStagedNotice] = useState<string | null>(null);
  const [linkCheckStatus, setLinkCheckStatus] = useState<
    Partial<
      Record<
        PlatformId,
        {
          checking: boolean;
          ok?: boolean;
          paywallDetected?: boolean;
          blocked?: boolean;
          message?: string;
        }
      >
    >
  >({});

  const rawNotesRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const runIdRef = useRef<string | null>(null);

  const recordTelemetry = useCallback(
    (cycle?: CycleTelemetry | null) => {
      if (!cycle || !cycle.id) return;
      setLastCycleTelemetry(cycle);
      setRunCycles((prev) => [cycle, ...prev.filter((c) => c.id !== cycle.id)]);
      onRecordCycle?.(cycle);
    },
    [onRecordCycle]
  );

  const getSelectedHighlights = useCallback((curr: SoloBreakdown | null): string[] => {
    if (!curr) return [];
    return [
      ...curr.takeaways.filter((t) => t.selected).map((t) => t.text),
      ...curr.drawbacks.filter((d) => d.selected).map((d) => `Caveat/Trade-off: ${d.text}`),
    ];
  }, []);

  const runPlatformGeneration = useCallback(
    async (
      platform: PlatformId,
      source: ExtractedContent,
      runId?: string,
      highlights: string[] = []
    ) => {
      if (platform === 'x') {
        setXCard({ phase: 'loading', data: null, errorMessage: null });
      } else if (platform === 'threads') {
        setThreadsCard({ phase: 'loading', data: null, errorMessage: null });
      } else {
        setCarouselError(null);
        setLinkedinCard({ phase: 'loading', data: null, errorMessage: null });
      }

      try {
        const res = await fetch(`/api/v1/generate/${platform}`, {
          method: 'POST',
          headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            extracted: source,
            runId: runId ?? runIdRef.current ?? undefined,
            selectedHighlights: highlights,
            directionHint:
              activeBrief?.editorAnswers?.trimNote || activeBrief?.focusNote || undefined,
            voiceProfile,
            ...(platform === 'linkedin' ? { includeCarousel: false } : {}),
          }),
        });

        const contentType = res.headers.get('content-type') || '';
        const rawBody = contentType.includes('application/json')
          ? await res.json().catch(() => null)
          : null;
        const body =
          rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)
            ? (rawBody as Record<string, unknown>)
            : null;

        const meta = body?.meta as GenerationMeta | undefined;
        if (meta?.telemetry) {
          recordTelemetry(meta.telemetry);
        }

        if (!res.ok || !body || typeof body.post !== 'string') {
          const msg =
            typeof body?.error === 'string'
              ? body.error
              : `Upstream ${platform} generation failed (HTTP ${res.status}).`;
          const failState = {
            phase: 'error' as const,
            data: null,
            errorMessage: msg,
            meta,
          };
          if (platform === 'x') setXCard(failState);
          else if (platform === 'threads') setThreadsCard(failState);
          else setLinkedinCard(failState);
          return;
        }

        const phase: CardPhase = meta?.degraded ? 'degraded' : 'ready';

        if (platform === 'x') {
          setXCard({
            phase,
            data: {
              ...(body as unknown as XPostPayload),
              post: body.post,
              reply_link:
                typeof body.reply_link === 'string' ? body.reply_link : source.canonicalUrl,
              media_prompt_or_notes:
                typeof body.media_prompt_or_notes === 'string' ? body.media_prompt_or_notes : '',
            },
            errorMessage: meta?.errorMessage || null,
            meta,
          });
        } else if (platform === 'threads') {
          setThreadsCard({
            phase,
            data: {
              ...(body as unknown as ThreadsPostPayload),
              post: body.post,
              topic_tag: typeof body.topic_tag === 'string' ? body.topic_tag : '',
              reply_link:
                typeof body.reply_link === 'string' ? body.reply_link : source.canonicalUrl,
              media_prompt_or_notes:
                typeof body.media_prompt_or_notes === 'string' ? body.media_prompt_or_notes : '',
            },
            errorMessage: meta?.errorMessage || null,
            meta,
          });
        } else {
          setLinkedinCard({
            phase,
            data: {
              ...(body as unknown as LinkedInPostPayload),
              post: body.post,
              first_comment_link:
                typeof body.first_comment_link === 'string' && body.first_comment_link.trim()
                  ? body.first_comment_link
                  : source.canonicalUrl || null,
              suggested_media_type: 'none',
            },
            errorMessage: meta?.errorMessage || null,
            meta,
          });
        }

        if (typeof body.draftId === 'string' && body.draftId.trim()) {
          onDraftPersisted?.();
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : `Network error calling /api/v1/generate/${platform}.`;
        const failState = { phase: 'error' as const, data: null, errorMessage: msg };
        if (platform === 'x') setXCard(failState);
        else if (platform === 'threads') setThreadsCard(failState);
        else setLinkedinCard(failState);
      }
    },
    [
      activeBrief?.editorAnswers?.trimNote,
      activeBrief?.focusNote,
      authToken,
      onDraftPersisted,
      recordTelemetry,
      voiceProfile,
    ]
  );

  const triggerDraftsForSource = useCallback(
    (sourceObj: ExtractedContent, highlights: string[]) => {
      const batchId = `run-${Date.now()}`;
      runIdRef.current = batchId;
      setStagedNotice(null);
      if (allPlatforms) {
        void runPlatformGeneration('x', sourceObj, batchId, highlights);
        void runPlatformGeneration('threads', sourceObj, batchId, highlights);
        void runPlatformGeneration('linkedin', sourceObj, batchId, highlights);
      } else {
        void runPlatformGeneration(activeTab, sourceObj, batchId, highlights);
      }
    },
    [activeTab, allPlatforms, runPlatformGeneration]
  );

  const analyzeSource = useCallback(
    async (overrideInput?: string, overrideNotes?: string, overrideTitle?: string) => {
      const topValue = (overrideInput ?? sourceInput).trim();
      const notesValue = (overrideNotes ?? rawNotesInput).trim();
      const isUrl = looksLikeUrl(topValue);
      const urlCandidate = isUrl
        ? /^https?:\/\//i.test(topValue)
          ? topValue
          : `https://${topValue}`
        : '';
      const useNotesWithUrl =
        Boolean(urlCandidate) &&
        (Boolean(overrideNotes?.trim()) ||
          (rawNotesOpen &&
            notesValue.length > 0 &&
            (!activeSource?.url || activeSource.url === urlCandidate)));
      const plainTextCandidate = [
        !isUrl ? topValue : '',
        !isUrl || useNotesWithUrl ? notesValue : '',
      ]
        .filter(Boolean)
        .join('\n\n')
        .trim();

      if (!urlCandidate && plainTextCandidate.length < 40) {
        setSourceError('Paste a Web URL, YouTube link, or at least 40 characters of notes.');
        return;
      }

      setAnalyzingSource(true);
      setSourceError(null);
      setFallbackNotice(null);
      setStagedNotice(null);
      setRunCycles([]);
      setLastCycleTelemetry(null);

      try {
        const t0 = performance.now();
        const srcRes = await fetch('/api/v1/solo/source', {
          method: 'POST',
          headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            sourceId:
              urlCandidate && activeSource?.url && activeSource.url !== urlCandidate
                ? undefined
                : activeSource?.id,
            kind: urlCandidate ? 'FAVORITE_LINK' : 'MANUAL_PASTE',
            url: urlCandidate || undefined,
            rawText: plainTextCandidate || undefined,
            titleHint: (overrideTitle ?? titleHint).trim() || undefined,
          }),
        });
        const srcData = (await srcRes.json().catch(() => null)) as {
          ok?: boolean;
          source?: SoloSourceRecord;
          telemetry?: CycleTelemetry | null;
          error?: string;
        } | null;

        if (!srcRes.ok || !srcData?.ok || !srcData.source) {
          throw new Error(srcData?.error || 'Unable to analyze source.');
        }

        const srcTelemetry = srcData.telemetry || srcData.source.telemetry;
        if (srcTelemetry && (srcTelemetry.model || srcTelemetry.costUsd > 0 || srcTelemetry.durationMs > 0)) {
          recordTelemetry(srcTelemetry);
        }

        const resolvedSource = srcData.source;
        setActiveSource(resolvedSource);
        if (resolvedSource.title) setTitleHint(resolvedSource.title);

        if (resolvedSource.status !== 'READY' || resolvedSource.rawText.trim().length < 40) {
          setFallbackNotice(
            resolvedSource.fallbackMessage ||
              'Automated reading could not extract full text. Paste the key paragraphs or transcript below and click Analyze Source again.'
          );
          setRawNotesOpen(true);
          window.setTimeout(() => rawNotesRef.current?.focus(), 60);
          return;
        }

        const extractMs = Math.max(1, Math.round(performance.now() - t0));
        const nextExtracted = buildExtractedFromSource(resolvedSource, extractMs);
        setExtracted(nextExtracted);

        const briefRes = await fetch('/api/v1/solo/brief', {
          method: 'POST',
          headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            sourceId: resolvedSource.id,
            sourceTitle: resolvedSource.title || overrideTitle || titleHint || 'Source Notes',
            sourceText: resolvedSource.rawText,
            voiceProfile: !databaseConfigured || !schemaReady ? voiceProfile : undefined,
          }),
        });
        const briefData = (await briefRes.json().catch(() => null)) as {
          ok?: boolean;
          brief?: SoloBriefRecord;
          telemetry?: CycleTelemetry | null;
          error?: string;
        } | null;

        if (briefData?.telemetry) {
          recordTelemetry(briefData.telemetry);
        }

        if (!briefRes.ok || !briefData?.ok || !briefData.brief) {
          throw new Error(briefData?.error || 'Could not generate source breakdown.');
        }

        setActiveBrief(briefData.brief);
        onBriefUpdated?.();
        const nextBreakdown = briefData.brief.breakdown || null;
        setBreakdown(nextBreakdown);
        setBriefExpanded(true);

        const highlights = getSelectedHighlights(nextBreakdown);
        triggerDraftsForSource(nextExtracted, highlights);
      } catch (err) {
        setSourceError(err instanceof Error ? err.message : 'Source analysis failed.');
      } finally {
        setAnalyzingSource(false);
      }
    },
    [
      activeSource?.id,
      activeSource?.url,
      authToken,
      databaseConfigured,
      getSelectedHighlights,
      onBriefUpdated,
      rawNotesInput,
      rawNotesOpen,
      recordTelemetry,
      schemaReady,
      sourceInput,
      titleHint,
      triggerDraftsForSource,
      voiceProfile,
    ]
  );

  // Hydrate when handed off from HomeFeedView
  useEffect(() => {
    if (!handoff) return;

    if (handoff.id === 'new_blank') {
      setSourceInput('');
      setRawNotesInput('');
      setRawNotesOpen(false);
      setTitleHint('');
      setActiveSource(null);
      setActiveBrief(null);
      setBreakdown(null);
      setExtracted(null);
      setSourceError(null);
      setFallbackNotice(null);
      setXCard(createInitialCardState());
      setThreadsCard(createInitialCardState());
      setLinkedinCard(createInitialCardState());
      setUploadedImage(null);
      setWantCarousel(false);
      setSyntheticMediaDisclosure(false);
      onConsumeHandoff?.();
      return;
    }

    const incomingUrl = (handoff.sourceUrl || '').trim();
    const incomingText = (handoff.sourceText || '').trim();
    setSourceInput(incomingUrl || handoff.sourceTitle || '');
    setRawNotesInput(incomingText);
    setTitleHint(handoff.sourceTitle || '');
    setWantCarousel(Boolean(handoff.preselectCarousel));
    setSourceError(null);
    setFallbackNotice(null);
    setUploadedImage(null);

    if (handoff.sourceBlocked && incomingText.length < 40) {
      setActiveSource({
        id: handoff.sourceId || `src_blocked_${Date.now()}`,
        kind: 'FAVORITE_LINK',
        url: incomingUrl || null,
        title: handoff.sourceTitle || incomingUrl || 'Blocked Source',
        status: 'BLOCKED_FALLBACK',
        rawText: '',
        paywallDetected: true,
        paywallReason: handoff.blockedReason || 'Automated reading blocked on this domain.',
        createdAtIso: new Date().toISOString(),
      });
      setRawNotesOpen(true);
      setFallbackNotice(
        handoff.blockedReason
          ? `${handoff.blockedReason} Editorial Studio stopped automated fetching. Paste your own notes or permitted excerpts below to draft.`
          : 'Automated reading was stopped because this link is paywalled or blocked. Paste your own notes or permitted excerpts below.'
      );
      window.setTimeout(() => rawNotesRef.current?.focus(), 60);
      onConsumeHandoff?.();
      return;
    }

    if (handoff.breakdown && incomingText.length >= 40) {
      const syntheticSource: SoloSourceRecord = {
        id: handoff.sourceId || `src_${Date.now()}`,
        kind: incomingUrl ? 'FAVORITE_LINK' : 'MANUAL_PASTE',
        url: incomingUrl || null,
        title: handoff.sourceTitle || 'Workspace Brief',
        status: 'READY',
        rawText: incomingText,
        createdAtIso: new Date().toISOString(),
      };
      setActiveSource(syntheticSource);
      setActiveBrief(handoff.prefillBrief || null);
      setBreakdown(handoff.breakdown);
      setBriefExpanded(true);
      const nextExtracted = buildExtractedFromSource(syntheticSource, 0);
      setExtracted(nextExtracted);
      triggerDraftsForSource(nextExtracted, getSelectedHighlights(handoff.breakdown));
    } else if (incomingUrl || incomingText.length >= 40) {
      void analyzeSource(incomingUrl || '', incomingText, handoff.sourceTitle);
    }

    onConsumeHandoff?.();
  }, [analyzeSource, getSelectedHighlights, handoff, onConsumeHandoff, triggerDraftsForSource]);

  const handleToggleBreakdownChip = (kind: 'takeaways' | 'drawbacks', itemId: string) => {
    if (!breakdown) return;
    const nextBreakdown: SoloBreakdown = {
      ...breakdown,
      [kind]: breakdown[kind].map((item) =>
        item.id === itemId ? { ...item, selected: !item.selected } : item
      ),
    };
    setBreakdown(nextBreakdown);

    if (databaseConfigured && schemaReady && activeBrief?.id) {
      void fetch('/api/v1/solo/brief', {
        method: 'PATCH',
        headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          id: activeBrief.id,
          breakdown: nextBreakdown,
        }),
      }).catch(() => {});
    }
  };

  const handleSelectPlatformTab = (tab: PlatformId) => {
    setActiveTab(tab);
    if (tab === 'x') {
      setPreviewPlatform((curr) => (curr === 'x_premium' ? 'x_premium' : 'x_free'));
    } else if (tab === 'threads') {
      setPreviewPlatform('threads');
    } else {
      setPreviewPlatform('linkedin');
    }
  };

  const handlePreviewPlatformChange = (nextPreview: PreviewPlatformId) => {
    setPreviewPlatform(nextPreview);
    if (nextPreview === 'x_free' || nextPreview === 'x_premium') setActiveTab('x');
    else if (nextPreview === 'threads') setActiveTab('threads');
    else if (nextPreview === 'linkedin') setActiveTab('linkedin');
  };

  const updateXData = (patch: Partial<XPostPayload>) => {
    setXCard((prev) => {
      const base: XPostPayload = prev.data ?? {
        platform: 'x',
        post: '',
        char_count: 0,
        paragraph_count: 1,
        closing_question_chars: 0,
        reply_link: looksLikeUrl(sourceInput) ? sourceInput.trim() : '',
        suggested_media_type: 'single_image',
        media_aspect_ratio: '16:9',
        media_prompt_or_notes: '',
        meta: buildManualMeta('x'),
      };
      const next: XPostPayload = { ...base, ...patch };
      next.char_count = next.post.length;
      return { ...prev, phase: prev.phase === 'idle' ? 'ready' : prev.phase, data: next };
    });
  };

  const updateThreadsData = (patch: Partial<ThreadsPostPayload>) => {
    setThreadsCard((prev) => {
      const base: ThreadsPostPayload = prev.data ?? {
        platform: 'threads',
        post: '',
        char_count: 0,
        topic_tag: '',
        reply_link: looksLikeUrl(sourceInput) ? sourceInput.trim() : '',
        suggested_media_type: 'single_image',
        media_aspect_ratio: '1:1',
        media_prompt_or_notes: '',
        meta: buildManualMeta('threads'),
      };
      const next: ThreadsPostPayload = { ...base, ...patch };
      next.char_count = next.post.length;
      return { ...prev, phase: prev.phase === 'idle' ? 'ready' : prev.phase, data: next };
    });
  };

  const updateLinkedinData = (patch: Partial<LinkedInPostPayload>) => {
    setLinkedinCard((prev) => {
      const base: LinkedInPostPayload = prev.data ?? {
        platform: 'linkedin',
        post: '',
        total_char_count: 0,
        hook_char_count: 0,
        paragraph_count: 1,
        first_comment_link: looksLikeUrl(sourceInput) ? sourceInput.trim() : null,
        suggested_media_type: 'none',
        meta: buildManualMeta('linkedin'),
      };
      const next: LinkedInPostPayload = { ...base, ...patch };
      next.total_char_count = next.post.length;
      next.hook_char_count = (next.post.split(/\n\s*\n/)[0] || '').trim().length;
      return { ...prev, phase: prev.phase === 'idle' ? 'ready' : prev.phase, data: next };
    });
  };

  const handleUploadFile = async (file: File) => {
    setUploadingImage(true);
    setUploadError(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/v1/media/upload', {
        method: 'POST',
        headers: buildAuthHeaders(authToken),
        body: formData,
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        asset?: UploadedImageAsset;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok || !data.asset) {
        throw new Error(data?.error || `Photo upload failed (HTTP ${res.status}).`);
      }
      setUploadedImage(data.asset);
      onNotify(`Attached ${data.asset.fileName}.`);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to upload image.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleGenerateCarousel = async () => {
    const baseText =
      extracted?.cleanMarkdown ||
      rawNotesInput.trim() ||
      linkedinCard.data?.post.trim() ||
      breakdown?.overview.trim() ||
      '';
    if (baseText.length < 40) {
      setCarouselError('Analyze a source or write at least 40 characters before generating a 7-slide carousel.');
      return;
    }

    const sourcePayload: ExtractedContent =
      extracted || {
        sourceId: activeSource?.id || `src_${Date.now()}`,
        inputType: 'raw_markdown',
        sourceKind: 'raw_markdown',
        canonicalUrl: looksLikeUrl(sourceInput) ? sourceInput.trim() : '',
        domain: 'editorial.local',
        title: titleHint.trim() || 'LinkedIn Carousel Brief',
        cleanMarkdown: baseText,
        rawCharCount: baseText.length,
        cleanCharCount: baseText.length,
        urlsStrippedCount: 0,
        extractedAtIso: new Date().toISOString(),
        extractLatencyMs: 0,
        cached: false,
      };

    setCarouselLoading(true);
    setCarouselError(null);
    setWantCarousel(true);
    try {
      const res = await fetch('/api/v1/generate/linkedin', {
        method: 'POST',
        headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          extracted: sourcePayload,
          mode: 'carousel_only',
          draftId: linkedinCard.data?.draftId,
          selectedHighlights: getSelectedHighlights(breakdown),
          directionHint:
            activeBrief?.editorAnswers?.trimNote || activeBrief?.focusNote || undefined,
          voiceProfile,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        carousel_pack?: CarouselBlueprint;
        carouselId?: string;
        meta?: GenerationMeta;
        error?: string;
      } | null;

      if (data?.meta?.telemetry) {
        recordTelemetry(data.meta.telemetry);
      }

      if (!res.ok || !data?.carousel_pack || !Array.isArray(data.carousel_pack.slides)) {
        throw new Error(data?.error || `Carousel generation failed (HTTP ${res.status}).`);
      }

      setLinkedinCard((prev) => {
        const base: LinkedInPostPayload = prev.data ?? {
          platform: 'linkedin',
          post: '',
          total_char_count: 0,
          hook_char_count: 0,
          paragraph_count: 1,
          first_comment_link: sourcePayload.canonicalUrl || null,
          suggested_media_type: 'pdf_carousel',
          meta: buildManualMeta('linkedin'),
        };
        return {
          ...prev,
          phase: prev.phase === 'idle' ? 'ready' : prev.phase,
          data: {
            ...base,
            suggested_media_type: 'pdf_carousel',
            carouselId: data.carouselId ?? base.carouselId,
            carousel_pack: data.carousel_pack,
          },
        };
      });
      onNotify('Generated 7-slide 4:5 PDF carousel blueprint.');
    } catch (err) {
      setCarouselError(
        err instanceof Error ? err.message : 'Unable to generate 7-slide carousel.'
      );
    } finally {
      setCarouselLoading(false);
    }
  };

  const xLinkFormat = useMemo(
    () => validateHttpUrlFormat(xCard.data?.reply_link),
    [xCard.data?.reply_link]
  );
  const threadsLinkFormat = useMemo(
    () => validateHttpUrlFormat(threadsCard.data?.reply_link),
    [threadsCard.data?.reply_link]
  );
  const linkedinLinkFormat = useMemo(
    () => validateHttpUrlFormat(linkedinCard.data?.first_comment_link),
    [linkedinCard.data?.first_comment_link]
  );

  const handleCheckFirstCommentLink = async (platform: PlatformId, rawUrl: string) => {
    const trimmed = rawUrl.trim();
    if (!trimmed) {
      setLinkCheckStatus((prev) => ({ ...prev, [platform]: undefined }));
      return;
    }

    const fmt = validateHttpUrlFormat(trimmed);
    if (!fmt.ok) {
      setLinkCheckStatus((prev) => ({
        ...prev,
        [platform]: {
          checking: false,
          ok: false,
          message: fmt.error,
        },
      }));
      return;
    }

    setLinkCheckStatus((prev) => ({
      ...prev,
      [platform]: { checking: true },
    }));

    try {
      const res = await fetch('/api/v1/links/validate', {
        method: 'POST',
        headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ url: fmt.normalizedUrl }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        paywallDetected?: boolean;
        blocked?: boolean;
        statusCode?: number;
        reason?: string;
        error?: string;
      } | null;

      if (!res.ok || !data) {
        throw new Error(data?.error || `Link check failed (HTTP ${res.status}).`);
      }

      if (data.ok) {
        setLinkCheckStatus((prev) => ({
          ...prev,
          [platform]: {
            checking: false,
            ok: true,
            message: `Accessible (HTTP ${data.statusCode || 200}).`,
          },
        }));
      } else {
        setLinkCheckStatus((prev) => ({
          ...prev,
          [platform]: {
            checking: false,
            ok: false,
            paywallDetected: Boolean(data.paywallDetected),
            blocked: Boolean(data.blocked),
            message: data.reason || data.error || 'Link appears gated or unreachable.',
          },
        }));
      }
    } catch (err) {
      setLinkCheckStatus((prev) => ({
        ...prev,
        [platform]: {
          checking: false,
          ok: false,
          blocked: true,
          message: err instanceof Error ? err.message : 'Unable to check destination link.',
        },
      }));
    }
  };

  // Live deterministic client validation mirroring server QualityGate
  const xViolations = useMemo(
    () =>
      xCard.data && xCard.data.post.trim()
        ? validateXCandidate({ post: xCard.data.post }, voiceProfile.bannedTerms)
        : [],
    [xCard.data, voiceProfile.bannedTerms]
  );
  const threadsViolations = useMemo(
    () =>
      threadsCard.data && threadsCard.data.post.trim()
        ? validateThreadsCandidate(
            {
              post: threadsCard.data.post,
              topic_tag: threadsCard.data.topic_tag ?? '',
            },
            voiceProfile.bannedTerms
          )
        : [],
    [threadsCard.data, voiceProfile.bannedTerms]
  );
  const linkedinViolations = useMemo(
    () =>
      linkedinCard.data && linkedinCard.data.post.trim()
        ? validateLinkedInCandidate(
            {
              post: linkedinCard.data.post,
              carousel_pack: wantCarousel ? linkedinCard.data.carousel_pack : undefined,
              includeCarousel: Boolean(wantCarousel && linkedinCard.data.carousel_pack),
            },
            voiceProfile.bannedTerms
          )
        : [],
    [linkedinCard.data, wantCarousel, voiceProfile.bannedTerms]
  );

  const stagePlatformDraft = (platform: PlatformId, status: 'DRAFT' | 'IN_REVIEW'): boolean => {
    const sourceTitle = extracted?.title || titleHint.trim() || 'Studio Draft';
    const sourceDomain = extracted?.domain || safeExtractDomain(sourceInput);
    const sourceUrl = extracted?.canonicalUrl || (looksLikeUrl(sourceInput) ? sourceInput.trim() : '');
    const nowIso = new Date().toISOString();

    const disclosureLabel = syntheticMediaDisclosure
      ? DEFAULT_SYNTHETIC_MEDIA_DISCLOSURE
      : undefined;

    if (platform === 'x' && xCard.data?.post.trim()) {
      onStageDraft(
        {
          id: xCard.data.draftId || `draft-x-${Date.now()}`,
          workspaceId,
          platform: 'x',
          status,
          sourceTitle,
          sourceDomain,
          sourceUrl,
          post: xCard.data.post,
          replyLink: xCard.data.reply_link,
          mediaPrompt: xCard.data.media_prompt_or_notes || '',
          imageAsset: uploadedImage,
          syntheticMediaDisclosure,
          disclosureLabel,
          comments: [],
          lastGateViolations: xViolations,
          createdAtIso: nowIso,
          updatedAtIso: nowIso,
        },
        extracted?.articleId ? { articleId: extracted.articleId } : undefined
      );
      return true;
    }

    if (platform === 'threads' && threadsCard.data?.post.trim()) {
      onStageDraft(
        {
          id: threadsCard.data.draftId || `draft-threads-${Date.now()}`,
          workspaceId,
          platform: 'threads',
          status,
          sourceTitle,
          sourceDomain,
          sourceUrl,
          post: threadsCard.data.post,
          replyLink: threadsCard.data.reply_link,
          topicTag: threadsCard.data.topic_tag,
          mediaPrompt: threadsCard.data.media_prompt_or_notes || '',
          imageAsset: uploadedImage,
          syntheticMediaDisclosure,
          disclosureLabel,
          comments: [],
          lastGateViolations: threadsViolations,
          createdAtIso: nowIso,
          updatedAtIso: nowIso,
        },
        extracted?.articleId ? { articleId: extracted.articleId } : undefined
      );
      return true;
    }

    if (platform === 'linkedin' && linkedinCard.data?.post.trim()) {
      const pack = wantCarousel ? linkedinCard.data.carousel_pack : undefined;
      onStageDraft(
        {
          id: linkedinCard.data.draftId || `draft-linkedin-${Date.now()}`,
          workspaceId,
          platform: 'linkedin',
          status,
          sourceTitle,
          sourceDomain,
          sourceUrl,
          post: linkedinCard.data.post,
          replyLink: linkedinCard.data.first_comment_link ?? '',
          mediaPrompt: pack
            ? `7-slide 4:5 PDF carousel: ${pack.document_title}`
            : 'Text-only LinkedIn post',
          imageAsset: uploadedImage,
          syntheticMediaDisclosure,
          disclosureLabel,
          carouselId: linkedinCard.data.carouselId,
          carouselPack: pack,
          comments: [],
          lastGateViolations: linkedinViolations,
          createdAtIso: nowIso,
          updatedAtIso: nowIso,
        },
        extracted?.articleId ? { articleId: extracted.articleId } : undefined
      );
      return true;
    }

    return false;
  };

  const handleStageAction = (status: 'DRAFT' | 'IN_REVIEW') => {
    const targets: PlatformId[] = allPlatforms
      ? (['x', 'threads', 'linkedin'] as PlatformId[]).filter((p) => {
          if (p === 'x') return Boolean(xCard.data?.post.trim());
          if (p === 'threads') return Boolean(threadsCard.data?.post.trim());
          return Boolean(linkedinCard.data?.post.trim());
        })
      : [activeTab];

    const effectiveTargets = targets.length > 0 ? targets : [activeTab];

    for (const target of effectiveTargets) {
      const check =
        target === 'x'
          ? xLinkFormat
          : target === 'threads'
            ? threadsLinkFormat
            : linkedinLinkFormat;
      if (!check.ok) {
        setActiveTab(target);
        setSourceError(check.error || 'First comment link must be a valid public http(s) URL.');
        return;
      }
    }

    let count = 0;
    for (const target of effectiveTargets) {
      if (stagePlatformDraft(target, status)) count += 1;
    }

    if (count === 0) {
      setSourceError('Write or generate draft copy before saving or sending to Review Queue.');
      return;
    }

    const label = status === 'IN_REVIEW' ? 'Sent to Review Queue' : 'Saved as Draft';
    const msg =
      count > 1
        ? `${label} (${count} platforms).`
        : `${label} (${effectiveTargets[0].toUpperCase()}).`;
    setStagedNotice(msg);
    onNotify(msg);
  };

  const activeText =
    activeTab === 'x'
      ? xCard.data?.post ?? ''
      : activeTab === 'threads'
        ? threadsCard.data?.post ?? ''
        : linkedinCard.data?.post ?? '';

  const activePhase =
    activeTab === 'x'
      ? xCard.phase
      : activeTab === 'threads'
        ? threadsCard.phase
        : linkedinCard.phase;

  const activeViolations =
    activeTab === 'x'
      ? xViolations
      : activeTab === 'threads'
        ? threadsViolations
        : linkedinViolations;

  const activeMeta =
    activeTab === 'x'
      ? xCard.meta
      : activeTab === 'threads'
        ? threadsCard.meta
        : linkedinCard.meta;

  const activeError =
    activeTab === 'x'
      ? xCard.errorMessage
      : activeTab === 'threads'
        ? threadsCard.errorMessage
        : linkedinCard.errorMessage;

  const previewText = useMemo(() => {
    if (previewPlatform === 'x_free' || previewPlatform === 'x_premium') {
      return xCard.data?.post ?? '';
    }
    if (previewPlatform === 'threads') return threadsCard.data?.post ?? '';
    return linkedinCard.data?.post ?? '';
  }, [previewPlatform, xCard.data?.post, threadsCard.data?.post, linkedinCard.data?.post]);

  const charCount = activeText.trim().length;
  const gateCap = activeTab === 'x' ? 270 : activeTab === 'threads' ? 480 : 1200;
  const platformMax = activeTab === 'x' ? 280 : activeTab === 'threads' ? 500 : 3000;
  const gatePassed = activeViolations.length === 0 && !activeMeta?.degraded;

  const hasCarouselPack = Boolean(
    linkedinCard.data?.carousel_pack && linkedinCard.data.carousel_pack.slides.length > 0
  );

  const tabItems: Array<{ id: PlatformId; label: string; phase: CardPhase }> = [
    { id: 'x', label: 'X', phase: xCard.phase },
    { id: 'threads', label: 'Threads', phase: threadsCard.phase },
    { id: 'linkedin', label: 'LinkedIn', phase: linkedinCard.phase },
  ];

  const briefChips = useMemo(() => {
    if (!breakdown) return [];
    return [
      ...breakdown.takeaways.map((item) => ({ ...item, kind: 'takeaways' as const })),
      ...breakdown.drawbacks.map((item) => ({ ...item, kind: 'drawbacks' as const })),
    ];
  }, [breakdown]);

  const runTotals = useMemo(() => summarizeSessionCycles(runCycles), [runCycles]);

  const previewReplyLink = useMemo(() => {
    if (previewPlatform === 'x_free' || previewPlatform === 'x_premium') {
      return xCard.data?.reply_link || null;
    }
    if (previewPlatform === 'threads') {
      return threadsCard.data?.reply_link || null;
    }
    return linkedinCard.data?.first_comment_link || null;
  }, [
    previewPlatform,
    xCard.data?.reply_link,
    threadsCard.data?.reply_link,
    linkedinCard.data?.first_comment_link,
  ]);

  return (
    <div className="flex-1 flex flex-col min-w-0">
      {/* Top Input Bar (Full width above split) */}
      <section className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 lg:px-8 lg:py-4 flex flex-col gap-2.5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void analyzeSource();
          }}
          className="flex flex-col lg:flex-row lg:items-center gap-2 lg:gap-4"
        >
          <div className="relative flex-1 flex items-center">
            <Link2
              className="w-[18px] h-[18px] text-[var(--ink-secondary)] absolute left-3 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Source input"
              value={sourceInput}
              onChange={(e) => setSourceInput(e.target.value)}
              placeholder="Paste Web URL, YouTube link, or plain text..."
              className="w-full rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] pl-10 pr-24 py-2 text-[14px] leading-[21px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-primary)] focus:ring-1 focus:ring-[var(--accent-primary)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setRawNotesOpen((v) => !v)}
              aria-expanded={rawNotesOpen}
              className="absolute right-2 inline-flex items-center gap-1 px-2 py-1 rounded text-[12px] font-bold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] studio-transition cursor-pointer whitespace-nowrap"
            >
              <ChevronsUpDown className="w-3.5 h-3.5" />
              <span>Raw notes</span>
            </button>
          </div>

          <div className="flex items-center justify-between lg:justify-end gap-3 shrink-0">
            <button
              type="submit"
              disabled={analyzingSource}
              className="min-h-10 lg:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded border border-[var(--border-control)] bg-[var(--bg-surface)] text-[var(--ink-primary)] text-[13px] lg:text-[14px] font-bold hover:bg-[var(--bg-container)] disabled:opacity-50 studio-transition cursor-pointer whitespace-nowrap shrink-0"
            >
              {analyzingSource && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{analyzingSource ? 'Analyzing…' : 'Analyze Source'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenVoiceModal}
              className="inline-flex items-center gap-1.5 text-[12px] lg:text-[13px] text-[var(--ink-secondary)] hover:text-[var(--accent-primary)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {voiceProfile.voiceLocked ? (
                <Lock className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
              ) : (
                <Unlock className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
              )}
              <span>
                Personal Voice · {voiceProfile.voiceLocked ? 'Locked' : 'Unlocked'} ·{' '}
                <span className="underline text-[var(--accent-primary)]">Adjust Tone</span>
              </span>
            </button>
          </div>
        </form>

        {rawNotesOpen && (
          <div className="pt-1">
            <textarea
              ref={rawNotesRef}
              rows={3}
              value={rawNotesInput}
              onChange={(e) => setRawNotesInput(e.target.value)}
              placeholder="Paste longer working notes or transcript excerpts..."
              className="w-full rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] p-3 text-[14px] leading-[21px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-primary)] focus:outline-none resize-y"
            />
          </div>
        )}

        {fallbackNotice && (
          <div className="flex items-start gap-2 rounded border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-3.5 py-2.5 text-[12px] text-[var(--status-warning)]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="flex flex-col gap-0.5">
              {activeSource?.paywallDetected && (
                <span className="font-bold">
                  Paywall or Gated Site Detected — Automated Reading Stopped
                </span>
              )}
              <span>
                {activeSource?.paywallDetected && activeSource.paywallReason
                  ? `${activeSource.paywallReason} Paste your own notes or permitted excerpts below instead.`
                  : fallbackNotice}
              </span>
            </div>
          </div>
        )}

        {sourceError && (
          <div className="flex items-start justify-between gap-2 rounded border border-[#BA1A1A]/40 bg-[#BA1A1A]/10 px-3.5 py-2.5 text-[12px] text-[#BA1A1A] dark:text-[#F87171]">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{sourceError}</span>
            </div>
            <button
              type="button"
              onClick={() => setSourceError(null)}
              className="font-mono text-[11px] underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
      </section>

      {/* Collapsible Brief Strip (Core Thesis + Clickable Takeaways & Tradeoffs) */}
      {breakdown && (
        <section className="border-b border-[var(--border-hairline)] bg-[var(--bg-container-low)] px-4 py-3 lg:px-8 lg:py-4 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3 min-w-0">
              <span className="text-[12px] leading-[16px] font-bold text-[var(--accent-primary)] shrink-0">
                Core Thesis
              </span>
              <p className="text-[13px] lg:text-[14px] leading-[19px] lg:leading-[21px] text-[var(--ink-primary)] line-clamp-2 sm:truncate">
                {breakdown.overview}
              </p>
            </div>

            <button
              type="button"
              aria-expanded={briefExpanded}
              onClick={() => setBriefExpanded((v) => !v)}
              className="inline-flex items-center gap-1 text-[12px] font-bold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] shrink-0 cursor-pointer whitespace-nowrap"
            >
              <span>{briefExpanded ? 'Hide Brief' : 'Show Brief'}</span>
              {briefExpanded ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>
          </div>

          {briefExpanded && briefChips.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <div className="flex items-center gap-1.5 lg:gap-2 overflow-x-auto lg:flex-wrap pb-0.5">
                <span className="hidden lg:inline text-[12px] font-bold text-[var(--ink-secondary)] mr-1 whitespace-nowrap">
                  Takeaways &amp; Tradeoffs:
                </span>
                {briefChips.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => handleToggleBreakdownChip(chip.kind, chip.id)}
                    className={`px-2.5 py-1 rounded border text-[12px] font-bold studio-transition whitespace-nowrap shrink-0 max-w-[260px] truncate cursor-pointer ${
                      chip.selected
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)] text-[var(--accent-tint-ink)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:border-[var(--accent-primary)]'
                    }`}
                    title={chip.text}
                  >
                    {chip.text}
                  </button>
                ))}
              </div>

              {extracted && (
                <button
                  type="button"
                  onClick={() =>
                    triggerDraftsForSource(extracted, getSelectedHighlights(breakdown))
                  }
                  className="inline-flex items-center gap-1 px-3 py-1 rounded border border-[var(--border-control)] bg-[var(--bg-surface)] text-[12px] font-bold text-[var(--ink-primary)] hover:bg-[var(--bg-container)] studio-transition whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Draft from Selection</span>
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {/* Immediate Per-Cycle & Current Run Telemetry Strip */}
      {lastCycleTelemetry && (
        <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-1.5 lg:px-8 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[var(--ink-secondary)]">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
            <span className="font-sans font-bold text-[var(--accent-primary)]">
              Last Cycle · {lastCycleTelemetry.label}
            </span>
            <span>{formatDurationMs(lastCycleTelemetry.durationMs)}</span>
            <span>
              {lastCycleTelemetry.tokensIn.toLocaleString()} in /{' '}
              {(lastCycleTelemetry.tokensOut + (lastCycleTelemetry.thoughtTokens || 0)).toLocaleString()}{' '}
              out
            </span>
            <span className="font-bold text-[var(--ink-primary)]">
              {formatUsd(lastCycleTelemetry.costUsd)} / {formatInr(lastCycleTelemetry.costInr)}
            </span>
          </div>

          <div className="flex items-center gap-2 text-[var(--ink-secondary)]">
            <span>
              Run total ({runTotals.cycleCount} step{runTotals.cycleCount === 1 ? '' : 's'} ·{' '}
              {formatDurationMs(runTotals.totalDurationMs)}):
            </span>
            <span className="font-bold text-[var(--ink-primary)]">
              {formatUsd(runTotals.totalCostUsd)} / {formatInr(runTotals.totalCostInr)}
            </span>
          </div>
        </div>
      )}

      {/* Mobile (<lg) Platform Selector + Editor | Preview Switcher */}
      <div className="lg:hidden border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2 flex items-center justify-between gap-2">
        <div role="tablist" aria-label="Platforms" className="flex items-center gap-4">
          {tabItems.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSelectPlatformTab(tab.id)}
                className={`text-[12px] font-bold pb-0.5 border-b-2 studio-transition cursor-pointer whitespace-nowrap ${
                  active
                    ? 'text-[var(--accent-primary)] border-[var(--accent-primary)]'
                    : 'text-[var(--ink-secondary)] border-transparent'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div
          role="tablist"
          aria-label="View mode"
          className="inline-flex rounded border border-[var(--border-hairline)] bg-[var(--bg-container-low)] dark:bg-[var(--bg-inset)] p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'editor'}
            onClick={() => setMobilePane('editor')}
            className={`px-2.5 py-1 rounded-sm text-[12px] font-bold studio-transition cursor-pointer ${
              mobilePane === 'editor'
                ? 'bg-[var(--bg-elevated)] dark:bg-[var(--bg-surface)] text-[var(--ink-primary)]'
                : 'text-[var(--ink-secondary)]'
            }`}
          >
            Editor
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'preview'}
            onClick={() => setMobilePane('preview')}
            className={`px-2.5 py-1 rounded-sm text-[12px] font-bold studio-transition cursor-pointer ${
              mobilePane === 'preview'
                ? 'bg-[var(--bg-elevated)] dark:bg-[var(--bg-surface)] text-[var(--ink-primary)]'
                : 'text-[var(--ink-secondary)]'
            }`}
          >
            Preview
          </button>
        </div>
      </div>

      {/* Two-Pane 50/50 Split Workspace */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-w-0">
        {/* Left Pane: Drafting & Media */}
        <section
          className={`lg:col-span-6 lg:border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-4 lg:p-8 flex-col justify-between gap-6 ${
            mobilePane === 'editor' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="flex flex-col gap-4 lg:gap-5">
            {/* Desktop Platform Selector: Tabs + All Platforms checkbox */}
            <div className="hidden lg:flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-2">
              <div role="tablist" aria-label="Platforms" className="flex items-center gap-6">
                {tabItems.map((tab) => {
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => handleSelectPlatformTab(tab.id)}
                      className={`pb-2 -mb-[9px] border-b-2 inline-flex items-center gap-1.5 text-[14px] font-bold studio-transition whitespace-nowrap cursor-pointer ${
                        active
                          ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]'
                          : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      <span>{tab.label}</span>
                      {tab.phase === 'loading' && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)]" />
                      )}
                      {tab.phase === 'error' && (
                        <AlertTriangle className="w-3.5 h-3.5 text-[#BA1A1A] dark:text-[#F87171]" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-4">
                {extracted && (
                  <button
                    type="button"
                    disabled={activePhase === 'loading'}
                    onClick={() =>
                      void runPlatformGeneration(
                        activeTab,
                        extracted,
                        undefined,
                        getSelectedHighlights(breakdown)
                      )
                    }
                    className="inline-flex items-center gap-1 text-[12px] font-bold text-[var(--ink-secondary)] hover:text-[var(--accent-primary)] disabled:opacity-40 cursor-pointer"
                    title={`Regenerate ${activeTab}`}
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${activePhase === 'loading' ? 'animate-spin' : ''}`}
                    />
                    <span>Regenerate</span>
                  </button>
                )}

                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={allPlatforms}
                    onChange={(e) => setAllPlatforms(e.target.checked)}
                    className="rounded-sm border-[var(--border-control)] bg-[var(--bg-elevated)] accent-[var(--accent-button)]"
                  />
                  <span className="text-[12px] font-bold text-[var(--ink-secondary)]">
                    All Platforms
                  </span>
                </label>
              </div>
            </div>

            {/* Active Draft Area */}
            {activePhase === 'loading' ? (
              <div className="space-y-3 animate-pulse py-4">
                <div className="h-4 bg-[var(--border-hairline)] rounded w-11/12" />
                <div className="h-4 bg-[var(--border-hairline)] rounded w-full" />
                <div className="h-4 bg-[var(--border-hairline)] rounded w-9/12" />
                <div className="h-36 bg-[var(--bg-container)] rounded" />
              </div>
            ) : activePhase === 'error' ? (
              <div className="p-4 rounded border border-[#BA1A1A]/40 bg-[#BA1A1A]/10 space-y-2.5 text-[13px] text-[#BA1A1A] dark:text-[#F87171]">
                <p className="font-bold">Generation Failed ({activeTab.toUpperCase()})</p>
                <p>{activeError || 'Upstream generation failed. Click retry or type manually.'}</p>
                <div className="flex flex-wrap gap-2">
                  {extracted && (
                    <button
                      type="button"
                      onClick={() =>
                        void runPlatformGeneration(
                          activeTab,
                          extracted,
                          undefined,
                          getSelectedHighlights(breakdown)
                        )
                      }
                      className="px-3 py-1.5 rounded bg-[#BA1A1A] text-white text-[12px] font-bold cursor-pointer"
                    >
                      Retry {activeTab.toUpperCase()}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (activeTab === 'x') updateXData({ post: '' });
                      else if (activeTab === 'threads') updateThreadsData({ post: '' });
                      else updateLinkedinData({ post: '' });
                    }}
                    className="px-3 py-1.5 rounded border border-[var(--border-control)] bg-[var(--bg-surface)] text-[var(--ink-primary)] text-[12px] font-bold cursor-pointer"
                  >
                    Write Manually
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <textarea
                  rows={7}
                  aria-label="Draft editor"
                  value={activeText}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (activeTab === 'x') updateXData({ post: val });
                    else if (activeTab === 'threads') updateThreadsData({ post: val });
                    else updateLinkedinData({ post: val });
                  }}
                  placeholder={
                    activeTab === 'x'
                      ? 'Draft or analyze a source above for X (<= 270 chars, 0 links, 0 hashtags)...'
                      : activeTab === 'threads'
                        ? 'Draft or analyze a source above for Threads (250–380 chars)...'
                        : 'Draft or analyze a source above for LinkedIn (800–1,200 chars, sharp hook)...'
                  }
                  className="w-full rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] p-3 lg:p-4 text-[14px] leading-[21px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-primary)] focus:ring-1 focus:ring-[var(--accent-primary)] focus:outline-none resize-y"
                />

                {/* Gate Status & Live Character Counter */}
                <div className="flex items-center justify-between pt-1">
                  {gatePassed ? (
                    <div className="inline-flex items-center gap-1.5 text-[#1F6E4A] dark:text-[#4ADE80]">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span className="font-mono text-[12px] font-medium tabular-nums">
                        Gate Pass · {charCount}/{gateCap} chars
                      </span>
                    </div>
                  ) : (
                    <div className="inline-flex items-center gap-1.5 text-[#BA1A1A] dark:text-[#F87171]">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span className="font-mono text-[12px] font-medium tabular-nums">
                        {activeViolations.length} Violation
                        {activeViolations.length === 1 ? '' : 's'} · {charCount}/{gateCap} chars
                      </span>
                    </div>
                  )}

                  <span className="font-mono text-[12px] font-medium tabular-nums text-[var(--ink-secondary)]">
                    {charCount.toLocaleString()} / {platformMax.toLocaleString()} chars
                  </span>
                </div>

                {activeViolations.length > 0 && (
                  <ul className="mt-1 space-y-1 text-[12px] bg-[#BA1A1A]/10 border border-[#BA1A1A]/35 rounded px-3 py-2">
                    {activeViolations.map((v, idx) => (
                      <li key={`${v.code}-${idx}`} className="flex items-start gap-2">
                        <span className="font-mono text-[11px] text-[#BA1A1A] dark:text-[#F87171] shrink-0 mt-0.5">
                          {v.code}
                        </span>
                        <span className="text-[var(--ink-primary)]">{v.message}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* Phase 1 Media Photo / Screenshot Upload Row */}
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = e.dataTransfer.files?.[0];
                if (file) void handleUploadFile(file);
              }}
              className="rounded border border-dashed border-[var(--border-control)] bg-[var(--bg-container-low)] p-2.5 lg:p-3 flex items-center justify-between gap-3"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleUploadFile(file);
                  e.target.value = '';
                }}
                className="sr-only"
              />

              {uploadedImage ? (
                <>
                  <div className="flex items-center gap-3 min-w-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={uploadedImage.url}
                      alt={uploadedImage.fileName}
                      className="w-12 h-8 lg:w-16 lg:h-10 object-cover rounded-sm border border-[var(--border-hairline)] shrink-0"
                    />
                    <div className="flex flex-col min-w-0">
                      <span className="text-[12px] font-bold text-[var(--ink-primary)] truncate">
                        Upload Photo / Screenshot
                      </span>
                      <span className="font-mono text-[11px] text-[var(--ink-secondary)] truncate">
                        {uploadedImage.fileName} · {Math.max(1, Math.round(uploadedImage.sizeBytes / 1024))} KB
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setUploadedImage(null)}
                    aria-label="Remove attachment"
                    className="inline-flex items-center justify-center w-7 h-7 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] shrink-0 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ImagePlus className="w-4 h-4 text-[var(--ink-secondary)] shrink-0" />
                    <div className="flex flex-col min-w-0">
                      <span className="text-[12px] font-bold text-[var(--ink-primary)] truncate">
                        Upload Photo / Screenshot
                      </span>
                      <span className="font-mono text-[11px] text-[var(--ink-secondary)] truncate">
                        PNG, JPEG, WebP · ≤ 4 MB
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={uploadingImage}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[var(--border-control)] bg-[var(--bg-surface)] text-[12px] font-bold text-[var(--ink-primary)] hover:bg-[var(--bg-container)] disabled:opacity-50 studio-transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {uploadingImage && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{uploadingImage ? 'Uploading…' : 'Choose Image'}</span>
                  </button>
                </>
              )}
            </div>

            {uploadError && (
              <p className="text-[12px] text-[#BA1A1A] dark:text-[#F87171]">{uploadError}</p>
            )}

            {/* First Comment Link (+ Topic Tag on Threads) */}
            {(() => {
              const activeLinkVal =
                activeTab === 'x'
                  ? xCard.data?.reply_link ?? ''
                  : activeTab === 'threads'
                    ? threadsCard.data?.reply_link ?? ''
                    : linkedinCard.data?.first_comment_link ?? '';
              const activeFormat =
                activeTab === 'x'
                  ? xLinkFormat
                  : activeTab === 'threads'
                    ? threadsLinkFormat
                    : linkedinLinkFormat;
              const activeCheck = linkCheckStatus[activeTab];

              const handleLinkChange = (val: string) => {
                setLinkCheckStatus((prev) => ({ ...prev, [activeTab]: undefined }));
                if (activeTab === 'x') updateXData({ reply_link: val });
                else if (activeTab === 'threads') updateThreadsData({ reply_link: val });
                else updateLinkedinData({ first_comment_link: val.trim() ? val : null });
              };

              const linkField = (
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-bold text-[var(--ink-primary)]">
                      First Comment Link
                    </span>
                    {activeLinkVal.trim() && (
                      <button
                        type="button"
                        disabled={Boolean(activeCheck?.checking)}
                        onClick={() =>
                          void handleCheckFirstCommentLink(activeTab, activeLinkVal)
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--accent-primary)] hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        {activeCheck?.checking && (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        )}
                        <span>{activeCheck?.checking ? 'Checking…' : 'Check Link'}</span>
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    inputMode="url"
                    aria-label="First Comment Link"
                    aria-invalid={!activeFormat.ok}
                    value={activeLinkVal}
                    onChange={(e) => handleLinkChange(e.target.value)}
                    placeholder="https://..."
                    className={`w-full rounded border bg-[var(--bg-elevated)] px-3.5 py-2 text-[14px] text-[var(--ink-primary)] focus:outline-none ${
                      !activeFormat.ok
                        ? 'border-[#BA1A1A] focus:border-[#BA1A1A]'
                        : 'border-[var(--border-control)] focus:border-[var(--accent-primary)]'
                    }`}
                  />
                  {!activeFormat.ok && activeFormat.error && (
                    <p className="text-[11px] font-medium text-[#BA1A1A] dark:text-[#F87171]">
                      {activeFormat.error}
                    </p>
                  )}
                  {activeFormat.ok && activeCheck?.message && (
                    <p
                      className={`text-[11px] font-medium ${
                        activeCheck.ok
                          ? 'text-[#1F6E4A] dark:text-[#4ADE80]'
                          : 'text-[var(--status-warning)]'
                      }`}
                    >
                      {activeCheck.paywallDetected
                        ? `Paywall/Gate Warning: ${activeCheck.message}`
                        : activeCheck.message}
                    </p>
                  )}
                </div>
              );

              if (activeTab === 'threads') {
                return (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1">
                      <span className="text-[12px] font-bold text-[var(--ink-primary)]">
                        Topic Tag (no #)
                      </span>
                      <input
                        type="text"
                        value={threadsCard.data?.topic_tag ?? ''}
                        onChange={(e) => updateThreadsData({ topic_tag: e.target.value })}
                        placeholder="CreatorNotes"
                        className="w-full rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3.5 py-2 text-[14px] text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                      />
                    </label>
                    {linkField}
                  </div>
                );
              }

              return linkField;
            })()}

            {/* LinkedIn-only Opt-In Carousel Box (Hidden on X & Threads) */}
            {activeTab === 'linkedin' && (
              <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-container-low)] p-3 lg:p-4 flex flex-col gap-3">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={wantCarousel}
                    onChange={(e) => setWantCarousel(e.target.checked)}
                    className="rounded-sm border-[var(--border-control)] bg-[var(--bg-elevated)] accent-[var(--accent-button)]"
                  />
                  <span className="text-[12px] lg:text-[13px] font-bold text-[var(--ink-primary)]">
                    Include 7-slide PDF carousel
                  </span>
                </label>

                {(wantCarousel || hasCarouselPack) && (
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pl-0 sm:pl-6">
                    <button
                      type="button"
                      disabled={carouselLoading}
                      onClick={() => void handleGenerateCarousel()}
                      className="w-full sm:w-auto min-h-10 sm:min-h-[34px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded border border-[var(--border-control)] bg-[var(--bg-surface)] text-[12px] font-bold text-[var(--ink-primary)] hover:bg-[var(--bg-container)] disabled:opacity-50 studio-transition cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {carouselLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>
                        {carouselLoading
                          ? 'Generating…'
                          : hasCarouselPack
                            ? 'Regenerate 7-Slide Carousel'
                            : 'Generate 7-Slide Carousel'}
                      </span>
                    </button>
                    <span className="text-[12px] text-[var(--ink-secondary)]">
                      Generates 4:5 slides on demand — text drafts stay instant
                    </span>
                  </div>
                )}

                {carouselError && (
                  <p className="text-[12px] text-[#BA1A1A] dark:text-[#F87171]">
                    {carouselError}
                  </p>
                )}

                {wantCarousel && hasCarouselPack && linkedinCard.data?.carousel_pack && (
                  <CarouselPreviewer
                    carousel={linkedinCard.data.carousel_pack}
                    brandSlug={brandSlug}
                    authToken={authToken}
                    onChange={(nextCarousel: CarouselBlueprint) => {
                      setLinkedinCard((prev) =>
                        prev.data
                          ? { ...prev, data: { ...prev.data, carousel_pack: nextCarousel } }
                          : prev
                      );
                    }}
                  />
                )}
              </div>
            )}

            {stagedNotice && (
              <div className="rounded border border-[#1F6E4A]/40 bg-[#1F6E4A]/10 px-3.5 py-2 text-[12px] text-[#1F6E4A] dark:text-[#4ADE80]">
                {stagedNotice}
              </div>
            )}

            {/* Compliance Disclosure Toggle (India IT Rules) */}
            <label className="flex items-start gap-2.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-inset)] px-3 py-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={syntheticMediaDisclosure}
                onChange={(e) => setSyntheticMediaDisclosure(e.target.checked)}
                className="mt-0.5 rounded-sm border-[var(--border-control)] bg-[var(--bg-elevated)] accent-[var(--accent-button)]"
              />
              <span className="flex flex-col gap-0.5">
                <span className="text-[12px] font-bold text-[var(--ink-primary)]">
                  Include AI-assisted / synthetic media disclosure (India IT Rules)
                </span>
                <span className="text-[11px] text-[var(--ink-secondary)]">
                  Appends &ldquo;{DEFAULT_SYNTHETIC_MEDIA_DISCLOSURE}&rdquo; before scheduling or publishing externally.
                </span>
              </span>
            </label>
          </div>

          {/* Bottom Actions */}
          <footer className="pt-4 border-t border-[var(--border-hairline)] flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 lg:gap-4">
            <button
              type="button"
              onClick={() => handleStageAction('DRAFT')}
              className="w-full sm:w-auto min-h-11 lg:min-h-[40px] inline-flex items-center justify-center px-4 py-2 rounded border border-[var(--border-control)] bg-[var(--bg-surface)] text-[var(--ink-primary)] text-[14px] font-bold hover:bg-[var(--bg-container)] studio-transition cursor-pointer whitespace-nowrap"
            >
              Save Draft
            </button>

            <button
              type="button"
              onClick={() => handleStageAction('IN_REVIEW')}
              className="w-full sm:w-auto min-h-11 lg:min-h-[40px] inline-flex items-center justify-center px-6 py-2 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[14px] font-bold studio-transition cursor-pointer whitespace-nowrap"
            >
              Send to Review Queue
            </button>
          </footer>
        </section>

        {/* Right Pane: Platform Read-Mode Preview */}
        <section
          className={`lg:col-span-6 bg-[var(--bg-container-low)] px-4 py-4 lg:p-8 flex-col gap-6 ${
            mobilePane === 'preview' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <PlatformReadPreview
            text={previewText}
            platform={previewPlatform}
            onChangePlatform={handlePreviewPlatformChange}
            allowedPlatforms={SCOPED_PREVIEW_PLATFORMS}
            syncMode="tab-locked"
            authorName={workspaceName}
            creatorHandle={creatorHandle}
            replyLink={previewReplyLink}
            topicTag={threadsCard.data?.topic_tag}
            carouselPack={wantCarousel ? linkedinCard.data?.carousel_pack : undefined}
            mediaAttachment={
              uploadedImage
                ? {
                    mediaType: 'IMAGE',
                    storageRef: uploadedImage.url,
                    contextNote: uploadedImage.fileName,
                  }
                : null
            }
          />
        </section>
      </div>
    </div>
  );
}
