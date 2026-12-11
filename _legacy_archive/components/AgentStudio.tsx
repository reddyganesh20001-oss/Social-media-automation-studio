import React, { useState, useRef, useEffect } from 'react';
import {
  AIVideo,
  AgentPlatform,
  AgentRunConfig,
  AgentRunSummary,
  AgentStepEvent,
  BufferChannel,
  CrewArtifactEvent,
  CrewChiefEditorArtifact,
  CrewFactCheckerItem,
  CrewGhostwriterItem,
  CrewGrowthEditorItem,
  CrewResearcherArtifact,
  CrewRoleId,
  CustomRssFeed,
  QueuedPost,
  RankedArticle,
  UserSettings,
} from '../types';
import { TopicBeat } from '../utils/topics';
import {
  Play,
  Square,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ArrowRight,
  ExternalLink,
  Send,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Lock,
} from 'lucide-react';

interface AgentStudioProps {
  activeTopic: TopicBeat;
  activeVoiceName: string;
  customRssFeeds: CustomRssFeed[];
  articles: RankedArticle[];
  videos: AIVideo[];
  queuedPosts: QueuedPost[];
  settings: UserSettings;
  hasBrandVoice: boolean;
  bufferConfigured: boolean;
  bufferChannels: BufferChannel[];
  warmupDay?: number;
  isAutoPublishLocked?: boolean;
  onOpenBrandVoice: () => void;
  onAddQueuedPost: (post: QueuedPost) => void;
  onGoToQueue: () => void;
}

const PLATFORM_OPTIONS: { id: AgentPlatform; label: string }[] = [
  { id: 'x', label: 'X (Twitter)' },
  { id: 'threads', label: 'Threads' },
  { id: 'linkedin', label: 'LinkedIn' },
];

const CREW_ROLES: {
  id: CrewRoleId;
  index: string;
  title: string;
  subtitle: string;
}[] = [
  {
    id: 'chief_editor',
    index: '01',
    title: 'Chief Editor',
    subtitle: 'CEO · Strategy & Selection',
  },
  {
    id: 'researcher',
    index: '02',
    title: 'Researcher',
    subtitle: 'Scout · Grounded Dossiers',
  },
  {
    id: 'ghostwriter',
    index: '03',
    title: 'Ghostwriter',
    subtitle: 'Writer · Channel Drafts',
  },
  {
    id: 'fact_checker',
    index: '04',
    title: 'Fact-Check Critic',
    subtitle: 'Audit · Rubric & Guardrails',
  },
  {
    id: 'growth_editor',
    index: '05',
    title: 'Growth & Release',
    subtitle: 'QA · Diffs & Buffer Ship',
  },
];

type RoleRunStatus = 'idle' | 'running' | 'completed' | 'warning';

