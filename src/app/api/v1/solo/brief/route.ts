import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { withWorkspaceTx } from '@/lib/db/prisma';
import { buildCycleTelemetry, recordUsageLog } from '@/server/solo/costLedger';
import { generateSoloBreakdown, summarizeGeminiError } from '@/server/solo/soloAi';
import {
  authorizeSoloRequest,
  encodeStructuredBriefColumns,
  isMissingPhase1SchemaError,
  resolveActiveVoiceProfile,
  serializeSoloBrief,
} from '@/server/solo/soloContext';
import type { SoloBreakdown, SoloEditorAnswers, VoiceProfileRecord } from '@/shared/contracts';
import { resolveProxySafeErrorStatus } from '@/server/generation/orchestrator';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const auth = await authorizeSoloRequest(request, true);
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => null)) as {
      sourceId?: unknown;
      sourceTitle?: unknown;
      sourceText?: unknown;
      directionHint?: unknown;
      voiceProfile?: VoiceProfileRecord | null;
    } | null;

    const sourceId = typeof body?.sourceId === 'string' ? body.sourceId.trim() : '';
    let sourceTitle = typeof body?.sourceTitle === 'string' ? body.sourceTitle.trim() : '';
    let sourceText = typeof body?.sourceText === 'string' ? body.sourceText.trim() : '';
    const directionHint =
      typeof body?.directionHint === 'string' ? body.directionHint.trim().slice(0, 400) : '';

    if (auth.dbEnabled && auth.phase1Ready && sourceId && !sourceText) {
      try {
        const loaded = await withWorkspaceTx(auth.workspaceId, async (tx) => {
          return tx.source.findFirst({
            where: { id: sourceId, workspaceId: auth.workspaceId },
            include: { extracts: { orderBy: { updatedAt: 'desc' }, take: 1 } },
          });
        });
        if (loaded) {
          sourceTitle = sourceTitle || loaded.title;
          sourceText = loaded.extracts[0]?.rawText ?? '';
        }
      } catch (err) {
        if (!isMissingPhase1SchemaError(err)) throw err;
      }
    }

    if (sourceText.length < 40) {
      return NextResponse.json(
        {
          error:
            'Source text is still empty or too short. Paste the key paragraphs or notes first before generating the breakdown.',
        },
        { status: 400 }
      );
    }

    const voiceProfile = await resolveActiveVoiceProfile(
      auth.dbEnabled,
      auth.workspaceId,
      body?.voiceProfile
    );

    const generated = await generateSoloBreakdown({
      sourceTitle: sourceTitle || 'Source Notes',
      sourceText,
      voiceProfile,
      directionHint,
    });

    const usageEntry = await recordUsageLog(auth.workspaceId, {
      userId: auth.ctx?.userId ?? null,
      actionType: 'breakdown_generate',
      model: generated.usage.model,
      tokensIn: generated.usage.tokensIn,
      tokensOut: generated.usage.tokensOut,
      thoughtTokens: generated.usage.thoughtTokens ?? 0,
      durationMs: generated.usage.durationMs ?? 0,
    });

    const telemetry = buildCycleTelemetry({
      actionType: 'breakdown_generate',
      label: 'Source Breakdown',
      model: generated.usage.model,
      durationMs: generated.usage.durationMs ?? 0,
      tokensIn: generated.usage.tokensIn,
      tokensOut: generated.usage.tokensOut,
      thoughtTokens: generated.usage.thoughtTokens ?? 0,
      groundingQueries: 0,
    });

    const defaultEditorAnswers: SoloEditorAnswers = {
      selectedAngle: generated.breakdown.suggestedAngles[0] || '',
      customAngle: '',
      targetAudience: voiceProfile.voiceProfileJson.starterAnswers.targetReader || '',
      trimNote: directionHint,
      includeCarousel: false,
    };

    const columns = encodeStructuredBriefColumns({
      breakdown: generated.breakdown,
      editorAnswers: defaultEditorAnswers,
    });

    if (!auth.dbEnabled || !auth.phase1Ready) {
      return NextResponse.json({
        ok: true,
        schemaReady: !auth.dbEnabled,
        brief: {
          id: `br_${crypto.randomUUID().slice(0, 8)}`,
          sourceId: sourceId || 'src_local',
          takeaway: columns.takeaway,
          angle: columns.angle,
          focusNote: defaultEditorAnswers.trimNote,
          breakdown: generated.breakdown,
          editorAnswers: defaultEditorAnswers,
          status: 'DRAFT',
          createdAtIso: new Date().toISOString(),
        },
        usageEntry,
        telemetry,
      });
    }

    try {
      const briefRow = await withWorkspaceTx(auth.workspaceId, async (tx) => {
        let resolvedSourceId = sourceId;
        if (resolvedSourceId) {
          const existingSrc = await tx.source.findFirst({
            where: { id: resolvedSourceId, workspaceId: auth.workspaceId },
            select: { id: true },
          });
          if (!existingSrc) {
            resolvedSourceId = '';
          }
        }
        if (!resolvedSourceId) {
          const createdSrc = await tx.source.create({
            data: {
              workspaceId: auth.workspaceId,
              kind: 'MANUAL_PASTE',
              title: sourceTitle || 'Pasted Notes',
              extracts: {
                create: {
                  workspaceId: auth.workspaceId,
                  status: 'READY',
                  rawText: sourceText,
                },
              },
            },
            select: { id: true },
          });
          resolvedSourceId = createdSrc.id;
        }

        return tx.brief.create({
          data: {
            workspaceId: auth.workspaceId,
            sourceId: resolvedSourceId,
            takeaway: columns.takeaway,
            angle: columns.angle,
            focusNote: columns.focusNote,
            status: 'DRAFT',
          },
        });
      });

      return NextResponse.json({
        ok: true,
        brief: serializeSoloBrief(briefRow),
        usageEntry,
        telemetry,
      });
    } catch (persistErr) {
      if (isMissingPhase1SchemaError(persistErr)) {
        return NextResponse.json({
          ok: true,
          schemaReady: false,
          brief: {
            id: `br_${crypto.randomUUID().slice(0, 8)}`,
            sourceId: sourceId || 'src_local',
            takeaway: columns.takeaway,
            angle: columns.angle,
            focusNote: defaultEditorAnswers.trimNote,
            breakdown: generated.breakdown,
            editorAnswers: defaultEditorAnswers,
            status: 'DRAFT',
            createdAtIso: new Date().toISOString(),
          },
          usageEntry,
          telemetry,
        });
      }
      throw persistErr;
    }
  } catch (err) {
    const summary = summarizeGeminiError(err);
    const status =
      summary.statusCode === 429
        ? 429
        : resolveProxySafeErrorStatus(
            request,
            summary.statusCode >= 500 ? summary.statusCode : 500
          );
    return NextResponse.json(
      {
        error: summary.message || 'Unable to generate source breakdown.',
        retryable: summary.isRateLimit || summary.isTransient,
      },
      { status }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await authorizeSoloRequest(request, true);
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => null)) as {
      id?: unknown;
      takeaway?: unknown;
      angle?: unknown;
      focusNote?: unknown;
      breakdown?: SoloBreakdown;
      editorAnswers?: SoloEditorAnswers;
      status?: unknown;
    } | null;

    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    if (!id) {
      return NextResponse.json({ error: 'Brief id is required.' }, { status: 400 });
    }

    const status = body?.status === 'APPROVED' ? 'APPROVED' : 'DRAFT';
    const takeaway = typeof body?.takeaway === 'string' ? body.takeaway.trim() : undefined;
    const angle = typeof body?.angle === 'string' ? body.angle.trim() : undefined;
    const focusNote = typeof body?.focusNote === 'string' ? body.focusNote.trim() : undefined;

    const columns = encodeStructuredBriefColumns({
      takeaway,
      angle,
      focusNote,
      breakdown: body?.breakdown,
      editorAnswers: body?.editorAnswers,
    });

    if (!auth.dbEnabled || !auth.phase1Ready) {
      return NextResponse.json({
        ok: true,
        schemaReady: !auth.dbEnabled,
        brief: {
          id,
          sourceId: 'src_local',
          takeaway: columns.takeaway,
          angle: columns.angle,
          focusNote: body?.editorAnswers?.trimNote ?? focusNote ?? '',
          breakdown: body?.breakdown,
          editorAnswers: body?.editorAnswers,
          status,
          createdAtIso: new Date().toISOString(),
        },
      });
    }

    const updated = await withWorkspaceTx(auth.workspaceId, async (tx) => {
      const existing = await tx.brief.findFirst({
        where: { id, workspaceId: auth.workspaceId },
      });
      if (!existing) return null;

      return tx.brief.update({
        where: { id: existing.id },
        data: {
          ...(columns.takeaway ? { takeaway: columns.takeaway } : {}),
          ...(columns.angle ? { angle: columns.angle } : {}),
          ...(columns.focusNote !== null ? { focusNote: columns.focusNote } : {}),
          status,
        },
      });
    });

    if (!updated) {
      return NextResponse.json({ error: 'Brief not found in workspace.' }, { status: 404 });
    }

    return NextResponse.json({ ok: true, brief: serializeSoloBrief(updated) });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to update breakdown.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
