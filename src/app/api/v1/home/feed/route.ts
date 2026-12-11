import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { withWorkspaceTx } from '@/lib/db/prisma';
import { assertSafeExternalUrl, safeExternalFetch } from '@/server/grounding/urlGuard';
import { buildCycleTelemetry, recordUsageLog } from '@/server/solo/costLedger';
import { fetchNicheDiscoveryFeed, summarizeGeminiError } from '@/server/solo/soloAi';
import {
  authorizeSoloRequest,
  isMissingPhase1SchemaError,
  resolveActiveVoiceProfile,
  serializeSoloBrief,
} from '@/server/solo/soloContext';
import {
  getServerFeedCacheEntry,
  resolveCachedFeedRead,
  setServerFeedCacheItems,
  type FeedRefreshOutcome,
} from '@/server/home/feedCache';
import { detectPaywallFromHttpAndHtml } from '@/server/compliance/syntheticDisclosure';
import { buildYouTubeThumbnailUrl, extractYouTubeVideoId } from '@/server/solo/youtubeParser';
import { readWorkspaceMetaTx, writeWorkspaceMetaTx } from '@/server/workspace/workspaceMeta';
import type { HomeFeedItem } from '@/shared/contracts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function extractOgImageFromHtml(html: string, baseUrl: string): string | null {
  const headSlice = html.slice(0, 60_000);
  const patterns = [
    /<meta[^>]+(?:property|name)=["'](?:og:image|og:image:url|twitter:image|twitter:image:src)["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|og:image:url|twitter:image|twitter:image:src)["']/i,
  ];
  for (const re of patterns) {
    const match = headSlice.match(re);
    if (match?.[1]) {
      try {
        const resolved = new URL(match[1].trim(), baseUrl);
        if (resolved.protocol === 'https:' || resolved.protocol === 'http:') {
          return resolved.toString();
        }
      } catch {
        // Ignore invalid og:image URL
      }
    }
  }
  return null;
}

async function resolveStoryMetadata(raw: {
  title: string;
  url: string;
  summary: string;
  publishedAtLabel: string;
}): Promise<HomeFeedItem | null> {
  try {
    const safeUrl = await assertSafeExternalUrl(raw.url);
    const domain = safeUrl.hostname.replace(/^www\./, '');
    const ytId = extractYouTubeVideoId(safeUrl.toString());
    let imageUrl: string | null = ytId ? buildYouTubeThumbnailUrl(ytId) : null;
    let blocked = false;
    let paywallDetected = false;
    let blockedReason: string | undefined;

    if (!imageUrl) {
      try {
        const { response, finalUrl, text } = await safeExternalFetch(safeUrl.toString(), {
          timeoutMs: 2800,
          maxBytes: 256_000,
          headers: {
            'User-Agent': 'aistudio-build',
            Accept: 'text/html,application/xhtml+xml',
          },
        });
        if (response.status === 404 || response.status === 410) {
          return null;
        }
        const contentType = (response.headers.get('content-type') || '').toLowerCase();
        const isHtml =
          contentType.includes('text/html') ||
          contentType.includes('application/xhtml+xml') ||
          /<html\b/i.test(text);
        const paywall = detectPaywallFromHttpAndHtml({
          status: response.status,
          initialUrl: safeUrl.toString(),
          finalUrl: finalUrl.toString(),
          htmlOrText: text,
          isHtml,
        });
        if (paywall.paywallDetected) {
          blocked = true;
          paywallDetected = true;
          blockedReason = paywall.reason || 'Source appears paywalled or login-gated.';
        } else if (!response.ok) {
          blocked = true;
          blockedReason = `Source returned HTTP ${response.status}.`;
        } else {
          imageUrl = extractOgImageFromHtml(text, finalUrl.toString());
        }
      } catch {
        // Keep null so card gracefully shows clean Warm Stone fallback frame
      }
    }

    const id = `feed_${crypto
      .createHash('sha256')
      .update(safeUrl.toString().toLowerCase())
      .digest('hex')
      .slice(0, 12)}`;

    return {
      id,
      url: safeUrl.toString(),
      domain,
      title: raw.title,
      summary: raw.summary,
      imageUrl,
      publishedAtLabel: raw.publishedAtLabel || 'Recent',
      saved: false,
      sourceType: ytId ? 'youtube' : 'article',
      ...(blocked ? { blocked: true } : {}),
      ...(paywallDetected ? { paywallDetected: true } : {}),
      ...(blockedReason ? { blockedReason } : {}),
    };
  } catch {
    return null;
  }
}

