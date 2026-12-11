import type { CycleTelemetry, UsageLogSummary } from './contracts';

export function formatUsd(amount: number): string {
  const safe = Number.isFinite(amount) && amount > 0 ? amount : 0;
  if (safe === 0) return '$0.00';
  if (safe < 0.01) return `$${safe.toFixed(4)}`;
  if (safe < 1) return `$${safe.toFixed(4)}`;
  return `$${safe.toFixed(2)}`;
}

export function formatInr(amount: number): string {
  const safe = Number.isFinite(amount) && amount > 0 ? amount : 0;
  if (safe === 0) return '₹0.00';
  if (safe < 0.01) return `₹${safe.toFixed(4)}`;
  if (safe < 1) return `₹${safe.toFixed(3)}`;
  return `₹${safe.toFixed(2)}`;
}

export function formatDurationMs(ms: number): string {
  const safe = Number.isFinite(ms) && ms > 0 ? Math.round(ms) : 0;
  if (safe < 1000) return `${safe}ms`;
  return `${(safe / 1000).toFixed(2)}s`;
}

export interface SessionTelemetryTotals {
  cycleCount: number;
  totalDurationMs: number;
  totalTokensIn: number;
  totalTokensOut: number;
  totalGroundingQueries: number;
  totalCostUsd: number;
  totalCostInr: number;
}

export function summarizeSessionCycles(cycles: CycleTelemetry[]): SessionTelemetryTotals {
  let totalDurationMs = 0;
  let totalTokensIn = 0;
  let totalTokensOut = 0;
  let totalGroundingQueries = 0;
  let totalCostUsd = 0;
  let totalCostInr = 0;

  for (const c of cycles) {
    totalDurationMs += Math.max(0, Math.round(c.durationMs || 0));
    totalTokensIn += Math.max(0, Math.round(c.tokensIn || 0));
    totalTokensOut += Math.max(0, Math.round(c.tokensOut || 0)) + Math.max(0, Math.round(c.thoughtTokens || 0));
    totalGroundingQueries += Math.max(0, Math.round(c.groundingQueries || 0));
    totalCostUsd += Number.isFinite(c.costUsd) ? c.costUsd : 0;
    totalCostInr += Number.isFinite(c.costInr) ? c.costInr : 0;
  }

  return {
    cycleCount: cycles.length,
    totalDurationMs,
    totalTokensIn,
    totalTokensOut,
    totalGroundingQueries,
    totalCostUsd: Number(totalCostUsd.toFixed(6)),
    totalCostInr: Number(totalCostInr.toFixed(4)),
  };
}

export function combineCumulativeUsageTotals(
  persistedBaseline: UsageLogSummary | null | undefined,
  liveCycles: CycleTelemetry[],
  usdToInrRate = 85.5
): SessionTelemetryTotals {
  const live = summarizeSessionCycles(liveCycles);
  if (!persistedBaseline) return live;

  const baseUsd = Number.isFinite(persistedBaseline.totalEstimatedCostUsd)
    ? persistedBaseline.totalEstimatedCostUsd
    : 0;
  const baseInr =
    typeof persistedBaseline.totalEstimatedCostInr === 'number' &&
    Number.isFinite(persistedBaseline.totalEstimatedCostInr)
      ? persistedBaseline.totalEstimatedCostInr
      : Number((baseUsd * usdToInrRate).toFixed(4));

  return {
    cycleCount: Math.max(0, Math.round(persistedBaseline.totalRuns || 0)) + live.cycleCount,
    totalDurationMs:
      Math.max(0, Math.round(persistedBaseline.totalDurationMs || 0)) + live.totalDurationMs,
    totalTokensIn:
      Math.max(0, Math.round(persistedBaseline.totalTokensIn || 0)) + live.totalTokensIn,
    totalTokensOut:
      Math.max(0, Math.round(persistedBaseline.totalTokensOut || 0)) +
      Math.max(0, Math.round(persistedBaseline.totalThoughtTokens || 0)) +
      live.totalTokensOut,
    totalGroundingQueries:
      Math.max(0, Math.round(persistedBaseline.totalGroundingQueries || 0)) +
      live.totalGroundingQueries,
    totalCostUsd: Number((baseUsd + live.totalCostUsd).toFixed(6)),
    totalCostInr: Number((baseInr + live.totalCostInr).toFixed(4)),
  };
}
