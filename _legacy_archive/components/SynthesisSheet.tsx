import React, { useState, useEffect, useRef } from 'react';
import {
  AgentPlatform,
  QueuedPost,
  RankedArticle,
  SocialPostVersion,
  UserSettings,
} from '../types';
import { refineSocialPost, synthesizeSelectedStories } from '../services/geminiService';
import { buildDefaultFirstComment, downloadTextFile } from '../utils/platformGates';
import PlatformGateBar from './PlatformGateBar';
import { CarouselStudioSeed } from './CarouselPdfStudioModal';
import {
  X,
  ChevronLeft,
  Loader2,
  Copy,
  Check,
  Sparkles,
  Layers,
  Send,
  AlertTriangle,
  ExternalLink,
  RefreshCw,
  Presentation,
  Download,
} from 'lucide-react';

interface SynthesisSheetProps {
  isOpen: boolean;
  selectedArticles: RankedArticle[];
  initialPlatform: AgentPlatform;
  activeTopicLabel: string;
  settings: UserSettings;
  onClose: () => void;
  onRemoveArticle: (url: string) => void;
  onSaveToQueue: (post: QueuedPost) => void;
  onGoToQueue: () => void;
  onOpenCarouselStudio?: (seed: CarouselStudioSeed) => void;
}

const PLATFORM_META: Record<AgentPlatform, { label: string; limitLabel: string; maxChars: number }> = {
  x: { label: 'X (Twitter)', limitLabel: '280 chars or 3-part thread', maxChars: 900 },
  threads: { label: 'Threads', limitLabel: '500 chars max · no links', maxChars: 500 },
  linkedin: { label: 'LinkedIn', limitLabel: '1,300 chars · fold at 210', maxChars: 3000 },
};

const REFINEMENT_ACTIONS: { id: string; label: string; instruction: string; platforms?: AgentPlatform[] }[] = [
  {
    id: 'sharper-hook',
    label: 'Sharper Hook',
    instruction: 'Rewrite the opening 2 lines to create an irresistible, specific hook backed by the strongest fact from the stories.',
  },
  {
    id: 'shorter',
    label: 'Tighten & Cut 30%',
    instruction: 'Cut 30% of the word count while keeping every concrete number, company name, and core takeaway intact.',
  },
  {
    id: 'thread',
    label: '3-Part Thread',
    instruction: 'Restructure into a crisp 3-part numbered thread (1/3, 2/3, 3/3) where each part stays under 265 characters.',
    platforms: ['x', 'threads'],
  },
  {
    id: 'carousel',
    label: '5-Slide Carousel',
    instruction: 'Transform this synthesis into a punchy 5-slide LinkedIn carousel outline (Slide 1: Cover Hook, Slides 2-4: Core Evidence & Implications, Slide 5: Takeaway + Question) with clean slide labels.',
    platforms: ['linkedin'],
  },
  {
    id: 'founder',
    label: 'Founder Take',
    instruction: 'Reframe through the lens of a startup founder and operator: what changes for product strategy, distribution, and competition?',
  },
];

