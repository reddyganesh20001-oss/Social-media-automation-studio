import { NextResponse } from 'next/server';
import { getPrismaClient, hasPhase1Schema, isDatabaseConfigured, withWorkspaceTx } from '@/lib/db/prisma';
import { resolveWorkspaceContext } from '@/lib/auth/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    if (!isDatabaseConfigured()) {
      return NextResponse.json({
        ok: true,
        databaseConfigured: false,
        authenticated: true,
        needsBootstrap: false,
      });
    }

    const workspaceCtx = await resolveWorkspaceContext(request);
    if (workspaceCtx) {
      const prisma = getPrismaClient();
      const phase1Ready = await hasPhase1Schema();
      const [user, workspaceRow] = await Promise.all([
        prisma.user.findUnique({
          where: { id: workspaceCtx.userId },
          select: { id: true, email: true, displayName: true },
        }),
        withWorkspaceTx(workspaceCtx.workspaceId, async (tx) => {
          return tx.workspace.findUnique({
            where: { id: workspaceCtx.workspaceId },
            select: {
              id: true,
              name: true,
              slug: true,
              ...(phase1Ready ? { workspaceMode: true } : {}),
            },
          });
        }),
      ]);

      const workspaceMode: 'SOLO' | 'AGENCY_CLIENT' =
        phase1Ready &&
        (workspaceRow as { workspaceMode?: string } | null)?.workspaceMode === 'AGENCY_CLIENT'
          ? 'AGENCY_CLIENT'
          : 'SOLO';
      const workspace = workspaceRow
        ? { id: workspaceRow.id, name: workspaceRow.name, slug: workspaceRow.slug }
        : null;

      return NextResponse.json({
        ok: true,
        databaseConfigured: true,
        authenticated: true,
        needsBootstrap: false,
        user: user ?? {
          id: workspaceCtx.userId,
          email: workspaceCtx.email,
          displayName: null,
        },
        workspace: workspace
          ? { ...workspace, mode: workspaceMode }
          : {
              id: workspaceCtx.workspaceId,
              name: 'Workspace',
              slug: 'workspace',
              mode: workspaceMode,
            },
        role: workspaceCtx.role,
      });
    }

    const prisma = getPrismaClient();
    const userCount = await prisma.user.count();

    return NextResponse.json({
      ok: true,
      databaseConfigured: true,
      authenticated: false,
      needsBootstrap: userCount === 0,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to check workspace session.';
    return NextResponse.json(
      {
        ok: false,
        databaseConfigured: isDatabaseConfigured(),
        authenticated: false,
        needsBootstrap: false,
        error: message,
      },
      { status: 500 }
    );
  }
}
