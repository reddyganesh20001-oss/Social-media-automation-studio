import { NextResponse } from 'next/server';
import { isDatabaseConfigured, withWorkspaceTx } from '@/lib/db/prisma';
import { resolveWorkspaceContext } from '@/lib/auth/session';
import {
  getBufferEnvFallbackKey,
  getBufferRedirectUri,
  isBufferOAuthConfigured,
} from '@/server/publishing/bufferOAuth';
import { BufferAdapter } from '@/server/publishing/bufferGraphQL';
import type { PlatformId } from '@/shared/contracts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export interface ConnectedChannelSummary {
  accountId: string;
  externalChannelId: string;
  platform: PlatformId;
  displayHandle: string;
  source: 'oauth_db' | 'env_fallback';
}

export async function GET(request: Request) {
  try {
    const redirectUri = getBufferRedirectUri();
    const oauthConfigured = isBufferOAuthConfigured();
    const fallbackKey = getBufferEnvFallbackKey();
    const envFallbackConfigured = Boolean(fallbackKey);

    const channels: ConnectedChannelSummary[] = [];
    const workspaceCtx = await resolveWorkspaceContext(request);

    let warning: string | undefined;
    let diagnostics:
      | { organizationsCount: number; totalRemoteChannels: number; rawServices: string[] }
      | undefined;

    if (isDatabaseConfigured() && workspaceCtx) {
      const rows = await withWorkspaceTx(workspaceCtx.workspaceId, async (tx) => {
        return tx.tenantSocialAccount.findMany({
          where: {
            workspaceId: workspaceCtx.workspaceId,
            provider: 'buffer',
            isActive: true,
          },
          select: {
            id: true,
            externalChannelId: true,
            platform: true,
            displayHandle: true,
          },
          orderBy: { createdAt: 'asc' },
        });
      });

      for (const row of rows) {
        const platform = row.platform.toLowerCase() as PlatformId;
        channels.push({
          accountId: row.id,
          externalChannelId: row.externalChannelId,
          platform,
          displayHandle: row.displayHandle || row.externalChannelId,
          source: 'oauth_db',
        });
      }
    }

    if (channels.length === 0 && fallbackKey) {
      try {
        const adapter = new BufferAdapter();
        const discovery = await adapter.listChannelsWithDiagnostics(fallbackKey);
        diagnostics = {
          organizationsCount: discovery.organizationsCount,
          totalRemoteChannels: discovery.totalRemoteChannels,
          rawServices: discovery.rawServices,
        };
        for (const ch of discovery.channels) {
          channels.push({
            accountId: 'env-fallback',
            externalChannelId: ch.externalChannelId,
            platform: ch.platform,
            displayHandle: ch.displayHandle,
            source: 'env_fallback',
          });
        }
      } catch (err) {
        warning = err instanceof Error ? err.message : 'Unable to fetch Buffer channels.';
      }
    }

    return NextResponse.json({
      ok: true,
      oauthConfigured,
      envFallbackConfigured,
      redirectUri,
      channels,
      ...(diagnostics ? { diagnostics } : {}),
      ...(warning ? { warning } : {}),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to inspect Buffer status.';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