async function loadActiveBriefItems(workspaceId: string): Promise<HomeFeedItem[]> {
  try {
    const rows = await withWorkspaceTx(workspaceId, async (tx) => {
      return tx.brief.findMany({
        where: { workspaceId },
        orderBy: { createdAt: 'desc' },
        take: 15,
        include: {
          source: {
            include: {
              extracts: {
                orderBy: { updatedAt: 'desc' },
                take: 1,
              },
            },
          },
        },
      });
    });

    return rows.map((row) => {
      const brief = serializeSoloBrief(row);
      const url = row.source?.url || null;
      let domain = 'workspace notes';
      let ytId: string | null = null;
      if (url) {
        try {
          domain = new URL(url).hostname.replace(/^www\./, '');
          ytId = extractYouTubeVideoId(url);
        } catch {
          domain = 'source';
        }
      }
      return {
        id: `brief_${row.id}`,
        briefId: row.id,
        sourceId: row.sourceId,
        url,
        domain,
        title: row.source?.title || 'Editorial Brief',
        summary: brief.breakdown?.overview || brief.takeaway || brief.angle,
        imageUrl: ytId ? buildYouTubeThumbnailUrl(ytId) : null,
        publishedAtLabel: row.createdAt.toISOString().slice(0, 10),
        saved: false,
        sourceType: 'brief',
        prefillSourceText: row.source?.extracts?.[0]?.rawText || undefined,
        prefillBreakdown: brief.breakdown,
      };
    });
  } catch (err) {
    if (isMissingPhase1SchemaError(err)) return [];
    throw err;
  }
}

async function buildRefreshedFeed(params: {
  workspaceId: string;
  userId?: string | null;
  niche: string;
  targetReader?: string;
  existingUrls: string[];
  forceBypassCooldown?: boolean;
}): Promise<FeedRefreshOutcome> {
  if (!(process.env.GEMINI_API_KEY || '').trim()) {
    return {
      items: [],
      generatedAtIso: null,
      warning: 'Set GEMINI_API_KEY to discover niche stories via Gemini Google Search Grounding.',
    };
  }

  const cache = getServerFeedCacheEntry(params.workspaceId);
  const now = Date.now();

  if (!params.forceBypassCooldown && cache.cooldownUntilMs > now) {
    const secs = Math.max(1, Math.ceil((cache.cooldownUntilMs - now) / 1000));
    return {
      items: cache.items,
      generatedAtIso: cache.generatedAtIso,
      fromCache: true,
      warning: cache.lastWarning
        ? `${cache.lastWarning} (auto-refresh paused for ${secs}s)`
        : `Search Grounding temporarily cooling down. Retry in ${secs}s.`,
    };
  }

  if (cache.inFlight) {
    return cache.inFlight;
  }

  const runPromise = (async (): Promise<FeedRefreshOutcome> => {
    const refreshStartedAt = performance.now();
    try {
      const discovery = await fetchNicheDiscoveryFeed({
        niche: params.niche,
        targetReader: params.targetReader,
        existingUrls: params.existingUrls,
      });

      const resolved = await Promise.all(discovery.stories.map((s) => resolveStoryMetadata(s)));
      const items = resolved.filter((x): x is HomeFeedItem => Boolean(x));
      const totalDurationMs = Math.round(performance.now() - refreshStartedAt);
      const groundingQueries = discovery.usage.groundingQueries ?? 1;

      const telemetry = buildCycleTelemetry({
        actionType: 'home_feed_grounding',
        label: 'Feed Refresh',
        model: discovery.usage.model,
        durationMs: totalDurationMs,
        tokensIn: discovery.usage.tokensIn,
        tokensOut: discovery.usage.tokensOut,
        thoughtTokens: discovery.usage.thoughtTokens ?? 0,
        groundingQueries,
      });

      await recordUsageLog(params.workspaceId, {
        userId: params.userId,
        actionType: 'home_feed_grounding',
        model: discovery.usage.model,
        tokensIn: discovery.usage.tokensIn,
        tokensOut: discovery.usage.tokensOut,
        thoughtTokens: discovery.usage.thoughtTokens ?? 0,
        groundingQueries,
        durationMs: totalDurationMs,
        estimatedCost: telemetry.costUsd,
      });

      const generatedAtIso = items.length > 0 ? new Date().toISOString() : cache.generatedAtIso;
      if (items.length > 0) {
        setServerFeedCacheItems({
          workspaceId: params.workspaceId,
          niche: params.niche,
          items,
          generatedAtIso,
        });
      } else {
        cache.cooldownUntilMs = 0;
        cache.lastWarning = null;
      }

      return { items, generatedAtIso, telemetry };
    } catch (err) {
      const summary = summarizeGeminiError(err);
      const cooldownSec = summary.isRateLimit
        ? Math.min(Math.max(summary.retryDelaySec ?? 45, 20), 90)
        : summary.isTransient
          ? 20
          : 15;
      cache.cooldownUntilMs = Date.now() + cooldownSec * 1000;
      cache.lastWarning = summary.message;
      return {
        items: cache.items,
        generatedAtIso: cache.generatedAtIso,
        warning: summary.message,
      };
    } finally {
      cache.inFlight = null;
    }
  })();

  cache.inFlight = runPromise;
  return runPromise;
}

