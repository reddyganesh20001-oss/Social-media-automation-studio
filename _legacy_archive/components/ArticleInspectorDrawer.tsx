import React, { useState, useEffect, useRef } from 'react';
import {
  AgentPlatform,
  ArticleDetail,
  BufferChannel,
  PlatformPosts,
  QueuedPost,
  RankedArticle,
  SocialPostVersion,
  UserSettings,
} from '../types';
import {
  fetchArticleSummary,
  fetchPlatformSocialPosts,
  refineSocialPost,
} from '../services/geminiService';
import { getDisplayImageUrl } from '../utils/imageUtils';
import {
  buildArticleBriefMarkdown,
  buildDefaultFirstComment,
  downloadTextFile,
} from '../utils/platformGates';
import { getLinkedInScheduleGuard } from '../utils/accountWarmup';
import PlatformGateBar from './PlatformGateBar';
import InlineVisualStudio from './InlineVisualStudio';
import { CarouselStudioSeed } from './CarouselPdfStudioModal';
import {
  X,
  ChevronLeft,
  ExternalLink,
  Bookmark,
  Loader2,
  Copy,
  Check,
  Send,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  BookOpen,
  PenTool,
  Download,
  Image as ImageIcon,
  Presentation,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

interface ArticleInspectorDrawerProps {
  article: RankedArticle | null;
  activeTopicLabel: string;
  activeVoiceName: string;
  settings: UserSettings;
  isBookmarked: boolean;
  bufferConfigured: boolean;
  bufferChannels: BufferChannel[];
  queuedPosts?: QueuedPost[];
  onClose: () => void;
  onToggleBookmark: (article: RankedArticle) => void;
  onSaveToQueue: (post: QueuedPost) => void;
  onGoToQueue: () => void;
  onOpenVoiceLibrary: () => void;
  onOpenCarouselStudio?: (seed: CarouselStudioSeed) => void;
}

type AngleKey = keyof PlatformPosts;

const ANGLE_OPTIONS: { key: AngleKey; label: string }[] = [
  { key: 'highestEngagement', label: 'Highest Engagement' },
  { key: 'breakingNews', label: 'Breaking News' },
  { key: 'founderPerspective', label: 'Founder Take' },
  { key: 'developerPerspective', label: 'Builder / Dev' },
  { key: 'educational', label: 'Educational' },
  { key: 'storytelling', label: 'Storytelling' },
];

const PLATFORM_META: Record<AgentPlatform, { label: string; softLimit: number; note: string }> = {
  x: { label: 'X (Twitter)', softLimit: 270, note: '≤270 chars · 3 lines · 0 hashtags · 0 links' },
  threads: { label: 'Threads', softLimit: 380, note: '≤380 chars · 0 links · 1 spaceless Topic Tag' },
  linkedin: { label: 'LinkedIn', softLimit: 1300, note: '800–1,300 chars · hook <210 · double-spaced 1/2/3' },
};

const REFINEMENTS: { id: string; label: string; instruction: string; platforms?: AgentPlatform[] }[] = [
  {
    id: 'hook',
    label: 'Sharper Hook',
    instruction: 'Open immediately on Line 1 with the named model, paper, or architectural mechanism plus verified telemetry (zero conversational preamble, zero body links, hook <210 chars on LinkedIn).',
  },
  {
    id: 'tight',
    label: 'Tighter (-30%)',
    instruction: 'Cut 30% of the length while preserving every concrete metric, company name, and core architectural takeaway.',
  },
  {
    id: 'longform',
    label: 'X Premium Teardown',
    instruction: 'Expand into a cohesive single long-form X Premium technical teardown (1,000–1,800 chars, 1–2 sentence paragraphs, clean hyphen bullets, 0 bare URLs, 0 hashtags).',
    platforms: ['x'],
  },
  {
    id: 'carousel',
    label: '7-Slide PDF Carousel',
    instruction: 'Transform into the strict 7-slide LinkedIn Clean Tech Blueprint PDF outline (4:5 / 1080x1350, mandatory Descriptive Document Title, Obsidian Dark Mode #0F172A / #F8FAFC / #06B6D4, <=30 words/slide): Slide 1 Cover (+ Ganesh | AI Builder), Slide 2 The Problem, Slide 3 The Mechanism, Slide 4 Benchmark Matrix, Slide 5 Production Trade-Offs, Slide 6 Action Checklist (3 rules), Slide 7 Outro ("Save this blueprint for your next architectural review. Follow for real-world AI deployment notes.").',
    platforms: ['linkedin'],
  },
  {
    id: 'contrarian',
    label: 'Second-Order Take',
    instruction: 'Sharpen the angle around second-order effects: what engineering teams miss about memory bandwidth, tail latency, quantization drift, or cluster cost trade-offs.',
  },
];

const ArticleInspectorDrawer: React.FC<ArticleInspectorDrawerProps> = ({
  article,
  activeTopicLabel,
  activeVoiceName,
  settings,
  isBookmarked,
  bufferConfigured,
  bufferChannels,
  queuedPosts = [],
  onClose,
  onToggleBookmark,
  onSaveToQueue,
  onGoToQueue,
  onOpenVoiceLibrary,
  onOpenCarouselStudio,
}) => {
  const [activeTab, setActiveTab] = useState<'brief' | 'studio'>('brief');
  const [summaryData, setSummaryData] = useState<ArticleDetail['summary'] | null>(null);
  const [readingTime, setReadingTime] = useState<string>('');
  const [summaryLoading, setSummaryLoading] = useState<boolean>(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const [platform, setPlatform] = useState<AgentPlatform>('x');
  const [angle, setAngle] = useState<AngleKey>('developerPerspective');
  const [showAllAngles, setShowAllAngles] = useState<boolean>(false);
  const [socialCache, setSocialCache] = useState<Partial<Record<AgentPlatform, PlatformPosts>>>({});
  const [socialLoading, setSocialLoading] = useState<boolean>(false);
  const [socialError, setSocialError] = useState<string | null>(null);

  const [editedContent, setEditedContent] = useState<string>('');
  const [firstComment, setFirstComment] = useState<string>('');
  const [threadsTopicTag, setThreadsTopicTag] = useState<string>('');
  const [showVisualStudio, setShowVisualStudio] = useState<boolean>(false);
  const [refiningId, setRefiningId] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [savedNotice, setSavedNotice] = useState<boolean>(false);
  const [bufferSending, setBufferSending] = useState<boolean>(false);
  const [bufferMsg, setBufferMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Sync default First-Comment / Self-Reply companion when article or platform changes
  useEffect(() => {
    if (!article) return;
    setFirstComment(buildDefaultFirstComment(platform, article.source, article.url));
    if (platform === 'threads' && !threadsTopicTag) {
      const cleanedTag = (activeTopicLabel || 'OpenSourceAI').replace(/[^a-zA-Z0-9]/g, '').slice(0, 50);
      setThreadsTopicTag(cleanedTag || 'OpenSourceAI');
    }
  }, [article?.url, article?.source, platform]);

  // Reset & fetch Executive Brief whenever selected article changes
  useEffect(() => {
    if (!article) return;
    let cancelled = false;

    setActiveTab('brief');
    setSummaryData(null);
    setSummaryError(null);
    setReadingTime(article.readingTime || '4 min read');
    setSocialCache({});
    setSocialError(null);
    setEditedContent('');
    setShowVisualStudio(false);
    setSavedNotice(false);
    setBufferMsg(null);
    setSummaryLoading(true);

    fetchArticleSummary({
      title: article.title,
      source: article.source,
      url: article.url,
      summary: article.analysis.summary,
      settings,
    })
      .then((res) => {
        if (cancelled) return;
        setSummaryData(res.summary);
        if (res.readingTime) setReadingTime(res.readingTime);
      })
      .catch((err) => {
        if (cancelled) return;
        setSummaryError(err instanceof Error ? err.message : 'Unable to generate executive brief.');
      })
      .finally(() => {
        if (!cancelled) setSummaryLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [article?.url]);

  // Lazy-load social drafts when user opens Post Studio or switches platform
  useEffect(() => {
    if (!article || activeTab !== 'studio') return;
    const existing = socialCache[platform];
    if (existing) {
      setEditedContent(existing[angle]?.content || '');
      return;
    }

    let cancelled = false;
    setSocialLoading(true);
    setSocialError(null);

    fetchPlatformSocialPosts({
      platform,
      title: article.title,
      source: article.source,
      url: article.url,
      summary: summaryData?.whatHappened || article.analysis.summary,
      settings,
    })
      .then((posts) => {
        if (cancelled) return;
        setSocialCache((prev) => ({ ...prev, [platform]: posts }));
        setEditedContent(posts[angle]?.content || '');
      })
      .catch((err) => {
        if (cancelled) return;
        setSocialError(err instanceof Error ? err.message : 'Unable to generate drafts.');
      })
      .finally(() => {
        if (!cancelled) setSocialLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [article?.url, activeTab, platform]);

  // Sync textarea when switching angle
  useEffect(() => {
    const existing = socialCache[platform];
    if (existing && existing[angle]) {
      setEditedContent(existing[angle].content);
      setSavedNotice(false);
      setBufferMsg(null);
    }
  }, [angle, platform, socialCache]);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const isOpen = Boolean(article);

  // Escape key & mobile hardware/browser back button to close drawer cleanly
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);

    const stateMarker = { aiNewsDrawer: 'article', ts: Date.now() };
    let closedByPop = false;
    try {
      window.history.pushState(stateMarker, '');
    } catch {
      // Ignore history push errors in restricted frames
    }
    const onPopState = () => {
      closedByPop = true;
      onCloseRef.current();
    };
    window.addEventListener('popstate', onPopState);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('popstate', onPopState);
      if (!closedByPop && window.history.state?.aiNewsDrawer === 'article') {
        try {
          window.history.back();
        } catch {
          // Ignore
        }
      }
    };
  }, [isOpen]);

  if (!article) return null;

  const currentVersion: SocialPostVersion | undefined = socialCache[platform]?.[angle];
  const displayImage = getDisplayImageUrl(article.heroImage, article.title);
  const matchingChannel = bufferChannels.find((c) => c.normalizedPlatform === platform);
  const availableRefinements = REFINEMENTS.filter(
    (r) => !r.platforms || r.platforms.includes(platform)
  );

  const handleRefine = async (actionId: string, instruction: string) => {
    if (!editedContent.trim() || refiningId) return;
    setRefiningId(actionId);
    setSocialError(null);
    try {
      const refined = await refineSocialPost({
        title: article.title,
        url: article.url,
        summary: summaryData?.whatHappened || article.analysis.summary,
        platform,
        version: angle,
        currentContent: editedContent,
        instruction,
        settings,
      });
      setEditedContent(refined.content);
      setSocialCache((prev) => {
        const platPosts = prev[platform];
        if (!platPosts) return prev;
        return {
          ...prev,
          [platform]: {
            ...platPosts,
            [angle]: refined,
          },
        };
      });
      setSavedNotice(false);
      setBufferMsg(null);
    } catch (err) {
      setSocialError(err instanceof Error ? err.message : 'Unable to refine post.');
    } finally {
      setRefiningId(null);
    }
  };

  const handleCopy = async () => {
    if (!editedContent.trim()) return;
    try {
      await navigator.clipboard.writeText(editedContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const buildQueuedPost = (status: QueuedPost['status'] = 'approved'): QueuedPost => ({
    id: `post-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    articleTitle: article.title,
    articleUrl: article.url,
    source: article.source,
    contentType: article.contentType || 'article',
    platform,
    version: ANGLE_OPTIONS.find((a) => a.key === angle)?.label || angle,
    content: editedContent,
    firstComment: firstComment.trim() || undefined,
    threadsTopicTag: platform === 'threads' && threadsTopicTag.trim() ? threadsTopicTag.trim() : undefined,
    status,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    engagementScore: currentVersion?.engagementScore || 86,
    readabilityScore: currentVersion?.readabilityScore || 88,
    optimizationScore: currentVersion?.optimizationScore || 85,
    heroImage: article.heroImage,
    topic: activeTopicLabel,
  });

  const handleExportBriefMarkdown = () => {
    const md = buildArticleBriefMarkdown(article, summaryData, {
      x: socialCache.x?.[angle]?.content,
      threads: socialCache.threads?.[angle]?.content,
      linkedin: socialCache.linkedin?.[angle]?.content,
    });
    const slug = article.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 46);
    downloadTextFile(`${slug || 'ai-brief'}.md`, md);
  };

  const handleSaveToQueue = () => {
    if (!editedContent.trim()) return;
    onSaveToQueue(buildQueuedPost('approved'));
    setSavedNotice(true);
  };

  const handleInstantBufferQueue = async () => {
    if (!editedContent.trim() || !matchingChannel || bufferSending) return;
    if (platform === 'linkedin') {
      const guard = getLinkedInScheduleGuard(queuedPosts, new Date());
      if (guard.blocked && guard.reason) {
        setBufferMsg({ type: 'err', text: guard.reason });
        return;
      }
    }
    setBufferSending(true);
    setBufferMsg(null);
    try {
      const res = await fetch('/api/buffer/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channelId: matchingChannel.id,
          platform,
          text: editedContent,
          mode: 'addToQueue',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Buffer queue failed (HTTP ${res.status})`);
      }
      onSaveToQueue({
        ...buildQueuedPost('scheduled'),
        bufferPostId: data.postId,
        bufferChannelId: matchingChannel.id,
        bufferChannelName: matchingChannel.name,
        scheduledFor: data.dueAt,
      });
      setBufferMsg({ type: 'ok', text: `Queued in Buffer on ${matchingChannel.name}` });
    } catch (err) {
      setBufferMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to queue in Buffer.',
      });
    } finally {
      setBufferSending(false);
    }
  };

  const charCount = editedContent.length;
  const charMeta = PLATFORM_META[platform];
  const overSoftLimit = platform === 'threads' && charCount > 500;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Editorial Reader and Drafting Studio"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl h-[100dvh] bg-white dark:bg-[#16181D] border-l border-black/[0.08] dark:border-white/[0.08] shadow-2xl flex flex-col animate-slide-over"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Drawer Top Bar — iOS-style Back navigation on mobile, compact row on desktop */}
        <div className="px-4 sm:px-6 py-3 sm:py-3.5 border-b border-black/[0.06] dark:border-white/[0.06] flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between shrink-0 bg-white/95 dark:bg-[#16181D]/95 backdrop-blur-xl">
          {/* Mobile Row 1: Prominent Back button + Save / Source */}
          <div className="flex items-center justify-between gap-2 sm:hidden">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 -ml-1.5 px-2 py-1.5 rounded-lg text-sm font-semibold text-[#0071E3] dark:text-[#0A84FF] active:bg-[#0071E3]/10 transition-colors cursor-pointer"
              aria-label="Back to news feed"
            >
              <ChevronLeft className="w-5 h-5 -mr-0.5" />
              <span>Back</span>
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onToggleBookmark(article)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  isBookmarked
                    ? 'border-[#0071E3] text-[#0071E3] dark:border-[#0A84FF] dark:text-[#0A84FF] bg-[#0071E3]/5'
                    : 'border-black/[0.08] dark:border-white/[0.1] text-[#6E6E73] dark:text-[#98989D]'
                }`}
                aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark story'}
              >
                <Bookmark className={`w-3.5 h-3.5 ${isBookmarked ? 'fill-current' : ''}`} />
                <span>{isBookmarked ? 'Saved' : 'Save'}</span>
              </button>

              <a
                href={article.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-black/[0.08] dark:border-white/[0.1] text-[#6E6E73] dark:text-[#98989D]"
              >
                Source
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {/* Segmented Control (full-width on mobile, inline on desktop) */}
          <div className="grid grid-cols-2 sm:inline-flex p-1 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.06] dark:border-white/[0.06] w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setActiveTab('brief')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'brief'
                  ? 'bg-white dark:bg-[#22252E] text-[#1D1D1F] dark:text-[#F5F5F7] shadow-sm'
                  : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span>Executive Brief</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('studio')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'studio'
                  ? 'bg-white dark:bg-[#22252E] text-[#1D1D1F] dark:text-[#F5F5F7] shadow-sm'
                  : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
              }`}
            >
              <PenTool className="w-3.5 h-3.5 shrink-0" />
              <span>Post Studio</span>
            </button>
          </div>

          {/* Desktop Right Actions */}
          <div className="hidden sm:flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onToggleBookmark(article)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                isBookmarked
                  ? 'border-[#0071E3] text-[#0071E3] dark:border-[#0A84FF] dark:text-[#0A84FF] bg-[#0071E3]/5'
                  : 'border-black/[0.08] dark:border-white/[0.1] text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
              }`}
            >
              <Bookmark className={`w-3.5 h-3.5 ${isBookmarked ? 'fill-current' : ''}`} />
              <span>{isBookmarked ? 'Saved' : 'Save'}</span>
            </button>

            <a
              href={article.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-black/[0.08] dark:border-white/[0.1] text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white transition-colors"
            >
              Source
              <ExternalLink className="w-3.5 h-3.5" />
            </a>

            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
              aria-label="Close reader drawer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-5 sm:py-6">
          {/* Article Masthead */}
          <div className="max-w-3xl mb-6">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6E6E73] dark:text-[#98989D] mb-2">
              <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                {article.source}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{article.publishedDate}</span>
              <span aria-hidden="true">·</span>
              <span>{readingTime}</span>
              {summaryData?.grounded && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">
                    Full article grounded
                  </span>
                </>
              )}
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1D1D1F] dark:text-[#F5F5F7] leading-tight tracking-tight text-balance">
              {article.title}
            </h2>
          </div>

          {activeTab === 'brief' ? (
            /* EXECUTIVE BRIEF VIEW */
            <div className="max-w-3xl space-y-6">
              {article.heroImage && (
                <div className="aspect-[16/9] max-h-[280px] w-full rounded-2xl overflow-hidden bg-[#EBEBF0] dark:bg-[#1F222A] border border-black/[0.06] dark:border-white/[0.06]">
                  <img
                    src={displayImage}
                    alt={article.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              {summaryLoading ? (
                <div className="py-12 flex flex-col items-center justify-center text-center gap-3">
                  <Loader2 className="w-6 h-6 animate-spin text-[#0071E3] dark:text-[#0A84FF]" />
                  <p className="text-sm font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                    Extracting source text and preparing Executive Brief...
                  </p>
                </div>
              ) : summaryError ? (
                <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{summaryError}</span>
                </div>
              ) : summaryData ? (
                <div className="space-y-6 text-[14.5px] leading-relaxed text-[#3A3A3C] dark:text-[#D1D1D6]">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 rounded-2xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.05] dark:border-white/[0.06]">
                      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73] dark:text-[#98989D] mb-2">
                        What Happened
                      </h3>
                      <p className="text-[14px] text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {summaryData.whatHappened}
                      </p>
                    </div>
                    <div className="p-4 rounded-2xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.05] dark:border-white/[0.06]">
                      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73] dark:text-[#98989D] mb-2">
                        Why It Matters
                      </h3>
                      <p className="text-[14px] text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {summaryData.whyItMatters}
                      </p>
                    </div>
                  </div>

                  {summaryData.keyAnnouncements.length > 0 && (
                    <div>
                      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73] dark:text-[#98989D] mb-2.5">
                        Key Announcements & Verified Facts
                      </h3>
                      <ul className="space-y-2">
                        {summaryData.keyAnnouncements.map((item, i) => (
                          <li key={i} className="flex items-start gap-2.5 text-[14px]">
                            <span className="font-mono text-[11px] text-[#0071E3] dark:text-[#0A84FF] mt-1 tabular-nums">
                              {String(i + 1).padStart(2, '0')}
                            </span>
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-4 border-t border-black/[0.06] dark:border-white/[0.06]">
                    <div>
                      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73] dark:text-[#98989D] mb-1.5">
                        Industry Impact
                      </h3>
                      <p className="text-[13.5px]">{summaryData.industryImpact}</p>
                    </div>
                    <div>
                      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73] dark:text-[#98989D] mb-1.5">
                        What to Watch Next
                      </h3>
                      <p className="text-[13.5px]">{summaryData.futureExpectations}</p>
                    </div>
                  </div>

                  {(summaryData.benefits.length > 0 || summaryData.limitations.length > 0) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-4 border-t border-black/[0.06] dark:border-white/[0.06]">
                      {summaryData.benefits.length > 0 && (
                        <div>
                          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 mb-2">
                            Upside & Opportunities
                          </h3>
                          <ul className="space-y-1.5 text-[13.5px]">
                            {summaryData.benefits.map((b, i) => (
                              <li key={i}>• {b}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {summaryData.limitations.length > 0 && (
                        <div>
                          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400 mb-2">
                            Limitations & Risks
                          </h3>
                          <ul className="space-y-1.5 text-[13.5px]">
                            {summaryData.limitations.map((l, i) => (
                              <li key={i}>• {l}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="pt-4 flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setActiveTab('studio')}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] text-white text-sm font-semibold transition-colors cursor-pointer"
                    >
                      <PenTool className="w-4 h-4" />
                      Open Post Studio for X, Threads & LinkedIn
                    </button>

                    <button
                      type="button"
                      onClick={handleExportBriefMarkdown}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-black/[0.09] dark:border-white/[0.12] bg-white dark:bg-[#1C1E26] text-xs font-semibold text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export Brief (.md)
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            /* POST STUDIO VIEW */
            <div className="max-w-3xl space-y-5">
              {/* Channel Switcher + Brand Voice Indicator */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex p-1 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.06] dark:border-white/[0.06]">
                  {(['x', 'threads', 'linkedin'] as AgentPlatform[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPlatform(p)}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        platform === p
                          ? 'bg-white dark:bg-[#22252E] text-[#1D1D1F] dark:text-[#F5F5F7] shadow-sm'
                          : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
                      }`}
                    >
                      {PLATFORM_META[p].label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={onOpenVoiceLibrary}
                  className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D] hover:text-[#0071E3] dark:hover:text-[#0A84FF] transition-colors cursor-pointer"
                >
                  Brand Voice: <strong className="text-[#1D1D1F] dark:text-[#F5F5F7]">{activeVoiceName}</strong>
                </button>
              </div>

              {/* Recommended Default Angle + Collapsed 5 Alternate Angles Accordion */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#515154] dark:text-[#A1A1A6]">
                    Active Angle:{' '}
                    <strong className="text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {ANGLE_OPTIONS.find((a) => a.key === angle)?.label || 'Builder / Dev'}
                    </strong>
                    {angle === 'developerPerspective' && ' (Recommended for your voice)'}
                  </span>

                  <button
                    type="button"
                    onClick={() => setShowAllAngles((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0071E3] dark:text-[#0A84FF] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    {showAllAngles ? 'Hide Alternate Angles' : 'Explore 5 Alternate Angles'}
                    {showAllAngles ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {showAllAngles && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {ANGLE_OPTIONS.map((opt) => {
                      const active = angle === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => setAngle(opt.key)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F] border-transparent'
                              : 'bg-white dark:bg-[#1C1E26] text-[#6E6E73] dark:text-[#98989D] border-black/[0.08] dark:border-white/[0.1] hover:text-[#1D1D1F] dark:hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {socialLoading ? (
                <div className="py-16 flex flex-col items-center justify-center text-center gap-3">
                  <Loader2 className="w-6 h-6 animate-spin text-[#0071E3] dark:text-[#0A84FF]" />
                  <p className="text-sm font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                    Drafting 6 {PLATFORM_META[platform].label} angles in {activeVoiceName} voice...
                  </p>
                </div>
              ) : socialError ? (
                <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{socialError}</span>
                </div>
              ) : (
                <>
                  {/* Scores + Guardrails Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E6E73] dark:text-[#98989D]">
                    <div className="flex items-center gap-3 font-mono tabular-nums">
                      {currentVersion && (
                        <>
                          <span>
                            Engagement{' '}
                            <strong className="text-[#1D1D1F] dark:text-[#F5F5F7]">
                              {currentVersion.engagementScore}
                            </strong>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            Readability{' '}
                            <strong className="text-[#1D1D1F] dark:text-[#F5F5F7]">
                              {currentVersion.readabilityScore}
                            </strong>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            Optimization{' '}
                            <strong className="text-[#1D1D1F] dark:text-[#F5F5F7]">
                              {currentVersion.optimizationScore}
                            </strong>
                          </span>
                        </>
                      )}
                    </div>
                    <span
                      className={`font-mono tabular-nums ${
                        overSoftLimit ? 'text-red-600 dark:text-red-400 font-semibold' : ''
                      }`}
                    >
                      {charCount.toLocaleString()} chars · {charMeta.note}
                    </span>
                  </div>

                  {/* Editor */}
                  <textarea
                    value={editedContent}
                    onChange={(e) => {
                      setEditedContent(e.target.value);
                      setSavedNotice(false);
                      setBufferMsg(null);
                    }}
                    rows={11}
                    className="w-full p-4 rounded-2xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-[14.5px] leading-relaxed text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3] dark:focus:border-[#0A84FF] resize-y"
                  />

                  {/* Live Platform Gate Bar + 210c Fold Preview + First-Comment / Self-Reply Companion */}
                  <PlatformGateBar
                    platform={platform}
                    content={editedContent}
                    customBannedPhrases={settings.brandVoice?.bannedPhrases}
                    voiceRegister={settings.brandVoice?.voiceRegister}
                    firstComment={firstComment}
                    onChangeFirstComment={setFirstComment}
                    threadsTopicTag={threadsTopicTag}
                    onChangeThreadsTopicTag={setThreadsTopicTag}
                    onAutoFix={(instruction) => handleRefine('auto-fix-gates', instruction)}
                    isFixing={refiningId === 'auto-fix-gates'}
                  />

                  {/* Inline Visual Studio Action Bar */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowVisualStudio((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        showVisualStudio
                          ? 'bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F] border-transparent'
                          : 'bg-white dark:bg-[#1C1E26] border-black/[0.09] dark:border-white/[0.12] text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3]'
                      }`}
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      {showVisualStudio ? 'Hide Visual Studio' : 'Visual Card & Motion Video'}
                    </button>
                  </div>

                  {showVisualStudio && (
                    <InlineVisualStudio
                      title={article.title}
                      source={article.source}
                      summary={summaryData?.whatHappened || article.analysis.summary}
                      draftContent={editedContent}
                      platform={platform}
                      settings={settings}
                    />
                  )}

                  {/* 1-Click Refinements */}
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73] dark:text-[#98989D] mb-2">
                      One-Click AI Refinements
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {availableRefinements.map((ref) => {
                        const busy = refiningId === ref.id;
                        return (
                          <button
                            key={ref.id}
                            type="button"
                            onClick={() => handleRefine(ref.id, ref.instruction)}
                            disabled={Boolean(refiningId)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/[0.09] dark:border-white/[0.12] bg-white dark:bg-[#1C1E26] hover:border-[#0071E3] dark:hover:border-[#0A84FF] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {busy ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3 h-3 text-[#6E6E73]" />
                            )}
                            {ref.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {bufferMsg && (
                    <div
                      className={`p-3 rounded-xl text-xs flex items-center gap-2 ${
                        bufferMsg.type === 'ok'
                          ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                          : 'bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                      }`}
                    >
                      {bufferMsg.type === 'ok' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                      )}
                      <span>{bufferMsg.text}</span>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Sticky Studio Footer */}
        {activeTab === 'studio' && !socialLoading && editedContent.trim().length > 0 && (
          <div className="px-6 py-4 border-t border-black/[0.06] dark:border-white/[0.06] bg-[#F5F5F7]/75 dark:bg-[#111318] flex flex-wrap items-center justify-between gap-3 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-black/[0.1] dark:border-white/[0.12] bg-white dark:bg-[#1C1E26] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-black/[0.03] dark:hover:bg-white/[0.05] transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy Post'}
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {bufferConfigured && matchingChannel && (
                <button
                  type="button"
                  onClick={handleInstantBufferQueue}
                  disabled={bufferSending}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#0071E3] text-[#0071E3] dark:border-[#0A84FF] dark:text-[#0A84FF] hover:bg-[#0071E3]/10 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  {bufferSending ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  Queue in Buffer ({matchingChannel.name})
                </button>
              )}

              {savedNotice ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onGoToQueue();
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Saved — Open Queue & Calendar
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSaveToQueue}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  Save to Queue
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ArticleInspectorDrawer;
