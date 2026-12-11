import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AgentPlatform,
  GhostwriterCarouselSlide,
  LinkedInSuggestedMediaType,
  QueuedPost,
  RankedArticle,
  ThreadsSuggestedMediaType,
  UserSettings,
  XSuggestedMediaType,
} from '../types';
import { TopicBeat } from '../utils/topics';
import {
  fetchDailyLinkedIn,
  fetchDailyThreads,
  fetchDailyX,
  refineSocialPost,
} from '../services/geminiService';
import {
  buildDefaultFirstComment,
  copyTextToClipboard,
  downloadTextFile,
} from '../utils/platformGates';
import {
  DailyHabitState,
  WarmupStatus,
  getNicheOutreachLinks,
  loadDailyHabit,
  saveDailyHabit,
  suggestNextLinkedInSlot,
} from '../utils/accountWarmup';
import PlatformGateBar from './PlatformGateBar';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  MessageSquare,
  Newspaper,
  RefreshCw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';

interface ExternalIngestTiming {
  url: string;
  extractMs: number;
  startedAt: number;
  runId: number;
}

interface GenerationTimingRecord {
  url: string;
  title: string;
  extractMs: number | null;
  xMs: number;
  threadsMs: number;
  linkedinMs: number;
  generateMs: number;
  totalMs: number;
  recordedAt: string;
}

interface DailyDraftEntry {
  x: string;
  threads: string;
  linkedin: string;
  xComment: string;
  threadsComment: string;
  linkedinComment: string;
  threadsTag: string;
  xSuggestedMedia: XSuggestedMediaType;
  xMediaPrompt: string;
  threadsSuggestedMedia: ThreadsSuggestedMediaType;
  threadsMediaPrompt: string;
  linkedinSuggestedMedia: LinkedInSuggestedMediaType;
  linkedinCarousel: {
    document_title: string;
    aspect_ratio: '4:5 (1080x1350)';
    slides: GhostwriterCarouselSlide[];
  };
  channelStatus: Record<AgentPlatform, 'idle' | 'loading' | 'ready' | 'error'>;
  channelError: Record<AgentPlatform, string | null>;
  scores: Record<AgentPlatform, { engagement: number; readability: number; optimization: number }>;
}

function createEmptyDraftEntry(articleTitle: string): DailyDraftEntry {
  return {
    x: '',
    threads: '',
    linkedin: '',
    xComment: '',
    threadsComment: '',
    linkedinComment: '',
    threadsTag: '',
    xSuggestedMedia: 'single_image',
    xMediaPrompt: '',
    threadsSuggestedMedia: 'carousel_images',
    threadsMediaPrompt: '',
    linkedinSuggestedMedia: 'pdf_carousel',
    linkedinCarousel: {
      document_title: `${articleTitle.slice(0, 72)} — Clean Tech Blueprint`,
      aspect_ratio: '4:5 (1080x1350)',
      slides: [],
    },
    channelStatus: { x: 'loading', threads: 'loading', linkedin: 'loading' },
    channelError: { x: null, threads: null, linkedin: null },
    scores: {
      x: { engagement: 94, readability: 95, optimization: 96 },
      threads: { engagement: 93, readability: 95, optimization: 95 },
      linkedin: { engagement: 94, readability: 94, optimization: 96 },
    },
  };
}

interface DailyModeViewProps {
  articles: RankedArticle[];
  isLoadingFeed: boolean;
  activeTopic: TopicBeat;
  activeVoiceName: string;
  settings: UserSettings;
  queuedPosts: QueuedPost[];
  warmupStatus: WarmupStatus;
  externalSelectedUrl?: string | null;
  externalIngestTiming?: ExternalIngestTiming | null;
  onRefreshFeed: () => void;
  onOpenIngestModal: () => void;
  onBrowseFullFeed: () => void;
  onSaveDraftsToQueue: (posts: QueuedPost[]) => void;
  onGoToQueue: () => void;
}

const CHANNEL_ORDER: AgentPlatform[] = ['x', 'threads', 'linkedin'];

const CHANNEL_LABELS: Record<AgentPlatform, { label: string; hint: string }> = {
  x: {
    label: 'X (Twitter)',
    hint: '≤270 chars · 2–3 blank-line sentences · debate question <60c · 0 # · 0 links',
  },
  threads: {
    label: 'Threads',
    hint: '250–380 chars · developer lounge DX · 1 CamelCase topic_tag · 0 links',
  },
  linkedin: {
    label: 'LinkedIn',
    hint: '800–1,200 chars · hook <210 · double-spaced \\n\\n · First-Principles framing',
  },
};

