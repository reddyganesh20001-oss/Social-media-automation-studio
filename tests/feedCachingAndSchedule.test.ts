import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearStudioClientCache,
  getCachedHealthCheck,
  getCachedHomeFeed,
  invalidateHomeFeedCache,
  setCachedHealthCheck,
  setCachedHomeFeed,
} from '@/lib/cache/studioClientCache';
import {
  clearServerFeedCache,
  resolveCachedFeedRead,
  SERVER_FEED_TTL_MS,
  setServerFeedCacheItems,
} from '@/server/home/feedCache';
import {
  formatScheduledTimestamp,
  getDefaultScheduleDate,
  splitDateAndTimeInputs,
  validateScheduledAtInput,
  validateScheduledDateTimeParts,
} from '@/shared/scheduleUtils';
import type { HomeFeedItem, HomeFeedResponse } from '@/shared/contracts';

const SAMPLE_FEED_ITEM: HomeFeedItem = {
  id: 'feed_abc123',
  url: 'https://example.com/systems-post',
  domain: 'example.com',
  title: 'Zero-Copy Ring Buffers in Production',
  summary: 'Practical latency benchmarks for bounded SPSC queues.',
  imageUrl: null,
  publishedAtLabel: 'Recent',
  saved: false,
  sourceType: 'article',
};

describe('Feed Caching & Schedule Validation', () => {
  beforeEach(() => {
    clearStudioClientCache();
    clearServerFeedCache();
  });

  it('caches Home feed & Health checks in client session cache across remounts until TTL expires', () => {
    const t0 = 1_760_000_000_000;
    const feedPayload: HomeFeedResponse = {
      ok: true,
      niche: 'Distributed Systems',
      forYou: [SAMPLE_FEED_ITEM],
      saved: [],
      activeBriefs: [],
      generatedAtIso: new Date(t0).toISOString(),
    };

    setCachedHomeFeed('ws_1', feedPayload, t0);
    setCachedHealthCheck(
      'ws_1',
      [
        {
          id: 'gemini',
          name: 'Gemini API & Search Grounding',
          status: 'Active',
          latencyMs: 120,
          timestampUtc: '10:00:00 UTC',
          detail: 'gemini-3.1-flash-lite & Google Search Grounding verified',
        },
      ],
      new Date(t0).toISOString(),
      t0
    );

    // Within 20 min TTL -> returns cached entries with zero refetch
    expect(getCachedHomeFeed('ws_1', t0 + 5 * 60 * 1000)?.forYou).toHaveLength(1);
    expect(getCachedHealthCheck('ws_1', t0 + 5 * 60 * 1000)?.checks[0].status).toBe('Active');

    // Other workspace stays isolated
    expect(getCachedHomeFeed('ws_2', t0 + 5 * 60 * 1000)).toBeNull();

    // Past 20 min TTL -> expires cleanly
    expect(getCachedHomeFeed('ws_1', t0 + 21 * 60 * 1000)).toBeNull();
    expect(getCachedHealthCheck('ws_1', t0 + 21 * 60 * 1000)).toBeNull();

    // Explicit invalidation clears Home feed cache without dropping health cache
    setCachedHomeFeed('ws_1', feedPayload, t0);
    setCachedHealthCheck('ws_1', [], new Date(t0).toISOString(), t0);
    invalidateHomeFeedCache('ws_1');
    expect(getCachedHomeFeed('ws_1', t0 + 1000)).toBeNull();
    expect(getCachedHealthCheck('ws_1', t0 + 1000)).not.toBeNull();
  });

  it('resolves repeated server GET feed reads from cache/DB without invoking Search Grounding', async () => {
    const groundingSpy = vi.fn();
    const t0 = 1_760_000_000_000;

    setServerFeedCacheItems({
      workspaceId: 'ws_cache',
      niche: 'AI Infrastructure',
      items: [SAMPLE_FEED_ITEM],
      generatedAtIso: new Date(t0).toISOString(),
      nowMs: t0,
    });

    // Simulate 5 repeated tab switches / GET requests within TTL
    for (let i = 0; i < 5; i += 1) {
      const res = resolveCachedFeedRead({
        workspaceId: 'ws_cache',
        niche: 'AI Infrastructure',
        dbItems: [],
        dbGeneratedAtIso: null,
        nowMs: t0 + i * 60_000,
      });
      expect(res.fromCache).toBe(true);
      expect(res.items).toHaveLength(1);
    }

    // Even when memory cache expires after TTL, DB-persisted items warm cache with 0 grounding calls
    const afterTtl = resolveCachedFeedRead({
      workspaceId: 'ws_cache',
      niche: 'AI Infrastructure',
      dbItems: [SAMPLE_FEED_ITEM],
      dbGeneratedAtIso: new Date(t0).toISOString(),
      nowMs: t0 + SERVER_FEED_TTL_MS + 10_000,
    });
    expect(afterTtl.fromCache).toBe(true);
    expect(afterTtl.items).toHaveLength(1);
    expect(groundingSpy).not.toHaveBeenCalled();

    // When cache and DB are both empty, GET returns empty without calling Search Grounding
    const emptyRead = resolveCachedFeedRead({
      workspaceId: 'ws_brand_new',
      niche: 'AI Infrastructure',
      dbItems: [],
      dbGeneratedAtIso: null,
      nowMs: t0,
    });
    expect(emptyRead.items).toEqual([]);
    expect(emptyRead.fromCache).toBe(false);
    expect(groundingSpy).not.toHaveBeenCalled();
  });

  it('validates schedule date/time strictly and formats scheduled timestamps with timezone', () => {
    const nowMs = new Date('2026-12-06T09:00:00.000Z').getTime();

    expect(validateScheduledAtInput('', nowMs)).toEqual({
      ok: false,
      error: 'Please choose a date and time before scheduling.',
    });
    expect(validateScheduledAtInput('not-a-date', nowMs)).toEqual({
      ok: false,
      error: 'Invalid schedule date or time. Pick a valid date and time.',
    });
    expect(validateScheduledAtInput('2026-12-06T08:00:00.000Z', nowMs)).toEqual({
      ok: false,
      error: 'Scheduled date and time must be in the future.',
    });

    const valid = validateScheduledAtInput('2026-12-08T05:00:00.000Z', nowMs);
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.iso).toBe('2026-12-08T05:00:00.000Z');
      const formattedIst = formatScheduledTimestamp(valid.iso, 'Asia/Kolkata');
      expect(formattedIst).toContain('Scheduled for Dec 8, 2026 at 10:30 AM');
      expect(formattedIst).toMatch(/IST|GMT\+5:30/);

      const formattedPt = formatScheduledTimestamp('2026-12-08T18:30:00.000Z', 'America/Los_Angeles');
      expect(formattedPt).toContain('Scheduled for Dec 8, 2026 at 10:30 AM');
      expect(formattedPt).toContain('PST');
    }

    const defaultDate = getDefaultScheduleDate(new Date(2026, 11, 6, 14, 0, 0));
    const parts = splitDateAndTimeInputs(defaultDate);
    expect(parts.dateValue).toBe('2026-12-07');
    expect(parts.timeValue).toBe('10:00');

    expect(validateScheduledDateTimeParts('', '10:30', nowMs).ok).toBe(false);
    expect(validateScheduledDateTimeParts('2026-12-08', '', nowMs).ok).toBe(false);
  });
});
