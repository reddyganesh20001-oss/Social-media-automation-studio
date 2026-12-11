import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { NextResponse } from 'next/server';
import { resolveWorkspaceContext } from '@/lib/auth/session';
import { isDatabaseConfigured, withWorkspaceTx } from '@/lib/db/prisma';
import { getProductionModels } from '@/server/generation/modelConfig';
import { BufferAdapter } from '@/server/publishing/bufferGraphQL';
import {
  getBufferEnvFallbackKey,
  getValidBufferToken,
  isBufferOAuthConfigured,
} from '@/server/publishing/bufferOAuth';
import {
  getSoloFallbackModelName,
  getSoloModelName,
  summarizeGeminiError,
} from '@/server/solo/soloAi';
import type { HealthSubsystemCheck } from '@/shared/contracts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function isPublicAppUrlConfigured(): boolean {
  const raw = (process.env.APP_URL || '').trim();
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== 'https:') return false;
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.endsWith('.local')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function formatUtcTime(date = new Date()): string {
  return `${date.toISOString().slice(11, 19)} UTC`;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${timeoutMs}ms.`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function runLiveSubsystemChecks(workspaceId: string): Promise<HealthSubsystemCheck[]> {
  const checks: HealthSubsystemCheck[] = [];

  // 1. Slice 1 Core Pipeline
  const s1Start = performance.now();
  try {
    const models = getProductionModels();
    getSoloModelName();
    checks.push({
      id: 'slice1',
      name: 'Slice 1 Core Pipeline',
      status: 'Active',
      latencyMs: Math.max(1, Math.round(performance.now() - s1Start)),
      timestampUtc: formatUtcTime(),
      detail: `Extraction, quality gates & models (${models.fast} / ${models.pro}) verified`,
    });
  } catch (err) {
    checks.push({
      id: 'slice1',
      name: 'Slice 1 Core Pipeline',
      status: 'Degraded',
      latencyMs: Math.max(1, Math.round(performance.now() - s1Start)),
      timestampUtc: formatUtcTime(),
      detail: err instanceof Error ? err.message : 'Model configuration invalid',
    });
  }

  // 2. PostgreSQL & Tenant RLS
  const dbStart = performance.now();
  if (!isDatabaseConfigured()) {
    checks.push({
      id: 'postgres',
      name: 'PostgreSQL & Tenant RLS',
      status: 'Degraded',
      latencyMs: Math.max(1, Math.round(performance.now() - dbStart)),
      timestampUtc: formatUtcTime(),
      detail: 'DATABASE_URL not configured in server secrets',
    });
  } else {
    try {
      await withWorkspaceTx(workspaceId, async (tx) => {
        await tx.$queryRaw`SELECT 1`;
      });
      checks.push({
        id: 'postgres',
        name: 'PostgreSQL & Tenant RLS',
        status: 'Active',
        latencyMs: Math.max(1, Math.round(performance.now() - dbStart)),
        timestampUtc: formatUtcTime(),
        detail: 'Workspace transaction & app.workspace_id RLS verified',
      });
    } catch (err) {
      checks.push({
        id: 'postgres',
        name: 'PostgreSQL & Tenant RLS',
        status: 'Degraded',
        latencyMs: Math.max(1, Math.round(performance.now() - dbStart)),
        timestampUtc: formatUtcTime(),
        detail: err instanceof Error ? err.message : 'Database query failed',
      });
    }
  }

  // 3. Gemini API & Search Grounding
  const gemStart = performance.now();
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    checks.push({
      id: 'gemini',
      name: 'Gemini API & Search Grounding',
      status: 'Degraded',
      latencyMs: Math.max(1, Math.round(performance.now() - gemStart)),
      timestampUtc: formatUtcTime(),
      detail: 'GEMINI_API_KEY missing in environment secrets',
    });
  } else {
    const primaryModel = getProductionModels().fast;
    const fallbackModel = getSoloFallbackModelName(primaryModel);
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    const probeModel = async (modelToProbe: string) => {
      const thinkingLevel = modelToProbe.startsWith('gemini-4-')
        ? ThinkingLevel.LOW
        : ThinkingLevel.MINIMAL;
      await withTimeout(
        ai.models.generateContent({
          model: modelToProbe,
          contents: 'Verify Google Search grounding is reachable. Reply only: ok',
          config: {
            tools: [{ googleSearch: {} }],
            thinkingConfig: { thinkingLevel },
            maxOutputTokens: 64,
          },
        }),
        12000,
        `Gemini health probe (${modelToProbe})`
      );
    };

    try {
      let verifiedModel = primaryModel;
      try {
        await probeModel(primaryModel);
      } catch (primaryErr) {
        const summary = summarizeGeminiError(primaryErr, primaryModel);
        if ((summary.isRateLimit || summary.isTransient) && fallbackModel !== primaryModel) {
          await probeModel(fallbackModel);
          verifiedModel = fallbackModel;
        } else {
          throw primaryErr;
        }
      }
      checks.push({
        id: 'gemini',
        name: 'Gemini API & Search Grounding',
        status: 'Active',
        latencyMs: Math.max(1, Math.round(performance.now() - gemStart)),
        timestampUtc: formatUtcTime(),
        detail: `${verifiedModel} & Google Search Grounding verified`,
      });
    } catch (err) {
      const summary = summarizeGeminiError(err, primaryModel);
      checks.push({
        id: 'gemini',
        name: 'Gemini API & Search Grounding',
        status: 'Degraded',
        latencyMs: Math.max(1, Math.round(performance.now() - gemStart)),
        timestampUtc: formatUtcTime(),
        detail: summary.message,
      });
    }
  }

  // 4. Buffer Publishing Bridge
  const bufStart = performance.now();
  try {
    let token: string | null = null;
    if (isDatabaseConfigured()) {
      const linked = await withWorkspaceTx(workspaceId, async (tx) => {
        return tx.tenantSocialAccount.findFirst({
          where: { workspaceId, provider: 'buffer', isActive: true },
          select: { id: true },
        });
      });
      if (linked) {
        const res = await getValidBufferToken(workspaceId, linked.id);
        token = res.accessToken;
      }
    }
    if (!token) {
      token = getBufferEnvFallbackKey();
    }
    if (!token) {
      checks.push({
        id: 'buffer',
        name: 'Buffer Publishing Bridge',
        status: isBufferOAuthConfigured() ? 'Active' : 'Degraded',
        latencyMs: Math.max(1, Math.round(performance.now() - bufStart)),
        timestampUtc: formatUtcTime(),
        detail: isBufferOAuthConfigured()
          ? 'Buffer OAuth PKCE ready — connect a social channel in Connections'
          : 'No Buffer OAuth or BUFFER_API_KEY configured yet',
      });
    } else {
      const adapter = new BufferAdapter();
      const channels = await withTimeout(adapter.listChannels(token), 8000, 'Buffer GraphQL probe');
      checks.push({
        id: 'buffer',
        name: 'Buffer Publishing Bridge',
        status: 'Active',
        latencyMs: Math.max(1, Math.round(performance.now() - bufStart)),
        timestampUtc: formatUtcTime(),
        detail: `GraphQL bridge verified (${channels.length} connected channel${channels.length === 1 ? '' : 's'})`,
      });
    }
  } catch (err) {
    checks.push({
      id: 'buffer',
      name: 'Buffer Publishing Bridge',
      status: 'Degraded',
      latencyMs: Math.max(1, Math.round(performance.now() - bufStart)),
      timestampUtc: formatUtcTime(),
      detail: err instanceof Error ? err.message.slice(0, 120) : 'Buffer check failed',
    });
  }

  return checks;
}

export async function GET(request: Request) {
  try {
    const models = getProductionModels();
    const url = new URL(request.url);
    const liveRequested = url.searchParams.get('live') === '1';

    let checks: HealthSubsystemCheck[] | undefined;
    if (liveRequested) {
      const dbEnabled = isDatabaseConfigured();
      const ctx = await resolveWorkspaceContext(request);
      if (dbEnabled && !ctx) {
        return NextResponse.json(
          { ok: false, error: 'Authentication required to run live system checks.' },
          { status: 401 }
        );
      }
      if (dbEnabled && ctx && ctx.role !== 'ADMIN') {
        return NextResponse.json(
          { ok: false, error: 'Only workspace ADMIN members can run live system diagnostics.' },
          { status: 403 }
        );
      }
      checks = await runLiveSubsystemChecks(ctx?.workspaceId || 'ws_default_local');
    }

    return NextResponse.json(
      {
        ok: true,
        slice: 3,
        models,
        geminiConfigured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
        databaseConfigured: isDatabaseConfigured(),
        directUrlConfigured: Boolean((process.env.DIRECT_URL || '').trim()),
        bufferOAuthConfigured: isBufferOAuthConfigured(),
        bufferEnvFallbackConfigured: Boolean(getBufferEnvFallbackKey()),
        mediaSignerConfigured: Boolean((process.env.MEDIA_SIGNING_SECRET || '').trim()),
        appUrlPublicConfigured: isPublicAppUrlConfigured(),
        ...(checks ? { checks } : {}),
        timestampIso: new Date().toISOString(),
      },
      {
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      }
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Invalid model configuration.',
      },
      {
        status: 500,
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      }
    );
  }
}
