import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { isDatabaseConfigured } from '@/lib/db/prisma';
import { isHttpsRequest } from '@/lib/auth/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const OAUTH_STATE_COOKIE = 'es_google_oauth_state';

function resolveOrigin(request: Request): string {
  const configuredAppUrl = (process.env.APP_URL || '').trim();
  if (configuredAppUrl) {
    try {
      return new URL(configuredAppUrl).origin;
    } catch {
      // Fall back to request headers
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

function buildErrorRedirectUrl(request: Request, authMode: string, message: string): URL {
  const origin = resolveOrigin(request);
  const url = new URL('/', origin);
  url.searchParams.set('auth', authMode === 'bootstrap' ? 'bootstrap' : 'login');
  url.searchParams.set('auth_error', message);
  return url;
}

export async function GET(request: Request) {
  const reqUrl = new URL(request.url);
  const mode = reqUrl.searchParams.get('mode') === 'bootstrap' ? 'bootstrap' : 'login';

  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();

  if (!clientId || !clientSecret) {
    return NextResponse.redirect(
      buildErrorRedirectUrl(
        request,
        mode,
        'Google Sign-In is not configured on this server yet. Use email and password below.'
      )
    );
  }

  if (!isDatabaseConfigured()) {
    return NextResponse.redirect(
      buildErrorRedirectUrl(
        request,
        mode,
        'Database is not configured yet. Configure DATABASE_URL before signing in.'
      )
    );
  }

  const origin = resolveOrigin(request);
  const redirectUri =
    (process.env.GOOGLE_REDIRECT_URI || '').trim() ||
    `${origin}/api/v1/auth/google/callback`;

  const stateToken = crypto.randomBytes(24).toString('hex');
  const cookiePayload = `${stateToken}:${mode}`;

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', 'openid email profile');
  authUrl.searchParams.set('state', stateToken);
  authUrl.searchParams.set('prompt', 'select_account');

  const response = NextResponse.redirect(authUrl);
  const isHttps = isHttpsRequest(request);
  response.cookies.set(OAUTH_STATE_COOKIE, cookiePayload, {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'lax',
    path: '/',
    maxAge: 600,
  });
  return response;
}
