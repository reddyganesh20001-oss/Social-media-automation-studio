import { NextResponse } from 'next/server';
import { isDatabaseConfigured, withWorkspaceTx } from '@/lib/db/prisma';
import {
  extractSessionToken,
  isSafeCookieMutation,
  resolveWorkspaceContext,
} from '@/lib/auth/session';
import { getBufferEnvFallbackKey, getValidBufferToken } from '@/server/publishing/bufferOAuth';
import { BufferAdapter } from '@/server/publishing/bufferGraphQL';
import type { RemotePostStatus } from '@/server/publishing/publisherAdapter';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

interface SyncRequestBody {
  cursor?: string;
  limit?: number;
  externalPostIds?: string[];
}

/**
 * Cheap checkpointed status poller (`POST /api/v1/publish/sync`) because Buffer 2026
 * does not offer webhooks. Fetches remote statuses OUTSIDE any DB transaction, then
 * persists confirmed `PUBLISHED` / `FAILED` transitions in a short RLS transaction.
 */
export async function POST(request: Request) {
  try {
    const tokenInfo = extractSessionToken(request);
    if (tokenInfo?.authSource === 'cookie' && !isSafeCookieMutation(request)) {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
    }

    const dbEnabled = isDatabaseConfigured();
    const workspaceCtx = await resolveWorkspaceContext(request);
    if (dbEnabled && !workspaceCtx) {
      return NextResponse.json(
        { error: 'Authentication required to sync Buffer publish status.' },
        { status: 401 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as SyncRequestBody;
    const limit = Math.min(Math.max(Number(body.limit) || 20, 1), 50);
    const cursor = typeof body.cursor === 'string' && body.cursor.trim() ? body.cursor.trim() : undefined;
    const adapter = new BufferAdapter();

    // Solo MVP mode (no DB configured yet)
    if (!dbEnabled || !workspaceCtx) {
      const fallbackKey = getBufferEnvFallbackKey();
      const ids = Array.isArray(body.externalPostIds)
        ? body.externalPostIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 20)
        : [];

      if (!fallbackKey || ids.length === 0) {
        return NextResponse.json({
          ok: true,
          syncedCount: 0,
          publishedCount: 0,
          nextCursor: null,
          results: [],
        });
      }

      const results: RemotePostStatus[] = [];
      for (const externalPostId of ids) {
        results.push(await adapter.fetchPostStatus(externalPostId, fallbackKey));
      }

      return NextResponse.json({
        ok: true,
        syncedCount: results.length,
        publishedCount: results.filter((r) => r.status === 'PUBLISHED').length,
        nextCursor: null,
        results,
      });
    }

    const workspaceId = workspaceCtx.workspaceId;

    // Step 1: Brief read transaction to load checkpointed DISPATCHED jobs
    const jobs = await withWorkspaceTx(workspaceId, async (tx) => {
      return tx.publishQueue.findMany({
        where: {
          workspaceId,
          status: 'DISPATCHED',
          externalPostId: { not: null },
        },
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        take: limit,
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          draftId: true,
          socialAccountId: true,
          externalPostId: true,
        },
      });
    });

    if (jobs.length === 0) {
      return NextResponse.json({
        ok: true,
        syncedCount: 0,
        publishedCount: 0,
        nextCursor: null,
        results: [],
      });
    }

    // Step 2: Acquire valid access tokens per account and poll Buffer OUTSIDE any DB transaction
    const tokenCache = new Map<string, string>();
    const results: Array<{
      queueId: string;
      draftId: string;
      externalPostId: string;
      status: RemotePostStatus['status'];
      publishedAtIso?: string;
    }> = [];

    for (const job of jobs) {
      const externalPostId = job.externalPostId;
      if (!externalPostId) continue;

      const accountKey = job.socialAccountId || 'env-fallback';
      let accessToken = tokenCache.get(accountKey);
      if (!accessToken) {
        const tokenRes = await getValidBufferToken(workspaceId, accountKey);
        accessToken = tokenRes.accessToken;
        tokenCache.set(accountKey, accessToken);
      }

      const remote = await adapter.fetchPostStatus(externalPostId, accessToken);
      results.push({
        queueId: job.id,
        draftId: job.draftId,
        externalPostId,
        status: remote.status,
        publishedAtIso: remote.publishedAtIso,
      });
    }

    // Step 3: Persist confirmed transitions inside a short RLS transaction
    const publishedItems = results.filter((r) => r.status === 'PUBLISHED');
    const failedItems = results.filter((r) => r.status === 'FAILED');

    if (publishedItems.length > 0 || failedItems.length > 0) {
      await withWorkspaceTx(workspaceId, async (tx) => {
        for (const item of publishedItems) {
          await tx.socialDraft.updateMany({
            where: { id: item.draftId, workspaceId },
            data: {
              status: 'PUBLISHED',
              publishedAt: item.publishedAtIso ? new Date(item.publishedAtIso) : new Date(),
            },
          });
        }
        for (const item of failedItems) {
          await tx.publishQueue.updateMany({
            where: { id: item.queueId, workspaceId },
            data: {
              status: 'FAILED',
              lastError: 'Buffer reported delivery failure during sync check.',
            },
          });
          await tx.socialDraft.updateMany({
            where: { id: item.draftId, workspaceId },
            data: { status: 'FAILED' },
          });
        }
      });
    }

    const nextCursor = jobs.length === limit ? jobs[jobs.length - 1].id : null;

    return NextResponse.json({
      ok: true,
      syncedCount: results.length,
      publishedCount: publishedItems.length,
      nextCursor,
      results,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Buffer status sync failed.';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
