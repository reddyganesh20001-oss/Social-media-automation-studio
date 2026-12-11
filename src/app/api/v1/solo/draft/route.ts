import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { withWorkspaceTx } from '@/lib/db/prisma';
import { recordUsageLog } from '@/server/solo/costLedger';
import { generateSoloDraft } from '@/server/solo/soloAi';
import {
  authorizeSoloRequest,
  decodeStructuredBriefColumns,
  encodeStructuredBriefColumns,
  isMissingPhase1SchemaError,
  mapPreviewPlatform,
  resolveActiveVoiceProfile,
  serializeSoloDraft,
} from '@/server/solo/soloContext';
import type {
  MediaAssetType,
  SoloBreakdown,
  SoloEditorAnswers,
  VoiceProfileRecord,
} from '@/shared/contracts';
import { resolveProxySafeErrorStatus } from '@/server/generation/orchestrator';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const auth = await authorizeSoloRequest(request, true);
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => null)) as {
      briefId?: unknown;
      sourceId?: unknown;
      sourceTitle?: unknown;
      sourceText?: unknown;
      takeaway?: unknown;
      angle?: unknown;
      focusNote?: unknown;
      breakdown?: SoloBreakdown;
      editorAnswers?: SoloEditorAnswers;
      platform?: unknown;
      voiceProfile?: VoiceProfileRecord | null;
      mediaAttachment?: {
        mediaType?: unknown;
        storageRef?: unknown;
        contextNote?: unknown;
      } | null;
    } | null;

    const platform = mapPreviewPlatform(body?.platform);
    const briefId = typeof body?.briefId === 'string' ? body.briefId.trim() : '';
    const sourceId = typeof body?.sourceId === 'string' ? body.sourceId.trim() : '';
    let sourceTitle = typeof body?.sourceTitle === 'string' ? body.sourceTitle.trim() : '';
    let sourceText = typeof body?.sourceText === 'string' ? body.sourceText.trim() : '';
    let takeaway = typeof body?.takeaway === 'string' ? body.takeaway.trim() : '';
    let angle = typeof body?.angle === 'string' ? body.angle.trim() : '';
    let focusNote = typeof body?.focusNote === 'string' ? body.focusNote.trim() : '';
    let breakdown = body?.breakdown;
    let editorAnswers = body?.editorAnswers;

    if (auth.dbEnabled && auth.phase1Ready && briefId) {
      try {
        const briefRow = await withWorkspaceTx(auth.workspaceId, async (tx) => {
          return tx.brief.findFirst({
            where: { id: briefId, workspaceId: auth.workspaceId },
            include: {
              source: {
                include: { extracts: { orderBy: { updatedAt: 'desc' }, take: 1 } },
              },
            },
          });
        });
        if (briefRow) {
          const decoded = decodeStructuredBriefColumns(briefRow);
          breakdown = breakdown ?? decoded.breakdown;
          editorAnswers = editorAnswers ?? decoded.editorAnswers;
          takeaway = takeaway || decoded.takeaway;
          angle = angle || decoded.angle;
          focusNote = focusNote || decoded.focusNote;
          sourceTitle = sourceTitle || briefRow.source.title;
          sourceText = sourceText || briefRow.source.extracts[0]?.rawText || '';
        }
      } catch (err) {
        if (!isMissingPhase1SchemaError(err)) throw err;
      }
    }

    const effectiveTakeaway = (breakdown?.overview || takeaway).trim();
    const effectiveAngle = (
      editorAnswers?.customAngle ||
      editorAnswers?.selectedAngle ||
      angle
    ).trim();

    if (!effectiveTakeaway || !effectiveAngle) {
      return NextResponse.json(
        { error: 'Confirm the breakdown and editor questions before generating a draft.' },
        { status: 400 }
      );
    }

    const voiceProfile = await resolveActiveVoiceProfile(
      auth.dbEnabled,
      auth.workspaceId,
      body?.voiceProfile
    );

    const mediaContextNote =
      body?.mediaAttachment && typeof body.mediaAttachment.contextNote === 'string'
        ? body.mediaAttachment.contextNote.trim()
        : '';

    const generated = await generateSoloDraft({
      sourceTitle: sourceTitle || 'Source Notes',
      sourceText: sourceText || `${effectiveTakeaway}\n\n${effectiveAngle}`,
      takeaway: effectiveTakeaway,
      angle: effectiveAngle,
      focusNote: editorAnswers?.trimNote || focusNote,
      breakdown,
      editorAnswers,
      platform,
      voiceProfile,
      mediaContextNote,
    });

    const usageEntry = await recordUsageLog(auth.workspaceId, {
      userId: auth.ctx?.userId ?? null,
      actionType: 'draft_generate',
      model: generated.usage.model,
      tokensIn: generated.usage.tokensIn,
      tokensOut: generated.usage.tokensOut,
      thoughtTokens: generated.usage.thoughtTokens ?? 0,
      durationMs: generated.usage.durationMs ?? 0,
    });

    const hasMedia =
      Boolean(body?.mediaAttachment) &&
      typeof body?.mediaAttachment?.storageRef === 'string' &&
      body.mediaAttachment.storageRef.trim().length > 0;
    const mediaType: MediaAssetType =
      body?.mediaAttachment?.mediaType === 'AUDIO' ||
      body?.mediaAttachment?.mediaType === 'VIDEO'
        ? body.mediaAttachment.mediaType
        : 'IMAGE';

    if (!auth.dbEnabled || !auth.phase1Ready) {
      const draftId = `dr_${crypto.randomUUID().slice(0, 8)}`;
      return NextResponse.json({
        ok: true,
        schemaReady: !auth.dbEnabled,
        draft: {
          id: draftId,
          briefId: briefId || 'br_local',
          voiceProfileId: voiceProfile.id,
          platform,
          body: generated.body,
          version: 1,
          stage: 'DRAFT',
          mediaAsset: hasMedia
            ? {
                id: `ma_${crypto.randomUUID().slice(0, 8)}`,
                sourceId: sourceId || null,
                draftId,
                mediaType,
                storageRef: String(body?.mediaAttachment?.storageRef).trim(),
                contextNote: mediaContextNote,
                createdAtIso: new Date().toISOString(),
              }
            : null,
          updatedAtIso: new Date().toISOString(),
        },
        usageEntry,
      });
    }

    const encodedColumns = encodeStructuredBriefColumns({
      takeaway: effectiveTakeaway,
      angle: effectiveAngle,
      focusNote: editorAnswers?.trimNote || focusNote,
      breakdown,
      editorAnswers,
    });

    try {
      const persisted = await withWorkspaceTx(auth.workspaceId, async (tx) => {
        let targetBriefId = briefId;
        if (targetBriefId) {
          const verified = await tx.brief.findFirst({
            where: { id: targetBriefId, workspaceId: auth.workspaceId },
            select: { id: true },
          });
          if (!verified) targetBriefId = '';
          else {
            await tx.brief.update({
              where: { id: verified.id },
              data: {
                status: 'APPROVED',
                takeaway: encodedColumns.takeaway,
                angle: encodedColumns.angle,
                focusNote: encodedColumns.focusNote,
              },
            });
          }
        }

        if (!targetBriefId) {
          const fallbackSource = await tx.source.create({
            data: {
              workspaceId: auth.workspaceId,
              kind: 'MANUAL_PASTE',
              title: sourceTitle || 'Source Notes',
              extracts: {
                create: {
                  workspaceId: auth.workspaceId,
                  status: 'READY',
                  rawText: sourceText || `${effectiveTakeaway}\n${effectiveAngle}`,
                },
              },
            },
            select: { id: true },
          });
          const createdBrief = await tx.brief.create({
            data: {
              workspaceId: auth.workspaceId,
              sourceId: fallbackSource.id,
              takeaway: encodedColumns.takeaway,
              angle: encodedColumns.angle,
              focusNote: encodedColumns.focusNote,
              status: 'APPROVED',
            },
            select: { id: true },
          });
          targetBriefId = createdBrief.id;
        }

        const prevCount = await tx.draft.count({
          where: { workspaceId: auth.workspaceId, briefId: targetBriefId },
        });

        const verifiedVoice = voiceProfile.id
          ? await tx.voiceProfile.findFirst({
              where: { id: voiceProfile.id, workspaceId: auth.workspaceId },
              select: { id: true },
            })
          : null;

        const createdDraft = await tx.draft.create({
          data: {
            workspaceId: auth.workspaceId,
            briefId: targetBriefId,
            voiceProfileId: verifiedVoice?.id ?? null,
            platform,
            body: generated.body,
            version: prevCount + 1,
            stage: 'DRAFT',
          },
        });

        if (hasMedia) {
          const verifiedSource = sourceId
            ? await tx.source.findFirst({
                where: { id: sourceId, workspaceId: auth.workspaceId },
                select: { id: true },
              })
            : null;
          await tx.mediaAsset.create({
            data: {
              workspaceId: auth.workspaceId,
              sourceId: verifiedSource?.id ?? null,
              draftId: createdDraft.id,
              mediaType,
              storageRef: String(body?.mediaAttachment?.storageRef).trim().slice(0, 500),
              contextNote: mediaContextNote || null,
            },
          });
        }

        return tx.draft.findUniqueOrThrow({
          where: { id: createdDraft.id },
          include: { mediaAssets: { orderBy: { createdAt: 'desc' }, take: 1 } },
        });
      });

      return NextResponse.json({
        ok: true,
        draft: serializeSoloDraft(persisted),
        usageEntry,
      });
    } catch (persistErr) {
      if (isMissingPhase1SchemaError(persistErr)) {
        const draftId = `dr_${crypto.randomUUID().slice(0, 8)}`;
        return NextResponse.json({
          ok: true,
          schemaReady: false,
          draft: {
            id: draftId,
            briefId: briefId || 'br_local',
            voiceProfileId: voiceProfile.id,
            platform,
            body: generated.body,
            version: 1,
            stage: 'DRAFT',
            mediaAsset: hasMedia
              ? {
                  id: `ma_${crypto.randomUUID().slice(0, 8)}`,
                  sourceId: sourceId || null,
                  draftId,
                  mediaType,
                  storageRef: String(body?.mediaAttachment?.storageRef).trim(),
                  contextNote: mediaContextNote,
                  createdAtIso: new Date().toISOString(),
                }
              : null,
            updatedAtIso: new Date().toISOString(),
          },
          usageEntry,
        });
      }
      throw persistErr;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to generate solo draft.';
    const status = resolveProxySafeErrorStatus(request, 500);
    return NextResponse.json({ error: message }, { status });
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await authorizeSoloRequest(request, true);
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => null)) as {
      id?: unknown;
      body?: unknown;
      platform?: unknown;
    } | null;

    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    const postBody = typeof body?.body === 'string' ? body.body : undefined;
    const platform = body?.platform !== undefined ? mapPreviewPlatform(body.platform) : undefined;

    if (!id) {
      return NextResponse.json({ error: 'Draft id is required.' }, { status: 400 });
    }

    if (!auth.dbEnabled || !auth.phase1Ready) {
      return NextResponse.json({
        ok: true,
        schemaReady: !auth.dbEnabled,
        id,
        body: postBody,
        platform,
      });
    }

    try {
      const updated = await withWorkspaceTx(auth.workspaceId, async (tx) => {
        const existing = await tx.draft.findFirst({
          where: { id, workspaceId: auth.workspaceId },
          select: { id: true },
        });
        if (!existing) return null;

        return tx.draft.update({
          where: { id: existing.id },
          data: {
            ...(postBody !== undefined ? { body: postBody } : {}),
            ...(platform !== undefined ? { platform } : {}),
          },
          include: { mediaAssets: { orderBy: { createdAt: 'desc' }, take: 1 } },
        });
      });

      if (!updated) {
        return NextResponse.json({ error: 'Draft not found in workspace.' }, { status: 404 });
      }

      return NextResponse.json({ ok: true, draft: serializeSoloDraft(updated) });
    } catch (persistErr) {
      if (isMissingPhase1SchemaError(persistErr)) {
        return NextResponse.json({ ok: true, schemaReady: false, id, body: postBody, platform });
      }
      throw persistErr;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to update draft.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
