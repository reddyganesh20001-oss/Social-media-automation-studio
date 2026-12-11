import crypto from 'node:crypto';
import type { NextResponse } from 'next/server';
import type { WorkspaceRole } from '@/shared/contracts';
import { isDatabaseConfigured, withUserSessionTx } from '@/lib/db/prisma';

export const SESSION_COOKIE_NAME = 'social_engine_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export interface SessionTokenPayload {
  sub: string; // userId
  email: string;
  wid?: string; // default workspaceId
  exp: number; // unix seconds
}

export interface WorkspaceContext {
  userId: string;
  email: string;
  workspaceId: string;
  role: WorkspaceRole;
  authSource: 'bearer' | 'cookie';
}

const globalForAuth = globalThis as unknown as {
  __socialEngineEphemeralSecret?: string;
};

function getSigningSecret(): string {
  const envSecret = (process.env.AUTH_SECRET || process.env.SESSION_SECRET || '').trim();
  if (envSecret.length >= 16) {
    return envSecret;
  }
  if (!globalForAuth.__socialEngineEphemeralSecret) {
    globalForAuth.__socialEngineEphemeralSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalForAuth.__socialEngineEphemeralSecret;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
}

export function signSessionToken(payload: Omit<SessionTokenPayload, 'exp'>, ttlSeconds = SESSION_TTL_SECONDS): string {
  const fullPayload: SessionTokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(fullPayload));
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encodedPayload)
    .digest();
  return `${encodedPayload}.${base64UrlEncode(sig)}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  const parts = (token || '').trim().split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) return null;

  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', getSigningSecret()).update(encodedPayload).digest()
  );

  const a = Buffer.from(encodedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(encodedPayload)) as Partial<SessionTokenPayload>;
    if (
      typeof parsed.sub !== 'string' ||
      !parsed.sub.trim() ||
      typeof parsed.email !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return {
      sub: parsed.sub.trim(),
      email: parsed.email.trim(),
      wid: typeof parsed.wid === 'string' && parsed.wid.trim() ? parsed.wid.trim() : undefined,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function isHttpsRequest(req: Request): boolean {
  const forwardedProto = (req.headers.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  if (forwardedProto === 'https') return true;
  if (forwardedProto === 'http') return false;
  try {
    return new URL(req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Sets a CHIPS-compatible session cookie (`Partitioned; SameSite=None; Secure; HttpOnly`)
 * when served over HTTPS (such as AI Studio cross-site preview iframes), falling back to
 * `SameSite=Lax` on plain local HTTP.
 */
export function setSessionCookie(response: NextResponse, token: string, req: Request): void {
  const isHttps = isHttpsRequest(req);
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    partitioned: isHttps,
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(response: NextResponse, req: Request): void {
  const isHttps = isHttpsRequest(req);
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    partitioned: isHttps,
    path: '/',
    maxAge: 0,
  });
}

function parseCookieHeader(cookieHeader: string | null): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function extractSessionToken(req: Request): {
  token: string;
  authSource: 'bearer' | 'cookie';
} | null {
  // 1. Prefer Authorization: Bearer fallback (resilient to Safari ITP third-party cookie blocking)
  const authHeader = (req.headers.get('authorization') || '').trim();
  if (/^Bearer\s+/i.test(authHeader)) {
    const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (bearer) {
      return { token: bearer, authSource: 'bearer' };
    }
  }

  // 2. Fallback to CHIPS session cookie
  const cookies = parseCookieHeader(req.headers.get('cookie'));
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    return { token: cookieToken, authSource: 'cookie' };
  }

  return null;
}

/**
 * Verifies same-origin or custom header presence on cookie-authenticated state-changing requests.
 */
export function isSafeCookieMutation(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }

  if (req.headers.get('x-requested-with')) {
    return true;
  }

  const origin = req.headers.get('origin');
  if (!origin) {
    return false;
  }

  const host = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!host) return false;

  try {
    const originHost = new URL(origin).host.toLowerCase();
    return originHost === host;
  } catch {
    return false;
  }
}

/**
 * Strictly resolves authenticated workspace context by verifying the signed session token
 * AND querying `workspace_users` server-side. Never trusts a raw `x-workspace-id` header
 * without verified membership in `workspace_users`.
 */
export async function resolveWorkspaceContext(req: Request): Promise<WorkspaceContext | null> {
  const extracted = extractSessionToken(req);
  if (!extracted) return null;

  if (extracted.authSource === 'cookie' && !isSafeCookieMutation(req)) {
    return null;
  }

  const session = verifySessionToken(extracted.token);
  if (!session) return null;

  if (!isDatabaseConfigured()) {
    return null;
  }

  const requestedWorkspaceId =
    (req.headers.get('x-workspace-id') || '').trim() || session.wid || '';

  const membership = await withUserSessionTx(session.sub, async (tx) => {
    if (requestedWorkspaceId) {
      return tx.workspaceUser.findFirst({
        where: {
          userId: session.sub,
          workspaceId: requestedWorkspaceId,
        },
        select: {
          workspaceId: true,
          role: true,
        },
      });
    }
    return tx.workspaceUser.findFirst({
      where: { userId: session.sub },
      orderBy: { createdAt: 'asc' },
      select: {
        workspaceId: true,
        role: true,
      },
    });
  });

  if (!membership) {
    return null;
  }

  return {
    userId: session.sub,
    email: session.email,
    workspaceId: membership.workspaceId,
    role: membership.role as WorkspaceRole,
    authSource: extracted.authSource,
  };
}
