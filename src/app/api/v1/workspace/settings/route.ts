import { NextResponse } from 'next/server';
import { withWorkspaceTx } from '@/lib/db/prisma';
import { authorizeSoloRequest, resolveActiveVoiceProfile } from '@/server/solo/soloContext';
import {
  normalizeCreatorHandle,
  readWorkspaceMetaTx,
  writeWorkspaceMetaTx,
} from '@/server/workspace/workspaceMeta';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const auth = await authorizeSoloRequest(request, false);
    if (!auth.ok) return auth.response;

    const voiceProfile = await resolveActiveVoiceProfile(auth.dbEnabled, auth.workspaceId);

    if (!auth.dbEnabled) {
      return NextResponse.json({
        ok: true,
        settings: {
          workspaceId: auth.workspaceId,
          workspaceName: 'Editorial Studio',
          creatorHandle: '@studio',
          voiceLocked: voiceProfile.voiceLocked,
          voiceConfidence: voiceProfile.voiceConfidence,
          voiceProfileName: voiceProfile.name,
        },
      });
    }

    const stored = await withWorkspaceTx(auth.workspaceId, (tx) =>
      readWorkspaceMetaTx(tx, auth.workspaceId)
    );

    return NextResponse.json({
      ok: true,
      settings: {
        workspaceId: auth.workspaceId,
        workspaceName: stored.workspaceName,
        creatorHandle: stored.meta.creatorHandle,
        voiceLocked: voiceProfile.voiceLocked,
        voiceConfidence: voiceProfile.voiceConfidence,
        voiceProfileName: voiceProfile.name,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to load workspace settings.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await authorizeSoloRequest(request, true);
    if (!auth.ok) return auth.response;

    if (auth.dbEnabled && auth.ctx && auth.ctx.role === 'REVIEWER') {
      return NextResponse.json(
        { error: 'Reviewers cannot modify workspace profile settings.' },
        { status: 403 }
      );
    }

    const body = (await request.json().catch(() => null)) as {
      workspaceName?: unknown;
      creatorHandle?: unknown;
    } | null;

    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const cleanName =
      typeof body.workspaceName === 'string' && body.workspaceName.trim()
        ? body.workspaceName.trim().slice(0, 80)
        : undefined;
    const cleanHandle =
      typeof body.creatorHandle === 'string'
        ? normalizeCreatorHandle(body.creatorHandle)
        : undefined;

    if (!cleanName && !cleanHandle) {
      return NextResponse.json(
        { error: 'Provide a workspace name or creator handle to update.' },
        { status: 400 }
      );
    }

    const voiceProfile = await resolveActiveVoiceProfile(auth.dbEnabled, auth.workspaceId);

    if (!auth.dbEnabled) {
      return NextResponse.json({
        ok: true,
        settings: {
          workspaceId: auth.workspaceId,
          workspaceName: cleanName || 'Editorial Studio',
          creatorHandle: cleanHandle || '@studio',
          voiceLocked: voiceProfile.voiceLocked,
          voiceConfidence: voiceProfile.voiceConfidence,
          voiceProfileName: voiceProfile.name,
        },
      });
    }

    const updated = await withWorkspaceTx(auth.workspaceId, (tx) =>
      writeWorkspaceMetaTx(tx, auth.workspaceId, (prev, currentName) => ({
        workspaceName: cleanName || currentName,
        meta: {
          ...prev,
          creatorHandle: cleanHandle || prev.creatorHandle,
        },
      }))
    );

    return NextResponse.json({
      ok: true,
      settings: {
        workspaceId: auth.workspaceId,
        workspaceName: updated.workspaceName,
        creatorHandle: updated.meta.creatorHandle,
        voiceLocked: voiceProfile.voiceLocked,
        voiceConfidence: voiceProfile.voiceConfidence,
        voiceProfileName: voiceProfile.name,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to save workspace settings.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
