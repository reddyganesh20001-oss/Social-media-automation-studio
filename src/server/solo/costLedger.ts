import crypto from 'node:crypto';
import {
  hasCumulativeUsageSchema,
  hasPhase1Schema,
  isDatabaseConfigured,
  withWorkspaceTx,
  type WorkspaceTxClient,
} from '@/lib/db/prisma';
import type { CycleTelemetry, UsageLogSummary } from '@/shared/contracts';

/**
 * Approximate USD per 1M tokens for internal telemetry ledger estimation.
 */
const MODEL_PRICING_PER_MILLION: Record<string, { input: number; output: number }> = {
  'gemini-4-hydrogen': { input: 0.15, output: 0.6 },
  'gemini-3.1-flash-lite': { input: 0.1, output: 0.4 },
  'gemini-4-neon': { input: 0.35, output: 1.4 },
  'gemini-3.5-flash-lite': { input: 0.1, output: 0.4 },
  'gemini-3.8-flash': { input: 0.3, output: 1.2 },
};

export const DEFAULT_GROUNDING_COST_PER_QUERY_USD = 0.035;
export const DEFAULT_USD_TO_INR_RATE = 85.5;

const ACTION_LABELS: Record<string, string> = {
  studio_chat: 'Chat',
  studio_chat_stopped: 'Chat (Stopped)',
  home_feed_grounding: 'Feed Refresh',
  breakdown_generate: 'Source Breakdown',
  draft_generate: 'Solo Draft',
  source_extract: 'Source Extraction',
  youtube_extract: 'YouTube Analysis',
  source_fallback: 'Source Fallback',
  voice_calibration: 'Voice Calibration',
  voice_calibration_chat: 'Voice Calibration Chat',
  voice_calibration_ingest: 'Voice Post Analysis',
  voice_calibration_sample: 'Voice Sample Post',
  voice_tone_adjust: 'Adjust Tone',
};

export function formatUsageActionLabel(actionType: string, model?: string | null): string {
  if (actionType === 'studio_chat' && model) {
    return model === 'gemini-4-neon' ? 'Chat (Gemini 4 Neon)' : 'Chat (Gemini 4 Hydrogen)';
  }
  return ACTION_LABELS[actionType] || actionType.replace(/_/g, ' ');
}

export function getUsdToInrRate(): number {
  const raw = Number(process.env.USD_TO_INR_RATE);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_USD_TO_INR_RATE;
}

export function getGroundingCostPerQueryUsd(): number {
  const raw = Number(process.env.GEMINI_GROUNDING_COST_PER_QUERY_USD);
  return Number.isFinite(raw) && raw >= 0 ? raw : DEFAULT_GROUNDING_COST_PER_QUERY_USD;
}

export function estimateGeminiCostUsd(
  model: string,
  tokensIn: number,
  tokensOut: number
): number {
  const safeIn = Math.max(0, Math.round(tokensIn || 0));
  const safeOut = Math.max(0, Math.round(tokensOut || 0));
  const pricing = MODEL_PRICING_PER_MILLION[model] ?? { input: 0.2, output: 0.8 };
  const cost = (safeIn * pricing.input + safeOut * pricing.output) / 1_000_000;
  return Number(cost.toFixed(6));
}

