import { NextResponse } from 'next/server';
import { withWorkspaceTx } from '@/lib/db/prisma';
import { loadUsageSummary, loadUsageSummaryTx } from '@/server/solo/costLedger';
import {
  authorizeSoloRequest,
  ensureWorkspaceVoiceProfileTx,
  isMissingPhase1SchemaError,
  serializeSoloBrief,
  serializeSoloDraft,
  serializeSoloSource,
} from '@/server/solo/soloContext';
import { buildDefaultVoiceProfile } from '@/server/solo/voiceDefaults';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const auth = await authorizeSoloRequest(request, false);
    if (!auth.ok) return auth.response;

    if (!auth.dbEnabled || !auth.phase1Ready) {
      return NextResponse.json({
        ok: true,
        databaseConfigured: auth.dbEnabled,
        schemaReady: !auth.dbEnabled,
        workspaceMode: 'SOLO',
        voiceProfile: buildDefaultVoiceProfile(auth.workspaceId),
        sources: [],
        briefs: [],
        drafts: [],
        usage: await loadUsageSummary(auth.workspaceId, auth.ctx?.userId),
      });
    }

    try {
      const stateData = await withWorkspaceTx(auth.workspaceId, async (tx) => {
        const workspace = await tx.workspace.findUnique({
          where: { id: auth.workspaceId },
          select: { workspaceMode: true },
        });
        const voiceProfile = await ensureWorkspaceVoiceProfileTx(tx, auth.workspaceId);
        const sources = await tx.source.findMany({
          where: { workspaceId: auth.workspaceId },
          orderBy: { createdAt: 'desc' },
          take: 10,
          include: {
            extracts: {
              orderBy: { updatedAt: 'desc' },
              take: 1,
              select: { status: true, rawText: true },
            },
          },
        });
        const briefs = await tx.brief.findMany({
          where: { workspaceId: auth.workspaceId },
          orderBy: { createdAt: 'desc' },
          take: 12,
        });
        const drafts = await tx.draft.findMany({
          where: { workspaceId: auth.workspaceId },
          orderBy: { updatedAt: 'desc' },
          take: 15,
          include: {
            mediaAssets: {
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
        });
        const usage = await loadUsageSummaryTx(tx, auth.workspaceId, auth.ctx?.userId);

        return { workspace, voiceProfile, sources, briefs, drafts, usage };
      });

      return NextResponse.json({
        ok: true,
        databaseConfigured: true,
        schemaReady: true,
        workspaceMode: stateData.workspace?.workspaceMode ?? 'SOLO',
        voiceProfile: stateData.voiceProfile,
        sources: stateData.sources.map(serializeSoloSource),
        briefs: stateData.briefs.map(serializeSoloBrief),
        drafts: stateData.drafts.map(serializeSoloDraft),
        usage: stateData.usage,
      });
    } catch (innerErr) {
      if (isMissingPhase1SchemaError(innerErr)) {
        return NextResponse.json({
          ok: true,
          databaseConfigured: true,
          schemaReady: false,
          workspaceMode: 'SOLO',
          voiceProfile: buildDefaultVoiceProfile(auth.workspaceId),
          sources: [],
          briefs: [],
          drafts: [],
          usage: {
            totalRuns: 0,
            totalTokensIn: 0,
            totalTokensOut: 0,
            totalEstimatedCostUsd: 0,
            recent: [],
          },
        });
      }
      throw innerErr;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to load solo workspace state.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await authorizeSoloRequest(request, true);
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => null)) as { mode?: unknown } | null;
    const workspaceMode = body?.mode === 'AGENCY_CLIENT' ? 'AGENCY_CLIENT' : 'SOLO';

    if (!auth.dbEnabled || !auth.phase1Ready) {
      return NextResponse.json({
        ok: true,
        workspaceMode,
        schemaReady: !auth.dbEnabled,
      });
    }

    try {
      const updated = await withWorkspaceTx(auth.workspaceId, async (tx) => {
        return tx.workspace.update({
          where: { id: auth.workspaceId },
          data: { workspaceMode },
          select: { workspaceMode: true },
        });
      });

      return NextResponse.json({ ok: true, workspaceMode: updated.workspaceMode });
    } catch (innerErr) {
      if (isMissingPhase1SchemaError(innerErr)) {
        return NextResponse.json({ ok: true, workspaceMode, schemaReady: false });
      }
      throw innerErr;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to update workspace mode.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
