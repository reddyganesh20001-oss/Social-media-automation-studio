import type {
  CycleTelemetry,
  HealthSubsystemCheck,
  HomeFeedResponse,
  PlatformId,
} from '@/shared/contracts';

export const DEFAULT_CLIENT_CACHE_TTL_MS = 20 * 60 * 1000;

export interface CachedHealthCheckEntry {
  checks: HealthSubsystemCheck[];
  checkedAtIso: string;
  checkedAtMs: number;
}

export interface CachedHomeFeedEntry {
  data: HomeFeedResponse;
  fetchedAtMs: number;
}

export interface ConnectionsHealthSnapshot {
  ok: boolean;
  slice: number;
  models?: { fast: string; pro: string };
  geminiConfigured?: boolean;
  databaseConfigured?: boolean;
  directUrlConfigured?: boolean;
  bufferOAuthConfigured?: boolean;
  bufferEnvFallbackConfigured?: boolean;
  mediaSignerConfigured?: boolean;
  appUrlPublicConfigured?: boolean;
  error?: string;
}

export interface ConnectionsBufferChannel {
  accountId: string;
  externalChannelId: string;
  platform: PlatformId;
  displayHandle: string;
  source: 'oauth_db' | 'env_fallback';
}

export interface ConnectionsBufferSnapshot {
  ok: boolean;
  oauthConfigured: boolean;
  envFallbackConfigured: boolean;
  redirectUri: string;
  channels: ConnectionsBufferChannel[];
  warning?: string;
}

export interface CachedConnectionsEntry {
  health: ConnectionsHealthSnapshot | null;
  bufferStatus: ConnectionsBufferSnapshot | null;
  fetchedAtMs: number;
}

interface WorkspaceClientCacheBucket {
  homeFeed: CachedHomeFeedEntry | null;
  healthCheck: CachedHealthCheckEntry | null;
  connections: CachedConnectionsEntry | null;
  cycles: CycleTelemetry[];
}

const CLIENT_CACHE = new Map<string, WorkspaceClientCacheBucket>();

function normalizeWorkspaceKey(workspaceId: string | null | undefined): string {
  const trimmed = (workspaceId || '').trim();
  return trimmed || 'ws_default_local';
}

function getBucket(workspaceId: string | null | undefined): WorkspaceClientCacheBucket {
  const key = normalizeWorkspaceKey(workspaceId);
  let bucket = CLIENT_CACHE.get(key);
  if (!bucket) {
    bucket = {
      homeFeed: null,
      healthCheck: null,
      connections: null,
      cycles: [],
    };
    CLIENT_CACHE.set(key, bucket);
  }
  return bucket;
}

export function isCacheFresh(
  timestampMs: number,
  nowMs = Date.now(),
  ttlMs = DEFAULT_CLIENT_CACHE_TTL_MS
): boolean {
  return Number.isFinite(timestampMs) && nowMs - timestampMs < ttlMs;
}

export function getCachedHomeFeed(
  workspaceId: string | null | undefined,
  nowMs = Date.now(),
  ttlMs = DEFAULT_CLIENT_CACHE_TTL_MS
): HomeFeedResponse | null {
  const entry = getBucket(workspaceId).homeFeed;
  if (!entry) return null;
  if (!isCacheFresh(entry.fetchedAtMs, nowMs, ttlMs)) {
    getBucket(workspaceId).homeFeed = null;
    return null;
  }
  return entry.data;
}

export function setCachedHomeFeed(
  workspaceId: string | null | undefined,
  data: HomeFeedResponse,
  nowMs = Date.now()
): void {
  getBucket(workspaceId).homeFeed = {
    data,
    fetchedAtMs: nowMs,
  };
}

export function invalidateHomeFeedCache(workspaceId?: string | null): void {
  if (workspaceId) {
    getBucket(workspaceId).homeFeed = null;
    return;
  }
  for (const bucket of CLIENT_CACHE.values()) {
    bucket.homeFeed = null;
  }
}

export function getCachedHealthCheck(
  workspaceId: string | null | undefined,
  nowMs = Date.now(),
  ttlMs = DEFAULT_CLIENT_CACHE_TTL_MS
): { checks: HealthSubsystemCheck[]; checkedAtIso: string } | null {
  const entry = getBucket(workspaceId).healthCheck;
  if (!entry) return null;
  if (!isCacheFresh(entry.checkedAtMs, nowMs, ttlMs)) {
    getBucket(workspaceId).healthCheck = null;
    return null;
  }
  return {
    checks: entry.checks,
    checkedAtIso: entry.checkedAtIso,
  };
}

export function setCachedHealthCheck(
  workspaceId: string | null | undefined,
  checks: HealthSubsystemCheck[],
  checkedAtIso = new Date().toISOString(),
  nowMs = Date.now()
): void {
  getBucket(workspaceId).healthCheck = {
    checks,
    checkedAtIso,
    checkedAtMs: nowMs,
  };
}

export function getCachedConnections(
  workspaceId: string | null | undefined,
  nowMs = Date.now(),
  ttlMs = DEFAULT_CLIENT_CACHE_TTL_MS
): { health: ConnectionsHealthSnapshot | null; bufferStatus: ConnectionsBufferSnapshot | null } | null {
  const entry = getBucket(workspaceId).connections;
  if (!entry) return null;
  if (!isCacheFresh(entry.fetchedAtMs, nowMs, ttlMs)) {
    getBucket(workspaceId).connections = null;
    return null;
  }
  return {
    health: entry.health,
    bufferStatus: entry.bufferStatus,
  };
}

export function setCachedConnections(
  workspaceId: string | null | undefined,
  health: ConnectionsHealthSnapshot | null,
  bufferStatus: ConnectionsBufferSnapshot | null,
  nowMs = Date.now()
): void {
  getBucket(workspaceId).connections = {
    health,
    bufferStatus,
    fetchedAtMs: nowMs,
  };
}

export function getCachedSessionCycles(
  workspaceId: string | null | undefined
): CycleTelemetry[] {
  return [...getBucket(workspaceId).cycles];
}

export function appendSessionCycle(
  workspaceId: string | null | undefined,
  cycle: CycleTelemetry | null | undefined
): CycleTelemetry[] {
  if (!cycle || !cycle.id) return getCachedSessionCycles(workspaceId);
  const bucket = getBucket(workspaceId);
  const filtered = bucket.cycles.filter((c) => c.id !== cycle.id);
  bucket.cycles = [cycle, ...filtered].slice(0, 60);
  return [...bucket.cycles];
}

export function clearSessionCycles(workspaceId?: string | null): void {
  if (workspaceId) {
    getBucket(workspaceId).cycles = [];
    return;
  }
  for (const bucket of CLIENT_CACHE.values()) {
    bucket.cycles = [];
  }
}

export function clearStudioClientCache(workspaceId?: string | null): void {
  if (workspaceId) {
    CLIENT_CACHE.delete(normalizeWorkspaceKey(workspaceId));
    return;
  }
  CLIENT_CACHE.clear();
}