export function calculateCycleCost(input: {
  model?: string | null;
  tokensIn?: number;
  tokensOut?: number;
  thoughtTokens?: number;
  groundingQueries?: number;
  usdToInrRate?: number;
}): {
  tokenCostUsd: number;
  groundingCostUsd: number;
  costUsd: number;
  costInr: number;
  usdToInrRate: number;
} {
  const safeIn = Math.max(0, Math.round(input.tokensIn || 0));
  const safeOut = Math.max(0, Math.round(input.tokensOut || 0));
  const safeThought = Math.max(0, Math.round(input.thoughtTokens || 0));
  const safeGrounding = Math.max(0, Math.round(input.groundingQueries || 0));
  const rate =
    typeof input.usdToInrRate === 'number' && Number.isFinite(input.usdToInrRate) && input.usdToInrRate > 0
      ? input.usdToInrRate
      : getUsdToInrRate();

  const tokenCostUsd = input.model
    ? estimateGeminiCostUsd(input.model, safeIn, safeOut + safeThought)
    : 0;
  const groundingCostUsd = Number((safeGrounding * getGroundingCostPerQueryUsd()).toFixed(6));
  const costUsd = Number((tokenCostUsd + groundingCostUsd).toFixed(6));
  const costInr = Number((costUsd * rate).toFixed(4));

  return {
    tokenCostUsd,
    groundingCostUsd,
    costUsd,
    costInr,
    usdToInrRate: rate,
  };
}

export function buildCycleTelemetry(input: {
  id?: string;
  actionType: string;
  label: string;
  model?: string | null;
  durationMs?: number;
  tokensIn?: number;
  tokensOut?: number;
  thoughtTokens?: number;
  groundingQueries?: number;
  createdAtIso?: string;
}): CycleTelemetry {
  const tokensIn = Math.max(0, Math.round(input.tokensIn || 0));
  const tokensOut = Math.max(0, Math.round(input.tokensOut || 0));
  const thoughtTokens = Math.max(0, Math.round(input.thoughtTokens || 0));
  const groundingQueries = Math.max(0, Math.round(input.groundingQueries || 0));
  const durationMs = Math.max(0, Math.round(input.durationMs || 0));
  const model = input.model ?? null;

  const { costUsd, costInr } = calculateCycleCost({
    model,
    tokensIn,
    tokensOut,
    thoughtTokens,
    groundingQueries,
  });

  return {
    id: input.id || `cyc_${crypto.randomUUID().slice(0, 10)}`,
    actionType: input.actionType,
    label: input.label,
    model,
    durationMs,
    tokensIn,
    tokensOut,
    ...(thoughtTokens > 0 ? { thoughtTokens } : {}),
    groundingQueries,
    costUsd,
    costInr,
    createdAtIso: input.createdAtIso || new Date().toISOString(),
  };
}

