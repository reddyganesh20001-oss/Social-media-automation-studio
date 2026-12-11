'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Bookmark, Loader2, RefreshCw } from 'lucide-react';
import type {
  CycleTelemetry,
  HomeFeedItem,
  HomeFeedResponse,
  HomeFeedTabId,
  SoloToMultiHandoff,
} from '@/shared/contracts';
import { formatDurationMs, formatInr, formatUsd } from '@/shared/telemetryFormat';
import { buildAuthHeaders } from '@/lib/auth/clientAuth';
import { getCachedHomeFeed, setCachedHomeFeed } from '@/lib/cache/studioClientCache';

interface HomeFeedViewProps {
  workspaceId: string;
  authToken?: string | null;
  databaseConfigured: boolean;
  onOpenStudioNew: () => void;
  onOpenItemInStudio: (handoff: SoloToMultiHandoff) => void;
  onOpenVoiceModal: () => void;
  onRecordCycle?: (cycle?: CycleTelemetry | null) => void;
  onNotify: (message: string) => void;
}

const FEED_TABS: Array<{ id: HomeFeedTabId; label: string }> = [
  { id: 'for_you', label: 'For You' },
  { id: 'saved', label: 'Saved' },
  { id: 'active_briefs', label: 'Active Briefs' },
];

function EditorialThumbnail({
  imageUrl,
  title,
  domain,
  sourceType,
  featured = false,
}: {
  imageUrl: string | null;
  title: string;
  domain: string;
  sourceType: HomeFeedItem['sourceType'];
  featured?: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [imageUrl]);

  if (imageUrl && !imgFailed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={imageUrl}
        alt={title}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`w-full object-cover block ${
          featured ? 'aspect-video lg:aspect-auto lg:h-full lg:min-h-[210px]' : 'aspect-[16/9] max-h-44'
        }`}
      />
    );
  }

  const label =
    sourceType === 'youtube' ? 'VIDEO BRIEF' : sourceType === 'brief' ? 'WORKSPACE BRIEF' : 'EDITORIAL SOURCE';
  const monogram = (domain.replace(/^www\./, '').slice(0, 2) || 'ES').toUpperCase();

  return (
    <div
      className={`w-full ${
        featured ? 'aspect-video lg:aspect-auto lg:h-full lg:min-h-[210px] p-5' : 'aspect-[16/9] max-h-44 p-4'
      } bg-[var(--bg-container)] flex flex-col justify-between select-none`}
    >
      <div className="flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">
        <span>{label}</span>
        <span className="truncate">{domain}</span>
      </div>
      <div className="flex items-end justify-between gap-3">
        <span
          className={`font-display leading-none font-semibold text-[var(--accent-primary)] opacity-85 ${
            featured ? 'text-[34px]' : 'text-[28px]'
          }`}
        >
          {monogram}
        </span>
        <span className="font-mono text-[11px] text-[var(--ink-secondary)] truncate max-w-[68%]">
          {title}
        </span>
      </div>
    </div>
  );
}

