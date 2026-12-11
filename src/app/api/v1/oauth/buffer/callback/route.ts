import { NextResponse } from 'next/server';
import type { SocialPlatform } from '@prisma/client';
import { isDatabaseConfigured, withWorkspaceTx } from '@/lib/db/prisma';
import {
  BUFFER_PKCE_COOKIE_NAME,
  clearBufferPkceCookie,
  encryptVaultSecret,
  exchangeBufferAuthCode,
  readCookieValue,
  unsealPkceStateEnvelope,
  verifyOAuthStateMatch,
} from '@/server/publishing/bufferOAuth';
import { BufferAdapter } from '@/server/publishing/bufferGraphQL';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForScript(payload: unknown): string {
  return JSON.stringify(payload).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
}

function buildPopupCallbackHtml(params: {
  ok: boolean;
  message: string;
  channelsCount?: number;
}): string {
  const postPayload = {
    type: params.ok ? 'BUFFER_OAUTH_SUCCESS' : 'BUFFER_OAUTH_ERROR',
    ok: params.ok,
    message: params.message,
    channelsCount: params.channelsCount ?? 0,
  };

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Buffer Connection</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; background: #0B0C10; color: #F5F5F7; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; }
      .card { max-width: 420px; width: 100%; background: #16181D; border: 1px solid rgba(255,255,255,0.1); border-radius: 12px; padding: 24px; }
      h1 { font-size: 16px; margin: 0 0 8px 0; }
      p { font-size: 13px; color: #98989D; margin: 0; line-height: 1.5; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>${escapeHtml(params.ok ? 'Buffer Connected' : 'Buffer Connection Failed')}</h1>
      <p>${escapeHtml(params.message)}</p>
    </div>
    <script>
      (function () {
        var payload = ${safeJsonForScript(postPayload)};
        if (window.opener && typeof window.opener.postMessage === 'function') {
          window.opener.postMessage(payload, '*');
          setTimeout(function () { window.close(); }, 350);
        }
      })();
    </script>
  </body>
</html>`;
}

function toPrismaPlatform(platform: 'x' | 'threads' | 'linkedin'): SocialPlatform {
  if (platform === 'x') return 'X';
  if (platform === 'threads') return 'THREADS';
  return 'LINKEDIN';
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const oauthError = url.searchParams.get('error');
  const oauthErrorDesc = url.searchParams.get('error_description');
  const code = (url.searchParams.get('code') || '').trim();
  const state = (url.searchParams.get('state') || '').trim();

  const respondHtml = (status: number, ok: boolean, message: string, channelsCount = 0) => {
    const res = new NextResponse(buildPopupCallbackHtml({ ok, message, channelsCount }), {
      status,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
    clearBufferPkceCookie(res, request);
    return res;
  };

  if (oauthError) {
    return respondHtml(
      400,
      false,
      `Buffer denied authorization: ${oauthErrorDesc || oauthError}`
    );
  }

  if (!code || !state) {
    return respondHtml(400, false, 'Missing authorization code or OAuth state parameter.');
  }

  const sealedCookie = readCookieValue(request.headers.get('cookie'), BUFFER_PKCE_COOKIE_NAME);
  if (!sealedCookie) {
    return respondHtml(
      400,
      false,
      'Missing or expired PKCE session cookie. Please retry connecting Buffer from the app.'
    );
  }

  const envelope = unsealPkceStateEnvelope(sealedCookie);
  if (!envelope || !verifyOAuthStateMatch(envelope.state, state)) {
    return respondHtml(403, false, 'OAuth state verification failed. Please restart connection.');
  }

  try {
    // External OAuth token exchange & channel discovery OUTSIDE any DB transaction
    const tokenRes = await exchangeBufferAuthCode({
      code,
      codeVerifier: envelope.codeVerifier,
      redirectUri: envelope.redirectUri,
    });

    const adapter = new BufferAdapter();
    const channels = await adapter.listChannels(tokenRes.accessToken);
    const tokenExpiresAt = new Date(Date.now() + tokenRes.expiresInSeconds * 1000);
    const encryptedAccessToken = encryptVaultSecret(tokenRes.accessToken);
    const encryptedRefreshToken = tokenRes.refreshToken
      ? encryptVaultSecret(tokenRes.refreshToken)
      : null;

    if (isDatabaseConfigured() && envelope.workspaceId !== 'ws-local-preview') {
      await withWorkspaceTx(envelope.workspaceId, async (tx) => {
        for (const ch of channels) {
          await tx.tenantSocialAccount.upsert({
            where: {
              workspaceId_provider_externalChannelId: {
                workspaceId: envelope.workspaceId,
                provider: 'buffer',
                externalChannelId: ch.externalChannelId,
              },
            },
            create: {
              workspaceId: envelope.workspaceId,
              provider: 'buffer',
              platform: toPrismaPlatform(ch.platform),
              externalChannelId: ch.externalChannelId,
              displayHandle: ch.displayHandle,
              encryptedAccessToken,
              encryptedRefreshToken,
              tokenExpiresAt,
              scopes: tokenRes.scopes,
              isActive: true,
            },
            update: {
              platform: toPrismaPlatform(ch.platform),
              displayHandle: ch.displayHandle,
              encryptedAccessToken,
              encryptedRefreshToken,
              tokenExpiresAt,
              scopes: tokenRes.scopes,
              isActive: true,
            },
          });
        }
      });
    }

    return respondHtml(
      200,
      true,
      `Connected ${channels.length} Buffer channel(s) with AES-256-GCM encrypted PKCE credentials. This window will close automatically.`,
      channels.length
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Buffer OAuth callback failed.';
    return respondHtml(502, false, message);
  }
}
