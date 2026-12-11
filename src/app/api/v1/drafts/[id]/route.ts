import { NextResponse } from 'next/server';
import type { DraftStatus as PrismaDraftStatus } from '@prisma/client';
import {
  hasChatAndComplianceSchema,
  isDatabaseConfigured,
  withWorkspaceTx,
} from '@/lib/db/prisma';
import {
  extractSessionToken,
  isSafeCookieMutation,
  resolveWorkspaceContext,
} from '@/lib/auth/session';
import { getDraftSelect, mapDraftRowToRecord } from '@/server/drafts/draftMapper';
import {
  decodeDraftMediaPrompt,
  encodeDraftMediaPrompt,
} from '@/server/media/draftMediaLink';
import { validateScheduledAtInput } from '@/shared/scheduleUtils';
import { validateHttpUrlFormat } from '@/shared/linkValidation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_STATUSES = new Set([
  'DRAFT',
  'IN_REVIEW',
  'APPROVED',
  'SCHEDULED',
  'PUBLISHED',
]);

export async function PATCH(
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

    const body = (await request.json().catch(() => null)) as {
      post?: unknown;
      replyLink?: unknown;
      status?: unknown;
      scheduledAtIso?: unknown;
      syntheticMediaDisclosure?: unknown;
      disclosureLabel?: unknown;
    } | null;

    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const data: {
      postBody?: string;
      replyLink?: string | null;
      status?: PrismaDraftStatus;
      scheduledAt?: Date | null;
      publishedAt?: Date | null;
      syntheticMediaDisclosure?: boolean;
      disclosureLabel?: string | null;
      mediaPrompt?: string | null;
    } = {};

    if (typeof body.post === 'string') {
      if (workspaceCtx.role === 'REVIEWER') {
        return NextResponse.json(
          { error: 'Reviewers cannot overwrite draft copy directly; leave a comment instead.' },
          { status: 403 }
        );
      }
      data.postBody = body.post;
    }

    if (body.replyLink !== undefined) {
      if (workspaceCtx.role === 'REVIEWER') {
        return NextResponse.json(
          { error: 'Reviewers cannot modify first comment links directly; leave a comment instead.' },
          { status: 403 }
        );
      }
      const rawReplyLink = typeof body.replyLink === 'string' ? body.replyLink.trim() : '';
      const replyLinkCheck = validateHttpUrlFormat(rawReplyLink);
      if (!replyLinkCheck.ok) {
        return NextResponse.json({ error: replyLinkCheck.error }, { status: 400 });
      }
      data.replyLink = replyLinkCheck.normalizedUrl || null;
    }

    if (typeof body.status === 'string') {
      if (!VALID_STATUSES.has(body.status)) {
        return NextResponse.json({ error: 'Invalid draft status.' }, { status: 400 });
      }
      if (
        body.status === 'APPROVED' &&
        workspaceCtx.role !== 'REVIEWER' &&
        workspaceCtx.role !== 'ADMIN'
      ) {
        return NextResponse.json(
          { error: 'Only REVIEWER or ADMIN members can approve drafts.' },
          { status: 403 }
        );
      }
      if (
        (body.status === 'SCHEDULED' || body.status === 'PUBLISHED') &&
        workspaceCtx.role !== 'ADMIN'
      ) {
        return NextResponse.json(
          { error: 'Only ADMIN members can schedule or publish drafts.' },
          { status: 403 }
        );
      }
      if (body.status === 'SCHEDULED') {
        const rawSched =
          typeof body.scheduledAtIso === 'string' ? body.scheduledAtIso : undefined;
        const schedCheck = validateScheduledAtInput(rawSched);
        if (!schedCheck.ok) {
          return NextResponse.json({ error: schedCheck.error }, { status: 400 });
        }
        data.scheduledAt = schedCheck.date;
      }
      data.status = body.status as PrismaDraftStatus;
      if (body.status === 'PUBLISHED') {
        data.publishedAt = new Date();
      }
    } else if (typeof body.scheduledAtIso === 'string' && body.scheduledAtIso.trim()) {
      const schedCheck = validateScheduledAtInput(body.scheduledAtIso);
      if (!schedCheck.ok) {
        return NextResponse.json({ error: schedCheck.error }, { status: 400 });
      }
      data.scheduledAt = schedCheck.date;
    }

    const complianceReady = await hasChatAndComplianceSchema();
    const hasDisclosurePatch = typeof body.syntheticMediaDisclosure === 'boolean';
    const nextDisclosureEnabled = hasDisclosurePatch
      ? Boolean(body.syntheticMediaDisclosure)
      : undefined;
    const nextDisclosureLabel =
      typeof body.disclosureLabel === 'string' && body.disclosureLabel.trim()
        ? body.disclosureLabel.trim().slice(0, 180)
        : body.disclosureLabel === null
          ? null
          : undefined;

    if (complianceReady) {
      if (nextDisclosureEnabled !== undefined) {
        data.syntheticMediaDisclosure = nextDisclosureEnabled;
      }
      if (nextDisclosureLabel !== undefined) {
        data.disclosureLabel = nextDisclosureLabel;
      }
    }

    const updated = await withWorkspaceTx(workspaceCtx.workspaceId, async (tx) => {
      const existing = await tx.socialDraft.findFirst({
        where: { id: draftId, workspaceId: workspaceCtx.workspaceId },
        select: { id: true, mediaPrompt: true },
      });
      if (!existing) return null;

      if (!complianceReady && (hasDisclosurePatch || nextDisclosureLabel !== undefined)) {
        const decoded = decodeDraftMediaPrompt(existing.mediaPrompt);
        data.mediaPrompt =
          encodeDraftMediaPrompt(decoded.mediaPrompt, decoded.imageAsset, {
            syntheticMediaDisclosure:
              nextDisclosureEnabled ?? decoded.syntheticMediaDisclosure,
            disclosureLabel:
              nextDisclosureLabel === null
                ? undefined
                : nextDisclosureLabel ?? decoded.disclosureLabel,
          }) || null;
      }

      return tx.socialDraft.update({
        where: { id: existing.id },
        data,
        select: getDraftSelect(complianceReady),
      });
    });

    if (!updated) {
      return NextResponse.json({ error: 'Draft not found.' }, { status: 404 });
    }

    return NextResponse.json({
      ok: true,
      draft: mapDraftRowToRecord(updated),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to update draft.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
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

    if (workspaceCtx.role === 'REVIEWER') {
      return NextResponse.json(
        { error: 'Only CREATOR or ADMIN members can delete drafts.' },
        { status: 403 }
      );
    }

    const { id } = await context.params;
    const draftId = (id || '').trim();
    if (!draftId) {
      return NextResponse.json({ error: 'Draft ID is required.' }, { status: 400 });
    }

    const deleted = await withWorkspaceTx(workspaceCtx.workspaceId, async (tx) => {
      return tx.socialDraft.deleteMany({
        where: { id: draftId, workspaceId: workspaceCtx.workspaceId },
      });
    });

    if (deleted.count === 0) {
      return NextResponse.json({ error: 'Draft not found.' }, { status: 404 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to delete draft.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
