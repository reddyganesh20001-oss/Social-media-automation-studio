import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { isDatabaseConfigured } from '@/lib/db/prisma';
import { resolveWorkspaceContext } from '@/lib/auth/session';
import {
  BUFFER_OAUTH_SCOPES,
  buildBufferAuthorizeUrl,
  generatePkcePair,
  getBufferEnvFallbackKey,
  getBufferRedirectUri,
  isBufferOAuthConfigured,
  sealPkceStateEnvelope,
  setBufferPkceCookie,
} from '@/server/publishing/bufferOAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const workspaceCtx = await resolveWorkspaceContext(request);
    if (isDatabaseConfigured()) {
      if (!workspaceCtx) {
        return NextResponse.json(
          { error: 'Authentication required to connect Buffer OAuth.' },
          { status: 401 }
        );
      }
      if (workspaceCtx.role !== 'ADMIN') {
        return NextResponse.json(
          { error: 'Only workspace ADMIN members can connect Buffer social accounts.' },
          { status: 403 }
        );
      }
    }

    const redirectUri = getBufferRedirectUri();
    const envFallbackAvailable = Boolean(getBufferEnvFallbackKey());

    if (!isBufferOAuthConfigured()) {
      return NextResponse.json(
        {
          error:
            'BUFFER_CLIENT_ID is not configured on the server. Set BUFFER_CLIENT_ID (and BUFFER_CLIENT_SECRET if confidential) in Secrets, or use BUFFER_API_KEY for solo MVP testing.',
          configured: false,
          redirectUri,
          envFallbackAvailable,
        },
        { status: 400 }
      );
    }

    const workspaceId = workspaceCtx?.workspaceId || 'ws-local-preview';
    const pkce = generatePkcePair();
    const state = crypto.randomBytes(24).toString('hex');

    const url = buildBufferAuthorizeUrl({
      redirectUri,
      state,
      codeChallenge: pkce.codeChallenge,
    });

    const sealedEnvelope = sealPkceStateEnvelope({
      state,
      codeVerifier: pkce.codeVerifier,
      workspaceId,
      redirectUri,
      exp: Math.floor(Date.now() / 1000) + 600,
    });

    const response = NextResponse.json({
      url,
      redirectUri,
      scopes: [...BUFFER_OAUTH_SCOPES],
      codeChallengeMethod: pkce.codeChallengeMethod,
      configured: true,
      envFallbackAvailable,
    });

    setBufferPkceCookie(response, sealedEnvelope, request);
    return response;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to initialize Buffer OAuth.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