export default function HomeFeedView({
  workspaceId,
  authToken,
  databaseConfigured,
  onOpenStudioNew,
  onOpenItemInStudio,
  onOpenVoiceModal,
  onRecordCycle,
  onNotify,
}: HomeFeedViewProps) {
  const initialCachedFeed = getCachedHomeFeed(workspaceId);
  const [activeTab, setActiveTab] = useState<HomeFeedTabId>('for_you');
  const [loading, setLoading] = useState(!initialCachedFeed);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [warningMsg, setWarningMsg] = useState<string | null>(
    initialCachedFeed ? formatReadableFeedMessage(initialCachedFeed.warning) : null
  );
  const [niche, setNiche] = useState<string>(initialCachedFeed?.niche || '');
  const [forYou, setForYou] = useState<HomeFeedItem[]>(
    Array.isArray(initialCachedFeed?.forYou) ? initialCachedFeed.forYou : []
  );
  const [saved, setSaved] = useState<HomeFeedItem[]>(
    Array.isArray(initialCachedFeed?.saved) ? initialCachedFeed.saved : []
  );
  const [activeBriefs, setActiveBriefs] = useState<HomeFeedItem[]>(
    Array.isArray(initialCachedFeed?.activeBriefs) ? initialCachedFeed.activeBriefs : []
  );
  const [lastRefreshTelemetry, setLastRefreshTelemetry] = useState<CycleTelemetry | null>(
    initialCachedFeed?.telemetry ?? null
  );
  const [bookmarkBusyId, setBookmarkBusyId] = useState<string | null>(null);

  function formatReadableFeedMessage(raw?: string | null): string | null {
    const clean = (raw || '').trim();
    if (!clean) return null;
    if (clean.includes('{') && /RESOURCE_EXHAUSTED|"code"\s*:\s*429/i.test(clean)) {
      return 'Gemini search grounding rate limit reached. Wait a few seconds and click Retry.';
    }
    if (clean.includes('{') && /UNAVAILABLE|"code"\s*:\s*503|high demand/i.test(clean)) {
      return 'Gemini search grounding is experiencing temporary high demand. Click Retry in a moment.';
    }
    return clean;
  }

  const applyFeedPayload = useCallback(
    (data: HomeFeedResponse) => {
      setCachedHomeFeed(workspaceId, data);
      setNiche(data.niche || '');
      setForYou(Array.isArray(data.forYou) ? data.forYou : []);
      setSaved(Array.isArray(data.saved) ? data.saved : []);
      setActiveBriefs(Array.isArray(data.activeBriefs) ? data.activeBriefs : []);
      setWarningMsg(formatReadableFeedMessage(data.warning));
      if (data.telemetry) {
        setLastRefreshTelemetry(data.telemetry);
      }
    },
    [workspaceId]
  );

  const loadFeed = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/v1/home/feed', {
        headers: buildAuthHeaders(authToken),
      });
      const data = (await res.json().catch(() => null)) as
        | (HomeFeedResponse & { error?: string })
        | null;
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || `Failed to load Home feed (HTTP ${res.status}).`);
      }
      applyFeedPayload(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load workspace home feed.');
    } finally {
      setLoading(false);
    }
  }, [applyFeedPayload, authToken]);

  useEffect(() => {
    const cached = getCachedHomeFeed(workspaceId);
    if (cached) {
      applyFeedPayload(cached);
      setLoading(false);
      setErrorMsg(null);
      return;
    }
    void loadFeed();
  }, [applyFeedPayload, loadFeed, workspaceId]);

  const handleRefreshFeed = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/v1/home/feed', {
        method: 'POST',
        headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ action: 'refresh' }),
      });
      const data = (await res.json().catch(() => null)) as
        | (HomeFeedResponse & { error?: string })
        | null;
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || `Could not refresh discovery feed (HTTP ${res.status}).`);
      }
      applyFeedPayload(data);
      if (data.telemetry) {
        setLastRefreshTelemetry(data.telemetry);
        onRecordCycle?.(data.telemetry);
      }
      if (data.forYou.length > 0) {
        onNotify(`Refreshed ${data.forYou.length} niche stories for ${data.niche}.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to refresh discovery feed.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleToggleBookmark = async (item: HomeFeedItem) => {
    if (item.sourceType === 'brief' || bookmarkBusyId === item.id) return;
    const action = item.saved ? 'unbookmark' : 'bookmark';

    if (!databaseConfigured) {
      const nextForYou = forYou.map((row) =>
        row.id === item.id ? { ...row, saved: !item.saved } : row
      );
      const nextSaved =
        action === 'bookmark'
          ? [{ ...item, saved: true }, ...saved.filter((s) => s.id !== item.id)]
          : saved.filter((s) => s.id !== item.id);
      setForYou(nextForYou);
      setSaved(nextSaved);
      setCachedHomeFeed(workspaceId, {
        ok: true,
        niche,
        forYou: nextForYou,
        saved: nextSaved,
        activeBriefs,
        generatedAtIso: initialCachedFeed?.generatedAtIso || new Date().toISOString(),
        ...(warningMsg ? { warning: warningMsg } : {}),
      });
      return;
    }

    setBookmarkBusyId(item.id);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/v1/home/feed', {
        method: 'POST',
        headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ action, item }),
      });
      const data = (await res.json().catch(() => null)) as
        | (HomeFeedResponse & { error?: string })
        | null;
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Could not update saved story.');
      }
      applyFeedPayload(data);
      onNotify(action === 'bookmark' ? 'Saved story to bookmarks.' : 'Removed from Saved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update saved story.');
    } finally {
      setBookmarkBusyId(null);
    }
  };

  const handleOpenInStudio = (item: HomeFeedItem) => {
    onOpenItemInStudio({
      id: `home_${item.id}_${Date.now()}`,
      sourceId: item.sourceId,
      sourceUrl: item.url || undefined,
      sourceTitle: item.title,
      sourceText: item.prefillSourceText || '',
      preselectCarousel: false,
      sourceBlocked: Boolean(item.blocked),
      blockedReason: item.blockedReason,
      breakdown: item.prefillBreakdown,
    });
  };

  const tabCounts: Record<HomeFeedTabId, number> = {
    for_you: forYou.length,
    saved: saved.length,
    active_briefs: activeBriefs.length,
  };

  const activeItems =
    activeTab === 'for_you' ? forYou : activeTab === 'saved' ? saved : activeBriefs;
  const featuredItem = activeItems[0] || null;
  const gridItems = activeItems.slice(1);

  return (
    <div className="flex-1 bg-[var(--bg-canvas)] px-4 py-4 lg:px-8 lg:py-6">
      <div className="max-w-6xl flex flex-col gap-5 lg:gap-6">
        {/* Top Bar Inside Main Canvas: Underlined Tabs + Top-Right Actions */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between shadow-[inset_0_-1px_0_0_var(--border-hairline)]">
          {/* Mobile Action Row above Tabs (per mobile Stitch) */}
          <div className="grid grid-cols-2 gap-2 lg:hidden">
            <button
              type="button"
              disabled={refreshing || loading}
              onClick={() => void handleRefreshFeed()}
              className="min-h-10 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] text-[12px] font-bold hover:bg-[var(--bg-container)] disabled:opacity-50 studio-transition cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Refreshing…' : 'Refresh Feed'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenStudioNew}
              className="min-h-10 inline-flex items-center justify-center px-3 py-2 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[12px] font-bold studio-transition cursor-pointer whitespace-nowrap"
            >
              + New in Studio
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Brief views"
            className="flex items-center gap-6 lg:gap-8 overflow-x-auto overflow-y-hidden pt-1"
          >
            {FEED_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`pb-2.5 lg:pb-4 border-b-2 flex items-baseline gap-1.5 text-[12px] lg:text-[14px] leading-[16px] lg:leading-[20px] font-bold studio-transition whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]'
                      : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="font-mono text-[12px] font-medium tabular-nums">
                    {tabCounts[tab.id]}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Desktop Top-Right Actions */}
          <div className="hidden lg:flex items-center gap-2 pb-2 shrink-0">
            <button
              type="button"
              disabled={refreshing || loading}
              onClick={() => void handleRefreshFeed()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] text-[12px] font-bold hover:bg-[var(--bg-container)] disabled:opacity-50 studio-transition cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Refreshing…' : 'Refresh Feed'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenStudioNew}
              className="inline-flex items-center justify-center px-4 py-2 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[12px] font-bold studio-transition cursor-pointer whitespace-nowrap"
            >
              + New in Studio
            </button>
          </div>
        </div>

        {niche && (
          <div className="flex flex-wrap items-center justify-between gap-2 -mt-2 text-[12px] text-[var(--ink-secondary)]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                Niche feed tailored to{' '}
                <strong className="text-[var(--ink-primary)] font-bold">{niche}</strong>
              </span>
              {lastRefreshTelemetry && (
                <span className="font-mono text-[11px] tabular-nums text-[var(--ink-muted)]">
                  · Last refresh: {formatDurationMs(lastRefreshTelemetry.durationMs)} ·{' '}
                  {formatUsd(lastRefreshTelemetry.costUsd)} / {formatInr(lastRefreshTelemetry.costInr)}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onOpenVoiceModal}
              className="font-bold text-[var(--accent-primary)] hover:underline cursor-pointer"
            >
              Adjust Tone &amp; Niche
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="flex items-start justify-between gap-3 rounded border border-[#BA1A1A]/40 bg-[#BA1A1A]/10 px-4 py-3 text-[13px] text-[#BA1A1A] dark:text-[#F87171]">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadFeed()}
              className="font-mono text-[12px] underline shrink-0 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {warningMsg && !errorMsg && (
          <div className="flex items-start justify-between gap-3 rounded border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-4 py-3 text-[13px] text-[var(--status-warning)]">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{warningMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => void handleRefreshFeed()}
              disabled={refreshing}
              className="inline-flex items-center gap-1 font-mono text-[12px] underline shrink-0 disabled:opacity-50 cursor-pointer"
            >
              {refreshing && <Loader2 className="w-3 h-3 animate-spin" />}
              <span>{refreshing ? 'Retrying…' : 'Retry'}</span>
            </button>
          </div>
        )}

        {/* Loading Skeleton */}
        {loading ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 lg:gap-6">
            <div className="lg:col-span-3 rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden flex flex-col lg:flex-row animate-pulse">
              <div className="w-full lg:w-[45%] aspect-video bg-[var(--bg-container)]" />
              <div className="w-full lg:w-[55%] p-4 lg:p-8 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="h-3 w-36 bg-[var(--bg-container-high)] rounded" />
                  <div className="h-7 w-4/5 bg-[var(--bg-container-high)] rounded" />
                  <div className="h-4 w-full bg-[var(--bg-container)] rounded" />
                  <div className="h-4 w-5/6 bg-[var(--bg-container)] rounded" />
                </div>
                <div className="h-9 w-36 bg-[var(--bg-container-high)] rounded" />
              </div>
            </div>
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden flex flex-col animate-pulse"
              >
                <div className="w-full aspect-video bg-[var(--bg-container)]" />
                <div className="p-4 lg:p-6 space-y-3">
                  <div className="h-3 w-28 bg-[var(--bg-container-high)] rounded" />
                  <div className="h-5 w-11/12 bg-[var(--bg-container-high)] rounded" />
                  <div className="h-4 w-full bg-[var(--bg-container)] rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : activeItems.length === 0 ? (
          <section className="rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-8 lg:p-12 text-center flex flex-col items-center gap-3">
            <h2 className="font-display text-[24px] leading-[30px] font-semibold text-[var(--ink-primary)]">
              {activeTab === 'saved'
                ? 'No saved stories yet'
                : activeTab === 'active_briefs'
                  ? 'No active briefs yet'
                  : 'No niche stories loaded yet'}
            </h2>
            <p className="text-[14px] leading-[21px] text-[var(--ink-secondary)] max-w-md text-pretty">
              {activeTab === 'saved'
                ? 'Bookmark articles or videos from For You to keep them ready for later drafting.'
                : activeTab === 'active_briefs'
                  ? 'Analyze any article, YouTube video, or raw note in Studio to save a structured brief here.'
                  : 'Refresh the feed to discover grounded articles in your niche, or start directly with any link in Studio.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              {activeTab !== 'for_you' ? (
                <button
                  type="button"
                  onClick={() => setActiveTab('for_you')}
                  className="px-4 py-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] text-[13px] font-bold hover:bg-[var(--bg-container)] cursor-pointer"
                >
                  Browse For You
                </button>
              ) : (
                <button
                  type="button"
                  disabled={refreshing}
                  onClick={() => void handleRefreshFeed()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] text-[13px] font-bold hover:bg-[var(--bg-container)] cursor-pointer"
                >
                  {refreshing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Refresh Feed</span>
                </button>
              )}
              <button
                type="button"
                onClick={onOpenStudioNew}
                className="px-5 py-2 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[13px] font-bold cursor-pointer"
              >
                + New in Studio
              </button>
            </div>
          </section>
        ) : (
          /* Editorial Feed Grid: Row 1 Full-Width Featured Card + Row 2 3-Column Grid */
          <div className="grid grid-cols-1 lg:grid-cols-3 items-stretch gap-4 lg:gap-5">
            {featuredItem && (
              <article className="lg:col-span-3 rounded-md overflow-hidden bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-col lg:flex-row">
                <div className="w-full lg:w-[40%] shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--border-hairline)] bg-[var(--bg-container)]">
                  <EditorialThumbnail
                    imageUrl={featuredItem.imageUrl}
                    title={featuredItem.title}
                    domain={featuredItem.domain}
                    sourceType={featuredItem.sourceType}
                    featured
                  />
                </div>

                <div className="w-full lg:w-[60%] p-4 lg:p-6 flex flex-col justify-between gap-3 lg:gap-4">
                  <div className="flex flex-col gap-1.5">
                    <header className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="font-mono text-[12px] leading-[16px] text-[var(--ink-secondary)]">
                          {featuredItem.domain} · {featuredItem.publishedAtLabel}
                        </span>
                        {featuredItem.blocked && (
                          <span className="inline-flex items-center gap-1 rounded border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--status-warning)]">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>
                              {featuredItem.paywallDetected ? 'Paywalled / Blocked' : 'Source Blocked'}
                            </span>
                          </span>
                        )}
                      </div>
                      {featuredItem.sourceType !== 'brief' && (
                        <button
                          type="button"
                          disabled={bookmarkBusyId === featuredItem.id}
                          onClick={() => void handleToggleBookmark(featuredItem)}
                          aria-label={featuredItem.saved ? 'Remove saved brief' : 'Save brief'}
                          className={`p-1 rounded studio-transition cursor-pointer ${
                            featuredItem.saved
                              ? 'text-[var(--accent-primary)]'
                              : 'text-[var(--ink-secondary)] hover:text-[var(--accent-primary)]'
                          }`}
                        >
                          <Bookmark
                            className="w-[18px] h-[18px]"
                            fill={featuredItem.saved ? 'currentColor' : 'none'}
                          />
                        </button>
                      )}
                    </header>

                    <h2 className="font-display text-[22px] leading-[28px] lg:text-[26px] lg:leading-[32px] font-semibold tracking-tight text-[var(--ink-primary)] text-balance line-clamp-2">
                      {featuredItem.title}
                    </h2>
                    <p className="font-body text-[14px] leading-[20px] text-[var(--ink-secondary)] text-pretty line-clamp-2 lg:line-clamp-3">
                      {featuredItem.summary}
                    </p>
                    {featuredItem.blocked && (
                      <p className="font-mono text-[11px] leading-[16px] text-[var(--status-warning)]">
                        {featuredItem.blockedReason || 'Automated reading blocked — use manual notes fallback.'}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-start pt-0.5">
                    <button
                      type="button"
                      onClick={() => handleOpenInStudio(featuredItem)}
                      className="min-h-9 inline-flex items-center justify-center px-4 py-1.5 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[12px] font-bold studio-transition cursor-pointer whitespace-nowrap"
                    >
                      {featuredItem.blocked ? 'Use Notes Fallback' : 'Analyze & Draft'}
                    </button>
                  </div>
                </div>
              </article>
            )}

            {gridItems.map((item) => (
              <article
                key={item.id}
                className="h-full rounded-md overflow-hidden bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-col justify-between"
              >
                <div>
                  <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-container)]">
                    <EditorialThumbnail
                      imageUrl={item.imageUrl}
                      title={item.title}
                      domain={item.domain}
                      sourceType={item.sourceType}
                    />
                  </div>
                  <div className="p-4 flex flex-col gap-1.5">
                    <header className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="font-mono text-[11px] leading-[16px] text-[var(--ink-secondary)] truncate">
                          {item.domain} · {item.publishedAtLabel}
                        </span>
                        {item.blocked && (
                          <span className="inline-flex items-center gap-1 rounded border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--status-warning)] shrink-0">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>{item.paywallDetected ? 'Paywalled' : 'Blocked'}</span>
                          </span>
                        )}
                      </div>
                      {item.sourceType !== 'brief' && (
                        <button
                          type="button"
                          disabled={bookmarkBusyId === item.id}
                          onClick={() => void handleToggleBookmark(item)}
                          aria-label={item.saved ? 'Remove saved brief' : 'Save brief'}
                          className={`p-1 rounded studio-transition cursor-pointer shrink-0 ${
                            item.saved
                              ? 'text-[var(--accent-primary)]'
                              : 'text-[var(--ink-secondary)] hover:text-[var(--accent-primary)]'
                          }`}
                        >
                          <Bookmark
                            className="w-[17px] h-[17px]"
                            fill={item.saved ? 'currentColor' : 'none'}
                          />
                        </button>
                      )}
                    </header>

                    <h3 className="font-display text-[18px] leading-[24px] lg:text-[20px] lg:leading-[26px] font-semibold tracking-tight text-[var(--ink-primary)] text-balance line-clamp-2">
                      {item.title}
                    </h3>
                    <p className="font-body text-[13px] leading-[19px] text-[var(--ink-secondary)] text-pretty line-clamp-2">
                      {item.summary}
                    </p>
                    {item.blocked && (
                      <p className="font-mono text-[11px] leading-[15px] text-[var(--status-warning)] line-clamp-2">
                        {item.blockedReason || 'Automated reading stopped — paste excerpts in Studio.'}
                      </p>
                    )}
                  </div>
                </div>

                <footer className="px-4 py-2 border-t border-[var(--border-hairline)]">
                  <button
                    type="button"
                    onClick={() => handleOpenInStudio(item)}
                    className="text-[12px] font-bold text-[var(--accent-primary)] hover:underline cursor-pointer"
                  >
                    {item.blocked ? 'Use Notes Fallback →' : 'Analyze →'}
                  </button>
                </footer>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