export async function GET(request: Request) {
  try {
    const auth = await authorizeSoloRequest(request, false);
    if (!auth.ok) return auth.response;

    const voiceProfile = await resolveActiveVoiceProfile(auth.dbEnabled, auth.workspaceId);
    const niche =
      voiceProfile.voiceProfileJson.starterAnswers.primaryNiche.trim() ||
      'Software Engineering & AI Systems';
    const targetReader = voiceProfile.voiceProfileJson.starterAnswers.targetReader.trim();

    if (!auth.dbEnabled) {
      const cached = resolveCachedFeedRead({
        workspaceId: auth.workspaceId,
        niche,
        dbItems: [],
        dbGeneratedAtIso: null,
      });
      if (cached.items.length > 0) {
        return NextResponse.json({
          ok: true,
          niche,
          forYou: cached.items,
          saved: [],
          activeBriefs: [],
          generatedAtIso: cached.generatedAtIso,
          ...(cached.warning ? { warning: cached.warning } : {}),
        });
      }
      return NextResponse.json({
        ok: true,
        niche,
        forYou: [],
        saved: [],
        activeBriefs: [],
        generatedAtIso: null,
        ...(cached.warning ? { warning: cached.warning } : {}),
      });
    }

    const stored = await withWorkspaceTx(auth.workspaceId, (tx) =>
      readWorkspaceMetaTx(tx, auth.workspaceId)
    );
    const activeBriefs = await loadActiveBriefItems(auth.workspaceId);

    // Strictly resolve from server TTL cache + DB on GET (never invoke Gemini Search Grounding automatically)
    const cached = resolveCachedFeedRead({
      workspaceId: auth.workspaceId,
      niche,
      dbItems: stored.meta.forYouFeed,
      dbGeneratedAtIso: stored.meta.feedGeneratedAtIso,
    });

    const savedSet = new Set(
      stored.meta.savedFeed.map((s) => (s.url || s.id).toLowerCase())
    );
    const hydratedForYou = cached.items.map((item) => ({
      ...item,
      saved: savedSet.has((item.url || item.id).toLowerCase()),
    }));

    return NextResponse.json({
      ok: true,
      niche,
      forYou: hydratedForYou,
      saved: stored.meta.savedFeed.map((s) => ({ ...s, saved: true })),
      activeBriefs,
      generatedAtIso: cached.generatedAtIso,
      ...(cached.warning ? { warning: cached.warning } : {}),
    });
  } catch (err) {
    const summary = summarizeGeminiError(err);
    return NextResponse.json({ ok: false, error: summary.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const auth = await authorizeSoloRequest(request, true);
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => null)) as {
      action?: 'refresh' | 'bookmark' | 'unbookmark';
      item?: HomeFeedItem;
    } | null;

    const action = body?.action;
    if (action !== 'refresh' && action !== 'bookmark' && action !== 'unbookmark') {
      return NextResponse.json({ error: 'Invalid home feed action.' }, { status: 400 });
    }

    const voiceProfile = await resolveActiveVoiceProfile(auth.dbEnabled, auth.workspaceId);
    const niche =
      voiceProfile.voiceProfileJson.starterAnswers.primaryNiche.trim() ||
      'Software Engineering & AI Systems';
    const targetReader = voiceProfile.voiceProfileJson.starterAnswers.targetReader.trim();

    if (!auth.dbEnabled) {
      if (action === 'refresh') {
        const cache = getServerFeedCacheEntry(auth.workspaceId);
        const refreshed = await buildRefreshedFeed({
          workspaceId: auth.workspaceId,
          userId: auth.ctx?.userId ?? null,
          niche,
          targetReader,
          existingUrls: [],
          forceBypassCooldown: cache.cooldownUntilMs <= Date.now(),
        });
        return NextResponse.json({
          ok: true,
          niche,
          forYou: refreshed.items,
          saved: [],
          activeBriefs: [],
          generatedAtIso: refreshed.items.length > 0 ? new Date().toISOString() : cache.generatedAtIso,
          ...(refreshed.warning ? { warning: refreshed.warning } : {}),
          ...(refreshed.telemetry ? { telemetry: refreshed.telemetry } : {}),
        });
      }
      return NextResponse.json({ ok: true, niche, forYou: [], saved: [], activeBriefs: [], generatedAtIso: null });
    }

    const current = await withWorkspaceTx(auth.workspaceId, (tx) =>
      readWorkspaceMetaTx(tx, auth.workspaceId)
    );

    if (action === 'refresh') {
      const cache = getServerFeedCacheEntry(auth.workspaceId);
      const existingUrls = [
        ...current.meta.forYouFeed.map((i) => i.url),
        ...current.meta.savedFeed.map((i) => i.url),
      ].filter((u): u is string => Boolean(u));

      const refreshed = await buildRefreshedFeed({
        workspaceId: auth.workspaceId,
        userId: auth.ctx?.userId ?? null,
        niche,
        targetReader,
        existingUrls,
        forceBypassCooldown: cache.cooldownUntilMs <= Date.now(),
      });

      const generatedAtIso =
        refreshed.items.length > 0 ? new Date().toISOString() : current.meta.feedGeneratedAtIso;
      const nextForYou = refreshed.items.length > 0 ? refreshed.items : current.meta.forYouFeed;

      if (refreshed.items.length > 0) {
        await withWorkspaceTx(auth.workspaceId, (tx) =>
          writeWorkspaceMetaTx(tx, auth.workspaceId, (prev) => ({
            meta: {
              ...prev,
              forYouFeed: nextForYou,
              feedGeneratedAtIso: generatedAtIso,
            },
          }))
        );
      }

      const activeBriefs = await loadActiveBriefItems(auth.workspaceId);
      const savedSet = new Set(current.meta.savedFeed.map((s) => (s.url || s.id).toLowerCase()));

      return NextResponse.json({
        ok: true,
        niche,
        forYou: nextForYou.map((i) => ({
          ...i,
          saved: savedSet.has((i.url || i.id).toLowerCase()),
        })),
        saved: current.meta.savedFeed.map((s) => ({ ...s, saved: true })),
        activeBriefs,
        generatedAtIso,
        ...(refreshed.warning ? { warning: refreshed.warning } : {}),
        ...(refreshed.telemetry ? { telemetry: refreshed.telemetry } : {}),
      });
    }

    const item = body?.item;
    if (!item || typeof item.id !== 'string') {
      return NextResponse.json({ error: 'Feed item payload is required.' }, { status: 400 });
    }

    const itemKey = (item.url || item.id).toLowerCase();
    const updated = await withWorkspaceTx(auth.workspaceId, (tx) =>
      writeWorkspaceMetaTx(tx, auth.workspaceId, (prev) => {
        const filtered = prev.savedFeed.filter((s) => (s.url || s.id).toLowerCase() !== itemKey);
        const nextSaved =
          action === 'bookmark' ? [{ ...item, saved: true }, ...filtered].slice(0, 40) : filtered;
        return {
          meta: {
            ...prev,
            savedFeed: nextSaved,
          },
        };
      })
    );

    const activeBriefs = await loadActiveBriefItems(auth.workspaceId);
    const savedSet = new Set(updated.meta.savedFeed.map((s) => (s.url || s.id).toLowerCase()));

    return NextResponse.json({
      ok: true,
      niche,
      forYou: updated.meta.forYouFeed.map((i) => ({
        ...i,
        saved: savedSet.has((i.url || i.id).toLowerCase()),
      })),
      saved: updated.meta.savedFeed.map((s) => ({ ...s, saved: true })),
      activeBriefs,
      generatedAtIso: updated.meta.feedGeneratedAtIso,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to update home feed.';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
