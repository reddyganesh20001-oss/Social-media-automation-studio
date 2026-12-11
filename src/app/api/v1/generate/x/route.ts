import { NextResponse } from 'next/server';
import type { ExtractedContent, VoiceProfileRecord } from '@/shared/contracts';
import {
  extractSessionToken,
  isSafeCookieMutation,
  resolveWorkspaceContext,
} from '@/lib/auth/session';
import { isDatabaseConfigured } from '@/lib/db/prisma';
import { buildDegradedErrorResponse, generateXDraft } from '@/server/generation/orchestrator';
import { persistGeneratedDraft } from '@/server/generation/persistDraft';
import { recordUsageLog } from '@/server/solo/costLedger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function validateExtractedBody(body: unknown): ExtractedContent | null {
  if (!body || typeof body !== 'object') return null;
  const candidate = (body as { extracted?: unknown }).extracted ?? body;
  if (!candidate || typeof candidate !== 'object') return null;
  const c = candidate as Partial<ExtractedContent>;
  if (typeof c.cleanMarkdown !== 'string' || c.cleanMarkdown.trim().length < 40) return null;
  if (typeof c.title !== 'string' || !c.title.trim()) return null;
  return {
    articleId: typeof c.articleId === 'string' && c.articleId.trim() ? c.articleId.trim() : undefined,
    sourceId: String(c.sourceId || 'manual'),
    inputType: c.inputType === 'raw_markdown' ? 'raw_markdown' : 'url',
    sourceKind: c.sourceKind || 'blog',
    canonicalUrl: typeof c.canonicalUrl === 'string' ? c.canonicalUrl.trim() : '',
    domain: typeof c.domain === 'string' ? c.domain : 'source',
    title: c.title.trim().slice(0, 180),
    cleanMarkdown: c.cleanMarkdown.trim().slice(0, 12000),
    rawCharCount: Number(c.rawCharCount || c.cleanMarkdown.length),
    cleanCharCount: Number(c.cleanCharCount || c.cleanMarkdown.length),
    urlsStrippedCount: Number(c.urlsStrippedCount || 0),
    extractedAtIso: c.extractedAtIso || new Date().toISOString(),
    extractLatencyMs: Number(c.extractLatencyMs || 0),
    cached: Boolean(c.cached),
  };
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const extracted = validateExtractedBody(body);
    if (!extracted) {
      return NextResponse.json(
        { error: 'Missing valid ExtractedContent payload (title + cleanMarkdown >= 40 chars).' },
        { status: 400 }
      );
    }

    const customBanned = Array.isArray((body as { customBanned?: unknown })?.customBanned)
      ? (body as { customBanned: unknown[] }).customBanned.filter(
          (t): t is string => typeof t === 'string'
        )
      : [];
    const runId =
      typeof (body as { runId?: unknown })?.runId === 'string'
        ? (body as { runId: string }).runId
        : undefined;

    const tokenInfo = extractSessionToken(request);
    if (tokenInfo?.authSource === 'cookie' && !isSafeCookieMutation(request)) {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
    }

    // 1. Verify workspace membership before LLM call (closes immediately; zero open DB TX during LLM).
    const dbEnabled = isDatabaseConfigured();
    const workspaceCtx = dbEnabled ? await resolveWorkspaceContext(request) : null;
    if (dbEnabled && !workspaceCtx) {
      return NextResponse.json({ error: 'Authentication required to generate drafts.' }, { status: 401 });
    }

    const selectedHighlights = Array.isArray(
      (body as { selectedHighlights?: unknown })?.selectedHighlights
    )
      ? (body as { selectedHighlights: unknown[] }).selectedHighlights
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .slice(0, 10)
      : [];
    const directionHint =
      typeof (body as { directionHint?: unknown })?.directionHint === 'string'
        ? (body as { directionHint: string }).directionHint.trim().slice(0, 400)
        : undefined;

    const clientVoiceProfile =
      (body as { voiceProfile?: VoiceProfileRecord | null })?.voiceProfile ?? null;

    let mergedBanned = customBanned;
    let voiceInstructions: string | undefined;
    try {
      const { resolveActiveVoiceProfile } = await import('@/server/solo/soloContext');
      const { hasCalibratedVoiceProfile, synthesizeVoiceInstructions } = await import(
        '@/server/solo/voiceDefaults'
      );
      const voiceProfile = await resolveActiveVoiceProfile(
        dbEnabled,
        workspaceCtx?.workspaceId || 'ws_default_local',
        clientVoiceProfile
      );
      mergedBanned = Array.from(new Set([...customBanned, ...voiceProfile.bannedTerms]));
      if (hasCalibratedVoiceProfile(voiceProfile)) {
        voiceInstructions = synthesizeVoiceInstructions(voiceProfile);
      }
    } catch {
      // Fall back gracefully if voice profile schema is absent
    }

    // 2. Run Gemini + QualityGate + optional 1-retry SelfRepair with NO database transaction open.
    const payload = await generateXDraft(extracted, mergedBanned, {
      voiceInstructions,
      selectedHighlights,
      directionHint,
    });

    // 3. Persist SocialDraft + TelemetryLog + UsageLog in sub-50ms RLS transactions when authenticated.
    if (payload.meta.telemetry) {
      await recordUsageLog(workspaceCtx?.workspaceId || 'ws_default_local', {
        userId: workspaceCtx?.userId ?? null,
        actionType: payload.meta.telemetry.actionType,
        model: payload.meta.telemetry.model,
        tokensIn: payload.meta.telemetry.tokensIn,
        tokensOut: payload.meta.telemetry.tokensOut,
        thoughtTokens: payload.meta.telemetry.thoughtTokens ?? 0,
        groundingQueries: payload.meta.telemetry.groundingQueries ?? 0,
        durationMs: payload.meta.telemetry.durationMs ?? 0,
        estimatedCost: payload.meta.telemetry.costUsd,
      });
    }

    if (workspaceCtx) {
      const { draftId } = await persistGeneratedDraft({
        workspaceId: workspaceCtx.workspaceId,
        extracted,
        payload,
        runId,
      });
      return NextResponse.json({ ...payload, draftId }, { status: 200 });
    }

    return NextResponse.json(payload, { status: 200 });
  } catch (err) {
    const { status, body } = buildDegradedErrorResponse('x', err, request);
    return NextResponse.json(body, { status });
  }
}
