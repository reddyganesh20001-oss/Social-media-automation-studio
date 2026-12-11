import React, { useMemo, useState } from 'react';
import {
  AggregatedBufferMetrics,
  BufferChannel,
  QueuedPost,
} from '../types';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  RefreshCw,
  Star,
  ExternalLink,
  AlertTriangle,
  CheckCircle2,
  TrendingUp,
  Sparkles,
  Radio,
} from 'lucide-react';

interface AnalyticsViewProps {
  posts: QueuedPost[];
  bufferConfigured: boolean;
  bufferChannels: BufferChannel[];
  aggregatedMetrics: AggregatedBufferMetrics | null;
  windowDays: 7 | 30 | 90;
  onChangeWindowDays: (days: 7 | 30 | 90) => void;
  isSyncing: boolean;
  syncError: string | null;
  lastSyncedAt: number | null;
  onSyncMetrics: () => void;
  learnFromWinners: boolean;
  onToggleLearnFromWinners: () => void;
  activeLearningCount: number;
  onToggleStarWinner: (postId: string) => void;
  onGoToQueue: () => void;
}

const PLATFORM_LABELS: Record<QueuedPost['platform'], string> = {
  x: 'X (Twitter)',
  threads: 'Threads',
  linkedin: 'LinkedIn',
};

function formatCompact(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return Math.round(n).toLocaleString();
}

