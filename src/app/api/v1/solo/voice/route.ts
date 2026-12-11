import { NextResponse } from 'next/server';
import { withWorkspaceTx } from '@/lib/db/prisma';
import { buildCycleTelemetry, recordUsageLog } from '@/server/solo/costLedger';
import {
  calibrateVoiceFromSamples,
  generateVoiceLockSample,
  ingestPastPostsForVoice,
  runAdaptiveVoiceChatTurn,
} from '@/server/solo/soloAi';
import {
  authorizeSoloRequest,
  ensureWorkspaceVoiceProfileTx,
  isMissingPhase1SchemaError,
  resolveActiveVoiceProfile,
  updateWorkspaceVoiceProfileTx,
} from '@/server/solo/soloContext';
import {
  buildStyleSummaryFallback,
  deriveVoiceProfileName,
  extractBannedTermsFromPetPeeves,
  OPENING_VOICE_QUESTION,
  parseIngestedPosts,
  VOICE_CONFIDENCE_THRESHOLD,
} from '@/server/solo/voiceDefaults';
import type {
  AdaptiveVoiceProfileJson,
  CalibrationQuestionAnswer,
  VoiceChatTurn,
  VoiceProfileRecord,
  VoiceSentiment,
  VoiceSliders,
} from '@/shared/contracts';
import { resolveProxySafeErrorStatus } from '@/server/generation/orchestrator';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function sanitizeSliders(raw: unknown, fallback: VoiceSliders): VoiceSliders {
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Partial<VoiceSliders>;
  const clamp = (v: unknown, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : fb;
  return {
    directness: clamp(obj.directness, fallback.directness),
    technicalDepth: clamp(obj.technicalDepth, fallback.technicalDepth),
    warmth: clamp(obj.warmth, fallback.warmth),
    punchiness: clamp(obj.punchiness, fallback.punchiness),
  };
}

async function persistVoicePatch(
  auth: { dbEnabled: boolean; phase1Ready: boolean; workspaceId: string },
  currentProfile: VoiceProfileRecord,
  patch: {
    name?: string;
    sliders?: VoiceSliders;
    bannedTerms?: string[];
    calibrationAnswers?: CalibrationQuestionAnswer[];
    voiceLocked?: boolean;
    voiceConfidence?: number;
    voiceProfileJson?: AdaptiveVoiceProfileJson;
    sampleExcerptsToSave?: Array<{ excerpt: string; sentiment: VoiceSentiment }>;
  }
): Promise<{ voiceProfile: VoiceProfileRecord; schemaReady: boolean }> {
  const nextLocal: VoiceProfileRecord = {
    ...currentProfile,
    name: patch.name ?? currentProfile.name,
    sliders: patch.sliders ?? currentProfile.sliders,
    bannedTerms: patch.bannedTerms ?? currentProfile.bannedTerms,
    calibrationAnswers: patch.calibrationAnswers ?? currentProfile.calibrationAnswers,
    voiceLocked: patch.voiceLocked ?? currentProfile.voiceLocked,
    voiceConfidence: patch.voiceConfidence ?? currentProfile.voiceConfidence,
    voiceProfileJson: patch.voiceProfileJson ?? currentProfile.voiceProfileJson,
    examples: patch.sampleExcerptsToSave
      ? [
          ...patch.sampleExcerptsToSave.map((ex, i) => ({
            id: `ve_cal_${Date.now()}_${i}`,
            excerpt: ex.excerpt,
            sentiment: ex.sentiment,
            createdAtIso: new Date().toISOString(),
          })),
          ...currentProfile.examples,
        ].slice(0, 25)
      : currentProfile.examples,
    updatedAtIso: new Date().toISOString(),
  };

  if (!auth.dbEnabled || !auth.phase1Ready) {
    return { voiceProfile: nextLocal, schemaReady: !auth.dbEnabled };
  }

  try {
    const updatedProfile = await withWorkspaceTx(auth.workspaceId, async (tx) => {
      const verified =
        currentProfile.id && !currentProfile.id.startsWith('vp_starter_')
          ? await tx.voiceProfile.findFirst({
              where: { id: currentProfile.id, workspaceId: auth.workspaceId },
              select: { id: true },
            })
          : null;
      const targetProfileId =
        verified?.id ?? (await ensureWorkspaceVoiceProfileTx(tx, auth.workspaceId)).id;

      await updateWorkspaceVoiceProfileTx(
        tx,
        targetProfileId,
        {
          name: patch.name,
          sliders: patch.sliders,
          bannedTerms: patch.bannedTerms,
          calibrationAnswers: patch.calibrationAnswers,
          voiceLocked: patch.voiceLocked,
          voiceConfidence: patch.voiceConfidence,
          voiceProfileJson: patch.voiceProfileJson,
        },
        currentProfile.calibrationAnswers
      );

      if (patch.sampleExcerptsToSave) {
        for (const item of patch.sampleExcerptsToSave) {
          await tx.voiceExample.create({
            data: {
              workspaceId: auth.workspaceId,
              voiceProfileId: targetProfileId,
              excerpt: item.excerpt.slice(0, 480),
              sentiment: item.sentiment,
            },
          });
        }
      }

      return ensureWorkspaceVoiceProfileTx(tx, auth.workspaceId);
    });

    return { voiceProfile: updatedProfile, schemaReady: true };
  } catch (persistErr) {
    if (isMissingPhase1SchemaError(persistErr)) {
      return { voiceProfile: nextLocal, schemaReady: false };
    }
    throw persistErr;
  }
}

export async function PUT(request: Request) {
  try {
    const auth = await authorizeSoloRequest(request, true);
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => null)) as {
      name?: unknown;
      sliders?: unknown;
      bannedTerms?: unknown;
      calibrationAnswers?: unknown;
      addExample?: { excerpt?: unknown; sentiment?: unknown } | null;
      removeExampleId?: unknown;
      voiceProfile?: VoiceProfileRecord | null;
    } | null;

    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const current = await resolveActiveVoiceProfile(
      auth.dbEnabled,
      auth.workspaceId,
      body.voiceProfile
    );

    const nextName =
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim().slice(0, 60)
        : current.name;
    const nextSliders = sanitizeSliders(body.sliders, current.sliders);
    const nextBanned = Array.isArray(body.bannedTerms)
      ? body.bannedTerms
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .map((t) => t.trim().slice(0, 60))
      : current.bannedTerms;
    const nextAnswers = Array.isArray(body.calibrationAnswers)
      ? (body.calibrationAnswers as CalibrationQuestionAnswer[])
      : current.calibrationAnswers;

    if (!auth.dbEnabled || !auth.phase1Ready) {
      const next: VoiceProfileRecord = {
        ...current,
        name: nextName,
        sliders: nextSliders,
        bannedTerms: nextBanned,
        calibrationAnswers: nextAnswers,
        examples: current.examples
          .filter((ex) => ex.id !== body.removeExampleId)
          .concat(
            body.addExample &&
              typeof body.addExample.excerpt === 'string' &&
              body.addExample.excerpt.trim()
              ? [
                  {
                    id: `ve_${Date.now()}`,
                    excerpt: body.addExample.excerpt.trim().slice(0, 500),
                    sentiment:
                      body.addExample.sentiment === 'AVOID' ||
                      body.addExample.sentiment === 'SAMPLE'
                        ? body.addExample.sentiment
                        : 'KEEP',
                    createdAtIso: new Date().toISOString(),
                  },
                ]
              : []
          ),
        updatedAtIso: new Date().toISOString(),
      };
      return NextResponse.json({
        ok: true,
        schemaReady: !auth.dbEnabled,
        voiceProfile: next,
      });
    }

    try {
      const updated = await withWorkspaceTx(auth.workspaceId, async (tx) => {
        const existing = await ensureWorkspaceVoiceProfileTx(tx, auth.workspaceId);
        await updateWorkspaceVoiceProfileTx(
          tx,
          existing.id,
          {
            name: nextName,
            sliders: nextSliders,
            bannedTerms: nextBanned,
            calibrationAnswers: nextAnswers,
            voiceLocked: existing.voiceLocked,
            voiceConfidence: existing.voiceConfidence,
            voiceProfileJson: existing.voiceProfileJson,
          },
          existing.calibrationAnswers
        );

        if (typeof body.removeExampleId === 'string' && body.removeExampleId.trim()) {
          await tx.voiceExample.deleteMany({
            where: {
              id: body.removeExampleId.trim(),
              workspaceId: auth.workspaceId,
            },
          });
        }

        if (
          body.addExample &&
          typeof body.addExample.excerpt === 'string' &&
          body.addExample.excerpt.trim()
        ) {
          const sentiment: VoiceSentiment =
            body.addExample.sentiment === 'AVOID' || body.addExample.sentiment === 'SAMPLE'
              ? body.addExample.sentiment
              : 'KEEP';
          await tx.voiceExample.create({
            data: {
              workspaceId: auth.workspaceId,
              voiceProfileId: existing.id,
              excerpt: body.addExample.excerpt.trim().slice(0, 500),
              sentiment,
            },
          });
        }

        return ensureWorkspaceVoiceProfileTx(tx, auth.workspaceId);
      });

      return NextResponse.json({ ok: true, voiceProfile: updated });
    } catch (persistErr) {
      if (isMissingPhase1SchemaError(persistErr)) {
        return NextResponse.json({ ok: true, schemaReady: false, voiceProfile: current });
      }
      throw persistErr;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to save voice settings.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const auth = await authorizeSoloRequest(request, true);
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => null)) as {
      action?: unknown;
      starterAnswers?: {
        primaryNiche?: unknown;
        targetReader?: unknown;
        petPeeves?: unknown;
      };
      dimensions?: {
        hookStyle?: unknown;
        stanceSkepticism?: unknown;
        structureCadence?: unknown;
        tabooBoundaries?: unknown;
      };
      bannedTerms?: unknown;
      rawPostsText?: unknown;
      fileName?: unknown;
      ingestionMode?: unknown;
      userReply?: unknown;
      sampleTopic?: unknown;
      revisionNote?: unknown;
      samplesText?: unknown;
      voiceProfile?: VoiceProfileRecord | null;
    } | null;

    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const currentProfile = await resolveActiveVoiceProfile(
      auth.dbEnabled,
      auth.workspaceId,
      body.voiceProfile
    );
    const adaptive = currentProfile.voiceProfileJson;

    const action = typeof body.action === 'string' ? body.action : '';

    // 0. Idempotent Split-Pane Modal Opener: seed first conversational greeting
    if (action === 'start_chat') {
      if (adaptive.chatTurns.length > 0) {
        return NextResponse.json({
          ok: true,
          schemaReady: true,
          voiceProfile: currentProfile,
        });
      }

      const greetingTurn: VoiceChatTurn = {
        id: `vct_${Date.now()}_init`,
        role: 'assistant',
        content: OPENING_VOICE_QUESTION,
        createdAtIso: new Date().toISOString(),
      };

      const saved = await persistVoicePatch(auth, currentProfile, {
        voiceProfileJson: {
          ...adaptive,
          chatTurns: [greetingTurn],
        },
      });

      return NextResponse.json({ ok: true, ...saved });
    }

    // 1. Save Starter Questions (Primary Niche, Target Reader, Pet Peeves)
    if (action === 'starter') {
      const primaryNiche =
        typeof body.starterAnswers?.primaryNiche === 'string'
          ? body.starterAnswers.primaryNiche.trim().slice(0, 240)
          : adaptive.starterAnswers.primaryNiche;
      const targetReader =
        typeof body.starterAnswers?.targetReader === 'string'
          ? body.starterAnswers.targetReader.trim().slice(0, 240)
          : adaptive.starterAnswers.targetReader;
      const petPeeves =
        typeof body.starterAnswers?.petPeeves === 'string'
          ? body.starterAnswers.petPeeves.trim().slice(0, 400)
          : adaptive.starterAnswers.petPeeves;

      if (!primaryNiche || !targetReader) {
        return NextResponse.json(
          { error: 'Share your primary niche and target reader before continuing.' },
          { status: 400 }
        );
      }

      const derivedBanned = extractBannedTermsFromPetPeeves(petPeeves);
      const mergedBanned = Array.from(
        new Set([...currentProfile.bannedTerms, ...derivedBanned])
      ).slice(0, 24);

      const nextAdaptive: AdaptiveVoiceProfileJson = {
        ...adaptive,
        starterAnswers: { primaryNiche, targetReader, petPeeves },
        dimensions: {
          ...adaptive.dimensions,
          tabooBoundaries: petPeeves || adaptive.dimensions.tabooBoundaries,
        },
      };

      const saved = await persistVoicePatch(auth, currentProfile, {
        bannedTerms: mergedBanned,
        voiceProfileJson: nextAdaptive,
      });

      return NextResponse.json({ ok: true, ...saved });
    }

    // 2. Multi-mode Past Post Ingestion OR Skip directly to Adaptive Chat
    if (action === 'ingest') {
      const modeRaw = typeof body.ingestionMode === 'string' ? body.ingestionMode : 'paste';
      const ingestionMode: AdaptiveVoiceProfileJson['ingestionMode'] =
        modeRaw === 'file' || modeRaw === 'clipboard' || modeRaw === 'skipped'
          ? modeRaw
          : 'paste';

      const starterAnswers = {
        primaryNiche:
          typeof body.starterAnswers?.primaryNiche === 'string' &&
          body.starterAnswers.primaryNiche.trim()
            ? body.starterAnswers.primaryNiche.trim().slice(0, 240)
            : adaptive.starterAnswers.primaryNiche,
        targetReader:
          typeof body.starterAnswers?.targetReader === 'string' &&
          body.starterAnswers.targetReader.trim()
            ? body.starterAnswers.targetReader.trim().slice(0, 240)
            : adaptive.starterAnswers.targetReader,
        petPeeves:
          typeof body.starterAnswers?.petPeeves === 'string'
            ? body.starterAnswers.petPeeves.trim().slice(0, 400)
            : adaptive.starterAnswers.petPeeves,
      };

      if (ingestionMode === 'skipped') {
        const chatTurn = await runAdaptiveVoiceChatTurn({
          starterAnswers,
          chatTurns: [],
          currentProfile,
          turnCount: 0,
        });

        const usageEntry = await recordUsageLog(auth.workspaceId, {
          userId: auth.ctx?.userId ?? null,
          actionType: 'voice_calibration_chat',
          model: chatTurn.usage.model,
          tokensIn: chatTurn.usage.tokensIn,
          tokensOut: chatTurn.usage.tokensOut,
          thoughtTokens: chatTurn.usage.thoughtTokens ?? 0,
          durationMs: chatTurn.usage.durationMs ?? 0,
        });
        const telemetry = buildCycleTelemetry({
          actionType: 'voice_calibration_chat',
          label: 'Voice Calibration Chat',
          model: chatTurn.usage.model,
          durationMs: chatTurn.usage.durationMs ?? 0,
          tokensIn: chatTurn.usage.tokensIn,
          tokensOut: chatTurn.usage.tokensOut,
          thoughtTokens: chatTurn.usage.thoughtTokens ?? 0,
          groundingQueries: 0,
        });

        const assistantTurn: VoiceChatTurn = {
          id: `vct_${Date.now()}_1`,
          role: 'assistant',
          content: chatTurn.assistantMessage,
          targetDimensions: chatTurn.targetDimensions,
          createdAtIso: new Date().toISOString(),
        };

        const nextAdaptive: AdaptiveVoiceProfileJson = {
          ...adaptive,
          starterAnswers,
          pastPostsCount: 0,
          ingestionMode: 'skipped',
          dimensions: chatTurn.dimensions,
          resolvedDimensions: chatTurn.resolvedDimensions,
          styleSummary: chatTurn.styleSummary,
          chatTurns: [assistantTurn],
          turnCount: 1,
        };

        const saved = await persistVoicePatch(auth, currentProfile, {
          voiceConfidence: chatTurn.voiceConfidence,
          voiceLocked: false,
          voiceProfileJson: nextAdaptive,
        });

        return NextResponse.json({
          ok: true,
          skipChat: false,
          completed: chatTurn.completed,
          usageEntry,
          telemetry,
          ...saved,
        });
      }

      const rawPostsText = typeof body.rawPostsText === 'string' ? body.rawPostsText : '';
      const fileName = typeof body.fileName === 'string' ? body.fileName : undefined;
      const posts = parseIngestedPosts(rawPostsText, fileName);

      if (posts.length === 0) {
        return NextResponse.json(
          {
            error:
              'Add at least one past post (20+ characters) via paste, upload, or clipboard—or choose the quick tone chat instead.',
          },
          { status: 400 }
        );
      }

      const analysis = await ingestPastPostsForVoice({
        posts,
        starterAnswers,
        currentProfile,
      });

      let totalTokensIn = analysis.usage.tokensIn;
      let totalTokensOut = analysis.usage.tokensOut;
      let totalThoughtTokens = analysis.usage.thoughtTokens ?? 0;
      let totalDurationMs = analysis.usage.durationMs ?? 0;
      const skipChat =
        analysis.voiceConfidence >= VOICE_CONFIDENCE_THRESHOLD &&
        analysis.resolvedDimensions.length >= 4;

      let nextChatTurns: VoiceChatTurn[] = [...adaptive.chatTurns];
      let nextTurnCount = adaptive.turnCount;
      let finalConfidence = analysis.voiceConfidence;
      let finalDimensions = analysis.dimensions;
      let finalResolved = analysis.resolvedDimensions;
      let finalSummary = analysis.styleSummary;
      let liveSamplePost = adaptive.liveSamplePost;
      let sampleTopic = adaptive.sampleTopic;

      const userUploadNote: VoiceChatTurn = {
        id: `vct_${Date.now()}_upload`,
        role: 'user',
        content: `Shared ${posts.length} past ${posts.length === 1 ? 'post' : 'posts'} (${ingestionMode}).`,
        createdAtIso: new Date().toISOString(),
      };

      if (!skipChat) {
        const intermediateProfile: VoiceProfileRecord = {
          ...currentProfile,
          name: analysis.profileName,
          sliders: analysis.sliders,
          voiceConfidence: analysis.voiceConfidence,
          voiceProfileJson: {
            ...adaptive,
            starterAnswers,
            pastPostsCount: posts.length,
            ingestionMode,
            dimensions: analysis.dimensions,
            resolvedDimensions: analysis.resolvedDimensions,
            styleSummary: analysis.styleSummary,
          },
        };

        const chatOpening = await runAdaptiveVoiceChatTurn({
          starterAnswers,
          chatTurns: [...adaptive.chatTurns, userUploadNote],
          currentProfile: intermediateProfile,
          turnCount: adaptive.turnCount,
        });

        totalTokensIn += chatOpening.usage.tokensIn;
        totalTokensOut += chatOpening.usage.tokensOut;
        totalThoughtTokens += chatOpening.usage.thoughtTokens ?? 0;
        totalDurationMs += chatOpening.usage.durationMs ?? 0;
        finalConfidence = chatOpening.voiceConfidence;
        finalDimensions = chatOpening.dimensions;
        finalResolved = chatOpening.resolvedDimensions;
        finalSummary = chatOpening.styleSummary || analysis.styleSummary;
        nextTurnCount = adaptive.turnCount + 1;
        nextChatTurns = [
          ...adaptive.chatTurns,
          userUploadNote,
          {
            id: `vct_${Date.now()}_1`,
            role: 'assistant' as const,
            content: chatOpening.assistantMessage,
            targetDimensions: chatOpening.targetDimensions,
            createdAtIso: new Date().toISOString(),
          },
        ].slice(-14);
      } else {
        nextChatTurns = [
          ...adaptive.chatTurns,
          userUploadNote,
          {
            id: `vct_${Date.now()}_1`,
            role: 'assistant' as const,
            content:
              'I analyzed your past posts and drafted a sample on the right. Ask for any adjustments, or click Approve & Lock Voice.',
            createdAtIso: new Date().toISOString(),
          },
        ].slice(-14);
      }

      const userAvoidedTerms = extractBannedTermsFromPetPeeves(starterAnswers.petPeeves);
      const explicitBanned = Array.isArray(body.bannedTerms)
        ? body.bannedTerms
            .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
            .map((t) => t.trim().slice(0, 60))
        : [];
      const mergedBanned = Array.isArray(body.bannedTerms)
        ? Array.from(
            new Set([
              ...explicitBanned,
              ...(starterAnswers.petPeeves.trim() ? analysis.suggestedBannedTerms : []),
              ...userAvoidedTerms,
            ])
          ).slice(0, 24)
        : Array.from(
            new Set([
              ...currentProfile.bannedTerms,
              ...(starterAnswers.petPeeves.trim() ? analysis.suggestedBannedTerms : []),
              ...userAvoidedTerms,
            ])
          ).slice(0, 24);

      const topicForSample =
        starterAnswers.primaryNiche ||
        adaptive.sampleTopic ||
        starterAnswers.targetReader ||
        analysis.profileName;
      if (topicForSample) {
        try {
          const sampleProfile: VoiceProfileRecord = {
            ...currentProfile,
            name: analysis.profileName,
            sliders: analysis.sliders,
            bannedTerms: mergedBanned,
            voiceProfileJson: {
              ...adaptive,
              starterAnswers,
              pastPostsCount: posts.length,
              ingestionMode,
              dimensions: finalDimensions,
              resolvedDimensions: finalResolved,
              styleSummary: finalSummary,
            },
          };
          const autoSample = await generateVoiceLockSample({
            topic: topicForSample,
            currentProfile: sampleProfile,
          });
          totalTokensIn += autoSample.usage.tokensIn;
          totalTokensOut += autoSample.usage.tokensOut;
          totalThoughtTokens += autoSample.usage.thoughtTokens ?? 0;
          totalDurationMs += autoSample.usage.durationMs ?? 0;
          liveSamplePost = autoSample.samplePost;
          sampleTopic = topicForSample;
          finalSummary = autoSample.styleSummary || finalSummary;
          finalDimensions = autoSample.dimensions;
        } catch {
          // Non-fatal: user can trigger sample directly
        }
      }

      const usageEntry = await recordUsageLog(auth.workspaceId, {
        userId: auth.ctx?.userId ?? null,
        actionType: 'voice_calibration_ingest',
        model: analysis.usage.model,
        tokensIn: totalTokensIn,
        tokensOut: totalTokensOut,
        thoughtTokens: totalThoughtTokens,
        durationMs: totalDurationMs,
      });
      const telemetry = buildCycleTelemetry({
        actionType: 'voice_calibration_ingest',
        label: 'Voice Post Analysis',
        model: analysis.usage.model,
        durationMs: totalDurationMs,
        tokensIn: totalTokensIn,
        tokensOut: totalTokensOut,
        thoughtTokens: totalThoughtTokens,
        groundingQueries: 0,
      });

      const nextAdaptive: AdaptiveVoiceProfileJson = {
        ...adaptive,
        starterAnswers,
        pastPostsCount: posts.length,
        ingestionMode,
        dimensions: finalDimensions,
        resolvedDimensions: finalResolved,
        styleSummary: finalSummary,
        sampleTopic,
        liveSamplePost,
        chatTurns: nextChatTurns,
        turnCount: nextTurnCount,
      };

      const saved = await persistVoicePatch(auth, currentProfile, {
        name: analysis.profileName,
        sliders: analysis.sliders,
        bannedTerms: mergedBanned,
        voiceConfidence: finalConfidence,
        voiceLocked: false,
        voiceProfileJson: nextAdaptive,
        sampleExcerptsToSave: [
          ...analysis.keepLines.map((line) => ({ excerpt: line, sentiment: 'KEEP' as const })),
          { excerpt: posts[0].slice(0, 480), sentiment: 'SAMPLE' as const },
        ],
      });

      return NextResponse.json({
        ok: true,
        skipChat,
        postsAnalyzed: posts.length,
        usageEntry,
        telemetry,
        ...saved,
      });
    }

    // 3. Bounded Adaptive Tone Chat Turn (extracts niche/reader + auto-renders live niche sample)
    if (action === 'chat') {
      const userReply = typeof body.userReply === 'string' ? body.userReply.trim() : '';
      if (!userReply) {
        return NextResponse.json({ error: 'Enter a brief message to refine your tone.' }, { status: 400 });
      }

      const userTurn: VoiceChatTurn = {
        id: `vct_${Date.now()}_u`,
        role: 'user',
        content: userReply.slice(0, 800),
        createdAtIso: new Date().toISOString(),
      };

      const turnResult = await runAdaptiveVoiceChatTurn({
        starterAnswers: adaptive.starterAnswers,
        chatTurns: adaptive.chatTurns,
        userReply: userTurn.content,
        currentProfile,
        turnCount: adaptive.turnCount,
      });

      let totalTokensIn = turnResult.usage.tokensIn;
      let totalTokensOut = turnResult.usage.tokensOut;
      let totalThoughtTokens = turnResult.usage.thoughtTokens ?? 0;
      let totalDurationMs = turnResult.usage.durationMs ?? 0;

      const updatedStarter = {
        primaryNiche: (turnResult.extractedNiche || adaptive.starterAnswers.primaryNiche).slice(0, 240),
        targetReader: (turnResult.extractedTargetReader || adaptive.starterAnswers.targetReader).slice(0, 240),
        petPeeves: (turnResult.extractedPetPeeves || adaptive.starterAnswers.petPeeves).slice(0, 400),
      };

      const userExplicitlyMentionedAvoid =
        /(?:avoid|ban(?:ned)?|never use|don't use|do not use|hate|stop using|cut out|pet peeve|phrases to avoid|exclude)/i.test(
          userTurn.content
        ) || Boolean(turnResult.extractedPetPeeves.trim());

      const mergedBanned = Array.from(
        new Set([
          ...currentProfile.bannedTerms,
          ...(userExplicitlyMentionedAvoid ? turnResult.suggestedBannedTerms : []),
          ...extractBannedTermsFromPetPeeves(turnResult.extractedPetPeeves),
        ])
      ).slice(0, 24);

      const assistantTurn: VoiceChatTurn = {
        id: `vct_${Date.now()}_a`,
        role: 'assistant',
        content: turnResult.assistantMessage,
        targetDimensions: turnResult.targetDimensions,
        createdAtIso: new Date().toISOString(),
      };

      let nextDimensions = turnResult.dimensions;
      let nextSummary = turnResult.styleSummary;
      let nextSampleTopic = adaptive.sampleTopic || updatedStarter.primaryNiche;
      let nextLiveSample = adaptive.liveSamplePost;

      const shouldGenerateSample =
        (turnResult.readyForSample || Boolean(adaptive.liveSamplePost)) &&
        Boolean(updatedStarter.primaryNiche || nextSampleTopic);

      if (shouldGenerateSample) {
        const topic = updatedStarter.primaryNiche || nextSampleTopic || 'Your niche';
        const sampleProfile: VoiceProfileRecord = {
          ...currentProfile,
          bannedTerms: mergedBanned,
          voiceProfileJson: {
            ...adaptive,
            starterAnswers: updatedStarter,
            dimensions: nextDimensions,
            resolvedDimensions: turnResult.resolvedDimensions,
            styleSummary: nextSummary,
          },
        };
        try {
          const sampleResult = await generateVoiceLockSample({
            topic,
            revisionNote: adaptive.liveSamplePost ? userTurn.content : undefined,
            currentProfile: sampleProfile,
          });
          totalTokensIn += sampleResult.usage.tokensIn;
          totalTokensOut += sampleResult.usage.tokensOut;
          totalThoughtTokens += sampleResult.usage.thoughtTokens ?? 0;
          totalDurationMs += sampleResult.usage.durationMs ?? 0;
          nextLiveSample = sampleResult.samplePost;
          nextSampleTopic = topic;
          nextSummary = sampleResult.styleSummary || nextSummary;
          nextDimensions = sampleResult.dimensions;
        } catch {
          // Keep chat turn alive even if sample generation retries later
        }
      }

      const usageEntry = await recordUsageLog(auth.workspaceId, {
        userId: auth.ctx?.userId ?? null,
        actionType: 'voice_calibration_chat',
        model: turnResult.usage.model,
        tokensIn: totalTokensIn,
        tokensOut: totalTokensOut,
        thoughtTokens: totalThoughtTokens,
        durationMs: totalDurationMs,
      });
      const telemetry = buildCycleTelemetry({
        actionType: 'voice_calibration_chat',
        label: 'Voice Calibration Chat',
        model: turnResult.usage.model,
        durationMs: totalDurationMs,
        tokensIn: totalTokensIn,
        tokensOut: totalTokensOut,
        thoughtTokens: totalThoughtTokens,
        groundingQueries: 0,
      });

      const nextAdaptive: AdaptiveVoiceProfileJson = {
        ...adaptive,
        starterAnswers: updatedStarter,
        dimensions: nextDimensions,
        resolvedDimensions: turnResult.resolvedDimensions,
        styleSummary: nextSummary,
        sampleTopic: nextSampleTopic,
        liveSamplePost: nextLiveSample,
        chatTurns: [...adaptive.chatTurns, userTurn, assistantTurn].slice(-14),
        turnCount: adaptive.turnCount + 1,
      };

      const saved = await persistVoicePatch(auth, currentProfile, {
        name:
          updatedStarter.primaryNiche && currentProfile.name === 'Personal Voice'
            ? `${updatedStarter.primaryNiche.split(/[,/]/)[0].trim().slice(0, 36)} Voice`
            : currentProfile.name,
        bannedTerms: mergedBanned,
        voiceConfidence: Math.max(
          turnResult.voiceConfidence,
          nextLiveSample ? VOICE_CONFIDENCE_THRESHOLD : 0
        ),
        voiceProfileJson: nextAdaptive,
      });

      return NextResponse.json({
        ok: true,
        completed: turnResult.completed || Boolean(nextLiveSample),
        usageEntry,
        telemetry,
        ...saved,
      });
    }

    // 4. Live Niche Sample Post + Plain-English Style & Prompt Summary
    if (action === 'sample') {
      const mergedStarter = {
        primaryNiche:
          typeof body.starterAnswers?.primaryNiche === 'string'
            ? body.starterAnswers.primaryNiche.trim().slice(0, 240)
            : adaptive.starterAnswers.primaryNiche,
        targetReader:
          typeof body.starterAnswers?.targetReader === 'string'
            ? body.starterAnswers.targetReader.trim().slice(0, 240)
            : adaptive.starterAnswers.targetReader,
        petPeeves:
          typeof body.starterAnswers?.petPeeves === 'string'
            ? body.starterAnswers.petPeeves.trim().slice(0, 400)
            : adaptive.starterAnswers.petPeeves,
      };
      const mergedDimensions = {
        hookStyle:
          typeof body.dimensions?.hookStyle === 'string'
            ? body.dimensions.hookStyle.trim().slice(0, 240)
            : adaptive.dimensions.hookStyle,
        stanceSkepticism:
          typeof body.dimensions?.stanceSkepticism === 'string'
            ? body.dimensions.stanceSkepticism.trim().slice(0, 240)
            : adaptive.dimensions.stanceSkepticism,
        structureCadence:
          typeof body.dimensions?.structureCadence === 'string'
            ? body.dimensions.structureCadence.trim().slice(0, 240)
            : adaptive.dimensions.structureCadence,
        tabooBoundaries:
          typeof body.dimensions?.tabooBoundaries === 'string'
            ? body.dimensions.tabooBoundaries.trim().slice(0, 240)
            : adaptive.dimensions.tabooBoundaries,
      };
      const mergedBannedFromForm = Array.isArray(body.bannedTerms)
        ? Array.from(
            new Set(
              body.bannedTerms
                .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
                .map((t) => t.trim().slice(0, 60))
            )
          ).slice(0, 24)
        : typeof body.starterAnswers?.petPeeves === 'string'
          ? extractBannedTermsFromPetPeeves(mergedStarter.petPeeves).slice(0, 24)
          : currentProfile.bannedTerms;

      const sampleTopic =
        (typeof body.sampleTopic === 'string' && body.sampleTopic.trim()
          ? body.sampleTopic.trim().slice(0, 240)
          : '') ||
        adaptive.sampleTopic ||
        mergedStarter.primaryNiche ||
        mergedDimensions.stanceSkepticism ||
        mergedStarter.targetReader ||
        mergedDimensions.structureCadence;
      const revisionNote =
        typeof body.revisionNote === 'string' ? body.revisionNote.trim().slice(0, 400) : '';

      if (!sampleTopic) {
        return NextResponse.json(
          { error: 'Enter your niche, audience, or tone before generating a live sample.' },
          { status: 400 }
        );
      }

      const profileForSample: VoiceProfileRecord = {
        ...currentProfile,
        bannedTerms: mergedBannedFromForm,
        voiceProfileJson: {
          ...adaptive,
          starterAnswers: mergedStarter,
          dimensions: mergedDimensions,
        },
      };

      const sampleResult = await generateVoiceLockSample({
        topic: sampleTopic,
        revisionNote: revisionNote || undefined,
        currentProfile: profileForSample,
      });

      const usageEntry = await recordUsageLog(auth.workspaceId, {
        userId: auth.ctx?.userId ?? null,
        actionType: 'voice_calibration_sample',
        model: sampleResult.usage.model,
        tokensIn: sampleResult.usage.tokensIn,
        tokensOut: sampleResult.usage.tokensOut,
        thoughtTokens: sampleResult.usage.thoughtTokens ?? 0,
        durationMs: sampleResult.usage.durationMs ?? 0,
      });
      const telemetry = buildCycleTelemetry({
        actionType: 'voice_calibration_sample',
        label: 'Voice Sample Post',
        model: sampleResult.usage.model,
        durationMs: sampleResult.usage.durationMs ?? 0,
        tokensIn: sampleResult.usage.tokensIn,
        tokensOut: sampleResult.usage.tokensOut,
        thoughtTokens: sampleResult.usage.thoughtTokens ?? 0,
        groundingQueries: 0,
      });

      const nextAdaptive: AdaptiveVoiceProfileJson = {
        ...adaptive,
        starterAnswers: mergedStarter,
        sampleTopic,
        liveSamplePost: sampleResult.samplePost,
        styleSummary: sampleResult.styleSummary,
        dimensions: sampleResult.dimensions,
      };

      const nextName = deriveVoiceProfileName(mergedStarter.primaryNiche, currentProfile.name);

      const saved = await persistVoicePatch(auth, currentProfile, {
        name: nextName,
        bannedTerms: mergedBannedFromForm,
        voiceConfidence: Math.max(currentProfile.voiceConfidence, VOICE_CONFIDENCE_THRESHOLD),
        voiceProfileJson: nextAdaptive,
      });

      return NextResponse.json({
        ok: true,
        usageEntry,
        telemetry,
        ...saved,
      });
    }

    // 4b. Persist calibration edits (save preserves lock state; sync unlocks for Chat tweaking)
    if (action === 'sync' || action === 'save') {
      const nextPetPeeves =
        typeof body.starterAnswers?.petPeeves === 'string'
          ? body.starterAnswers.petPeeves.trim().slice(0, 400)
          : adaptive.starterAnswers.petPeeves;

      const nextStarter = {
        primaryNiche:
          typeof body.starterAnswers?.primaryNiche === 'string'
            ? body.starterAnswers.primaryNiche.trim().slice(0, 240)
            : adaptive.starterAnswers.primaryNiche,
        targetReader:
          typeof body.starterAnswers?.targetReader === 'string'
            ? body.starterAnswers.targetReader.trim().slice(0, 240)
            : adaptive.starterAnswers.targetReader,
        petPeeves: nextPetPeeves,
      };

      const nextDimensions = {
        hookStyle:
          typeof body.dimensions?.hookStyle === 'string'
            ? body.dimensions.hookStyle.trim().slice(0, 240)
            : adaptive.dimensions.hookStyle,
        stanceSkepticism:
          typeof body.dimensions?.stanceSkepticism === 'string'
            ? body.dimensions.stanceSkepticism.trim().slice(0, 240)
            : adaptive.dimensions.stanceSkepticism,
        structureCadence:
          typeof body.dimensions?.structureCadence === 'string'
            ? body.dimensions.structureCadence.trim().slice(0, 240)
            : adaptive.dimensions.structureCadence,
        tabooBoundaries:
          typeof body.dimensions?.tabooBoundaries === 'string'
            ? body.dimensions.tabooBoundaries.trim().slice(0, 240)
            : adaptive.dimensions.tabooBoundaries,
      };

      const hasExplicitBanned = Array.isArray(body.bannedTerms);
      const explicitBanned = hasExplicitBanned
        ? (body.bannedTerms as unknown[])
            .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
            .map((t) => t.trim().slice(0, 60))
        : extractBannedTermsFromPetPeeves(nextPetPeeves);

      const finalBanned =
        hasExplicitBanned || typeof body.starterAnswers?.petPeeves === 'string'
          ? Array.from(new Set(explicitBanned)).slice(0, 24)
          : currentProfile.bannedTerms;

      const fieldsChanged =
        nextStarter.primaryNiche !== adaptive.starterAnswers.primaryNiche ||
        nextStarter.targetReader !== adaptive.starterAnswers.targetReader ||
        nextStarter.petPeeves !== adaptive.starterAnswers.petPeeves ||
        nextDimensions.hookStyle !== adaptive.dimensions.hookStyle ||
        nextDimensions.stanceSkepticism !== adaptive.dimensions.stanceSkepticism ||
        nextDimensions.structureCadence !== adaptive.dimensions.structureCadence ||
        nextDimensions.tabooBoundaries !== adaptive.dimensions.tabooBoundaries ||
        JSON.stringify(finalBanned) !== JSON.stringify(currentProfile.bannedTerms);

      const resolvedStyleSummary = fieldsChanged
        ? buildStyleSummaryFallback(nextStarter, nextDimensions, finalBanned)
        : adaptive.styleSummary.trim() ||
          buildStyleSummaryFallback(nextStarter, nextDimensions, finalBanned);

      const nextAdaptive: AdaptiveVoiceProfileJson = {
        ...adaptive,
        starterAnswers: nextStarter,
        dimensions: nextDimensions,
        styleSummary: resolvedStyleSummary,
        liveSamplePost: fieldsChanged ? '' : adaptive.liveSamplePost,
      };

      const nextName = deriveVoiceProfileName(nextStarter.primaryNiche, currentProfile.name);

      const saved = await persistVoicePatch(auth, currentProfile, {
        name: nextName,
        bannedTerms: finalBanned,
        ...(action === 'sync' ? { voiceLocked: false } : {}),
        voiceProfileJson: nextAdaptive,
      });

      return NextResponse.json({ ok: true, ...saved });
    }

    // 5. Approve & Lock Voice
    if (action === 'lock') {
      const nextPetPeeves =
        typeof body.starterAnswers?.petPeeves === 'string'
          ? body.starterAnswers.petPeeves.trim().slice(0, 400)
          : adaptive.starterAnswers.petPeeves;

      const nextStarter = {
        primaryNiche:
          typeof body.starterAnswers?.primaryNiche === 'string'
            ? body.starterAnswers.primaryNiche.trim().slice(0, 240)
            : adaptive.starterAnswers.primaryNiche,
        targetReader:
          typeof body.starterAnswers?.targetReader === 'string'
            ? body.starterAnswers.targetReader.trim().slice(0, 240)
            : adaptive.starterAnswers.targetReader,
        petPeeves: nextPetPeeves,
      };

      const nextDimensions = {
        hookStyle:
          typeof body.dimensions?.hookStyle === 'string'
            ? body.dimensions.hookStyle.trim().slice(0, 240)
            : adaptive.dimensions.hookStyle,
        stanceSkepticism:
          typeof body.dimensions?.stanceSkepticism === 'string'
            ? body.dimensions.stanceSkepticism.trim().slice(0, 240)
            : adaptive.dimensions.stanceSkepticism,
        structureCadence:
          typeof body.dimensions?.structureCadence === 'string'
            ? body.dimensions.structureCadence.trim().slice(0, 240)
            : adaptive.dimensions.structureCadence,
        tabooBoundaries:
          typeof body.dimensions?.tabooBoundaries === 'string'
            ? body.dimensions.tabooBoundaries.trim().slice(0, 240)
            : adaptive.dimensions.tabooBoundaries,
      };

      const hasExplicitBanned = Array.isArray(body.bannedTerms);
      const explicitBanned = hasExplicitBanned
        ? (body.bannedTerms as unknown[])
            .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
            .map((t) => t.trim().slice(0, 60))
        : extractBannedTermsFromPetPeeves(nextPetPeeves);

      const finalBanned =
        hasExplicitBanned || typeof body.starterAnswers?.petPeeves === 'string'
          ? Array.from(new Set(explicitBanned)).slice(0, 24)
          : currentProfile.bannedTerms;

      const fieldsChanged =
        nextStarter.primaryNiche !== adaptive.starterAnswers.primaryNiche ||
        nextStarter.targetReader !== adaptive.starterAnswers.targetReader ||
        nextStarter.petPeeves !== adaptive.starterAnswers.petPeeves ||
        nextDimensions.hookStyle !== adaptive.dimensions.hookStyle ||
        nextDimensions.stanceSkepticism !== adaptive.dimensions.stanceSkepticism ||
        nextDimensions.structureCadence !== adaptive.dimensions.structureCadence ||
        nextDimensions.tabooBoundaries !== adaptive.dimensions.tabooBoundaries ||
        JSON.stringify(finalBanned) !== JSON.stringify(currentProfile.bannedTerms);

      const resolvedStyleSummary = fieldsChanged
        ? buildStyleSummaryFallback(nextStarter, nextDimensions, finalBanned)
        : adaptive.styleSummary.trim() ||
          buildStyleSummaryFallback(nextStarter, nextDimensions, finalBanned);

      const nextAdaptive: AdaptiveVoiceProfileJson = {
        ...adaptive,
        starterAnswers: nextStarter,
        dimensions: nextDimensions,
        styleSummary: resolvedStyleSummary,
        liveSamplePost: fieldsChanged ? '' : adaptive.liveSamplePost,
      };

      const nextName = deriveVoiceProfileName(nextStarter.primaryNiche, currentProfile.name);

      const saved = await persistVoicePatch(auth, currentProfile, {
        name: nextName,
        bannedTerms: finalBanned,
        voiceLocked: true,
        voiceConfidence: Math.max(currentProfile.voiceConfidence, VOICE_CONFIDENCE_THRESHOLD),
        voiceProfileJson: nextAdaptive,
      });
      return NextResponse.json({ ok: true, ...saved });
    }

    // 6. Non-destructive Adjust Tone (unlocks for recalibration, logs telemetry, no weekly wall)
    if (action === 'unlock') {
      await recordUsageLog(auth.workspaceId, {
        userId: auth.ctx?.userId ?? null,
        actionType: 'voice_tone_adjust',
        model: null,
        tokensIn: 0,
        tokensOut: 0,
        estimatedCost: 0,
      });
      const saved = await persistVoicePatch(auth, currentProfile, {
        voiceLocked: false,
      });
      return NextResponse.json({ ok: true, ...saved });
    }

    // Legacy fallback: calibrateVoiceFromSamples when samplesText provided without action
    const samplesText =
      typeof body.samplesText === 'string' ? body.samplesText.trim() : '';
    if (samplesText.length < 40) {
      return NextResponse.json(
        { error: 'Paste at least 40 characters of your own writing to calibrate your voice.' },
        { status: 400 }
      );
    }

    const calibration = await calibrateVoiceFromSamples(samplesText, currentProfile);

    const usageEntry = await recordUsageLog(auth.workspaceId, {
      userId: auth.ctx?.userId ?? null,
      actionType: 'voice_calibration',
      model: calibration.usage.model,
      tokensIn: calibration.usage.tokensIn,
      tokensOut: calibration.usage.tokensOut,
      thoughtTokens: calibration.usage.thoughtTokens ?? 0,
      durationMs: calibration.usage.durationMs ?? 0,
    });
    const telemetry = buildCycleTelemetry({
      actionType: 'voice_calibration',
      label: 'Voice Calibration',
      model: calibration.usage.model,
      durationMs: calibration.usage.durationMs ?? 0,
      tokensIn: calibration.usage.tokensIn,
      tokensOut: calibration.usage.tokensOut,
      thoughtTokens: calibration.usage.thoughtTokens ?? 0,
      groundingQueries: 0,
    });

    const saved = await persistVoicePatch(auth, currentProfile, {
      name: calibration.profileName,
      sliders: calibration.sliders,
      sampleExcerptsToSave: [
        ...calibration.keepLines.map((line) => ({ excerpt: line, sentiment: 'KEEP' as const })),
        { excerpt: samplesText.slice(0, 480), sentiment: 'SAMPLE' as const },
      ],
    });

    return NextResponse.json({ ok: true, usageEntry, telemetry, ...saved });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to calibrate voice.';
    const status = resolveProxySafeErrorStatus(request, 500);
    return NextResponse.json({ error: message }, { status });
  }
}