function sanitizeThreadsTag(raw: string): string {
  const cleaned = (raw || '').replace(/^#+/, '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 50);
  return cleaned || 'OpenSourceAI';
}

const DailyModeView: React.FC<DailyModeViewProps> = ({
  articles,
  isLoadingFeed,
  activeTopic,
  activeVoiceName,
  settings,
  queuedPosts,
  warmupStatus,
  externalSelectedUrl,
  externalIngestTiming,
  onRefreshFeed,
  onOpenIngestModal,
  onBrowseFullFeed,
  onSaveDraftsToQueue,
  onGoToQueue,
}) => {
  const topStories = useMemo(() => articles.slice(0, 5), [articles]);
  const [habit, setHabit] = useState<DailyHabitState>(() => loadDailyHabit());
  const [selectedUrl, setSelectedUrl] = useState<string>(() => loadDailyHabit().selectedStoryUrl || '');

  // Cache 3-platform Builder/Dev drafts + media prompts + 7-slide LinkedIn carousel keyed by article.url
  const [draftCache, setDraftCache] = useState<Record<string, DailyDraftEntry>>({});

  const [draftLoading, setDraftLoading] = useState<boolean>(false);
  const [liveGenerateMs, setLiveGenerateMs] = useState<number>(0);
  const [activeExtractMs, setActiveExtractMs] = useState<number | null>(null);
  const [extractMsByUrl, setExtractMsByUrl] = useState<Record<string, number>>({});
  const [liveChannelMs, setLiveChannelMs] = useState<{
    x: number | null;
    threads: number | null;
    linkedin: number | null;
  }>({ x: null, threads: null, linkedin: null });
  const [timingByUrl, setTimingByUrl] = useState<Record<string, GenerationTimingRecord>>({});
  const [timingHistory, setTimingHistory] = useState<GenerationTimingRecord[]>([]);
  const [copiedTiming, setCopiedTiming] = useState<'single' | 'all' | null>(null);
  const [copiedMedia, setCopiedMedia] = useState<'x' | 'threads' | 'linkedin' | null>(null);
  const [fixingPlatform, setFixingPlatform] = useState<AgentPlatform | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [copiedPlatform, setCopiedPlatform] = useState<AgentPlatform | null>(null);
  const [copiedJson, setCopiedJson] = useState<boolean>(false);
  const [jsonPreview, setJsonPreview] = useState<{ articleUrl: string; text: string } | null>(null);
  const [stagedFeedback, setStagedFeedback] = useState<string | null>(null);

  const lastHandledIngestRunRef = useRef<number | null>(null);
  const pendingIngestTimingRef = useRef<ExternalIngestTiming | null>(null);
  const activeGenTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (activeGenTimerRef.current !== null) {
        window.clearInterval(activeGenTimerRef.current);
      }
    };
  }, []);

  // Sync newly ingested external URL directly into Daily Dashboard selection
  useEffect(() => {
    if (!externalSelectedUrl) return;
    setSelectedUrl(externalSelectedUrl);
    setHabit((h) => ({ ...h, learnDone: true }));
    setStagedFeedback(null);
  }, [externalSelectedUrl]);

  // Capture external fetch/extract timing immediately when pasted URL finishes extracting
  useEffect(() => {
    if (!externalIngestTiming) return;
    setExtractMsByUrl((prev) => ({
      ...prev,
      [externalIngestTiming.url]: externalIngestTiming.extractMs,
    }));
  }, [externalIngestTiming?.runId, externalIngestTiming?.url, externalIngestTiming?.extractMs]);

  // Keep daily habit persisted in localStorage
  useEffect(() => {
    saveDailyHabit({ ...habit, selectedStoryUrl: selectedUrl || habit.selectedStoryUrl });
  }, [habit, selectedUrl]);

  // Select #1 top story automatically if none selected yet
  useEffect(() => {
    if (articles.length === 0) return;
    const stillExists = articles.some((s) => s.url === selectedUrl);
    if (!selectedUrl || !stillExists) {
      setSelectedUrl(topStories[0]?.url || articles[0].url);
    }
  }, [articles, topStories, selectedUrl]);

  const selectedArticle = useMemo(
    () => articles.find((s) => s.url === selectedUrl) || topStories[0] || null,
    [articles, topStories, selectedUrl]
  );

  const nextLinkedInSlot = useMemo(
    () => suggestNextLinkedInSlot(queuedPosts),
    [queuedPosts]
  );

  const outreachLinks = useMemo(
    () => getNicheOutreachLinks(activeTopic.label),
    [activeTopic.label]
  );

  // Locked on Daily Dashboard: never navigates away or opens Article Studio
  // Progressive CEO-grade parallel execution: each card renders the instant its own API resolves
  const generateDraftsForArticle = async (article: RankedArticle, force = false) => {
    const existing = draftCache[article.url];
    if (
      !force &&
      existing &&
      existing.channelStatus.x === 'ready' &&
      existing.channelStatus.threads === 'ready' &&
      existing.channelStatus.linkedin === 'ready'
    ) {
      return;
    }

    const ingestMeta =
      pendingIngestTimingRef.current?.url === article.url ? pendingIngestTimingRef.current : null;
    if (ingestMeta) {
      pendingIngestTimingRef.current = null;
    }

    const recordedExtractMs = ingestMeta?.extractMs ?? extractMsByUrl[article.url] ?? null;
    const genStart = performance.now();
    setActiveExtractMs(recordedExtractMs);
    setLiveGenerateMs(0);
    setLiveChannelMs({ x: null, threads: null, linkedin: null });
    setDraftLoading(true);
    setDraftError(null);
    setStagedFeedback(null);

    // Mount all 3 card slots immediately in loading state so faster channels pop in right away
    setDraftCache((prev) => ({
      ...prev,
      [article.url]: createEmptyDraftEntry(article.title),
    }));

    if (activeGenTimerRef.current !== null) {
      window.clearInterval(activeGenTimerRef.current);
    }
    activeGenTimerRef.current = window.setInterval(() => {
      setLiveGenerateMs(Math.round(performance.now() - genStart));
    }, 100);

    const payload = {
      title: article.title,
      source: article.source,
      url: article.url,
      summary: article.analysis.summary,
      settings,
    };

    let xMs = 0;
    let threadsMs = 0;
    let linkedinMs = 0;

    const xPromise = fetchDailyX(payload)
      .then((data) => {
        xMs = Math.round(performance.now() - genStart);
        setLiveChannelMs((prev) => ({ ...prev, x: xMs }));
        setDraftCache((prev) => {
          const base = prev[article.url] || createEmptyDraftEntry(article.title);
          return {
            ...prev,
            [article.url]: {
              ...base,
              x: data.post,
              xComment: data.reply_link || buildDefaultFirstComment('x', article.source, article.url),
              xSuggestedMedia: data.suggested_media_type || 'single_image',
              xMediaPrompt: data.media_prompt_or_notes || '',
              channelStatus: { ...base.channelStatus, x: 'ready' },
              channelError: { ...base.channelError, x: null },
            },
          };
        });
        return xMs;
      })
      .catch((err) => {
        xMs = Math.round(performance.now() - genStart);
        const msg = err instanceof Error ? err.message : 'Unable to generate X draft.';
        setDraftCache((prev) => {
          const base = prev[article.url] || createEmptyDraftEntry(article.title);
          return {
            ...prev,
            [article.url]: {
              ...base,
              channelStatus: { ...base.channelStatus, x: 'error' },
              channelError: { ...base.channelError, x: msg },
            },
          };
        });
        throw err;
      });

    const threadsPromise = fetchDailyThreads(payload)
      .then((data) => {
        threadsMs = Math.round(performance.now() - genStart);
        setLiveChannelMs((prev) => ({ ...prev, threads: threadsMs }));
        setDraftCache((prev) => {
          const base = prev[article.url] || createEmptyDraftEntry(article.title);
          return {
            ...prev,
            [article.url]: {
              ...base,
              threads: data.post,
              threadsComment: data.reply_link || buildDefaultFirstComment('threads', article.source, article.url),
              threadsTag: sanitizeThreadsTag(data.topic_tag || activeTopic.label),
              threadsSuggestedMedia: data.suggested_media_type || 'carousel_images',
              threadsMediaPrompt: data.media_prompt_or_notes || '',
              channelStatus: { ...base.channelStatus, threads: 'ready' },
              channelError: { ...base.channelError, threads: null },
            },
          };
        });
        return threadsMs;
      })
      .catch((err) => {
        threadsMs = Math.round(performance.now() - genStart);
        const msg = err instanceof Error ? err.message : 'Unable to generate Threads draft.';
        setDraftCache((prev) => {
          const base = prev[article.url] || createEmptyDraftEntry(article.title);
          return {
            ...prev,
            [article.url]: {
              ...base,
              channelStatus: { ...base.channelStatus, threads: 'error' },
              channelError: { ...base.channelError, threads: msg },
            },
          };
        });
        throw err;
      });

    const linkedinPromise = fetchDailyLinkedIn(payload)
      .then((data) => {
        linkedinMs = Math.round(performance.now() - genStart);
        setLiveChannelMs((prev) => ({ ...prev, linkedin: linkedinMs }));
        setDraftCache((prev) => {
          const base = prev[article.url] || createEmptyDraftEntry(article.title);
          return {
            ...prev,
            [article.url]: {
              ...base,
              linkedin: data.post,
              linkedinComment:
                data.first_comment_link || buildDefaultFirstComment('linkedin', article.source, article.url),
              linkedinSuggestedMedia: data.suggested_media_type || 'pdf_carousel',
              linkedinCarousel: data.carousel_pack || {
                document_title: `${article.title.slice(0, 72)} — Clean Tech Blueprint`,
                aspect_ratio: '4:5 (1080x1350)',
                slides: [],
              },
              channelStatus: { ...base.channelStatus, linkedin: 'ready' },
              channelError: { ...base.channelError, linkedin: null },
            },
          };
        });
        return linkedinMs;
      })
      .catch((err) => {
        linkedinMs = Math.round(performance.now() - genStart);
        const msg = err instanceof Error ? err.message : 'Unable to generate LinkedIn draft.';
        setDraftCache((prev) => {
          const base = prev[article.url] || createEmptyDraftEntry(article.title);
          return {
            ...prev,
            [article.url]: {
              ...base,
              channelStatus: { ...base.channelStatus, linkedin: 'error' },
              channelError: { ...base.channelError, linkedin: msg },
            },
          };
        });
        throw err;
      });

    const settled = await Promise.allSettled([xPromise, threadsPromise, linkedinPromise]);

    if (activeGenTimerRef.current !== null) {
      window.clearInterval(activeGenTimerRef.current);
      activeGenTimerRef.current = null;
    }

    const generateMs = Math.round(performance.now() - genStart);
    const extractMs = recordedExtractMs;
    const totalMs = extractMs !== null ? extractMs + generateMs : generateMs;

    const timingRecord: GenerationTimingRecord = {
      url: article.url,
      title: article.title,
      extractMs,
      xMs,
      threadsMs,
      linkedinMs,
      generateMs,
      totalMs,
      recordedAt: new Date().toLocaleTimeString(),
    };
    setTimingByUrl((prev) => ({ ...prev, [article.url]: timingRecord }));
    setTimingHistory((prev) => [...prev, timingRecord]);

    if (settled.every((s) => s.status === 'rejected')) {
      setDraftError('Unable to generate daily draft cards right now.');
    }

    setActiveExtractMs(null);
    setDraftLoading(false);
  };

  const retrySingleChannel = async (article: RankedArticle, plat: AgentPlatform) => {
    const t0 = performance.now();
    setDraftCache((prev) => {
      const base = prev[article.url] || createEmptyDraftEntry(article.title);
      return {
        ...prev,
        [article.url]: {
          ...base,
          channelStatus: { ...base.channelStatus, [plat]: 'loading' },
          channelError: { ...base.channelError, [plat]: null },
        },
      };
    });

    const payload = {
      title: article.title,
      source: article.source,
      url: article.url,
      summary: article.analysis.summary,
      settings,
    };

    try {
      if (plat === 'x') {
        const data = await fetchDailyX(payload);
        const ms = Math.round(performance.now() - t0);
        setDraftCache((prev) => {
          const base = prev[article.url] || createEmptyDraftEntry(article.title);
          return {
            ...prev,
            [article.url]: {
              ...base,
              x: data.post,
              xComment: data.reply_link || buildDefaultFirstComment('x', article.source, article.url),
              xSuggestedMedia: data.suggested_media_type || 'single_image',
              xMediaPrompt: data.media_prompt_or_notes || '',
              channelStatus: { ...base.channelStatus, x: 'ready' },
              channelError: { ...base.channelError, x: null },
            },
          };
        });
        setTimingByUrl((prev) => {
          const cur = prev[article.url];
          if (!cur) return prev;
          return { ...prev, [article.url]: { ...cur, xMs: ms } };
        });
      } else if (plat === 'threads') {
        const data = await fetchDailyThreads(payload);
        const ms = Math.round(performance.now() - t0);
        setDraftCache((prev) => {
          const base = prev[article.url] || createEmptyDraftEntry(article.title);
          return {
            ...prev,
            [article.url]: {
              ...base,
              threads: data.post,
              threadsComment: data.reply_link || buildDefaultFirstComment('threads', article.source, article.url),
              threadsTag: sanitizeThreadsTag(data.topic_tag || activeTopic.label),
              threadsSuggestedMedia: data.suggested_media_type || 'carousel_images',
              threadsMediaPrompt: data.media_prompt_or_notes || '',
              channelStatus: { ...base.channelStatus, threads: 'ready' },
              channelError: { ...base.channelError, threads: null },
            },
          };
        });
        setTimingByUrl((prev) => {
          const cur = prev[article.url];
          if (!cur) return prev;
          return { ...prev, [article.url]: { ...cur, threadsMs: ms } };
        });
      } else {
        const data = await fetchDailyLinkedIn(payload);
        const ms = Math.round(performance.now() - t0);
        setDraftCache((prev) => {
          const base = prev[article.url] || createEmptyDraftEntry(article.title);
          return {
            ...prev,
            [article.url]: {
              ...base,
              linkedin: data.post,
              linkedinComment:
                data.first_comment_link || buildDefaultFirstComment('linkedin', article.source, article.url),
              linkedinSuggestedMedia: data.suggested_media_type || 'pdf_carousel',
              linkedinCarousel: data.carousel_pack || base.linkedinCarousel,
              channelStatus: { ...base.channelStatus, linkedin: 'ready' },
              channelError: { ...base.channelError, linkedin: null },
            },
          };
        });
        setTimingByUrl((prev) => {
          const cur = prev[article.url];
          if (!cur) return prev;
          return { ...prev, [article.url]: { ...cur, linkedinMs: ms } };
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Unable to generate ${plat} draft.`;
      setDraftCache((prev) => {
        const base = prev[article.url] || createEmptyDraftEntry(article.title);
        return {
          ...prev,
          [article.url]: {
            ...base,
            channelStatus: { ...base.channelStatus, [plat]: 'error' },
            channelError: { ...base.channelError, [plat]: msg },
          },
        };
      });
    }
  };

  // Auto-generate 3 draft cards directly on Daily Dashboard when selected story changes or URL is ingested
  useEffect(() => {
    if (externalIngestTiming && externalIngestTiming.runId !== lastHandledIngestRunRef.current) {
      lastHandledIngestRunRef.current = externalIngestTiming.runId;
      pendingIngestTimingRef.current = externalIngestTiming;
      if (selectedUrl !== externalIngestTiming.url) {
        setSelectedUrl(externalIngestTiming.url);
        return;
      }
      if (selectedArticle?.url === externalIngestTiming.url) {
        generateDraftsForArticle(selectedArticle, true);
        return;
      }
    }

    if (!selectedArticle) return;
    if (!draftCache[selectedArticle.url]) {
      generateDraftsForArticle(selectedArticle);
    }
  }, [selectedArticle?.url, externalIngestTiming?.runId]);

  const currentDraftSet = selectedArticle ? draftCache[selectedArticle.url] : undefined;

  const updateCurrentDraftText = (platform: AgentPlatform, value: string) => {
    if (!selectedArticle || !currentDraftSet) return;
    setDraftCache((prev) => ({
      ...prev,
      [selectedArticle.url]: {
        ...prev[selectedArticle.url],
        [platform]: value,
      },
    }));
    setStagedFeedback(null);
  };

  const updateCurrentComment = (platform: AgentPlatform, value: string) => {
    if (!selectedArticle || !currentDraftSet) return;
    const key =
      platform === 'x' ? 'xComment' : platform === 'threads' ? 'threadsComment' : 'linkedinComment';
    setDraftCache((prev) => ({
      ...prev,
      [selectedArticle.url]: {
        ...prev[selectedArticle.url],
        [key]: value,
      },
    }));
  };

  const handleAutoFixCard = async (platform: AgentPlatform, instruction: string) => {
    if (!selectedArticle || !currentDraftSet) return;
    setFixingPlatform(platform);
    setDraftError(null);
    try {
      const refined = await refineSocialPost({
        title: selectedArticle.title,
        url: selectedArticle.url,
        summary: selectedArticle.analysis.summary,
        platform,
        version: 'developerPerspective',
        currentContent: currentDraftSet[platform],
        instruction,
        settings,
      });
      setDraftCache((prev) => {
        const existing = prev[selectedArticle.url];
        if (!existing) return prev;
        return {
          ...prev,
          [selectedArticle.url]: {
            ...existing,
            [platform]: refined.content,
            scores: {
              ...existing.scores,
              [platform]: {
                engagement: refined.engagementScore,
                readability: refined.readabilityScore,
                optimization: refined.optimizationScore,
              },
            },
          },
        };
      });
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : 'Unable to auto-fix draft right now.');
    } finally {
      setFixingPlatform((curr) => (curr === platform ? null : curr));
    }
  };

  const handleCopyCard = async (platform: AgentPlatform) => {
    if (!currentDraftSet) return;
    const text = currentDraftSet[platform];
    if (!text.trim()) return;
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedPlatform(platform);
      setTimeout(() => setCopiedPlatform((c) => (c === platform ? null : c)), 1600);
    }
  };

  const buildDailySchemaJson = (article: RankedArticle): string => {
    return JSON.stringify(
      {
        x: {
          post: (currentDraftSet?.x || '').trim(),
          reply_link: article.url || (currentDraftSet?.xComment || '').trim(),
          suggested_media_type: currentDraftSet?.xSuggestedMedia || 'single_image',
          media_prompt_or_notes: (currentDraftSet?.xMediaPrompt || '').trim(),
        },
        threads: {
          post: (currentDraftSet?.threads || '').trim(),
          topic_tag: sanitizeThreadsTag(currentDraftSet?.threadsTag || activeTopic.label),
          reply_link: article.url || (currentDraftSet?.threadsComment || '').trim(),
          suggested_media_type: currentDraftSet?.threadsSuggestedMedia || 'carousel_images',
          media_prompt_or_notes: (currentDraftSet?.threadsMediaPrompt || '').trim(),
        },
        linkedin: {
          post: (currentDraftSet?.linkedin || '').trim(),
          first_comment_link: article.url || (currentDraftSet?.linkedinComment || '').trim(),
          suggested_media_type: currentDraftSet?.linkedinSuggestedMedia || 'pdf_carousel',
          carousel_pack: {
            document_title:
              (currentDraftSet?.linkedinCarousel?.document_title || '').trim() ||
              `${article.title.slice(0, 72)} — Clean Tech Blueprint`,
            aspect_ratio: currentDraftSet?.linkedinCarousel?.aspect_ratio || '4:5 (1080x1350)',
            slides: currentDraftSet?.linkedinCarousel?.slides || [],
          },
        },
      },
      null,
      2
    );
  };

  const handleCopyJsonBundle = async () => {
    if (!selectedArticle || !currentDraftSet) return;
    const jsonText = buildDailySchemaJson(selectedArticle);
    const copied = await copyTextToClipboard(jsonText);
    if (copied) {
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } else {
      setJsonPreview({ articleUrl: selectedArticle.url, text: jsonText });
    }
  };

  const formatDuration = (ms: number) => `${(ms / 1000).toFixed(2)}s`;

  const formatTimingLine = (rec: GenerationTimingRecord) => {
    const parts = [
      rec.recordedAt,
      rec.url,
      rec.extractMs !== null ? `Fetch: ${formatDuration(rec.extractMs)}` : 'Fetch: n/a',
      `X: ${formatDuration(rec.xMs)}`,
      `Threads: ${formatDuration(rec.threadsMs)}`,
      `LinkedIn: ${formatDuration(rec.linkedinMs)}`,
      `Gen(Parallel): ${formatDuration(rec.generateMs)}`,
      `Total: ${formatDuration(rec.totalMs)}`,
    ];
    return parts.join(' | ');
  };

  const handleCopyTiming = async (mode: 'single' | 'all') => {
    const current = selectedArticle ? timingByUrl[selectedArticle.url] : undefined;
    const text =
      mode === 'all'
        ? timingHistory.map(formatTimingLine).join('\n')
        : current
          ? formatTimingLine(current)
          : '';
    if (!text) return;
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedTiming(mode);
      setTimeout(() => setCopiedTiming((c) => (c === mode ? null : c)), 1800);
    }
  };

  const handleCopyMediaNotes = async (plat: 'x' | 'threads' | 'linkedin') => {
    if (!currentDraftSet) return;
    let text = '';
    if (plat === 'x') text = currentDraftSet.xMediaPrompt;
    if (plat === 'threads') text = currentDraftSet.threadsMediaPrompt;
    if (plat === 'linkedin') {
      text = [
        `Document Title: ${currentDraftSet.linkedinCarousel.document_title}`,
        `Aspect Ratio: ${currentDraftSet.linkedinCarousel.aspect_ratio}`,
        ...currentDraftSet.linkedinCarousel.slides.map(
          (s) => `Slide ${s.slide_num}: ${s.title}\n${s.content}`
        ),
      ].join('\n\n');
    }
    if (!text.trim()) return;
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedMedia(plat);
      setTimeout(() => setCopiedMedia((c) => (c === plat ? null : c)), 1600);
    }
  };

  const handleCopyPreviewJsonNow = async () => {
    if (!jsonPreview) return;
    const copied = await copyTextToClipboard(jsonPreview.text);
    if (copied) {
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    }
  };

  const handleDownloadJsonBundle = () => {
    if (!selectedArticle || !jsonPreview) return;
    const slug = selectedArticle.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40);
    downloadTextFile(
      `${slug || 'ghostwriter-bundle'}.json`,
      jsonPreview.text,
      'application/json;charset=utf-8'
    );
  };

  const handleStageAllThreeDrafts = async () => {
    if (!selectedArticle || !currentDraftSet) return;

    if (warmupStatus.isNativeOnly) {
      const copied = await copyTextToClipboard(currentDraftSet.x);
      if (copied) {
        setCopiedPlatform('x');
        setTimeout(() => setCopiedPlatform((c) => (c === 'x' ? null : c)), 1600);
      }
    }

    const now = Date.now();
    const targetStatus: QueuedPost['status'] = warmupStatus.isNativeOnly ? 'draft' : 'approved';

    const newPosts: QueuedPost[] = CHANNEL_ORDER.map((plat, idx) => {
      const comment =
        plat === 'x'
          ? currentDraftSet.xComment
          : plat === 'threads'
            ? currentDraftSet.threadsComment
            : currentDraftSet.linkedinComment;
      const sc = currentDraftSet.scores[plat];
      return {
        id: `daily-${now}-${plat}-${idx}`,
        articleTitle: selectedArticle.title,
        articleUrl: selectedArticle.url,
        source: selectedArticle.source,
        contentType: selectedArticle.contentType || 'article',
        platform: plat,
        version: 'Builder / Dev',
        content: currentDraftSet[plat],
        firstComment: comment.trim() || undefined,
        threadsTopicTag:
          plat === 'threads'
            ? currentDraftSet.threadsTag.replace(/\s+/g, '') || 'OpenSourceAI'
            : undefined,
        carouselDocumentTitle:
          plat === 'linkedin'
            ? currentDraftSet.linkedinCarousel?.document_title?.trim() || undefined
            : undefined,
        status: targetStatus,
        createdAt: now + idx,
        updatedAt: now + idx,
        engagementScore: sc.engagement,
        readabilityScore: sc.readability,
        optimizationScore: sc.optimization,
        heroImage: selectedArticle.heroImage,
        topic: activeTopic.label,
        scheduledFor:
          plat === 'linkedin' && !warmupStatus.isNativeOnly
            ? nextLinkedInSlot.date.toISOString()
            : undefined,
      };
    });

    onSaveDraftsToQueue(newPosts);
    setHabit((prev) => ({ ...prev, learnDone: true, postDone: true }));
    setStagedFeedback(
      warmupStatus.isNativeOnly
        ? 'Copied X post & saved X, Threads, and LinkedIn drafts for manual warm-up posting.'
        : `Approved & staged X, Threads, and LinkedIn drafts to Queue (LinkedIn suggested for ${nextLinkedInSlot.label}).`
    );
  };

  const completedStepsCount =
    (habit.learnDone ? 1 : 0) +
    (habit.postDone ? 1 : 0) +
    (habit.reply1Done && habit.reply2Done ? 1 : 0);

  return (
    <div className="space-y-6">
      {/* Calm Header & 15-Minute Habit Strip */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
            {activeTopic.label} · {activeVoiceName} · 15-Minute Daily Routine
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1D1D1F] dark:text-[#F5F5F7] tracking-tight text-balance">
            Today&apos;s Guided Workflow
          </h2>
          <p className="text-sm text-[#515154] dark:text-[#A1A1A6] mt-1 max-w-2xl">
            {warmupStatus.guidance}
          </p>
        </div>

        {/* 3-Step Interactive Habit Tracker (5m Learn · 5m Post · 5m Replies) */}
        <div className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl px-4 py-3 flex flex-wrap items-center gap-4 shrink-0">
          <div className="pr-3 border-r border-black/[0.07] dark:border-white/[0.08]">
            <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D] font-medium">Daily Habit</p>
            <p className="font-mono text-sm font-bold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
              {completedStepsCount} / 3 Done
            </p>
          </div>

          <button
            type="button"
            onClick={() => setHabit((h) => ({ ...h, learnDone: !h.learnDone }))}
            className={`inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
              habit.learnDone
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-[#424245] dark:text-[#D1D1D6] hover:text-[#1D1D1F] dark:hover:text-white'
            }`}
          >
            {habit.learnDone ? <CheckCircle2 className="w-4 h-4" /> : <Circle className="w-4 h-4 opacity-50" />}
            5m Learn
          </button>

          <button
            type="button"
            onClick={() => setHabit((h) => ({ ...h, postDone: !h.postDone }))}
            className={`inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
              habit.postDone
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-[#424245] dark:text-[#D1D1D6] hover:text-[#1D1D1F] dark:hover:text-white'
            }`}
          >
            {habit.postDone ? <CheckCircle2 className="w-4 h-4" /> : <Circle className="w-4 h-4 opacity-50" />}
            5m Post
          </button>

          <button
            type="button"
            onClick={() =>
              setHabit((h) => {
                const next = !(h.reply1Done && h.reply2Done);
                return { ...h, reply1Done: next, reply2Done: next };
              })
            }
            className={`inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
              habit.reply1Done && habit.reply2Done
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-[#424245] dark:text-[#D1D1D6] hover:text-[#1D1D1F] dark:hover:text-white'
            }`}
          >
            {habit.reply1Done && habit.reply2Done ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <Circle className="w-4 h-4 opacity-50" />
            )}
            5m Replies
          </button>
        </div>
      </div>

      {/* Main Two-Column Guided Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN (Steps 1 & 3) */}
        <div className="xl:col-span-5 space-y-6">
          {/* STEP 1: 5m Learn — Pick 1 Story */}
          <section className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-black/[0.06] dark:border-white/[0.07] flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-mono text-[#0071E3] dark:text-[#0A84FF] font-semibold tabular-nums">
                  01 · 5m Learn
                </p>
                <h3 className="font-display text-base font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                  Pick 1 High-Signal Story
                </h3>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={onOpenIngestModal}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-black/[0.09] dark:border-white/[0.12] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Paste URL
                </button>
                <button
                  type="button"
                  onClick={onBrowseFullFeed}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Newspaper className="w-3.5 h-3.5" />
                  Full Feed
                </button>
              </div>
            </div>

            {isLoadingFeed ? (
              <div className="p-5 space-y-3 animate-pulse">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-14 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10]" />
                ))}
              </div>
            ) : topStories.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                  No stories loaded yet for {activeTopic.label}
                </p>
                <button
                  type="button"
                  onClick={onRefreshFeed}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0071E3] text-white text-xs font-semibold cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Load Today&apos;s Stories
                </button>
              </div>
            ) : (
              <div className="divide-y divide-black/[0.06] dark:divide-white/[0.07]">
                {topStories.map((story) => {
                  const selected = selectedArticle?.url === story.url;
                  return (
                    <div
                      key={story.url}
                      className={`px-5 py-3.5 transition-colors ${
                        selected
                          ? 'bg-[#0071E3]/[0.05] dark:bg-[#0A84FF]/[0.1]'
                          : 'hover:bg-black/[0.015] dark:hover:bg-white/[0.02]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedUrl(story.url);
                          setHabit((h) => ({ ...h, learnDone: true }));
                          setStagedFeedback(null);
                        }}
                        className="w-full text-left space-y-1 cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                          <span className="truncate font-medium">
                            #{story.rank} · {story.source} · {story.publishedDate}
                          </span>
                          <span className="font-mono tabular-nums shrink-0 text-[#0071E3] dark:text-[#0A84FF]">
                            {selected ? 'Selected' : `Impact ${story.analysis.growthPotential}/10`}
                          </span>
                        </div>
                        <p className="text-[13.5px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] leading-snug line-clamp-2">
                          {story.title}
                        </p>
                      </button>

                      {selected && (
                        <div className="mt-2.5 pt-2.5 border-t border-black/[0.05] dark:border-white/[0.06] space-y-2">
                          <p className="text-xs text-[#515154] dark:text-[#A1A1A6] leading-relaxed line-clamp-3">
                            {story.analysis.summary}
                          </p>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => generateDraftsForArticle(story, true)}
                              disabled={draftLoading}
                              className="inline-flex items-center gap-1.5 font-semibold text-[#0071E3] dark:text-[#0A84FF] hover:underline cursor-pointer disabled:opacity-50 whitespace-nowrap"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              {draftLoading ? 'Generating...' : 'Generate'}
                            </button>
                            <a
                              href={story.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white"
                            >
                              Source
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* STEP 3: 5m Native Replies — Daily Outreach Checklist */}
          <section className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-mono text-[#0071E3] dark:text-[#0A84FF] font-semibold tabular-nums">
                  03 · 5m Native Replies
                </p>
                <h3 className="font-display text-base font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                  Daily Peer Outreach
                </h3>
              </div>
              <MessageSquare className="w-4 h-4 text-[#6E6E73] dark:text-[#98989D] shrink-0 mt-1" />
            </div>

            <p className="text-xs text-[#515154] dark:text-[#A1A1A6] leading-relaxed">
              Today&apos;s Outreach: Spend 5 minutes leaving 2 thoughtful comments on X and Threads. At zero followers, genuine replies build your audience faster than broadcasting.
            </p>

            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2.5 text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] cursor-pointer">
                <input
                  type="checkbox"
                  checked={habit.reply1Done}
                  onChange={(e) => setHabit((h) => ({ ...h, reply1Done: e.target.checked }))}
                  className="rounded accent-[#0071E3]"
                />
                <span>Left 1 thoughtful technical reply on X</span>
              </label>
              <label className="flex items-center gap-2.5 text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] cursor-pointer">
                <input
                  type="checkbox"
                  checked={habit.reply2Done}
                  onChange={(e) => setHabit((h) => ({ ...h, reply2Done: e.target.checked }))}
                  className="rounded accent-[#0071E3]"
                />
                <span>Left 1 thoughtful peer reply on Threads</span>
              </label>
            </div>

            <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.07] space-y-2">
              <p className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D]">
                Direct Niche Search Shortcuts (Open &amp; Reply Natively)
              </p>
              <div className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                {outreachLinks.map((shortcut) => (
                  <a
                    key={shortcut.id}
                    href={shortcut.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-2.5 flex items-center justify-between gap-3 group"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] group-hover:text-[#0071E3] dark:group-hover:text-[#0A84FF] truncate">
                        {shortcut.platform} · {shortcut.label}
                      </p>
                      <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D] truncate">
                        {shortcut.queryNote}
                      </p>
                    </div>
                    <ExternalLink className="w-3.5 h-3.5 text-[#86868B] group-hover:text-[#0071E3] shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN (Step 2: Daily Dashboard Draft Cards — View Locked to Daily Dashboard) */}
        <div className="xl:col-span-7 space-y-4">
          {/* Step 2 Control Header */}
          <section className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-mono text-[#0071E3] dark:text-[#0A84FF] font-semibold tabular-nums">
                  02 · 5m Post · X, Threads &amp; LinkedIn Cards
                </p>
                <h3 className="font-display text-lg font-bold text-[#1D1D1F] dark:text-[#F5F5F7] mt-0.5 line-clamp-2">
                  {selectedArticle ? selectedArticle.title : 'Select a story on the left'}
                </h3>
              </div>

              {selectedArticle && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => generateDraftsForArticle(selectedArticle, true)}
                    disabled={draftLoading}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-black/[0.1] dark:border-white/[0.14] bg-white dark:bg-[#1C1E26] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {draftLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" />
                    )}
                    {draftLoading ? 'Generating...' : 'Generate'}
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyJsonBundle}
                    disabled={!currentDraftSet || draftLoading}
                    title="Copy unified JSON schema for X, Threads, and LinkedIn"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-black/[0.1] dark:border-white/[0.14] bg-white dark:bg-[#1C1E26] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {copiedJson ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedJson ? 'Copied JSON' : 'Copy JSON'}
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const resp = await fetch('/api/harness/results/download?format=md');
                        if (!resp.ok) return;
                        const text = await resp.text();
                        downloadTextFile('harness-generated-posts.md', text, 'text/markdown;charset=utf-8');
                      } catch {
                        // ignore network error
                      }
                    }}
                    title="Download all automated test harness generated posts & scores (.md)"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-black/[0.1] dark:border-white/[0.14] bg-white dark:bg-[#1C1E26] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Test Posts (.md)
                  </button>

                  <button
                    type="button"
                    onClick={handleStageAllThreeDrafts}
                    disabled={!currentDraftSet || draftLoading}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {warmupStatus.isNativeOnly
                      ? 'Copy X & Save 3 Drafts'
                      : 'Approve & Stage All 3'}
                  </button>
                </div>
              )}
            </div>

            {warmupStatus.isNativeOnly && (
              <p className="text-xs text-[#515154] dark:text-[#A1A1A6]">
                <strong className="text-[#1D1D1F] dark:text-white">
                  {warmupStatus.phaseLabel} (Day {warmupStatus.dayNumber}/14):
                </strong>{' '}
                Copy and paste posts natively by hand so your new account builds organic trust before enabling Buffer automation.
              </p>
            )}

            {stagedFeedback && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-xs text-emerald-700 dark:text-emerald-300 flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {stagedFeedback}
                </span>
                <button
                  type="button"
                  onClick={onGoToQueue}
                  className="font-semibold underline cursor-pointer whitespace-nowrap"
                >
                  Open Queue &amp; Calendar
                </button>
              </div>
            )}

            {jsonPreview && selectedArticle && jsonPreview.articleUrl === selectedArticle.url && (
              <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.07] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                    Strict JSON Bundle Ready
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyPreviewJsonNow}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0071E3] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      {copiedJson ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedJson ? 'Copied JSON' : 'Copy JSON Now'}
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadJsonBundle}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-black/[0.1] dark:border-white/[0.14] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download .json
                    </button>
                    <button
                      type="button"
                      onClick={() => setJsonPreview(null)}
                      aria-label="Close JSON bundle preview"
                      className="p-1 text-[#6E6E73] hover:text-[#1D1D1F] dark:text-[#98989D] dark:hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <textarea
                  readOnly
                  value={jsonPreview.text}
                  onFocus={(e) => e.currentTarget.select()}
                  rows={8}
                  className="w-full p-3 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] font-mono text-[11.5px] leading-relaxed text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3] resize-y"
                />
              </div>
            )}
            {selectedArticle &&
              (draftLoading ||
                timingByUrl[selectedArticle.url] ||
                extractMsByUrl[selectedArticle.url] !== undefined) && (
                <div className="px-3.5 py-2.5 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.06] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-2 text-xs">
                  {draftLoading ? (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11.5px] text-[#424245] dark:text-[#D1D1D6] tabular-nums">
                      <span className="inline-flex items-center gap-1.5 font-sans font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                        <Clock className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" />
                        Timing (Test)
                      </span>
                      {(activeExtractMs ?? extractMsByUrl[selectedArticle.url]) !== undefined && (
                        <span>
                          Fetch{' '}
                          <strong className="text-emerald-700 dark:text-emerald-400">
                            {formatDuration(
                              (activeExtractMs ?? extractMsByUrl[selectedArticle.url])!
                            )}
                          </strong>
                        </span>
                      )}
                      <span>
                        X{' '}
                        <strong className="text-[#1D1D1F] dark:text-white">
                          {liveChannelMs.x !== null
                            ? formatDuration(liveChannelMs.x)
                            : `${(liveGenerateMs / 1000).toFixed(1)}s...`}
                        </strong>
                      </span>
                      <span>
                        Threads{' '}
                        <strong className="text-[#1D1D1F] dark:text-white">
                          {liveChannelMs.threads !== null
                            ? formatDuration(liveChannelMs.threads)
                            : `${(liveGenerateMs / 1000).toFixed(1)}s...`}
                        </strong>
                      </span>
                      <span>
                        LinkedIn{' '}
                        <strong className="text-[#1D1D1F] dark:text-white">
                          {liveChannelMs.linkedin !== null
                            ? formatDuration(liveChannelMs.linkedin)
                            : `${(liveGenerateMs / 1000).toFixed(1)}s...`}
                        </strong>
                      </span>
                    </div>
                  ) : timingByUrl[selectedArticle.url] ? (
                    <>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11.5px] text-[#424245] dark:text-[#D1D1D6] tabular-nums">
                        <span className="inline-flex items-center gap-1.5 font-sans font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                          <Clock className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" />
                          Timing (Test)
                        </span>
                        {timingByUrl[selectedArticle.url].extractMs !== null && (
                          <span>
                            Fetch{' '}
                            <strong className="text-emerald-700 dark:text-emerald-400">
                              {formatDuration(timingByUrl[selectedArticle.url].extractMs!)}
                            </strong>
                          </span>
                        )}
                        <span>
                          X{' '}
                          <strong className="text-[#1D1D1F] dark:text-white">
                            {formatDuration(timingByUrl[selectedArticle.url].xMs)}
                          </strong>
                        </span>
                        <span>
                          Threads{' '}
                          <strong className="text-[#1D1D1F] dark:text-white">
                            {formatDuration(timingByUrl[selectedArticle.url].threadsMs)}
                          </strong>
                        </span>
                        <span>
                          LinkedIn{' '}
                          <strong className="text-[#1D1D1F] dark:text-white">
                            {formatDuration(timingByUrl[selectedArticle.url].linkedinMs)}
                          </strong>
                        </span>
                        <span>
                          Gen{' '}
                          <strong className="text-[#1D1D1F] dark:text-white">
                            {formatDuration(timingByUrl[selectedArticle.url].generateMs)}
                          </strong>
                        </span>
                        <span>
                          Total{' '}
                          <strong className="text-[#0071E3] dark:text-[#0A84FF]">
                            {formatDuration(timingByUrl[selectedArticle.url].totalMs)}
                          </strong>
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopyTiming('single')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-black/[0.09] dark:border-white/[0.12] bg-white dark:bg-[#16181D] text-[11px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] cursor-pointer whitespace-nowrap"
                        >
                          {copiedTiming === 'single' ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          {copiedTiming === 'single' ? 'Copied' : 'Copy Timing'}
                        </button>
                        {timingHistory.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleCopyTiming('all')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-black/[0.09] dark:border-white/[0.12] bg-white dark:bg-[#16181D] text-[11px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] cursor-pointer whitespace-nowrap"
                          >
                            {copiedTiming === 'all' ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            {copiedTiming === 'all'
                              ? 'Copied All'
                              : `Copy All (${timingHistory.length})`}
                          </button>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11.5px] text-[#424245] dark:text-[#D1D1D6] tabular-nums">
                      <span className="inline-flex items-center gap-1.5 font-sans font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                        <Clock className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" />
                        Timing (Test)
                      </span>
                      <span>
                        Fetch{' '}
                        <strong className="text-emerald-700 dark:text-emerald-400">
                          {formatDuration(extractMsByUrl[selectedArticle.url])}
                        </strong>
                      </span>
                    </div>
                  )}
                </div>
              )}
          </section>

          {/* Draft Cards Rendered Progressively on Daily Dashboard (Each Card Appears as Soon as Ready) */}
          {draftError ? (
            <section className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{draftError}</span>
              </div>
              {selectedArticle && (
                <button
                  type="button"
                  onClick={() => generateDraftsForArticle(selectedArticle, true)}
                  className="px-3 py-1 rounded-lg bg-red-600 text-white font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                >
                  Retry
                </button>
              )}
            </section>
          ) : currentDraftSet ? (
            <div className="space-y-4">
              {CHANNEL_ORDER.map((plat) => {
                const status = currentDraftSet.channelStatus[plat];
                const errText = currentDraftSet.channelError[plat];
                const draftText = currentDraftSet[plat];
                const commentText =
                  plat === 'x'
                    ? currentDraftSet.xComment
                    : plat === 'threads'
                      ? currentDraftSet.threadsComment
                      : currentDraftSet.linkedinComment;
                const finishedMs =
                  plat === 'x'
                    ? liveChannelMs.x ?? (selectedArticle ? timingByUrl[selectedArticle.url]?.xMs : undefined)
                    : plat === 'threads'
                      ? liveChannelMs.threads ?? (selectedArticle ? timingByUrl[selectedArticle.url]?.threadsMs : undefined)
                      : liveChannelMs.linkedin ?? (selectedArticle ? timingByUrl[selectedArticle.url]?.linkedinMs : undefined);

                return (
                  <article
                    key={plat}
                    className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl p-5 space-y-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="font-display text-sm font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                            {CHANNEL_LABELS[plat].label}
                          </h4>
                          {status === 'loading' ? (
                            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#0071E3] dark:text-[#0A84FF] tabular-nums">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              {(liveGenerateMs / 1000).toFixed(1)}s
                            </span>
                          ) : finishedMs ? (
                            <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400 tabular-nums">
                              {formatDuration(finishedMs)}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[11.5px] text-[#6E6E73] dark:text-[#98989D]">
                          {plat === 'linkedin'
                            ? `800–1,200 chars · hook <210 · double-spaced \\n\\n · Slot: ${nextLinkedInSlot.label}`
                            : CHANNEL_LABELS[plat].hint}
                        </p>
                      </div>

                      {status === 'ready' && (
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-[11px] text-[#6E6E73] dark:text-[#98989D] tabular-nums">
                            {draftText.length} chars
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyCard(plat)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/[0.09] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#1C1E26] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                          >
                            {copiedPlatform === plat ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            {copiedPlatform === plat ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                      )}
                    </div>

                    {status === 'loading' ? (
                      <div className="py-8 px-4 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.06] dark:border-white/[0.08] flex items-center justify-center gap-2.5 text-xs text-[#6E6E73] dark:text-[#98989D]">
                        <Loader2 className="w-4 h-4 animate-spin text-[#0071E3] dark:text-[#0A84FF]" />
                        <span>
                          Generating {CHANNEL_LABELS[plat].label} independently ({(liveGenerateMs / 1000).toFixed(1)}s)...
                        </span>
                      </div>
                    ) : status === 'error' ? (
                      <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
                        <span className="flex items-center gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          {errText || `Failed to generate ${CHANNEL_LABELS[plat].label} draft.`}
                        </span>
                        {selectedArticle && (
                          <button
                            type="button"
                            onClick={() => retrySingleChannel(selectedArticle, plat)}
                            className="px-3 py-1 rounded-lg bg-red-600 text-white font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                          >
                            Retry {CHANNEL_LABELS[plat].label}
                          </button>
                        )}
                      </div>
                    ) : (
                      <>
                    <textarea
                      value={draftText}
                      onChange={(e) => updateCurrentDraftText(plat, e.target.value)}
                      rows={plat === 'linkedin' ? 9 : plat === 'threads' ? 6 : 5}
                      className="w-full p-3.5 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-[14px] leading-relaxed text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3] dark:focus:border-[#0A84FF] resize-y"
                    />

                    <PlatformGateBar
                      platform={plat}
                      content={draftText}
                      customBannedPhrases={settings.brandVoice?.bannedPhrases}
                      voiceRegister={settings.brandVoice?.voiceRegister}
                      firstComment={commentText}
                      onChangeFirstComment={(val) => updateCurrentComment(plat, val)}
                      threadsTopicTag={plat === 'threads' ? currentDraftSet.threadsTag : undefined}
                      onChangeThreadsTopicTag={
                        plat === 'threads'
                          ? (val) => {
                              if (!selectedArticle) return;
                              const spaceless = val.replace(/^#+/, '').replace(/\s+/g, '').slice(0, 50);
                              setDraftCache((prev) => ({
                                ...prev,
                                [selectedArticle.url]: {
                                  ...prev[selectedArticle.url],
                                  threadsTag: spaceless,
                                },
                              }));
                            }
                          : undefined
                      }
                      onAutoFix={(instruction) => handleAutoFixCard(plat, instruction)}
                      isFixing={fixingPlatform === plat}
                      compact={plat !== 'threads'}
                    />

                    {/* Visual Media Prompt (X 16:9, Threads 1:1) & LinkedIn 7-Slide PDF Carousel Preview */}
                    {plat === 'x' && (
                      <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.07] space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                            <ImageIcon className="w-3.5 h-3.5 text-[#06B6D4]" />
                            16:9 Telemetry Visual Prompt ({currentDraftSet.xSuggestedMedia})
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyMediaNotes('x')}
                            disabled={!currentDraftSet.xMediaPrompt.trim()}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-black/[0.08] dark:border-white/[0.1] text-[11px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] cursor-pointer disabled:opacity-40 whitespace-nowrap"
                          >
                            {copiedMedia === 'x' ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            {copiedMedia === 'x' ? 'Copied Prompt' : 'Copy Prompt'}
                          </button>
                        </div>
                        <textarea
                          value={currentDraftSet.xMediaPrompt}
                          onChange={(e) => {
                            if (!selectedArticle) return;
                            const val = e.target.value;
                            setDraftCache((prev) => ({
                              ...prev,
                              [selectedArticle.url]: {
                                ...prev[selectedArticle.url],
                                xMediaPrompt: val,
                              },
                            }));
                          }}
                          rows={2}
                          className="w-full px-3 py-2 rounded-xl bg-[#0F172A] text-[#F8FAFC] border border-white/[0.1] text-xs font-mono leading-relaxed focus:outline-none focus:border-[#06B6D4] resize-y"
                        />
                      </div>
                    )}

                    {plat === 'threads' && (
                      <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.07] space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                            <ImageIcon className="w-3.5 h-3.5 text-[#06B6D4]" />
                            1:1 Visual / Carousel Idea ({currentDraftSet.threadsSuggestedMedia})
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyMediaNotes('threads')}
                            disabled={!currentDraftSet.threadsMediaPrompt.trim()}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-black/[0.08] dark:border-white/[0.1] text-[11px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] cursor-pointer disabled:opacity-40 whitespace-nowrap"
                          >
                            {copiedMedia === 'threads' ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            {copiedMedia === 'threads' ? 'Copied Idea' : 'Copy Idea'}
                          </button>
                        </div>
                        <textarea
                          value={currentDraftSet.threadsMediaPrompt}
                          onChange={(e) => {
                            if (!selectedArticle) return;
                            const val = e.target.value;
                            setDraftCache((prev) => ({
                              ...prev,
                              [selectedArticle.url]: {
                                ...prev[selectedArticle.url],
                                threadsMediaPrompt: val,
                              },
                            }));
                          }}
                          rows={2}
                          className="w-full px-3 py-2 rounded-xl bg-[#0F172A] text-[#F8FAFC] border border-white/[0.1] text-xs font-mono leading-relaxed focus:outline-none focus:border-[#06B6D4] resize-y"
                        />
                      </div>
                    )}

                    {plat === 'linkedin' && (
                      <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.07] space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                            <Layers className="w-3.5 h-3.5 text-[#06B6D4]" />
                            7-Slide PDF Carousel Blueprint ({currentDraftSet.linkedinCarousel.aspect_ratio})
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyMediaNotes('linkedin')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-black/[0.08] dark:border-white/[0.1] text-[11px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] cursor-pointer whitespace-nowrap"
                          >
                            {copiedMedia === 'linkedin' ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            {copiedMedia === 'linkedin' ? 'Copied Slides' : 'Copy All 7 Slides'}
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] whitespace-nowrap">
                            <FileText className="w-3 h-3" />
                            Document Title (Buffer/LinkedIn):
                          </label>
                          <input
                            type="text"
                            value={currentDraftSet.linkedinCarousel.document_title}
                            onChange={(e) => {
                              if (!selectedArticle) return;
                              const val = e.target.value;
                              setDraftCache((prev) => ({
                                ...prev,
                                [selectedArticle.url]: {
                                  ...prev[selectedArticle.url],
                                  linkedinCarousel: {
                                    ...prev[selectedArticle.url].linkedinCarousel,
                                    document_title: val,
                                  },
                                },
                              }));
                            }}
                            className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3]"
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {currentDraftSet.linkedinCarousel.slides.map((slide, sIdx) => (
                            <div
                              key={slide.slide_num}
                              className="p-3 rounded-xl bg-[#0F172A] border border-white/[0.1] text-[#F8FAFC] space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono text-[#06B6D4]">
                                <span>SLIDE {slide.slide_num} / 7</span>
                                <span>4:5 PDF</span>
                              </div>
                              <input
                                type="text"
                                value={slide.title}
                                onChange={(e) => {
                                  if (!selectedArticle) return;
                                  const nextTitle = e.target.value;
                                  setDraftCache((prev) => {
                                    const entry = prev[selectedArticle.url];
                                    const nextSlides = entry.linkedinCarousel.slides.map((sl, i) =>
                                      i === sIdx ? { ...sl, title: nextTitle } : sl
                                    );
                                    return {
                                      ...prev,
                                      [selectedArticle.url]: {
                                        ...entry,
                                        linkedinCarousel: {
                                          ...entry.linkedinCarousel,
                                          slides: nextSlides,
                                        },
                                      },
                                    };
                                  });
                                }}
                                className="w-full bg-transparent border-b border-white/[0.12] pb-1 text-xs font-bold text-white focus:outline-none focus:border-[#06B6D4]"
                              />
                              <textarea
                                value={slide.content}
                                onChange={(e) => {
                                  if (!selectedArticle) return;
                                  const nextContent = e.target.value;
                                  setDraftCache((prev) => {
                                    const entry = prev[selectedArticle.url];
                                    const nextSlides = entry.linkedinCarousel.slides.map((sl, i) =>
                                      i === sIdx ? { ...sl, content: nextContent } : sl
                                    );
                                    return {
                                      ...prev,
                                      [selectedArticle.url]: {
                                        ...entry,
                                        linkedinCarousel: {
                                          ...entry.linkedinCarousel,
                                          slides: nextSlides,
                                        },
                                      },
                                    };
                                  });
                                }}
                                rows={2}
                                className="w-full bg-transparent text-[11.5px] text-slate-300 leading-snug focus:outline-none resize-none"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                      </>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <section className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl py-12 px-6 text-center space-y-3">
              <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
                Select a story in Step 1 and click Generate to render X, Threads, and LinkedIn cards right here.
              </p>
              {selectedArticle && (
                <button
                  type="button"
                  onClick={() => generateDraftsForArticle(selectedArticle, true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0071E3] text-white text-xs font-semibold cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Generate
                </button>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
};

export default DailyModeView;
