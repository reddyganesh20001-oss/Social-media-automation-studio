import { NextResponse } from 'next/server';
import { ingestCanonicalSource } from '@/server/grounding/ingestService';
import {
  extractSessionToken,
  isSafeCookieMutation,
  resolveWorkspaceContext,
} from '@/lib/auth/session';
import { isDatabaseConfigured, withWorkspaceTx } from '@/lib/db/prisma';
import { resolveProxySafeErrorStatus } from '@/server/generation/orchestrator';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const tokenInfo = extractSessionToken(request);
    if (tokenInfo?.authSource === 'cookie' && !isSafeCookieMutation(request)) {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
    }

    const dbEnabled = isDatabaseConfigured();
    const workspaceCtx = dbEnabled ? await resolveWorkspaceContext(request) : null;
    if (dbEnabled && !workspaceCtx) {
      return NextResponse.json(
        { error: 'Authentication required to extract and store sources.' },
        { status: 401 }
      );
    }

    const body = (await request.json().catch(() => null)) as {
      url?: unknown;
      rawMarkdown?: unknown;
      titleHint?: unknown;
    } | null;

    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'Invalid JSON request body.' },
        { status: 400 }
      );
    }

    const url = typeof body.url === 'string' ? body.url.trim() : undefined;
    const rawMarkdown =
      typeof body.rawMarkdown === 'string' ? body.rawMarkdown.trim() : undefined;
    const titleHint =
      typeof body.titleHint === 'string' ? body.titleHint.trim().slice(0, 180) : undefined;

    if (!url && !rawMarkdown) {
      return NextResponse.json(
        { error: 'Provide either a valid http(s) URL or raw technical markdown.' },
        { status: 400 }
      );
    }

    // Step 1: Run external extraction completely OUTSIDE any DB transaction
    // so zero pg.Pool connections are ever held during upstream HTTP fetches.
    const extracted = await ingestCanonicalSource({ url, rawMarkdown, titleHint });

    // Step 2: Persist Article inside a transaction-scoped RLS workspace context
    // when PostgreSQL is configured and the caller has a verified WorkspaceUser session.
    if (dbEnabled && workspaceCtx) {
      const persisted = await withWorkspaceTx(workspaceCtx.workspaceId, async (tx) => {
          return tx.article.upsert({
            where: {
              workspaceId_sourceHash: {
                workspaceId: workspaceCtx.workspaceId,
                sourceHash: extracted.sourceId,
              },
            },
            update: {
              title: extracted.title,
              cleanMarkdown: extracted.cleanMarkdown,
              rawCharCount: extracted.rawCharCount,
              cleanCharCount: extracted.cleanCharCount,
              urlsStrippedCount: extracted.urlsStrippedCount,
              extractLatencyMs: extracted.extractLatencyMs,
            },
            create: {
              workspaceId: workspaceCtx.workspaceId,
              sourceHash: extracted.sourceId,
              inputType: extracted.inputType,
              sourceKind: extracted.sourceKind,
              canonicalUrl: extracted.canonicalUrl,
              domain: extracted.domain,
              title: extracted.title,
              cleanMarkdown: extracted.cleanMarkdown,
              rawCharCount: extracted.rawCharCount,
              cleanCharCount: extracted.cleanCharCount,
              urlsStrippedCount: extracted.urlsStrippedCount,
              extractLatencyMs: extracted.extractLatencyMs,
            },
            select: { id: true },
          });
        });

      return NextResponse.json(
        {
          ...extracted,
          articleId: persisted.id,
        },
        { status: 200 }
      );
    }

    return NextResponse.json(extracted, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to extract content from source.';
    const isUpstream = /Upstream HTTP|timed out/i.test(message);
    const rawStatus = isUpstream ? 502 : 400;
    const status = resolveProxySafeErrorStatus(request, rawStatus);
    return NextResponse.json(
      { error: message, degraded: true, upstreamStatus: rawStatus },
      { status }
    );
  }
}