const AgentStudio: React.FC<AgentStudioProps> = ({
  activeTopic,
  activeVoiceName,
  customRssFeeds,
  articles,
  videos,
  queuedPosts,
  settings,
  hasBrandVoice,
  bufferConfigured,
  bufferChannels,
  warmupDay = 1,
  isAutoPublishLocked = true,
  onOpenBrandVoice,
  onAddQueuedPost,
  onGoToQueue,
}) => {
  const [goal, setGoal] = useState<string>(activeTopic.defaultAgentGoal);
  const [platforms, setPlatforms] = useState<AgentPlatform[]>(['x', 'threads', 'linkedin']);
  const [storyCount, setStoryCount] = useState<number>(3);
  const [includeTrendSynthesis, setIncludeTrendSynthesis] = useState<boolean>(true);
  const [autoReviseThreshold, setAutoReviseThreshold] = useState<number>(85);
  const [autoPublishToBuffer, setAutoPublishToBuffer] = useState<boolean>(false);
  const [autoPublishMinScore, setAutoPublishMinScore] = useState<number>(85);
  const [showAdvancedControls, setShowAdvancedControls] = useState<boolean>(false);

  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [steps, setSteps] = useState<AgentStepEvent[]>([]);
  const [runPosts, setRunPosts] = useState<QueuedPost[]>([]);
  const [summary, setSummary] = useState<AgentRunSummary | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  // Visible 5-role gstack Crew State
  const [selectedRole, setSelectedRole] = useState<CrewRoleId>('chief_editor');
  const [roleStatus, setRoleStatus] = useState<Record<CrewRoleId, RoleRunStatus>>({
    chief_editor: 'idle',
    researcher: 'idle',
    ghostwriter: 'idle',
    fact_checker: 'idle',
    growth_editor: 'idle',
  });
  const [chiefArtifact, setChiefArtifact] = useState<CrewChiefEditorArtifact | null>(null);
  const [researcherArtifact, setResearcherArtifact] = useState<CrewResearcherArtifact | null>(null);
  const [ghostwriterItems, setGhostwriterItems] = useState<CrewGhostwriterItem[]>([]);
  const [factCheckerItems, setFactCheckerItems] = useState<CrewFactCheckerItem[]>([]);
  const [growthItems, setGrowthItems] = useState<CrewGrowthEditorItem[]>([]);
  const [showActivityLog, setShowActivityLog] = useState<boolean>(false);

  const abortRef = useRef<AbortController | null>(null);
  const lastTopicIdRef = useRef<string>(activeTopic.id);

  useEffect(() => {
    if (lastTopicIdRef.current !== activeTopic.id) {
      setGoal(activeTopic.defaultAgentGoal);
      lastTopicIdRef.current = activeTopic.id;
    }
  }, [activeTopic]);

  const togglePlatform = (p: AgentPlatform) => {
    setPlatforms((prev) => {
      if (prev.includes(p)) {
        if (prev.length === 1) return prev;
        return prev.filter((item) => item !== p);
      }
      return [...prev, p];
    });
  };

  const stopAgent = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsRunning(false);
  };

  const resetCrewState = () => {
    setRoleStatus({
      chief_editor: 'idle',
      researcher: 'idle',
      ghostwriter: 'idle',
      fact_checker: 'idle',
      growth_editor: 'idle',
    });
    setChiefArtifact(null);
    setResearcherArtifact(null);
    setGhostwriterItems([]);
    setFactCheckerItems([]);
    setGrowthItems([]);
    setSelectedRole('chief_editor');
  };

  const handleCrewArtifact = (event: CrewArtifactEvent) => {
    setRoleStatus((prev) => ({
      ...prev,
      [event.role]: event.status,
    }));

    if (event.role === 'chief_editor' && event.payload?.selections) {
      setChiefArtifact(event.payload as CrewChiefEditorArtifact);
    } else if (event.role === 'researcher' && event.payload?.dossiers) {
      setResearcherArtifact(event.payload as CrewResearcherArtifact);
    } else if (event.role === 'ghostwriter' && event.payload?.item) {
      const item = event.payload.item as CrewGhostwriterItem;
      setGhostwriterItems((prev) =>
        prev.some((x) => x.id === item.id) ? prev : [...prev, item]
      );
    } else if (event.role === 'fact_checker' && event.payload?.item) {
      const item = event.payload.item as CrewFactCheckerItem;
      setFactCheckerItems((prev) =>
        prev.some((x) => x.id === item.id) ? prev : [...prev, item]
      );
    } else if (event.role === 'growth_editor' && event.payload?.item) {
      const item = event.payload.item as CrewGrowthEditorItem;
      setGrowthItems((prev) =>
        prev.some((x) => x.id === item.id) ? prev : [...prev, item]
      );
    }
  };

  const runAgent = async () => {
    if (isRunning) return;
    setIsRunning(true);
    setSteps([]);
    setRunPosts([]);
    setSummary(null);
    setRunError(null);
    resetCrewState();

    const controller = new AbortController();
    abortRef.current = controller;

    const config: AgentRunConfig = {
      goal: goal.trim() || activeTopic.defaultAgentGoal,
      topic: activeTopic.isCustom ? activeTopic.query : activeTopic.id,
      platforms,
      storyCount,
      includeTrendSynthesis,
      autoReviseThreshold,
      autoPublishToBuffer: !isAutoPublishLocked && bufferConfigured && autoPublishToBuffer,
      autoPublishMinScore,
      customFeeds: customRssFeeds.map((f) => ({ name: f.name, url: f.url })),
    };

    try {
      const response = await fetch('/api/agent/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          config,
          settings,
          articles,
          videos,
          existingUrls: queuedPosts.map((p) => p.articleUrl),
          existingTitles: queuedPosts.map((p) => p.articleTitle),
        }),
      });

      if (!response.ok || !response.body) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || `Crew run failed with status ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      const handleEventBlock = (block: string) => {
        const lines = block.split('\n');
        let eventType = 'message';
        const dataLines: string[] = [];
        for (const line of lines) {
          if (line.startsWith('event:')) {
            eventType = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trim());
          }
        }
        if (dataLines.length === 0) return;
        const rawData = dataLines.join('\n');
        try {
          const parsed = JSON.parse(rawData);
          if (eventType === 'step') {
            setSteps((prev) => [...prev, parsed as AgentStepEvent]);
          } else if (eventType === 'crew_artifact') {
            handleCrewArtifact(parsed as CrewArtifactEvent);
          } else if (eventType === 'post') {
            const post = parsed as QueuedPost;
            setRunPosts((prev) => [post, ...prev]);
            onAddQueuedPost(post);
          } else if (eventType === 'summary') {
            setSummary(parsed as AgentRunSummary);
          } else if (eventType === 'error') {
            setRunError(parsed?.message || 'Crew encountered an unexpected error.');
          }
        } catch {
          // Ignore malformed SSE chunks
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';
        for (const part of parts) {
          if (part.trim()) handleEventBlock(part);
        }
      }
      if (buffer.trim()) handleEventBlock(buffer);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setRunError(err?.message || 'Unable to complete Editorial Crew run.');
      }
    } finally {
      setIsRunning(false);
      abortRef.current = null;
    }
  };

  const roleCountLabel = (role: CrewRoleId): string => {
    if (role === 'chief_editor') return chiefArtifact ? `${chiefArtifact.selections.length} selected` : 'Waiting';
    if (role === 'researcher')
      return researcherArtifact
        ? `${researcherArtifact.articlesGrounded}/${researcherArtifact.totalSelected} grounded`
        : 'Waiting';
    if (role === 'ghostwriter') return ghostwriterItems.length > 0 ? `${ghostwriterItems.length} drafts` : 'Waiting';
    if (role === 'fact_checker') return factCheckerItems.length > 0 ? `${factCheckerItems.length} audited` : 'Waiting';
    if (role === 'growth_editor') {
      const revised = growthItems.filter((i) => i.wasAutoRevised).length;
      if (growthItems.length === 0) return 'Waiting';
      return revised > 0 ? `${revised} revised · ${growthItems.length} ready` : `${growthItems.length} ready`;
    }
    return 'Waiting';
  };

  const hasAnyRunData =
    isRunning ||
    steps.length > 0 ||
    Boolean(chiefArtifact) ||
    runPosts.length > 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
            5-Role gstack Editorial Crew · {activeTopic.label}
            {customRssFeeds.length > 0 && ` · +${customRssFeeds.length} custom RSS`}
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1D1D1F] dark:text-[#F5F5F7] tracking-tight">
            Autonomous Newsroom Crew
          </h2>
          <p className="text-sm text-[#515154] dark:text-[#A1A1A6] mt-1 max-w-2xl">
            Dispatch five specialists—Chief Editor, Researcher, Ghostwriter, Fact-Check Critic, and Growth Editor—to inspect every story selection, grounded source dossier, rubric score, and before/after revision live.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenBrandVoice}
            className="px-3.5 py-2 rounded-xl border border-black/[0.09] dark:border-white/[0.12] bg-white dark:bg-[#16181D] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-black/[0.2] dark:hover:border-white/[0.22] transition-colors cursor-pointer"
          >
            Voice: {activeVoiceName}
            {!hasBrandVoice && ' (Setup)'}
          </button>
          {queuedPosts.length > 0 && (
            <button
              type="button"
              onClick={onGoToQueue}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-black/[0.09] dark:border-white/[0.12] bg-white dark:bg-[#16181D] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] dark:hover:border-[#0A84FF] transition-colors cursor-pointer"
            >
              Queue ({queuedPosts.length})
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Mission Brief Card */}
      <section className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl p-5 sm:p-6 space-y-5 shadow-[0_1px_6px_rgba(0,0,0,0.025)]">
        <div>
          <label
            htmlFor="crew-goal-input"
            className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73] dark:text-[#98989D] mb-2"
          >
            Chief Editor Mission Brief ({activeTopic.label})
          </label>
          <textarea
            id="crew-goal-input"
            rows={2}
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            disabled={isRunning}
            placeholder={`Describe what the crew should prioritize for ${activeTopic.label}...`}
            className="w-full px-4 py-3 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-sm text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:border-[#0071E3] dark:focus:border-[#0A84FF] disabled:opacity-60"
          />
        </div>

        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          {/* Channels (3 focused channels) */}
          <div className="space-y-2">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73] dark:text-[#98989D]">
              Target Channels
            </span>
            <div className="flex flex-wrap gap-2">
              {PLATFORM_OPTIONS.map((p) => {
                const active = platforms.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={isRunning}
                    onClick={() => togglePlatform(p.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F] border-transparent'
                        : 'bg-white dark:bg-[#1C1E26] text-[#6E6E73] dark:text-[#98989D] border-black/[0.09] dark:border-white/[0.1] hover:text-[#1D1D1F] dark:hover:text-white'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setShowAdvancedControls((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-black/[0.09] dark:border-white/[0.12] text-xs font-semibold text-[#515154] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              {showAdvancedControls ? 'Hide Advanced Pipeline Controls' : 'Advanced Pipeline Controls'}
              {showAdvancedControls ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {isRunning ? (
              <button
                type="button"
                onClick={stopAgent}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Stop Crew
              </button>
            ) : (
              <button
                type="button"
                onClick={runAgent}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] dark:hover:bg-[#1E90FF] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Dispatch Crew ({storyCount} {storyCount === 1 ? 'Story' : 'Stories'})
              </button>
            )}
          </div>
        </div>

        {/* Account Safety Status Line */}
        <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E6E73] dark:text-[#98989D]">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" />
            {isAutoPublishLocked
              ? `Safety Lock Active (Warm-Up Day ${warmupDay}/30): Auto-publish is locked OFF. Every generated post lands as a Draft for human review.`
              : 'Human-in-the-loop review active: all drafts stage to your Queue unless Auto-queue is enabled below.'}
          </span>
        </div>

        {/* Collapsed Advanced Pipeline Controls */}
        {showAdvancedControls && (
          <div className="pt-4 border-t border-black/[0.06] dark:border-white/[0.06] space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73] dark:text-[#98989D]">
                    Stories to Cover
                  </span>
                  <span className="font-mono text-xs font-bold text-[#0071E3] dark:text-[#0A84FF] tabular-nums">
                    {storyCount} {storyCount === 1 ? 'story' : 'stories'}
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={10}
                  step={1}
                  value={storyCount}
                  disabled={isRunning}
                  onChange={(e) => setStoryCount(Number(e.target.value))}
                  className="w-full accent-[#0071E3] dark:accent-[#0A84FF] cursor-pointer"
                />
                <div className="flex justify-between font-mono text-[10px] text-[#86868B] mt-0.5 tabular-nums">
                  <span>1</span>
                  <span>3 (Safe Default)</span>
                  <span>10 max</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73] dark:text-[#98989D]">
                    Critic Quality Gate
                  </span>
                  <span className="font-mono text-xs font-bold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                    {autoReviseThreshold}/100
                  </span>
                </div>
                <input
                  type="range"
                  min={70}
                  max={95}
                  step={5}
                  value={autoReviseThreshold}
                  disabled={isRunning}
                  onChange={(e) => setAutoReviseThreshold(Number(e.target.value))}
                  className="w-full accent-[#0071E3] dark:accent-[#0A84FF] cursor-pointer"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer text-[#1D1D1F] dark:text-[#F5F5F7]">
                <input
                  type="checkbox"
                  checked={includeTrendSynthesis}
                  disabled={isRunning}
                  onChange={(e) => setIncludeTrendSynthesis(e.target.checked)}
                  className="rounded border-black/20 accent-[#0071E3]"
                />
                <span>Include cross-story Trend Synthesis post</span>
              </label>

              <div className="flex flex-wrap items-center gap-4">
                <label
                  className={`inline-flex items-center gap-2 ${
                    !isAutoPublishLocked && bufferConfigured
                      ? 'cursor-pointer text-[#1D1D1F] dark:text-[#F5F5F7]'
                      : 'text-[#86868B] cursor-not-allowed'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={!isAutoPublishLocked && bufferConfigured && autoPublishToBuffer}
                    disabled={isAutoPublishLocked || !bufferConfigured || isRunning}
                    onChange={(e) => setAutoPublishToBuffer(e.target.checked)}
                    className="rounded border-black/20 accent-[#0071E3]"
                  />
                  <span>
                    Auto-queue in Buffer if score ≥{' '}
                    <strong className="font-mono tabular-nums">{autoPublishMinScore}</strong>
                    {isAutoPublishLocked
                      ? ` (locked through Day 30 · currently Day ${warmupDay})`
                      : !bufferConfigured
                        ? ' (connect Buffer first)'
                        : ''}
                  </span>
                </label>
                {!isAutoPublishLocked && bufferConfigured && autoPublishToBuffer && (
                  <select
                    value={autoPublishMinScore}
                    onChange={(e) => setAutoPublishMinScore(Number(e.target.value))}
                    disabled={isRunning}
                    className="px-2 py-1 rounded-lg bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] font-mono text-xs"
                  >
                    {[80, 85, 90, 95].map((s) => (
                      <option key={s} value={s}>
                        ≥ {s}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {runError && (
        <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{runError}</span>
        </div>
      )}

      {/* 5-Role gstack Crew Pipeline Bar */}
      <section className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {CREW_ROLES.map((role) => {
            const st = roleStatus[role.id];
            const active = selectedRole === role.id;
            return (
              <button
                key={role.id}
                type="button"
                onClick={() => setSelectedRole(role.id)}
                className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-[#16181D] border-[#0071E3] dark:border-[#0A84FF] shadow-[0_2px_12px_rgba(0,113,227,0.1)]'
                    : 'bg-white/80 dark:bg-[#16181D]/80 border-black/[0.07] dark:border-white/[0.08] hover:border-black/[0.18] dark:hover:border-white/[0.2]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="font-mono text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] tabular-nums">
                    {role.index}
                  </span>
                  {st === 'running' && (
                    <Loader2 className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF] animate-spin" />
                  )}
                  {st === 'completed' && (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  )}
                  {st === 'warning' && (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  )}
                  {st === 'idle' && (
                    <span className="text-[10px] font-medium text-[#86868B]">Idle</span>
                  )}
                </div>
                <p className="font-display text-sm font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                  {role.title}
                </p>
                <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D] mt-0.5">
                  {role.subtitle}
                </p>
                <p className="font-mono text-[11px] font-medium text-[#0071E3] dark:text-[#0A84FF] mt-2.5 tabular-nums">
                  {roleCountLabel(role.id)}
                </p>
              </button>
            );
          })}
        </div>

        {/* Inspectable Role Deliverables Panel */}
        <div className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-black/[0.06] dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-mono font-semibold text-[#0071E3] dark:text-[#0A84FF]">
                {CREW_ROLES.find((r) => r.id === selectedRole)?.index}
              </span>
              <span className="font-display font-bold text-sm text-[#1D1D1F] dark:text-[#F5F5F7]">
                {CREW_ROLES.find((r) => r.id === selectedRole)?.title} Deliverables
              </span>
            </div>

            {steps.length > 0 && (
              <button
                type="button"
                onClick={() => setShowActivityLog((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white cursor-pointer"
              >
                {showActivityLog ? 'Hide' : 'Show'} raw stream ({steps.length})
                <ChevronRight
                  className={`w-3.5 h-3.5 transition-transform ${showActivityLog ? 'rotate-90' : ''}`}
                />
              </button>
            )}
          </div>

          <div className="p-5">
            {!hasAnyRunData ? (
              <div className="py-10 text-center max-w-md mx-auto">
                <p className="font-display text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] mb-1">
                  Ready to dispatch your 5-role newsroom crew
                </p>
                <p className="text-xs text-[#6E6E73] dark:text-[#98989D] leading-relaxed">
                  Click <strong>Dispatch Crew</strong> above to watch each specialist stream its outputs here—from Chief Editor story shortlists to Fact-Check Critic rubrics and Growth Editor revision diffs.
                </p>
              </div>
            ) : (
              <>
                {/* 01. CHIEF EDITOR */}
                {selectedRole === 'chief_editor' && (
                  <div className="space-y-4">
                    {!chiefArtifact ? (
                      <p className="text-xs text-[#6E6E73] dark:text-[#98989D] flex items-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" />
                        Chief Editor is evaluating live {activeTopic.label} stories and filtering previously covered URLs...
                      </p>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#6E6E73] dark:text-[#98989D] font-mono tabular-nums">
                          <span>
                            Scouted: <strong className="text-[#1D1D1F] dark:text-[#F5F5F7]">{chiefArtifact.totalScouted}</strong>
                          </span>
                          <span>·</span>
                          <span>
                            Duplicates Skipped: <strong className="text-[#1D1D1F] dark:text-[#F5F5F7]">{chiefArtifact.duplicatesSkipped}</strong>
                          </span>
                          <span>·</span>
                          <span>
                            Locked: <strong className="text-[#0071E3] dark:text-[#0A84FF]">{chiefArtifact.selections.length}</strong>
                          </span>
                          {chiefArtifact.trendTheme && (
                            <>
                              <span>·</span>
                              <span className="font-sans">
                                Trend Thesis: <strong className="text-[#1D1D1F] dark:text-[#F5F5F7]">{chiefArtifact.trendTheme}</strong>
                              </span>
                            </>
                          )}
                        </div>

                        <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06] border border-black/[0.06] dark:border-white/[0.06] rounded-xl overflow-hidden">
                          {chiefArtifact.selections.map((sel, idx) => (
                            <div key={sel.id} className="p-3.5 bg-[#F5F5F7]/50 dark:bg-[#0B0C10]/40">
                              <div className="flex items-baseline justify-between gap-3 mb-1">
                                <p className="text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                                  <span className="font-mono text-xs text-[#6E6E73] mr-2 tabular-nums">
                                    {String(idx + 1).padStart(2, '0')}
                                  </span>
                                  {sel.title}
                                </p>
                                <span className="text-xs text-[#6E6E73] dark:text-[#98989D] shrink-0">
                                  {sel.source} · {sel.coverageCount} {sel.coverageCount === 1 ? 'outlet' : 'outlets'}
                                </span>
                              </div>
                              <p className="text-xs text-[#515154] dark:text-[#A1A1A6] pl-6">
                                <strong className="text-[#1D1D1F] dark:text-[#F5F5F7]">Editorial Rationale:</strong>{' '}
                                {sel.reason}
                              </p>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* 02. RESEARCHER */}
                {selectedRole === 'researcher' && (
                  <div className="space-y-4">
                    {!researcherArtifact ? (
                      <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
                        {roleStatus.researcher === 'running'
                          ? 'Researcher is extracting full article bodies and grounding verified source snippets...'
                          : 'Waiting for Chief Editor to lock target stories.'}
                      </p>
                    ) : (
                      <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06] border border-black/[0.06] dark:border-white/[0.06] rounded-xl overflow-hidden">
                        {researcherArtifact.dossiers.map((dos) => (
                          <div key={dos.id} className="p-4 space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <a
                                href={dos.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:text-[#0071E3] dark:hover:text-[#0A84FF]"
                              >
                                {dos.title}
                                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                              </a>
                              <span
                                className={`font-mono text-xs tabular-nums ${
                                  dos.grounded
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-[#6E6E73] dark:text-[#98989D]'
                                }`}
                              >
                                {dos.grounded
                                  ? `Full text grounded · ${dos.charCount.toLocaleString()} chars`
                                  : `Feed summary · ${dos.charCount.toLocaleString()} chars`}
                              </span>
                            </div>
                            <p className="text-xs text-[#6E6E73] dark:text-[#98989D] leading-relaxed">
                              {dos.excerpt}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 03. GHOSTWRITER */}
                {selectedRole === 'ghostwriter' && (
                  <div className="space-y-3">
                    {ghostwriterItems.length === 0 ? (
                      <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
                        {roleStatus.ghostwriter === 'running'
                          ? 'Ghostwriter is composing platform-native drafts in your Brand Voice...'
                          : 'Waiting for Researcher dossiers.'}
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                        {ghostwriterItems.map((item) => (
                          <div
                            key={item.id}
                            className="p-4 rounded-xl bg-[#F5F5F7]/65 dark:bg-[#0B0C10]/65 border border-black/[0.06] dark:border-white/[0.06] space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] uppercase tracking-wide">
                                {item.platform} · {item.angle}
                              </span>
                              <span className="font-mono text-[#6E6E73] dark:text-[#98989D] tabular-nums">
                                {item.charCount} chars
                              </span>
                            </div>
                            <p className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D] truncate">
                              {item.storyTitle}
                            </p>
                            <p className="text-[13px] text-[#1D1D1F] dark:text-[#F5F5F7] whitespace-pre-wrap leading-relaxed">
                              {item.content}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 04. FACT-CHECK CRITIC */}
                {selectedRole === 'fact_checker' && (
                  <div className="space-y-3">
                    {factCheckerItems.length === 0 ? (
                      <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
                        {roleStatus.fact_checker === 'running'
                          ? 'Fact-Check Critic is auditing drafts against source facts, Brand Voice, and platform rules...'
                          : 'Waiting for Ghostwriter drafts.'}
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-black/[0.08] dark:border-white/[0.08] text-[11px] uppercase tracking-wider text-[#6E6E73] dark:text-[#98989D]">
                              <th className="py-2 pr-3 font-semibold">Story & Channel</th>
                              <th className="py-2 px-2 font-semibold text-right">Overall</th>
                              <th className="py-2 px-2 font-semibold text-right">Factual</th>
                              <th className="py-2 px-2 font-semibold text-right">Voice</th>
                              <th className="py-2 px-2 font-semibold text-right">Rules</th>
                              <th className="py-2 pl-3 font-semibold">Audit Verdict</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                            {factCheckerItems.map((fc) => (
                              <tr key={fc.id} className="align-top">
                                <td className="py-3 pr-3 max-w-[260px]">
                                  <p className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] line-clamp-1">
                                    {fc.storyTitle}
                                  </p>
                                  <span className="uppercase font-mono text-[10.5px] text-[#6E6E73] dark:text-[#98989D]">
                                    {fc.platform}
                                  </span>
                                </td>
                                <td
                                  className={`py-3 px-2 text-right font-mono font-bold tabular-nums ${
                                    fc.needsRevision
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-emerald-600 dark:text-emerald-400'
                                  }`}
                                >
                                  {fc.overallScore}
                                </td>
                                <td className="py-3 px-2 text-right font-mono tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                                  {fc.factualAccuracyScore}
                                </td>
                                <td className="py-3 px-2 text-right font-mono tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                                  {fc.voiceMatchScore}
                                </td>
                                <td className="py-3 px-2 text-right font-mono tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                                  {fc.platformComplianceScore}
                                </td>
                                <td className="py-3 pl-3 text-[#515154] dark:text-[#A1A1A6]">
                                  <p>{fc.auditSummary}</p>
                                  {fc.issues.length > 0 && (
                                    <p className="text-amber-700 dark:text-amber-400 mt-1">
                                      Flagged: {fc.issues.join(' · ')}
                                    </p>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {/* 05. GROWTH & RELEASE (Before/After Diffs + Buffer Receipts) */}
                {selectedRole === 'growth_editor' && (
                  <div className="space-y-4">
                    {growthItems.length === 0 ? (
                      <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
                        {roleStatus.growth_editor === 'running'
                          ? 'Growth & Release Editor is finalizing verified posts and applying self-corrections...'
                          : 'Waiting for Fact-Check Critic verdicts.'}
                      </p>
                    ) : (
                      growthItems.map((item) => (
                        <div
                          key={item.id}
                          className="p-4 rounded-xl border border-black/[0.07] dark:border-white/[0.08] bg-[#F5F5F7]/50 dark:bg-[#0B0C10]/50 space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2">
                              <span className="uppercase font-mono font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                                {item.platform}
                              </span>
                              <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                                {item.storyTitle}
                              </span>
                            </div>
                            <div className="flex items-center gap-3 font-mono tabular-nums">
                              {item.wasAutoRevised ? (
                                <span className="text-amber-700 dark:text-amber-400 font-semibold">
                                  Self-Corrected: {item.initialScore} → {item.finalScore}/100
                                </span>
                              ) : (
                                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                  Passed First Pass · {item.finalScore}/100
                                </span>
                              )}
                              {item.bufferQueued && (
                                <span className="inline-flex items-center gap-1 text-[#0071E3] dark:text-[#0A84FF] font-semibold">
                                  <Send className="w-3 h-3" />
                                  Buffer: {item.bufferChannelName || 'Queued'}
                                </span>
                              )}
                            </div>
                          </div>

                          {item.wasAutoRevised && item.beforeContent ? (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              <div className="p-3 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.06] dark:border-white/[0.06]">
                                <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[#6E6E73] mb-1.5">
                                  Before Revision ({item.initialScore}/100)
                                </p>
                                <p className="text-xs text-[#6E6E73] dark:text-[#98989D] whitespace-pre-wrap leading-relaxed">
                                  {item.beforeContent}
                                </p>
                              </div>
                              <div className="p-3 rounded-lg bg-white dark:bg-[#16181D] border border-emerald-500/30">
                                <p className="text-[10.5px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 mb-1.5">
                                  After Growth Edit ({item.finalScore}/100)
                                </p>
                                <p className="text-xs text-[#1D1D1F] dark:text-[#F5F5F7] whitespace-pre-wrap leading-relaxed">
                                  {item.afterContent}
                                </p>
                              </div>
                            </div>
                          ) : (
                            <p className="text-[13px] text-[#1D1D1F] dark:text-[#F5F5F7] whitespace-pre-wrap leading-relaxed bg-white dark:bg-[#16181D] p-3 rounded-lg border border-black/[0.05] dark:border-white/[0.06]">
                              {item.afterContent}
                            </p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </>
            )}

            {/* Collapsible Raw Timeline Stream */}
            {showActivityLog && steps.length > 0 && (
              <div className="mt-5 pt-4 border-t border-black/[0.06] dark:border-white/[0.06] space-y-2 max-h-60 overflow-y-auto">
                {steps.map((s) => (
                  <div key={s.id} className="text-xs flex items-start gap-2.5">
                    <span className="font-mono text-[10.5px] text-[#86868B] tabular-nums shrink-0 mt-0.5">
                      {new Date(s.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                    <div className="min-w-0">
                      <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {s.title}
                      </span>
                      {s.detail && (
                        <p className="text-[#6E6E73] dark:text-[#98989D] whitespace-pre-line mt-0.5">
                          {s.detail}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Run Summary Banner */}
      {summary && (
        <div className="bg-white dark:bg-[#16181D] border border-emerald-500/30 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>
                {summary.postsCreated} verified {summary.postsCreated === 1 ? 'post' : 'posts'} staged to Publishing Queue
              </span>
            </div>
            <p className="font-mono text-xs text-[#6E6E73] dark:text-[#98989D] tabular-nums">
              {summary.selectedCount} stories · {summary.articlesGrounded} full-text grounded ·{' '}
              {summary.autoRevisedCount} self-corrected
              {summary.bufferAutoQueuedCount ? ` · ${summary.bufferAutoQueuedCount} auto-queued in Buffer` : ''}
            </p>
          </div>

          <button
            type="button"
            onClick={onGoToQueue}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            Review in Queue & Calendar
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};

export default AgentStudio;
