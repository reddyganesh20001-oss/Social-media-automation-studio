import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  getPrismaClient,
  hasPhase1Schema,
  isDatabaseConfigured,
  withUserSessionTx,
  withWorkspaceTx,
} from '@/lib/db/prisma';
import { isValidEmail, normalizeEmail } from '@/lib/auth/password';
import { isHttpsRequest, setSessionCookie, signSessionToken } from '@/lib/auth/session';
import { ensureWorkspaceVoiceProfileTx } from '@/server/solo/soloContext';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const OAUTH_STATE_COOKIE = 'es_google_oauth_state';

function resolveOrigin(request: Request): string {
  const configuredAppUrl = (process.env.APP_URL || '').trim();
  if (configuredAppUrl) {
    try {
      return new URL(configuredAppUrl).origin;
    } catch {
      // Fall back to headers
    }
  }
  const forwardedHost = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '')
    .split(',')[0]
    .trim();
  const proto = isHttpsRequest(request) ? 'https' : 'http';
  if (forwardedHost && /^[a-z0-9.-]+(:\d+)?$/i.test(forwardedHost)) {
    return `${proto}://${forwardedHost}`;
  }
  return new URL(request.url).origin;
}

function readCookie(request: Request, name: string): string {
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      const val = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    }
  }
  return '';
}