const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  posts,
  bufferConfigured,
  bufferChannels,
  aggregatedMetrics,
  windowDays,
  onChangeWindowDays,
  isSyncing,
  syncError,
  lastSyncedAt,
  onSyncMetrics,
  learnFromWinners,
  onToggleLearnFromWinners,
  activeLearningCount,
  onToggleStarWinner,
  onGoToQueue,
}) => {
  const [platformFilter, setPlatformFilter] = useState<'all' | QueuedPost['platform']>('all');

  const cutoffMs = Date.now() - windowDays * 24 * 60 * 60 * 1000;

  const windowPosts = useMemo(() => {
    return posts.filter((p) => {
      if (platformFilter !== 'all' && p.platform !== platformFilter) return false;
      const ts = p.publishedAt || p.createdAt || 0;
      return ts >= cutoffMs;
    });
  }, [posts, platformFilter, cutoffMs]);

  const syncedPosts = useMemo(
    () =>
      windowPosts.filter(
        (p) =>
          Boolean(p.analytics) &&
          ((p.analytics?.impressions || 0) > 0 ||
            (p.analytics?.reactions || 0) > 0 ||
            (p.analytics?.comments || 0) > 0 ||
            (p.analytics?.reposts || 0) > 0)
      ),
    [windowPosts]
  );

  const hasLiveMetrics = syncedPosts.length > 0 || Boolean(aggregatedMetrics && aggregatedMetrics.metrics.length > 0);

  // Executive KPIs (strictly derived from real synced Buffer data or real local queue state)
  const kpis = useMemo(() => {
    let impressions = syncedPosts.reduce((sum, p) => sum + (p.analytics?.impressions || 0), 0);
    let engagements = syncedPosts.reduce(
      (sum, p) =>
        sum +
        (p.analytics?.reactions || 0) +
        (p.analytics?.comments || 0) +
        (p.analytics?.reposts || 0) +
        (p.analytics?.clicks || 0),
      0
    );

    if (impressions === 0 && aggregatedMetrics) {
      const impMetric = aggregatedMetrics.metrics.find(
        (m) => m.type.includes('impression') || m.type.includes('view') || m.type === 'reach'
      );
      if (impMetric) impressions = impMetric.value;
    }

    if (engagements === 0 && aggregatedMetrics) {
      engagements = aggregatedMetrics.metrics
        .filter(
          (m) =>
            m.unit === 'count' &&
            (m.type.includes('reaction') ||
              m.type.includes('like') ||
              m.type.includes('comment') ||
              m.type.includes('repl') ||
              m.type.includes('repost') ||
              m.type.includes('share') ||
              m.type.includes('click'))
        )
        .reduce((sum, m) => sum + m.value, 0);
    }

    const avgEngRate =
      impressions > 0
        ? Number(((engagements / impressions) * 100).toFixed(2))
        : syncedPosts.length > 0
          ? Number(
              (
                syncedPosts.reduce((sum, p) => sum + (p.analytics?.engagementRate || 0), 0) /
                syncedPosts.length
              ).toFixed(2)
            )
          : 0;

    const avgAiScore =
      windowPosts.length > 0
        ? Math.round(
            windowPosts.reduce((sum, p) => sum + (p.agentScore || p.engagementScore || 0), 0) /
              windowPosts.length
          )
        : 0;

    const scheduledOrPublishedCount = windowPosts.filter(
      (p) => p.status === 'scheduled' || p.status === 'published'
    ).length;

    return {
      impressions,
      engagements,
      avgEngRate,
      avgAiScore,
      scheduledOrPublishedCount,
    };
  }, [syncedPosts, aggregatedMetrics, windowPosts]);

  // Channel Comparison Data (X vs Threads vs LinkedIn)
  const channelChartData = useMemo(() => {
    return (['x', 'threads', 'linkedin'] as QueuedPost['platform'][]).map((plat) => {
      const subset = posts.filter((p) => p.platform === plat && (p.publishedAt || p.createdAt) >= cutoffMs);
      const impressions = subset.reduce((sum, p) => sum + (p.analytics?.impressions || 0), 0);
      const engagements = subset.reduce(
        (sum, p) =>
          sum +
          (p.analytics?.reactions || 0) +
          (p.analytics?.comments || 0) +
          (p.analytics?.reposts || 0) +
          (p.analytics?.clicks || 0),
        0
      );
      const avgAi =
        subset.length > 0
          ? Math.round(
              subset.reduce((sum, p) => sum + (p.agentScore || p.engagementScore || 0), 0) /
                subset.length
            )
          : 0;

      return {
        channel: plat === 'x' ? 'X' : plat === 'threads' ? 'Threads' : 'LinkedIn',
        posts: subset.length,
        impressions,
        engagements,
        avgAi,
      };
    });
  }, [posts, cutoffMs]);

  // Editorial Angle Performance Breakdown
  const angleBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { angle: string; count: number; totalAi: number; totalImp: number; totalEng: number; syncedCount: number }
    >();
    for (const p of windowPosts) {
      const key = p.version || 'Standard';
      const entry = map.get(key) || {
        angle: key,
        count: 0,
        totalAi: 0,
        totalImp: 0,
        totalEng: 0,
        syncedCount: 0,
      };
      entry.count += 1;
      entry.totalAi += p.agentScore || p.engagementScore || 0;
      if (p.analytics && (p.analytics.impressions > 0 || p.analytics.reactions > 0)) {
        entry.syncedCount += 1;
        entry.totalImp += p.analytics.impressions;
        entry.totalEng +=
          p.analytics.reactions + p.analytics.comments + p.analytics.reposts + p.analytics.clicks;
      }
      map.set(key, entry);
    }

    return Array.from(map.values())
      .map((item) => ({
        angle: item.angle,
        count: item.count,
        avgAi: Math.round(item.totalAi / Math.max(1, item.count)),
        avgImp: item.syncedCount > 0 ? Math.round(item.totalImp / item.syncedCount) : 0,
        engRate:
          item.totalImp > 0 ? Number(((item.totalEng / item.totalImp) * 100).toFixed(2)) : 0,
        syncedCount: item.syncedCount,
      }))
      .sort((a, b) => (b.engRate !== a.engRate ? b.engRate - a.engRate : b.avgAi - a.avgAi));
  }, [windowPosts]);

  // Per-post Calibration Ledger sorted by real performance first, then starred, then newest
  const ledgerPosts = useMemo(() => {
    return [...windowPosts].sort((a, b) => {
      const impDiff = (b.analytics?.impressions || 0) - (a.analytics?.impressions || 0);
      if (impDiff !== 0) return impDiff;
      if (Boolean(b.isStarredWinner) !== Boolean(a.isStarredWinner)) {
        return b.isStarredWinner ? 1 : -1;
      }
      return (b.publishedAt || b.updatedAt || b.createdAt) - (a.publishedAt || a.updatedAt || a.createdAt);
    });
  }, [windowPosts]);

  const bufferLinkedCount = useMemo(
    () => posts.filter((p) => Boolean(p.bufferPostId)).length,
    [posts]
  );

  return (
    <div className="space-y-6">
      {/* Executive Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
            Buffer GraphQL Metrics & Closed-Loop AI Calibration
            {lastSyncedAt && (
              <span className="font-mono tabular-nums">
                {' '}
                · Synced {new Date(lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1D1D1F] dark:text-[#F5F5F7] tracking-tight">
            Performance & AI Learning
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Time Window Segmented Control */}
          <div className="inline-flex p-1 rounded-xl bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.09]">
            {([7, 30, 90] as const).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => onChangeWindowDays(days)}
                className={`px-3 py-1 rounded-lg font-mono text-xs font-semibold transition-all cursor-pointer tabular-nums ${
                  windowDays === days
                    ? 'bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F]'
                    : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
                }`}
              >
                {days}D
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onSyncMetrics}
            disabled={isSyncing || !bufferConfigured}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            {isSyncing ? 'Syncing Buffer...' : 'Sync Buffer Metrics'}
          </button>
        </div>
      </div>

      {/* Closed-Loop AI Learning Banner (Apple-CEO Signature Feature) */}
      <section className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[0_1px_4px_rgba(0,0,0,0.02)]">
        <div className="flex items-start gap-3.5">
          <div className="w-9 h-9 rounded-xl bg-[#0071E3]/10 dark:bg-[#0A84FF]/15 flex items-center justify-center shrink-0 mt-0.5">
            <Sparkles className="w-4 h-4 text-[#0071E3] dark:text-[#0A84FF]" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-sm font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                Closed-Loop AI Learning
              </h3>
              <span className="font-mono text-[11px] text-[#0071E3] dark:text-[#0A84FF] tabular-nums">
                {learnFromWinners
                  ? `${activeLearningCount} winning ${activeLearningCount === 1 ? 'post' : 'posts'} active`
                  : 'Paused'}
              </span>
            </div>
            <p className="text-xs text-[#6E6E73] dark:text-[#98989D] mt-0.5 max-w-2xl leading-relaxed">
              Automatically feeds your top-performing Buffer posts and starred winners into your Brand Voice, Post Studio, and 5-Role Editorial Crew so every future draft mirrors what actually wins your audience.
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={learnFromWinners}
          onClick={onToggleLearnFromWinners}
          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
            learnFromWinners ? 'bg-[#0071E3] dark:bg-[#0A84FF]' : 'bg-black/[0.14] dark:bg-white/[0.16]'
          }`}
        >
          <span className="sr-only">Toggle Closed-Loop AI Learning</span>
          <span
            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
              learnFromWinners ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </section>

      {/* Buffer Status / Guidance Strip (Pre-connect or warning) */}
      {!bufferConfigured && (
        <div className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <Radio className="w-4 h-4 text-[#6E6E73] shrink-0 mt-0.5 sm:mt-0" />
            <p className="text-xs text-[#515154] dark:text-[#A1A1A6]">
              Add your personal <code className="font-mono text-[#1D1D1F] dark:text-[#F5F5F7]">BUFFER_API_KEY</code> (with <code className="font-mono text-[#1D1D1F] dark:text-[#F5F5F7]">insightsRead</code>) in Settings → Secrets to sync live Impressions, Reactions, Replies, and Reposts for every post you schedule.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToQueue}
            className="text-xs font-semibold text-[#0071E3] dark:text-[#0A84FF] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Open Queue Setup →
          </button>
        </div>
      )}

      {syncError && (
        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{syncError}</span>
        </div>
      )}

      {/* 4 Crisp Tabular Executive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73] dark:text-[#98989D]">
            {hasLiveMetrics ? 'Total Impressions' : 'Scheduled & Published'}
          </p>
          <p className="font-mono text-2xl font-bold text-[#1D1D1F] dark:text-[#F5F5F7] mt-2 tabular-nums">
            {hasLiveMetrics ? formatCompact(kpis.impressions) : kpis.scheduledOrPublishedCount}
          </p>
          <p className="text-xs text-[#6E6E73] dark:text-[#98989D] mt-1 tabular-nums">
            {hasLiveMetrics
              ? `Across ${syncedPosts.length} synced posts (${windowDays}d)`
              : `${bufferLinkedCount} linked to Buffer · ${windowPosts.length} total drafts`}
          </p>
        </div>

        <div className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73] dark:text-[#98989D]">
            {hasLiveMetrics ? 'Total Engagements' : 'Avg. AI Quality Score'}
          </p>
          <p className="font-mono text-2xl font-bold text-[#1D1D1F] dark:text-[#F5F5F7] mt-2 tabular-nums">
            {hasLiveMetrics ? formatCompact(kpis.engagements) : kpis.avgAiScore ? `${kpis.avgAiScore}/100` : '—'}
          </p>
          <p className="text-xs text-[#6E6E73] dark:text-[#98989D] mt-1">
            {hasLiveMetrics ? 'Reactions + replies + reposts + clicks' : 'Pre-publish Critic & Engagement score'}
          </p>
        </div>

        <div className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73] dark:text-[#98989D]">
            {hasLiveMetrics ? 'Avg. Engagement Rate' : 'Connected Channels'}
          </p>
          <p className="font-mono text-2xl font-bold text-[#0071E3] dark:text-[#0A84FF] mt-2 tabular-nums">
            {hasLiveMetrics ? `${kpis.avgEngRate}%` : bufferChannels.length}
          </p>
          <p className="text-xs text-[#6E6E73] dark:text-[#98989D] mt-1 truncate">
            {hasLiveMetrics
              ? 'Weighted across synced impressions'
              : bufferChannels.length > 0
                ? bufferChannels.map((c) => c.name).join(' · ')
                : 'X · Threads · LinkedIn ready'}
          </p>
        </div>

        <div className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73] dark:text-[#98989D]">
            AI Learning Winners
          </p>
          <p className="font-mono text-2xl font-bold text-[#1D1D1F] dark:text-[#F5F5F7] mt-2 tabular-nums">
            {activeLearningCount}
          </p>
          <p className="text-xs text-[#6E6E73] dark:text-[#98989D] mt-1">
            {learnFromWinners ? 'Actively guiding future drafts' : 'Enable switch above to learn'}
          </p>
        </div>
      </div>

      {/* 2-Column Intelligence Charts & Editorial Angle Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Channel Comparison Chart */}
        <div className="lg:col-span-7 bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="font-display text-sm font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                Channel Performance ({windowDays}D)
              </h3>
              <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
                {hasLiveMetrics
                  ? 'Synced Buffer impressions across X, Threads, and LinkedIn'
                  : 'Post volume across X, Threads, and LinkedIn (switches to impressions after Buffer sync)'}
              </p>
            </div>
            <TrendingUp className="w-4 h-4 text-[#0071E3] dark:text-[#0A84FF]" />
          </div>

          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={channelChartData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(128,128,128,0.14)" vertical={false} />
                <XAxis
                  dataKey="channel"
                  tick={{ fill: '#6E6E73', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#6E6E73', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(0,113,227,0.06)' }}
                  contentStyle={{
                    borderRadius: 12,
                    border: '1px solid rgba(0,0,0,0.08)',
                    fontSize: 12,
                  }}
                />
                <Bar
                  dataKey={hasLiveMetrics ? 'impressions' : 'posts'}
                  name={hasLiveMetrics ? 'Impressions' : 'Posts in Pipeline'}
                  fill="#0071E3"
                  radius={[8, 8, 0, 0]}
                  maxBarSize={52}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Winning Editorial Angles */}
        <div className="lg:col-span-5 bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl p-5 flex flex-col">
          <div className="mb-4">
            <h3 className="font-display text-sm font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
              What&apos;s Winning by Angle
            </h3>
            <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
              Which storytelling angles earn the highest scores and engagement
            </p>
          </div>

          {angleBreakdown.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-8 text-center">
              <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
                Draft or schedule posts across different angles to see what performs best.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
              {angleBreakdown.slice(0, 6).map((row) => (
                <div key={row.angle} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                      {row.angle}
                    </p>
                    <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D] tabular-nums">
                      {row.count} {row.count === 1 ? 'post' : 'posts'}
                    </p>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    {row.syncedCount > 0 ? (
                      <>
                        <p className="font-bold text-[#0071E3] dark:text-[#0A84FF]">
                          {row.engRate}% ER
                        </p>
                        <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                          {formatCompact(row.avgImp)} avg imp
                        </p>
                      </>
                    ) : (
                      <p className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                        AI {row.avgAi}/100
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Per-Post Calibration & Winner Ledger */}
      <section className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-black/[0.06] dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
              Per-Post Calibration Ledger
            </h3>
            <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
              Compare predicted AI scores against real Buffer metrics. Star any standout post to teach the AI your winning style.
            </p>
          </div>

          <div className="inline-flex p-0.5 rounded-lg bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.06] dark:border-white/[0.06]">
            {(['all', 'x', 'threads', 'linkedin'] as const).map((pf) => (
              <button
                key={pf}
                type="button"
                onClick={() => setPlatformFilter(pf)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                  platformFilter === pf
                    ? 'bg-white dark:bg-[#22252E] text-[#1D1D1F] dark:text-[#F5F5F7] shadow-sm'
                    : 'text-[#6E6E73] dark:text-[#98989D]'
                }`}
              >
                {pf === 'all' ? 'All' : pf === 'x' ? 'X' : pf === 'threads' ? 'Threads' : 'LinkedIn'}
              </button>
            ))}
          </div>
        </div>

        {ledgerPosts.length === 0 ? (
          <div className="p-12 text-center">
            <p className="font-display text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] mb-1">
              No posts tracked in the last {windowDays} days yet
            </p>
            <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
              Save or schedule posts from any article or your 5-Role Editorial Crew to track performance here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-black/[0.06] dark:border-white/[0.06] text-[11px] uppercase tracking-wider text-[#6E6E73] dark:text-[#98989D] bg-[#F5F5F7]/50 dark:bg-[#111318]">
                  <th className="py-3 pl-5 pr-3 font-semibold">Post & Channel</th>
                  <th className="py-3 px-3 font-semibold text-right">AI Score</th>
                  <th className="py-3 px-3 font-semibold text-right">Impressions</th>
                  <th className="py-3 px-3 font-semibold text-right">Reactions</th>
                  <th className="py-3 px-3 font-semibold text-right">Replies</th>
                  <th className="py-3 px-3 font-semibold text-right">Reposts</th>
                  <th className="py-3 px-3 font-semibold text-right">Eng. Rate</th>
                  <th className="py-3 pl-3 pr-5 font-semibold text-right">AI Winner</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                {ledgerPosts.map((post) => {
                  const m = post.analytics;
                  const aiScore = post.agentScore || post.engagementScore;
                  return (
                    <tr
                      key={post.id}
                      className="hover:bg-[#F5F5F7]/50 dark:hover:bg-white/[0.02] transition-colors"
                    >
                      <td className="py-3.5 pl-5 pr-3 max-w-[340px]">
                        <div className="flex items-center gap-1.5 text-[11px] text-[#6E6E73] dark:text-[#98989D] mb-0.5">
                          <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                            {PLATFORM_LABELS[post.platform]}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{post.version}</span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">{post.status}</span>
                          {m?.externalLink && (
                            <a
                              href={m.externalLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center text-[#0071E3] dark:text-[#0A84FF] ml-1"
                              title="Open live post"
                            >
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                        <p className="text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] line-clamp-1">
                          {post.content.split('\n')[0] || post.articleTitle}
                        </p>
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                        {aiScore}/100
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {m ? formatCompact(m.impressions) : '—'}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {m ? formatCompact(m.reactions) : '—'}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {m ? formatCompact(m.comments) : '—'}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {m ? formatCompact(m.reposts) : '—'}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono font-semibold tabular-nums text-[#0071E3] dark:text-[#0A84FF]">
                        {m?.engagementRate !== undefined ? `${m.engagementRate}%` : '—'}
                      </td>
                      <td className="py-3.5 pl-3 pr-5 text-right">
                        <button
                          type="button"
                          onClick={() => onToggleStarWinner(post.id)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                            post.isStarredWinner
                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                              : 'text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                          }`}
                          title={
                            post.isStarredWinner
                              ? 'Pinned in AI Learning pool'
                              : 'Star this post so AI learns from it'
                          }
                        >
                          <Star
                            className={`w-3.5 h-3.5 ${post.isStarredWinner ? 'fill-current' : ''}`}
                          />
                          <span>{post.isStarredWinner ? 'Winner' : 'Pin'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

export default AnalyticsView;
