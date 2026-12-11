import { NextResponse } from 'next/server';
import { isDatabaseConfigured, withWorkspaceTx } from '@/lib/db/prisma';
import {
  extractSessionToken,
  isSafeCookieMutation,
  resolveWorkspaceContext,
} from '@/lib/auth/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const tokenInfo = extractSessionToken(request);
    if (tokenInfo?.authSource === 'cookie' && !isSafeCookieMutation(request)) {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
    }

    if (!isDatabaseConfigured()) {
      return NextResponse.json({ error: 'Database not configured.' }, { status: 400 });
    }

    const workspaceCtx = await resolveWorkspaceContext(request);
    if (!workspaceCtx) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    const { id } = await context.params;
    const draftId = (id || '').trim();
    if (!draftId) {
      return NextResponse.json({ error: 'Draft ID is required.' }, { status: 400 });
    }

    const body = (await request.json().catch(() => null)) as { body?: unknown } | null;
    const text = typeof body?.body === 'string' ? body.body.trim().slice(0, 1000) : '';
    if (!text) {
      return NextResponse.json({ error: 'Comment body is required.' }, { status: 400 });
    }

    const created = await withWorkspaceTx(workspaceCtx.workspaceId, async (tx) => {
      const draft = await tx.socialDraft.findFirst({
        where: { id: draftId, workspaceId: workspaceCtx.workspaceId },
        select: { id: true },
      });
      if (!draft) return null;

      return tx.draftComment.create({
        data: {
          workspaceId: workspaceCtx.workspaceId,
          draftId: draft.id,
          authorId: workspaceCtx.userId,
          authorRole: workspaceCtx.role,
          body: text,
        },
        select: {
          id: true,
          authorRole: true,
          body: true,
          createdAt: true,
          author: {
            select: { displayName: true, email: true },
          },
        },
      });
    });

    if (!created) {
      return NextResponse.json({ error: 'Draft not found.' }, { status: 404 });
    }

    return NextResponse.json(
      {
        ok: true,
        comment: {
          id: created.id,
          authorName: created.author?.displayName || created.author?.email || 'Workspace Member',
          authorRole: created.authorRole,
          body: created.body,
          createdAtIso: created.createdAt.toISOString(),
        },
      },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to save comment.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