function clearStateCookie(response: NextResponse, request: Request): void {
  const isHttps = isHttpsRequest(request);
  response.cookies.set(OAUTH_STATE_COOKIE, '', {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

function failRedirect(request: Request, mode: string, message: string): NextResponse {
  const origin = resolveOrigin(request);
  const url = new URL('/', origin);
  url.searchParams.set('auth', mode === 'bootstrap' ? 'bootstrap' : 'login');
  url.searchParams.set('auth_error', message);
  const response = NextResponse.redirect(url);
  clearStateCookie(response, request);
  return response;
}

function toSlug(raw: string): string {
  const base = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return `${base || 'studio'}-${crypto.randomBytes(3).toString('hex')}`;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const stateCookie = readCookie(request, OAUTH_STATE_COOKIE);
  const [expectedState, storedMode] = stateCookie.split(':');
  const authMode = storedMode === 'bootstrap' ? 'bootstrap' : 'login';

  const returnedState = (url.searchParams.get('state') || '').trim();
  const code = (url.searchParams.get('code') || '').trim();
  const oauthError = (url.searchParams.get('error') || '').trim();

  if (oauthError) {
    return failRedirect(
      request,
      authMode,
      'Google sign-in was cancelled or denied. You can try again or use email below.'
    );
  }

  if (!expectedState || !returnedState) {
    return failRedirect(request, authMode, 'Invalid or expired Google sign-in session. Try again.');
  }

  const stateA = Buffer.from(expectedState, 'utf8');
  const stateB = Buffer.from(returnedState, 'utf8');
  if (stateA.length !== stateB.length || !crypto.timingSafeEqual(stateA, stateB)) {
    return failRedirect(request, authMode, 'Security state mismatch during Google sign-in. Try again.');
  }

  if (!code) {
    return failRedirect(request, authMode, 'Missing authorization code from Google.');
  }

  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret || !isDatabaseConfigured()) {
    return failRedirect(request, authMode, 'Google Sign-In is unavailable right now.');
  }

  const origin = resolveOrigin(request);
  const redirectUri =
    (process.env.GOOGLE_REDIRECT_URI || '').trim() ||
    `${origin}/api/v1/auth/google/callback`;

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    });

    if (!tokenRes.ok) {
      return failRedirect(request, authMode, 'Unable to verify Google authorization code.');
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    const accessToken = typeof tokenJson.access_token === 'string' ? tokenJson.access_token : '';
    if (!accessToken) {
      return failRedirect(request, authMode, 'Google did not return a valid access token.');
    }

    const userInfoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!userInfoRes.ok) {
      return failRedirect(request, authMode, 'Unable to load your verified Google account email.');
    }

    const profile = (await userInfoRes.json()) as {
      email?: unknown;
      email_verified?: unknown;
      name?: unknown;
    };

    const email = normalizeEmail(profile.email);
    const emailVerified = profile.email_verified === true;
    const displayName =
      typeof profile.name === 'string' && profile.name.trim()
        ? profile.name.trim().slice(0, 80)
        : email.split('@')[0] || 'Creator';

    if (!emailVerified || !isValidEmail(email)) {
      return failRedirect(
        request,
        authMode,
        'Your Google account must have a verified email address to sign in.'
      );
    }

    const prisma = getPrismaClient();
    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, displayName: true },
    });

    let userId = existingUser?.id || '';
    let workspaceId = '';

    if (existingUser) {
      const membership = await withUserSessionTx(existingUser.id, async (tx) => {
        return tx.workspaceUser.findFirst({
          where: { userId: existingUser.id },
          orderBy: { createdAt: 'asc' },
          select: { workspaceId: true },
        });
      });

      if (membership?.workspaceId) {
        workspaceId = membership.workspaceId;
      }
    }

    if (!userId || !workspaceId) {
      const createdOrgId = crypto.randomUUID();
      const targetWorkspaceId = crypto.randomUUID();
      const workspaceName = `${displayName}'s Studio`.slice(0, 80);
      const orgSlug = toSlug(workspaceName);
      const wsSlug = toSlug(workspaceName);

      let createdNewUserId: string | null = null;
      let createdNewOrgId: string | null = null;

      try {
        if (!userId) {
          const newUser = await prisma.user.create({
            data: {
              id: crypto.randomUUID(),
              email,
              displayName,
              passwordHash: null,
            },
            select: { id: true },
          });
          userId = newUser.id;
          createdNewUserId = newUser.id;
        }

        await prisma.organization.create({
          data: {
            id: createdOrgId,
            name: workspaceName,
            slug: orgSlug,
          },
        });
        createdNewOrgId = createdOrgId;

        await withWorkspaceTx(targetWorkspaceId, async (tx) => {
          await tx.workspace.create({
            data: {
              id: targetWorkspaceId,
              organizationId: createdOrgId,
              name: workspaceName,
              slug: wsSlug,
            },
          });

          await tx.workspaceUser.create({
            data: {
              workspaceId: targetWorkspaceId,
              userId,
              role: 'ADMIN',
            },
          });

          await tx.auditLog.create({
            data: {
              workspaceId: targetWorkspaceId,
              actorUserId: userId,
              action: 'WORKSPACE_CREATED_GOOGLE_OAUTH',
              resourceType: 'workspace',
              resourceId: targetWorkspaceId,
            },
          });
        });

        if (await hasPhase1Schema()) {
          await withWorkspaceTx(targetWorkspaceId, async (tx) => {
            await tx.workspace.update({
              where: { id: targetWorkspaceId },
              data: {
                ownerUserId: userId,
                workspaceMode: 'SOLO',
              },
            });

            await ensureWorkspaceVoiceProfileTx(tx, targetWorkspaceId);
          });
        }

        workspaceId = targetWorkspaceId;
      } catch (txErr) {
        if (createdNewOrgId) {
          await prisma.organization.delete({ where: { id: createdNewOrgId } }).catch(() => {});
        }
        if (createdNewUserId) {
          await prisma.user.delete({ where: { id: createdNewUserId } }).catch(() => {});
        }
        throw txErr;
      }
    }

    const sessionToken = signSessionToken({
      sub: userId,
      email,
      wid: workspaceId,
    });

    const response = NextResponse.redirect(new URL('/', origin));
    clearStateCookie(response, request);
    setSessionCookie(response, sessionToken, request);
    return response;
  } catch {
    return failRedirect(
      request,
      authMode,
      'Could not complete Google Sign-In. Please try again or use email.'
    );
  }
}