export async function recordUsageLog(
  workspaceId: string,
  entry: {
    userId?: string | null;
    actionType: string;
    model?: string | null;
    tokensIn?: number;
    tokensOut?: number;
    thoughtTokens?: number;
    groundingQueries?: number;
    durationMs?: number;
    estimatedCost?: number;
  }
): Promise<{
  id: string;
  actionType: string;
  model: string | null;
  tokensIn: number;
  tokensOut: number;
  thoughtTokens: number;
  groundingQueries: number;
  durationMs: number;
  estimatedCost: number;
  costInr: number;
  createdAtIso: string;
} | null> {
  const tokensIn = Math.max(0, Math.round(entry.tokensIn ?? 0));
  const tokensOut = Math.max(0, Math.round(entry.tokensOut ?? 0));
  const thoughtTokens = Math.max(0, Math.round(entry.thoughtTokens ?? 0));
  const groundingQueries = Math.max(0, Math.round(entry.groundingQueries ?? 0));
  const durationMs = Math.max(0, Math.round(entry.durationMs ?? 0));
  const model = entry.model ?? null;
  const userId =
    typeof entry.userId === 'string' && entry.userId.trim() ? entry.userId.trim() : null;

  const calculated = calculateCycleCost({
    model,
    tokensIn,
    tokensOut,
    thoughtTokens,
    groundingQueries,
  });
  const estimatedCost = entry.estimatedCost ?? calculated.costUsd;
  const costInr = Number((estimatedCost * calculated.usdToInrRate).toFixed(4));

  if (!isDatabaseConfigured() || !(await hasPhase1Schema())) {
    return {
      id: `usage_${crypto.randomUUID().slice(0, 8)}`,
      actionType: entry.actionType,
      model,
      tokensIn,
      tokensOut,
      thoughtTokens,
      groundingQueries,
      durationMs,
      estimatedCost,
      costInr,
      createdAtIso: new Date().toISOString(),
    };
  }

  try {
    const has0005 = await hasCumulativeUsageSchema();
    if (has0005) {
      const row = await withWorkspaceTx(workspaceId, async (tx) => {
        return tx.usageLog.create({
          data: {
            workspaceId,
            userId,
            actionType: entry.actionType,
            model,
            tokensIn,
            tokensOut,
            thoughtTokens,
            groundingQueries,
            durationMs,
            estimatedCost,
          },
          select: {
            id: true,
            actionType: true,
            model: true,
            tokensIn: true,
            tokensOut: true,
            thoughtTokens: true,
            groundingQueries: true,
            durationMs: true,
            estimatedCost: true,
            createdAt: true,
          },
        });
      });

      return {
        id: row.id,
        actionType: row.actionType,
        model: row.model,
        tokensIn: row.tokensIn,
        tokensOut: row.tokensOut,
        thoughtTokens: row.thoughtTokens,
        groundingQueries: row.groundingQueries,
        durationMs: row.durationMs,
        estimatedCost: row.estimatedCost,
        costInr: Number((row.estimatedCost * calculated.usdToInrRate).toFixed(4)),
        createdAtIso: row.createdAt.toISOString(),
      };
    }

    const row = await withWorkspaceTx(workspaceId, async (tx) => {
      return tx.usageLog.create({
        data: {
          workspaceId,
          actionType: entry.actionType,
          model,
          tokensIn,
          tokensOut: tokensOut + thoughtTokens,
          estimatedCost,
        },
        select: {
          id: true,
          actionType: true,
          model: true,
          tokensIn: true,
          tokensOut: true,
          estimatedCost: true,
          createdAt: true,
        },
      });
    });

    return {
      id: row.id,
      actionType: row.actionType,
      model: row.model,
      tokensIn: row.tokensIn,
      tokensOut: row.tokensOut,
      thoughtTokens,
      groundingQueries,
      durationMs,
      estimatedCost: row.estimatedCost,
      costInr: Number((row.estimatedCost * calculated.usdToInrRate).toFixed(4)),
      createdAtIso: row.createdAt.toISOString(),
    };
  } catch {
    return {
      id: `usage_${crypto.randomUUID().slice(0, 8)}`,
      actionType: entry.actionType,
      model,
      tokensIn,
      tokensOut,
      thoughtTokens,
      groundingQueries,
      durationMs,
      estimatedCost,
      costInr,
      createdAtIso: new Date().toISOString(),
    };
  }
}

