import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { withWorkspaceTx } from '@/lib/db/prisma';
import {
  authorizeSoloRequest,
  isMissingPhase1SchemaError,
  serializeMediaAsset,
} from '@/server/solo/soloContext';
import type { MediaAssetType } from '@/shared/contracts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const auth = await authorizeSoloRequest(request, true);
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => null)) as {
      sourceId?: unknown;
      draftId?: unknown;
      mediaType?: unknown;
      storageRef?: unknown;
      contextNote?: unknown;
    } | null;

    const storageRef = typeof body?.storageRef === 'string' ? body.storageRef.trim().slice(0, 500) : '';
    const contextNote =
      typeof body?.contextNote === 'string' ? body.contextNote.trim().slice(0, 500) : '';
    const mediaType: MediaAssetType =
      body?.mediaType === 'AUDIO' || body?.mediaType === 'VIDEO' ? body.mediaType : 'IMAGE';

    if (!storageRef) {
      return NextResponse.json({ error: 'Provide a media URL or file label.' }, { status: 400 });
    }

    const sourceId = typeof body?.sourceId === 'string' ? body.sourceId.trim() || null : null;
    const draftId = typeof body?.draftId === 'string' ? body.draftId.trim() || null : null;

    if (!auth.dbEnabled || !auth.phase1Ready) {
      return NextResponse.json({
        ok: true,
        schemaReady: !auth.dbEnabled,
        mediaAsset: {
          id: `ma_${crypto.randomUUID().slice(0, 8)}`,
          sourceId,
          draftId,
          mediaType,
          storageRef,
          contextNote,
          createdAtIso: new Date().toISOString(),
        },
      });
    }

    try {
      const saved = await withWorkspaceTx(auth.workspaceId, async (tx) => {
        const verifiedSource = sourceId
          ? await tx.source.findFirst({
              where: { id: sourceId, workspaceId: auth.workspaceId },
              select: { id: true },
            })
          : null;
        const verifiedDraft = draftId
          ? await tx.draft.findFirst({
              where: { id: draftId, workspaceId: auth.workspaceId },
              select: { id: true },
            })
          : null;
        return tx.mediaAsset.create({
          data: {
            workspaceId: auth.workspaceId,
            sourceId: verifiedSource?.id ?? null,
            draftId: verifiedDraft?.id ?? null,
            mediaType,
            storageRef,
            contextNote: contextNote || null,
          },
        });
      });

      return NextResponse.json({ ok: true, mediaAsset: serializeMediaAsset(saved) });
    } catch (persistErr) {
      if (isMissingPhase1SchemaError(persistErr)) {
        return NextResponse.json({
          ok: true,
          schemaReady: false,
          mediaAsset: {
            id: `ma_${crypto.randomUUID().slice(0, 8)}`,
            sourceId,
            draftId,
            mediaType,
            storageRef,
            contextNote,
            createdAtIso: new Date().toISOString(),
          },
        });
      }
      throw persistErr;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to attach media asset.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
