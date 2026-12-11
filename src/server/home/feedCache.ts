import type { CycleTelemetry, HomeFeedItem } from '@/shared/contracts';

export const SERVER_FEED_TTL_MS = 20 * 60 * 1000;

export interface FeedRefreshOutcome {
  items: HomeFeedItem[];
  generatedAtIso: string | null;
  warning?: string;
  fromCache?: boolean;
  telemetry?: CycleTelemetry;
}

export interface ServerFeedCacheEntry {
  items: HomeFeedItem[];
  generatedAtIso: string | null;
  fetchedAtMs: number;
  niche: string;
  cooldownUntilMs: number;
  lastWarning: string | null;
  inFlight: Promise<FeedRefreshOutcome> | null;
}

const SERVER_FEED_CACHE = new Map<string, ServerFeedCacheEntry>();

export function getServerFeedCacheEntry(workspaceId: string): ServerFeedCacheEntry {
  const key = (workspaceId || '').trim() || 'ws_default_local';
  let entry = SERVER_FEED_CACHE.get(key);
  if (!entry) {
    entry = {
      items: [],
      generatedAtIso: null,
      fetchedAtMs: 0,
      niche: '',
      cooldownUntilMs: 0,
      lastWarning: null,
      inFlight: null,
    };
    SERVER_FEED_CACHE.set(key, entry);
  }
  return entry;
}

export function isServerFeedCacheFresh(
  entry: ServerFeedCacheEntry,
  niche: string,
  nowMs = Date.now(),
  ttlMs = SERVER_FEED_TTL_MS
): boolean {
  if (entry.items.length === 0) return false;
  if (entry.niche !== niche) return false;
  if (entry.fetchedAtMs <= 0) return false;
  return nowMs - entry.fetchedAtMs < ttlMs;
}

export function setServerFeedCacheItems(params: {
  workspaceId: string;
  niche: string;
  items: HomeFeedItem[];
  generatedAtIso: string | null;
  nowMs?: number;
}): void {
  const entry = getServerFeedCacheEntry(params.workspaceId);
  entry.items = params.items;
  entry.niche = params.niche;
  entry.generatedAtIso = params.generatedAtIso;
  entry.fetchedAtMs = params.nowMs ?? Date.now();
  entry.cooldownUntilMs = 0;
  entry.lastWarning = null;
}

export function clearServerFeedCache(workspaceId?: string): void {
  if (workspaceId) {
    SERVER_FEED_CACHE.delete((workspaceId || '').trim() || 'ws_default_local');
    return;
  }
  SERVER_FEED_CACHE.clear();
}

/**
 * Resolves a GET /api/v1/home/feed request strictly from server cache + persisted DB items
 * without invoking Google Search grounding automatically.
 */
export function resolveCachedFeedRead(params: {
  workspaceId: string;
  niche: string;
  dbItems: HomeFeedItem[];
  dbGeneratedAtIso: string | null;
  nowMs?: number;
  ttlMs?: number;
}): FeedRefreshOutcome {
  const nowMs = params.nowMs ?? Date.now();
  const ttlMs = params.ttlMs ?? SERVER_FEED_TTL_MS;
  const entry = getServerFeedCacheEntry(params.workspaceId);

  if (isServerFeedCacheFresh(entry, params.niche, nowMs, ttlMs)) {
    return {
      items: entry.items,
      generatedAtIso: entry.generatedAtIso,
      fromCache: true,
      ...(entry.lastWarning ? { warning: entry.lastWarning } : {}),
    };
  }

  if (params.dbItems.length > 0) {
    setServerFeedCacheItems({
      workspaceId: params.workspaceId,
      niche: params.niche,
      items: params.dbItems,
      generatedAtIso: params.dbGeneratedAtIso,
      nowMs,
    });
    return {
      items: params.dbItems,
      generatedAtIso: params.dbGeneratedAtIso,
      fromCache: true,
    };
  }

  return {
    items: [],
    generatedAtIso: params.dbGeneratedAtIso,
    fromCache: false,
    ...(entry.lastWarning ? { warning: entry.lastWarning } : {}),
  };
}