const SynthesisSheet: React.FC<SynthesisSheetProps> = ({
  isOpen,
  selectedArticles,
  initialPlatform,
  activeTopicLabel,
  settings,
  onClose,
  onRemoveArticle,
  onSaveToQueue,
  onGoToQueue,
  onOpenCarouselStudio,
}) => {
  const [platform, setPlatform] = useState<AgentPlatform>(initialPlatform);
  const [angle, setAngle] = useState('');
  const [loading, setLoading] = useState(false);
  const [refiningId, setRefiningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    themeTitle: string;
    post: SocialPostVersion;
    sourcesUsed: { title: string; source: string; url: string }[];
  } | null>(null);
  const [draftText, setDraftText] = useState('');
  const [firstComment, setFirstComment] = useState('');
  const [threadsTopicTag, setThreadsTopicTag] = useState('');
  const [copied, setCopied] = useState(false);
  const [savedToQueue, setSavedToQueue] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setPlatform(initialPlatform);
      setError(null);
      setSavedToQueue(false);
      const cleanedTag = (activeTopicLabel || 'OpenSourceAI').replace(/[^a-zA-Z0-9]/g, '').slice(0, 50);
      setThreadsTopicTag(cleanedTag || 'OpenSourceAI');
    }
  }, [isOpen, initialPlatform, activeTopicLabel]);

  useEffect(() => {
    if (selectedArticles.length === 0) return;
    setFirstComment(
      buildDefaultFirstComment(
        platform,
        selectedArticles[0].source,
        selectedArticles[0].url,
        selectedArticles.map((a) => ({ title: a.title, source: a.source, url: a.url }))
      )
    );
  }, [platform, selectedArticles]);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', handleKey);

    let closedByPop = false;
    try {
      window.history.pushState({ aiNewsDrawer: 'synthesis', ts: Date.now() }, '');
    } catch {
      // Ignore
    }
    const onPopState = () => {
      closedByPop = true;
      onCloseRef.current();
    };
    window.addEventListener('popstate', onPopState);

    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('popstate', onPopState);
      if (!closedByPop && window.history.state?.aiNewsDrawer === 'synthesis') {
        try {
          window.history.back();
        } catch {
          // Ignore
        }
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const runSynthesis = async (targetPlatform: AgentPlatform = platform) => {
    if (selectedArticles.length < 2) {
      setError('Select at least 2 stories to run multi-source synthesis.');
      return;
    }
    setLoading(true);
    setError(null);
    setSavedToQueue(false);
    try {
      const data = await synthesizeSelectedStories({
        stories: selectedArticles,
        platform: targetPlatform,
        topic: activeTopicLabel,
        angleInstruction: angle.trim() || undefined,
        settings,
      });
      setResult({
        themeTitle: data.themeTitle,
        post: data.post,
        sourcesUsed: selectedArticles.map((s) => ({
          title: s.title,
          source: s.source,
          url: s.url,
        })),
      });
      setDraftText(data.post.content);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to synthesize selected stories.');
    } finally {
      setLoading(false);
    }
  };

  const handleRefine = async (actionId: string, instruction: string) => {
    if (!draftText.trim() || refiningId) return;
    setRefiningId(actionId);
    setError(null);
    try {
      const refined = await refineSocialPost({
        title: result?.themeTitle || `${selectedArticles.length}-Story Synthesis`,
        url: selectedArticles[0]?.url || '',
        summary: selectedArticles.map((a) => `${a.source}: ${a.title}`).join(' | '),
        platform,
        version: 'Multi-Source Synthesis',
        currentContent: draftText,
        instruction,
        settings,
      });
      setDraftText(refined.content);
      setResult((prev) => (prev ? { ...prev, post: refined } : prev));
      setSavedToQueue(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Refinement failed.');
    } finally {
      setRefiningId(null);
    }
  };

  const handleCopy = async () => {
    if (!draftText.trim()) return;
    try {
      await navigator.clipboard.writeText(draftText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard errors
    }
  };

  const handleSave = () => {
    if (!draftText.trim() || !result) return;
    const lead = selectedArticles[0];
    const post: QueuedPost = {
      id: `synth-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      articleTitle: result.themeTitle || `Synthesis: ${lead?.title || activeTopicLabel}`,
      articleUrl: lead?.url || '',
      source: `${selectedArticles.length} Sources Synthesized`,
      contentType: 'article',
      platform,
      version: 'Multi-Source Synthesis',
      content: draftText,
      firstComment: firstComment.trim() || undefined,
      threadsTopicTag: platform === 'threads' && threadsTopicTag.trim() ? threadsTopicTag.trim() : undefined,
      status: 'approved',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      engagementScore: result.post.engagementScore,
      readabilityScore: result.post.readabilityScore,
      optimizationScore: result.post.optimizationScore,
      heroImage: lead?.heroImage,
      isSynthesis: true,
      synthesisSources: result.sourcesUsed,
      topic: activeTopicLabel,
    };
    onSaveToQueue(post);
    setSavedToQueue(true);
  };

  const availableRefinements = REFINEMENT_ACTIONS.filter(
    (a) => !a.platforms || a.platforms.includes(platform)
  );
  const charCount = draftText.length;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Multi-Source Synthesis Studio"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl h-[100dvh] bg-white dark:bg-[#16181D] border-l border-black/[0.08] dark:border-white/[0.08] shadow-2xl flex flex-col animate-slide-over"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-black/[0.06] dark:border-white/[0.06] flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between shrink-0">
          <div className="flex items-center justify-between sm:hidden">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 -ml-1.5 px-2 py-1 rounded-lg text-sm font-semibold text-[#0071E3] dark:text-[#0A84FF] active:bg-[#0071E3]/10 transition-colors cursor-pointer"
              aria-label="Back to news feed"
            >
              <ChevronLeft className="w-5 h-5 -mr-0.5" />
              <span>Back</span>
            </button>
            <span className="text-xs font-mono text-[#6E6E73] dark:text-[#98989D] tabular-nums">
              {selectedArticles.length} stories
            </span>
          </div>

          <div className="min-w-0">
            <div className="hidden sm:flex items-center gap-2 text-xs text-[#6E6E73] dark:text-[#98989D] mb-0.5">
              <Layers className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" />
              <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                Multi-Select Synthesis
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{selectedArticles.length} stories connected</span>
            </div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#1D1D1F] dark:text-[#F5F5F7] tracking-tight truncate">
              {result?.themeTitle || 'Synthesize Selected Stories into One Post'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="hidden sm:flex w-8 h-8 rounded-full items-center justify-center text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
            aria-label="Close synthesis drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-6">
          {/* Selected Stories Strip */}
          <section>
            <div className="flex items-center justify-between mb-2.5">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73] dark:text-[#98989D]">
                Source Dossier ({selectedArticles.length})
              </h3>
              <span className="text-xs text-[#6E6E73] dark:text-[#98989D]">
                Grounded across all selected sources
              </span>
            </div>

            <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06] border border-black/[0.07] dark:border-white/[0.08] rounded-xl overflow-hidden bg-[#F5F5F7]/60 dark:bg-[#0B0C10]/60">
              {selectedArticles.map((art, idx) => (
                <div
                  key={art.url}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex items-baseline gap-2.5">
                    <span className="font-mono text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] tabular-nums shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                        {art.title}
                      </p>
                      <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                        {art.source} · {art.publishedDate}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={art.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 rounded-lg text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white transition-colors"
                      title="Open original story"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => onRemoveArticle(art.url)}
                      className="p-1.5 rounded-lg text-[#6E6E73] hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer"
                      title="Remove from synthesis"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Controls: Channel + Angle */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex p-1 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.06] dark:border-white/[0.06]">
                {(['x', 'threads', 'linkedin'] as AgentPlatform[]).map((p) => {
                  const active = platform === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPlatform(p)}
                      className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                        active
                          ? 'bg-white dark:bg-[#22252E] text-[#1D1D1F] dark:text-[#F5F5F7] shadow-sm'
                          : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
                      }`}
                    >
                      {PLATFORM_META[p].label}
                    </button>
                  );
                })}
              </div>
              <span className="text-xs text-[#6E6E73] dark:text-[#98989D] tabular-nums">
                {PLATFORM_META[platform].limitLabel}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={angle}
                onChange={(e) => setAngle(e.target.value)}
                placeholder="Optional angle (e.g., connect these into a macro thesis for founders)..."
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-sm text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:border-[#0071E3] dark:focus:border-[#0A84FF]"
              />
              <button
                type="button"
                onClick={() => runSynthesis(platform)}
                disabled={loading || selectedArticles.length < 2}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] dark:hover:bg-[#1E90FF] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Synthesizing...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    {result ? 'Re-Synthesize' : `Synthesize for ${PLATFORM_META[platform].label}`}
                  </>
                )}
              </button>
            </div>
          </section>

          {error && (
            <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Output Editor */}
          {result && (
            <section className="space-y-4 pt-2 border-t border-black/[0.06] dark:border-white/[0.06]">
              {/* Score Metrics (Zero-pill inline typographic strip) */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E6E73] dark:text-[#98989D]">
                <div className="flex items-center gap-3 font-mono tabular-nums">
                  <span>
                    Engagement{' '}
                    <strong className="text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {result.post.engagementScore}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Readability{' '}
                    <strong className="text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {result.post.readabilityScore}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Optimization{' '}
                    <strong className="text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {result.post.optimizationScore}
                    </strong>
                  </span>
                </div>
                <span className="font-mono tabular-nums">
                  {charCount.toLocaleString()} chars
                </span>
              </div>

              <textarea
                value={draftText}
                onChange={(e) => {
                  setDraftText(e.target.value);
                  setSavedToQueue(false);
                }}
                rows={11}
                className="w-full p-4 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-[14.5px] leading-relaxed text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3] dark:focus:border-[#0A84FF] resize-y"
              />

              <PlatformGateBar
                platform={platform}
                content={draftText}
                customBannedPhrases={settings.brandVoice?.bannedPhrases}
                voiceRegister={settings.brandVoice?.voiceRegister}
                firstComment={firstComment}
                onChangeFirstComment={setFirstComment}
                threadsTopicTag={threadsTopicTag}
                onChangeThreadsTopicTag={setThreadsTopicTag}
                onAutoFix={(instruction) => handleRefine('auto-fix-gates', instruction)}
                isFixing={refiningId === 'auto-fix-gates'}
              />

              {/* 1-Click AI Refinements */}
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73] dark:text-[#98989D] mb-2">
                  One-Click Refinements
                </p>
                <div className="flex flex-wrap gap-2">
                  {availableRefinements.map((action) => {
                    const busy = refiningId === action.id;
                    return (
                      <button
                        key={action.id}
                        type="button"
                        onClick={() => handleRefine(action.id, action.instruction)}
                        disabled={Boolean(refiningId) || loading}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/[0.09] dark:border-white/[0.12] bg-white dark:bg-[#1C1E26] hover:border-[#0071E3] dark:hover:border-[#0A84FF] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {busy ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3 h-3 text-[#6E6E73]" />
                        )}
                        {action.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          )}
        </div>

        {/* Footer Actions */}
        {result && (
          <div className="px-6 py-4 border-t border-black/[0.06] dark:border-white/[0.06] bg-[#F5F5F7]/70 dark:bg-[#111318] flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-black/[0.1] dark:border-white/[0.12] bg-white dark:bg-[#1C1E26] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-black/[0.03] dark:hover:bg-white/[0.05] transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy Post'}
              </button>

              {onOpenCarouselStudio && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenCarouselStudio({
                      title: result.themeTitle || selectedArticles[0]?.title || activeTopicLabel,
                      source: `${selectedArticles.length} Sources Synthesized`,
                      url: selectedArticles[0]?.url,
                      summary: selectedArticles.map((a) => `${a.source}: ${a.title} — ${a.analysis.summary}`).join('\n'),
                      draftContent: draftText,
                      topic: activeTopicLabel,
                      heroImage: selectedArticles[0]?.heroImage,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#0071E3]/40 dark:border-[#0A84FF]/40 bg-[#0071E3]/[0.06] text-[#0071E3] dark:text-[#5AC8FA] text-xs font-semibold cursor-pointer"
                >
                  <Presentation className="w-3.5 h-3.5" />
                  Carousel PDF & Video
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  const md = `# ${result.themeTitle}\n\n${draftText}\n\n---\n\n### First Comment / Sources\n\n${firstComment}`;
                  downloadTextFile(`synthesis-${platform}.md`, md);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-black/[0.09] dark:border-white/[0.12] bg-white dark:bg-[#1C1E26] text-xs font-semibold text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white cursor-pointer"
                title="Download synthesis as Markdown"
              >
                <Download className="w-3.5 h-3.5" />
                .md
              </button>
            </div>

            <div className="flex items-center gap-2.5">
              {savedToQueue ? (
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
                  onClick={handleSave}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] dark:hover:bg-[#1E90FF] text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  Approve & Send to Queue
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default SynthesisSheet;