export async function loadUsageSummaryTx(
  tx: WorkspaceTxClient,
  workspaceId: string,
  userId?: string | null
): Promise<UsageLogSummary> {
  const rate = getUsdToInrRate();
  const has0005 = await hasCumulativeUsageSchema(tx);
  const cleanUserId = typeof userId === 'string' && userId.trim() ? userId.trim() : null;

  if (has0005) {
    const whereClause = cleanUserId
      ? { workspaceId, OR: [{ userId: cleanUserId }, { userId: null }] }
      : { workspaceId };

    const agg = await tx.usageLog.aggregate({
      where: whereClause,
      _count: { id: true },
      _sum: {
        tokensIn: true,
        tokensOut: true,
        thoughtTokens: true,
        groundingQueries: true,
        durationMs: true,
        estimatedCost: true,
      },
    });

    const recentRows = await tx.usageLog.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' },
      take: 15,
      select: {
        id: true,
        actionType: true,
        model: true,
        tokensIn: true,
        tokensOut: true,
        thoughtTokens: true,
        groundingQueries: true,
        durationMs: true,
        estimatedCost: true,
        createdAt: true,
      },
    });

    const totalUsd = Number((agg._sum.estimatedCost ?? 0).toFixed(6));
    const totalInr = Number((totalUsd * rate).toFixed(4));

    return {
      totalRuns: agg._count.id,
      totalTokensIn: agg._sum.tokensIn ?? 0,
      totalTokensOut: agg._sum.tokensOut ?? 0,
      totalThoughtTokens: agg._sum.thoughtTokens ?? 0,
      totalGroundingQueries: agg._sum.groundingQueries ?? 0,
      totalDurationMs: agg._sum.durationMs ?? 0,
      totalEstimatedCostUsd: totalUsd,
      totalEstimatedCostInr: totalInr,
      recent: recentRows.map((r) => ({
        id: r.id,
        actionType: r.actionType,
        label: formatUsageActionLabel(r.actionType, r.model),
        model: r.model,
        tokensIn: r.tokensIn,
        tokensOut: r.tokensOut,
        thoughtTokens: r.thoughtTokens,
        groundingQueries: r.groundingQueries,
        durationMs: r.durationMs,
        estimatedCost: r.estimatedCost,
        costInr: Number((r.estimatedCost * rate).toFixed(4)),
        createdAtIso: r.createdAt.toISOString(),
      })),
    };
  }

  // Fallback for pre-0005 databases (select only columns existing in 0002)
  const agg = await tx.usageLog.aggregate({
    where: { workspaceId },
    _count: { id: true },
    _sum: {
      tokensIn: true,
      tokensOut: true,
      estimatedCost: true,
    },
  });

  const recentRows = await tx.usageLog.findMany({
    where: { workspaceId },
    orderBy: { createdAt: 'desc' },
    take: 15,
    select: {
      id: true,
      actionType: true,
      model: true,
      tokensIn: true,
      tokensOut: true,
      estimatedCost: true,
      createdAt: true,
    },
  });

  const totalUsd = Number((agg._sum.estimatedCost ?? 0).toFixed(6));
  const totalInr = Number((totalUsd * rate).toFixed(4));

  return {
    totalRuns: agg._count.id,
    totalTokensIn: agg._sum.tokensIn ?? 0,
    totalTokensOut: agg._sum.tokensOut ?? 0,
    totalThoughtTokens: 0,
    totalGroundingQueries: 0,
    totalDurationMs: 0,
    totalEstimatedCostUsd: totalUsd,
    totalEstimatedCostInr: totalInr,
    recent: recentRows.map((r) => ({
      id: r.id,
      actionType: r.actionType,
      label: formatUsageActionLabel(r.actionType, r.model),
      model: r.model,
      tokensIn: r.tokensIn,
      tokensOut: r.tokensOut,
      thoughtTokens: 0,
      groundingQueries: 0,
      durationMs: 0,
      estimatedCost: r.estimatedCost,
      costInr: Number((r.estimatedCost * rate).toFixed(4)),
      createdAtIso: r.createdAt.toISOString(),
    })),
  };
}

export async function loadUsageSummary(
  workspaceId: string,
  userId?: string | null
): Promise<UsageLogSummary> {
  if (!isDatabaseConfigured() || !(await hasPhase1Schema())) {
    return {
      totalRuns: 0,
      totalTokensIn: 0,
      totalTokensOut: 0,
      totalThoughtTokens: 0,
      totalGroundingQueries: 0,
      totalDurationMs: 0,
      totalEstimatedCostUsd: 0,
      totalEstimatedCostInr: 0,
      recent: [],
    };
  }

  try {
    return await withWorkspaceTx(workspaceId, (tx) => loadUsageSummaryTx(tx, workspaceId, userId));
  } catch {
    return {
      totalRuns: 0,
      totalTokensIn: 0,
      totalTokensOut: 0,
      totalThoughtTokens: 0,
      totalGroundingQueries: 0,
      totalDurationMs: 0,
      totalEstimatedCostUsd: 0,
      totalEstimatedCostInr: 0,
      recent: [],
    };
  }
}
