import { NextResponse } from 'next/server';
import {
  getPrismaClient,
  hasPhase1Schema,
  isDatabaseConfigured,
  withUserSessionTx,
  withWorkspaceTx,
} from '@/lib/db/prisma';
import { normalizeEmail, verifyPassword } from '@/lib/auth/password';
import { setSessionCookie, signSessionToken } from '@/lib/auth/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    if (!isDatabaseConfigured()) {
      return NextResponse.json(
        { error: 'Database is not configured yet. Configure DATABASE_URL first.' },
        { status: 400 }
      );
    }

    const body = (await request.json().catch(() => null)) as {
      email?: unknown;
      password?: unknown;
    } | null;

    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const email = normalizeEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    if (!email || !password) {
      return NextResponse.json({ error: 'Email and password are required.' }, { status: 400 });
    }

    const prisma = getPrismaClient();
    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        displayName: true,
        passwordHash: true,
      },
    });

    const valid = await verifyPassword(password, user?.passwordHash);
    if (!user || !valid) {
      return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
    }

    const membership = await withUserSessionTx(user.id, async (tx) => {
      return tx.workspaceUser.findFirst({
        where: { userId: user.id },
        orderBy: { createdAt: 'asc' },
        select: { workspaceId: true, role: true },
      });
    });

    if (!membership) {
      return NextResponse.json(
        { error: 'No workspace membership found for this account.' },
        { status: 403 }
      );
    }

    const workspace = await withWorkspaceTx(membership.workspaceId, async (tx) => {
      return tx.workspace.findUnique({
        where: { id: membership.workspaceId },
        select: { id: true, name: true, slug: true },
      });
    });

    if (!workspace) {
      return NextResponse.json({ error: 'Workspace not found.' }, { status: 404 });
    }

    let workspaceMode: 'SOLO' | 'AGENCY_CLIENT' = 'SOLO';
    if (await hasPhase1Schema()) {
      const modeRow = await withWorkspaceTx(membership.workspaceId, async (tx) => {
        return tx.workspace.findUnique({
          where: { id: membership.workspaceId },
          select: { workspaceMode: true },
        });
      });
      if (modeRow?.workspaceMode === 'AGENCY_CLIENT') {
        workspaceMode = 'AGENCY_CLIENT';
      }
    }

    const token = signSessionToken({
      sub: user.id,
      email: user.email,
      wid: workspace.id,
    });

    const response = NextResponse.json({
      ok: true,
      token,
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
      },
      workspace: { ...workspace, mode: workspaceMode },
      role: membership.role,
    });
    setSessionCookie(response, token, request);
    return response;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Sign-in failed.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
