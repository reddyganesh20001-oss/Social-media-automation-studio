import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  getPrismaClient,
  hasPhase1Schema,
  isDatabaseConfigured,
  withWorkspaceTx,
} from '@/lib/db/prisma';
import { hashPassword, isValidEmail, normalizeEmail } from '@/lib/auth/password';
import { setSessionCookie, signSessionToken } from '@/lib/auth/session';
import { ensureWorkspaceVoiceProfileTx } from '@/server/solo/soloContext';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function toSlug(raw: string): string {
  const base = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return `${base || 'studio'}-${crypto.randomBytes(3).toString('hex')}`;
}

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
      displayName?: unknown;
      workspaceName?: unknown;
    } | null;

    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const email = normalizeEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    const displayName =
      typeof body.displayName === 'string' && body.displayName.trim()
        ? body.displayName.trim().slice(0, 80)
        : email.split('@')[0] || 'Workspace Admin';
    const workspaceName =
      typeof body.workspaceName === 'string' && body.workspaceName.trim()
        ? body.workspaceName.trim().slice(0, 80)
        : 'Editorial Studio';

    if (!isValidEmail(email)) {
      return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
    }
    if (password.length < 8 || password.length > 128) {
      return NextResponse.json(
        { error: 'Password must be between 8 and 128 characters.' },
        { status: 400 }
      );
    }

    const prisma = getPrismaClient();
    const existing = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) {
      return NextResponse.json(
        { error: 'An account with this email already exists. Please sign in instead.' },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(password);
    const userId = crypto.randomUUID();
    const orgId = crypto.randomUUID();
    const workspaceId = crypto.randomUUID();
    const orgSlug = toSlug(workspaceName);
    const wsSlug = toSlug(workspaceName);

    let createdUserId: string | null = null;
    let createdOrgId: string | null = null;

    try {
      const user = await prisma.user.create({
        data: {
          id: userId,
          email,
          displayName,
          passwordHash,
        },
        select: { id: true, email: true, displayName: true },
      });
      createdUserId = user.id;

      await prisma.organization.create({
        data: {
          id: orgId,
          name: workspaceName,
          slug: orgSlug,
        },
      });
      createdOrgId = orgId;

      const workspace = await withWorkspaceTx(workspaceId, async (tx) => {
        const ws = await tx.workspace.create({
          data: {
            id: workspaceId,
            organizationId: orgId,
            name: workspaceName,
            slug: wsSlug,
          },
          select: { id: true, name: true, slug: true },
        });

        await tx.workspaceUser.create({
          data: {
            workspaceId,
            userId: user.id,
            role: 'ADMIN',
          },
        });

        await tx.auditLog.create({
          data: {
            workspaceId,
            actorUserId: user.id,
            action: 'WORKSPACE_CREATED',
            resourceType: 'workspace',
            resourceId: workspaceId,
          },
        });

        return ws;
      });

      // Seed Phase 1 defaults only when 0002 migration has been applied
      if (await hasPhase1Schema()) {
        await withWorkspaceTx(workspaceId, async (tx) => {
          await tx.workspace.update({
            where: { id: workspaceId },
            data: {
              ownerUserId: user.id,
              workspaceMode: 'SOLO',
            },
          });

          await ensureWorkspaceVoiceProfileTx(tx, workspaceId);
        });
      }

      const token = signSessionToken({
        sub: user.id,
        email: user.email,
        wid: workspace.id,
      });

      const response = NextResponse.json(
        {
          ok: true,
          token,
          user,
          workspace: { ...workspace, mode: 'SOLO' },
          role: 'ADMIN',
        },
        { status: 201 }
      );
      setSessionCookie(response, token, request);
      return response;
    } catch (txErr) {
      if (createdOrgId) {
        await prisma.organization.delete({ where: { id: createdOrgId } }).catch(() => {});
      }
      if (createdUserId) {
        await prisma.user.delete({ where: { id: createdUserId } }).catch(() => {});
      }
      throw txErr;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to create workspace account.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
