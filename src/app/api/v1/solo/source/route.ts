import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { withWorkspaceTx } from '@/lib/db/prisma';
import { buildCycleTelemetry, recordUsageLog } from '@/server/solo/costLedger';
import {
  authorizeSoloRequest,
  isMissingPhase1SchemaError,
  serializeSoloSource,
} from '@/server/solo/soloContext';
import { ingestSoloSourceWithFallback } from '@/server/solo/sourceFallback';
import type { SoloSourceKind } from '@/shared/contracts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const auth = await authorizeSoloRequest(request, true);
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => null)) as {
      sourceId?: unknown;
      kind?: unknown;
      url?: unknown;
      rawText?: unknown;
      titleHint?: unknown;
    } | null;

    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const url = typeof body.url === 'string' ? body.url.trim() : undefined;
    const rawText = typeof body.rawText === 'string' ? body.rawText.trim() : undefined;
    const titleHint =
      typeof body.titleHint === 'string' ? body.titleHint.trim().slice(0, 180) : undefined;
    const kind: SoloSourceKind =
      body.kind === 'FAVORITE_LINK' ||
      body.kind === 'SUGGESTED_CARD' ||
      body.kind === 'MEDIA' ||
      body.kind === 'MANUAL_PASTE'
        ? body.kind
        : url
          ? 'FAVORITE_LINK'
          : 'MANUAL_PASTE';

    if (!url && !rawText) {
      return NextResponse.json(
        { error: 'Enter a URL or paste notes to start your brief.' },
        { status: 400 }
      );
    }

    // Run external extraction completely OUTSIDE any DB transaction
    const outcome = await ingestSoloSourceWithFallback({ url, rawText, titleHint });

    const actionType = outcome.usage
      ? 'youtube_extract'
      : outcome.status === 'READY'
        ? 'source_extract'
        : 'source_fallback';
    const label = outcome.usage
      ? 'YouTube Analysis'
      : outcome.status === 'READY'
        ? 'Source Extraction'
        : 'Source Fallback';

    const telemetry = buildCycleTelemetry({
      actionType,
      label,
      model: outcome.usage?.model ?? null,
      durationMs: outcome.durationMs,
      tokensIn: outcome.usage?.tokensIn ?? 0,
      tokensOut: outcome.usage?.tokensOut ?? 0,
      thoughtTokens: outcome.usage?.thoughtTokens ?? 0,
      groundingQueries: 0,
    });

    // Record extraction/AI telemetry
    await recordUsageLog(auth.workspaceId, {
      userId: auth.ctx?.userId ?? null,
      actionType,
      model: outcome.usage?.model ?? null,
      tokensIn: outcome.usage?.tokensIn ?? 0,
      tokensOut: outcome.usage?.tokensOut ?? 0,
      thoughtTokens: outcome.usage?.thoughtTokens ?? 0,
      durationMs: outcome.durationMs,
      estimatedCost: telemetry.costUsd,
    });

    if (!auth.dbEnabled || !auth.phase1Ready) {
      const localId =
        typeof body.sourceId === 'string' && body.sourceId.trim()
          ? body.sourceId.trim()
          : `src_${crypto.randomUUID().slice(0, 8)}`;
      return NextResponse.json({
        ok: true,
        schemaReady: !auth.dbEnabled,
        source: {
          id: localId,
          kind,
          url: outcome.url,
          title: outcome.title,
          status: outcome.status,
          rawText: outcome.rawText,
          fallbackMessage: outcome.fallbackMessage,
          paywallDetected: outcome.paywallDetected,
          paywallReason: outcome.paywallReason,
          telemetry,
          createdAtIso: new Date().toISOString(),
        },
        telemetry,
      });
    }

    const existingSourceId =
      typeof body.sourceId === 'string' && body.sourceId.trim() ? body.sourceId.trim() : null;

    try {
      const saved = await withWorkspaceTx(auth.workspaceId, async (tx) => {
        if (existingSourceId) {
          const existing = await tx.source.findFirst({
            where: { id: existingSourceId, workspaceId: auth.workspaceId },
            select: { id: true },
          });
          if (existing) {
            await tx.source.update({
              where: { id: existing.id },
              data: { title: outcome.title, url: outcome.url },
            });
            await tx.sourceExtract.create({
              data: {
                workspaceId: auth.workspaceId,
                sourceId: existing.id,
                status: outcome.status,
                rawText: outcome.rawText,
              },
            });
            return tx.source.findUniqueOrThrow({
              where: { id: existing.id },
              include: {
                extracts: { orderBy: { updatedAt: 'desc' }, take: 1 },
              },
            });
          }
        }

        return tx.source.create({
          data: {
            workspaceId: auth.workspaceId,
            kind,
            url: outcome.url,
            title: outcome.title,
            extracts: {
              create: {
                workspaceId: auth.workspaceId,
                status: outcome.status,
                rawText: outcome.rawText,
              },
            },
          },
          include: {
            extracts: { orderBy: { updatedAt: 'desc' }, take: 1 },
          },
        });
      });

      const serialized = serializeSoloSource(saved);
      return NextResponse.json({
        ok: true,
        source: {
          ...serialized,
          fallbackMessage: outcome.fallbackMessage,
          paywallDetected: outcome.paywallDetected,
          paywallReason: outcome.paywallReason,
          telemetry,
        },
        telemetry,
      });
    } catch (persistErr) {
      if (isMissingPhase1SchemaError(persistErr)) {
        return NextResponse.json({
          ok: true,
          schemaReady: false,
          source: {
            id: existingSourceId || `src_${crypto.randomUUID().slice(0, 8)}`,
            kind,
            url: outcome.url,
            title: outcome.title,
            status: outcome.status,
            rawText: outcome.rawText,
            fallbackMessage: outcome.fallbackMessage,
            paywallDetected: outcome.paywallDetected,
            paywallReason: outcome.paywallReason,
            telemetry,
            createdAtIso: new Date().toISOString(),
          },
          telemetry,
        });
      }
      throw persistErr;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to read source.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
