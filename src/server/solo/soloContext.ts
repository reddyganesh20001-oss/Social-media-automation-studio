import crypto from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import {
  extractSessionToken,
  isSafeCookieMutation,
  resolveWorkspaceContext,
} from '@/lib/auth/session';
import {
  hasPhase1Schema,
  hasVoiceCalibrationSchema,
  isDatabaseConfigured,
  withWorkspaceTx,
  type WorkspaceTxClient,
} from '@/lib/db/prisma';
import type {
  AdaptiveVoiceProfileJson,
  CalibrationQuestionAnswer,
  MediaAssetRecord,
  PreviewPlatformId,
  SoloBriefRecord,
  SoloDraftRecord,
  SoloSourceRecord,
  VoiceDimensionKey,
  VoiceProfileRecord,
  VoiceSliders,
} from '@/shared/contracts';
import {
  decodeStructuredBriefColumns,
  encodeStructuredBriefColumns,
} from './briefEncoding';
import {
  buildDefaultAdaptiveVoiceJson,
  buildDefaultVoiceProfile,
  DEFAULT_VOICE_SLIDERS,
  hasCalibratedVoiceProfile,
} from './voiceDefaults';

type SoloWorkspaceContext = NonNullable<Awaited<ReturnType<typeof resolveWorkspaceContext>>>;

export async function authorizeSoloRequest(
  request: Request,
  isMutation: boolean
): Promise<
  | {
      ok: true;
      dbEnabled: boolean;
      phase1Ready: boolean;
      workspaceId: string;
      ctx: SoloWorkspaceContext | null;
    }
  | { ok: false; response: NextResponse }
> {
  if (isMutation) {
    const tokenInfo = extractSessionToken(request);
    if (tokenInfo?.authSource === 'cookie' && !isSafeCookieMutation(request)) {
      return {
        ok: false,
        response: NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 }),
      };
    }
  }

  const dbEnabled = isDatabaseConfigured();
  if (!dbEnabled) {
    return {
      ok: true,
      dbEnabled: false,
      phase1Ready: false,
      workspaceId: 'ws_default_local',
      ctx: null,
    };
  }

  const ctx = await resolveWorkspaceContext(request);
  if (!ctx) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Authentication required to access workspace.' },
        { status: 401 }
      ),
    };
  }

  const [phase1Ready] = await Promise.all([
    hasPhase1Schema(),
    hasVoiceCalibrationSchema(),
  ]);
  return { ok: true, dbEnabled: true, phase1Ready, workspaceId: ctx.workspaceId, ctx };
}

function parseSliders(jsonVal: unknown): VoiceSliders {
  if (!jsonVal || typeof jsonVal !== 'object') return { ...DEFAULT_VOICE_SLIDERS };
  const raw = jsonVal as Partial<VoiceSliders>;
  const clamp = (v: unknown, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : fb;
  return {
    directness: clamp(raw.directness, DEFAULT_VOICE_SLIDERS.directness),
    technicalDepth: clamp(raw.technicalDepth, DEFAULT_VOICE_SLIDERS.technicalDepth),
    warmth: clamp(raw.warmth, DEFAULT_VOICE_SLIDERS.warmth),
    punchiness: clamp(raw.punchiness, DEFAULT_VOICE_SLIDERS.punchiness),
  };
}

function parseBannedTerms(jsonVal: unknown): string[] {
  if (!Array.isArray(jsonVal)) return [];
  return jsonVal.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
}

const ADAPTIVE_META_ID = '__adaptive_voice_v1__';

export function parseAdaptiveVoiceJson(jsonVal: unknown): AdaptiveVoiceProfileJson {
  const base = buildDefaultAdaptiveVoiceJson();
  if (!jsonVal || typeof jsonVal !== 'object') return base;
  const raw = jsonVal as Partial<AdaptiveVoiceProfileJson>;
  const validDimKeys: VoiceDimensionKey[] = [
    'hook_style',
    'stance_skepticism',
    'structure_cadence',
    'taboo_boundaries',
  ];
  return {
    starterAnswers: {
      primaryNiche:
        typeof raw.starterAnswers?.primaryNiche === 'string' ? raw.starterAnswers.primaryNiche : '',
      targetReader:
        typeof raw.starterAnswers?.targetReader === 'string' ? raw.starterAnswers.targetReader : '',
      petPeeves:
        typeof raw.starterAnswers?.petPeeves === 'string' ? raw.starterAnswers.petPeeves : '',
    },
    pastPostsCount:
      typeof raw.pastPostsCount === 'number' && Number.isFinite(raw.pastPostsCount)
        ? Math.max(0, Math.round(raw.pastPostsCount))
        : 0,
    ingestionMode:
      raw.ingestionMode === 'paste' ||
      raw.ingestionMode === 'file' ||
      raw.ingestionMode === 'clipboard' ||
      raw.ingestionMode === 'skipped'
        ? raw.ingestionMode
        : 'none',
    dimensions: {
      hookStyle: typeof raw.dimensions?.hookStyle === 'string' ? raw.dimensions.hookStyle : '',
      stanceSkepticism:
        typeof raw.dimensions?.stanceSkepticism === 'string'
          ? raw.dimensions.stanceSkepticism
          : '',
      structureCadence:
        typeof raw.dimensions?.structureCadence === 'string'
          ? raw.dimensions.structureCadence
          : '',
      tabooBoundaries:
        typeof raw.dimensions?.tabooBoundaries === 'string' ? raw.dimensions.tabooBoundaries : '',
    },
    resolvedDimensions: Array.isArray(raw.resolvedDimensions)
      ? raw.resolvedDimensions.filter((d): d is VoiceDimensionKey =>
          validDimKeys.includes(d as VoiceDimensionKey)
        )
      : [],
    styleSummary: typeof raw.styleSummary === 'string' ? raw.styleSummary : '',
    sampleTopic: typeof raw.sampleTopic === 'string' ? raw.sampleTopic : '',
    liveSamplePost: typeof raw.liveSamplePost === 'string' ? raw.liveSamplePost : '',
    chatTurns: Array.isArray(raw.chatTurns)
      ? raw.chatTurns
          .filter(
            (t) =>
              t &&
              typeof t === 'object' &&
              (t.role === 'assistant' || t.role === 'user') &&
              typeof t.content === 'string'
          )
          .slice(0, 20)
      : [],
    turnCount:
      typeof raw.turnCount === 'number' && Number.isFinite(raw.turnCount)
        ? Math.max(0, Math.round(raw.turnCount))
        : 0,
  };
}

function parseCalibrationAnswers(jsonVal: unknown): CalibrationQuestionAnswer[] {
  if (!Array.isArray(jsonVal)) return [];
  return jsonVal
    .filter(
      (x): x is CalibrationQuestionAnswer =>
        Boolean(x) &&
        typeof x === 'object' &&
        typeof (x as CalibrationQuestionAnswer).id === 'string' &&
        (x as CalibrationQuestionAnswer).id !== ADAPTIVE_META_ID &&
        typeof (x as CalibrationQuestionAnswer).prompt === 'string'
    )
    .map((x) => ({
      id: x.id,
      prompt: x.prompt,
      answer: typeof x.answer === 'string' ? x.answer : '',
    }));
}

function extractFallbackAdaptiveMeta(jsonVal: unknown): {
  voiceLocked: boolean;
  voiceConfidence: number;
  voiceProfileJson: AdaptiveVoiceProfileJson;
} | null {
  if (!Array.isArray(jsonVal)) return null;
  const entry = jsonVal.find(
    (x) =>
      x &&
      typeof x === 'object' &&
      (x as { id?: unknown }).id === ADAPTIVE_META_ID &&
      typeof (x as { answer?: unknown }).answer === 'string'
  ) as { answer: string } | undefined;
  if (!entry) return null;
  try {
    const parsed = JSON.parse(entry.answer) as {
      voiceLocked?: unknown;
      voiceConfidence?: unknown;
      voiceProfileJson?: unknown;
    };
    return {
      voiceLocked: Boolean(parsed.voiceLocked),
      voiceConfidence:
        typeof parsed.voiceConfidence === 'number' && Number.isFinite(parsed.voiceConfidence)
          ? Math.max(0, Math.min(100, Math.round(parsed.voiceConfidence)))
          : 0,
      voiceProfileJson: parseAdaptiveVoiceJson(parsed.voiceProfileJson),
    };
  } catch {
    return null;
  }
}

export function attachAdaptiveMetaToAnswers(
  answers: CalibrationQuestionAnswer[],
  meta: {
    voiceLocked: boolean;
    voiceConfidence: number;
    voiceProfileJson: AdaptiveVoiceProfileJson;
  }
): Array<Record<string, string>> {
  const clean = answers
    .filter((a) => a.id !== ADAPTIVE_META_ID)
    .map((a) => ({ id: a.id, prompt: a.prompt, answer: a.answer }));
  clean.push({
    id: ADAPTIVE_META_ID,
    prompt: '__meta__',
    answer: JSON.stringify(meta),
  });
  return clean;
}

export async function updateWorkspaceVoiceProfileTx(
  tx: WorkspaceTxClient,
  profileId: string,
  data: {
    name?: string;
    sliders?: VoiceSliders;
    bannedTerms?: string[];
    calibrationAnswers?: CalibrationQuestionAnswer[];
    voiceLocked?: boolean;
    voiceConfidence?: number;
    voiceProfileJson?: AdaptiveVoiceProfileJson;
  },
  existingAnswers?: CalibrationQuestionAnswer[]
): Promise<void> {
  const has0003 = await hasVoiceCalibrationSchema(tx);
  if (has0003) {
    await tx.voiceProfile.update({
      where: { id: profileId },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.sliders !== undefined
          ? { slidersJson: data.sliders as unknown as Record<string, number> }
          : {}),
        ...(data.bannedTerms !== undefined ? { bannedTermsJson: data.bannedTerms } : {}),
        ...(data.calibrationAnswers !== undefined
          ? {
              calibrationAnswersJson: data.calibrationAnswers as unknown as Array<
                Record<string, string>
              >,
            }
          : {}),
        ...(data.voiceLocked !== undefined ? { voiceLocked: data.voiceLocked } : {}),
        ...(data.voiceConfidence !== undefined ? { voiceConfidence: data.voiceConfidence } : {}),
        ...(data.voiceProfileJson !== undefined
          ? { voiceProfileJson: data.voiceProfileJson as unknown as Prisma.InputJsonValue }
          : {}),
      },
    });
    return;
  }

  // Fallback for 0002-only DBs before 0003 migration is executed
  const baseAnswers = data.calibrationAnswers ?? existingAnswers ?? [];
  const nextAnswersPayload =
    data.voiceProfileJson !== undefined ||
    data.voiceLocked !== undefined ||
    data.voiceConfidence !== undefined
      ? attachAdaptiveMetaToAnswers(baseAnswers, {
          voiceLocked: data.voiceLocked ?? false,
          voiceConfidence: data.voiceConfidence ?? 0,
          voiceProfileJson: data.voiceProfileJson ?? buildDefaultAdaptiveVoiceJson(),
        })
      : (baseAnswers as unknown as Array<Record<string, string>>);

  await tx.voiceProfile.update({
    where: { id: profileId },
    data: {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.sliders !== undefined
        ? { slidersJson: data.sliders as unknown as Record<string, number> }
        : {}),
      ...(data.bannedTerms !== undefined ? { bannedTermsJson: data.bannedTerms } : {}),
      calibrationAnswersJson: nextAnswersPayload,
    },
    select: { id: true },
  });
}

export async function ensureWorkspaceVoiceProfileTx(
  tx: WorkspaceTxClient,
  workspaceId: string
): Promise<VoiceProfileRecord> {
  const has0003 = await hasVoiceCalibrationSchema(tx);

  if (has0003) {
    let profile = await tx.voiceProfile.findFirst({
      where: { workspaceId },
      orderBy: { updatedAt: 'desc' },
      include: {
        examples: {
          orderBy: { createdAt: 'desc' },
          take: 25,
        },
      },
    });

    if (!profile) {
      const created = await tx.voiceProfile.create({
        data: {
          workspaceId,
          name: 'Personal Voice',
          slidersJson: DEFAULT_VOICE_SLIDERS as unknown as Record<string, number>,
          bannedTermsJson: [],
          calibrationAnswersJson: [],
          voiceProfileJson: buildDefaultAdaptiveVoiceJson() as unknown as Prisma.InputJsonValue,
          voiceLocked: false,
          voiceConfidence: 0,
        },
      });

      profile = await tx.voiceProfile.findUniqueOrThrow({
        where: { id: created.id },
        include: {
          examples: {
            orderBy: { createdAt: 'desc' },
            take: 25,
          },
        },
      });
    }

    return {
      id: profile.id,
      name: profile.name,
      sliders: parseSliders(profile.slidersJson),
      bannedTerms: parseBannedTerms(profile.bannedTermsJson),
      calibrationAnswers: parseCalibrationAnswers(profile.calibrationAnswersJson),
      examples: profile.examples.map((ex) => ({
        id: ex.id,
        excerpt: ex.excerpt,
        sentiment: ex.sentiment,
        createdAtIso: ex.createdAt.toISOString(),
      })),
      voiceLocked: Boolean(profile.voiceLocked),
      voiceConfidence:
        typeof profile.voiceConfidence === 'number'
          ? Math.max(0, Math.min(100, profile.voiceConfidence))
          : 0,
      voiceProfileJson: parseAdaptiveVoiceJson(profile.voiceProfileJson),
      updatedAtIso: profile.updatedAt.toISOString(),
    };
  }

  // Safe query omitting 0003 columns when 0003 migration has not been run yet
  const safeSelect = {
    id: true,
    name: true,
    slidersJson: true,
    bannedTermsJson: true,
    calibrationAnswersJson: true,
    updatedAt: true,
    examples: {
      orderBy: { createdAt: 'desc' as const },
      take: 25,
    },
  };

  let profile = await tx.voiceProfile.findFirst({
    where: { workspaceId },
    orderBy: { updatedAt: 'desc' },
    select: safeSelect,
  });

  if (!profile) {
    const createdId = crypto.randomUUID();
    const slidersPayload = JSON.stringify(DEFAULT_VOICE_SLIDERS);
    await tx.$executeRaw`
      INSERT INTO public.voice_profiles (
        id, workspace_id, name, sliders_json, banned_terms_json, calibration_answers_json, created_at, updated_at
      ) VALUES (
        ${createdId},
        ${workspaceId},
        ${'Personal Voice'},
        ${slidersPayload}::jsonb,
        ${'[]'}::jsonb,
        ${'[]'}::jsonb,
        NOW(),
        NOW()
      )
    `;

    profile = await tx.voiceProfile.findUniqueOrThrow({
      where: { id: createdId },
      select: safeSelect,
    });
  }

  const fallbackMeta = extractFallbackAdaptiveMeta(profile.calibrationAnswersJson);

  return {
    id: profile.id,
    name: profile.name,
    sliders: parseSliders(profile.slidersJson),
    bannedTerms: parseBannedTerms(profile.bannedTermsJson),
    calibrationAnswers: parseCalibrationAnswers(profile.calibrationAnswersJson),
    examples: profile.examples.map((ex) => ({
      id: ex.id,
      excerpt: ex.excerpt,
      sentiment: ex.sentiment,
      createdAtIso: ex.createdAt.toISOString(),
    })),
    voiceLocked: fallbackMeta?.voiceLocked ?? false,
    voiceConfidence: fallbackMeta?.voiceConfidence ?? 0,
    voiceProfileJson: fallbackMeta?.voiceProfileJson ?? buildDefaultAdaptiveVoiceJson(),
    updatedAtIso: profile.updatedAt.toISOString(),
  };
}

export function isMissingPhase1SchemaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const anyErr = err as { code?: unknown; message?: unknown; cause?: unknown };
  const code = typeof anyErr.code === 'string' ? anyErr.code : '';
  const msg = typeof anyErr.message === 'string' ? anyErr.message : '';
  if (['P2021', 'P2022', '42P01', '42703', '42809'].includes(code)) {
    return true;
  }
  return /does not exist|P2021|P2022|42P01|42703|42809|WITHIN GROUP is required/i.test(msg);
}

export async function resolveActiveVoiceProfile(
  dbEnabled: boolean,
  workspaceId: string,
  clientFallback?: VoiceProfileRecord | null
): Promise<VoiceProfileRecord> {
  if (!dbEnabled || !(await hasPhase1Schema())) {
    return clientFallback ?? buildDefaultVoiceProfile(workspaceId);
  }
  try {
    const dbProfile = await withWorkspaceTx(workspaceId, (tx) =>
      ensureWorkspaceVoiceProfileTx(tx, workspaceId)
    );
    if (
      !hasCalibratedVoiceProfile(dbProfile) &&
      clientFallback &&
      hasCalibratedVoiceProfile(clientFallback)
    ) {
      return clientFallback;
    }
    return dbProfile;
  } catch (err) {
    if (isMissingPhase1SchemaError(err)) {
      return clientFallback ?? buildDefaultVoiceProfile(workspaceId);
    }
    throw err;
  }
}

export function mapPreviewPlatform(raw: unknown): PreviewPlatformId {
  switch (raw) {
    case 'linkedin':
    case 'x_free':
    case 'x_premium':
    case 'threads':
    case 'instagram':
      return raw;
    default:
      return 'linkedin';
  }
}

export function serializeSoloSource(row: {
  id: string;
  kind: 'FAVORITE_LINK' | 'SUGGESTED_CARD' | 'MANUAL_PASTE' | 'MEDIA';
  url: string | null;
  title: string;
  createdAt: Date;
  extracts: Array<{
    status: 'READY' | 'BLOCKED_FALLBACK' | 'NEEDS_PASTE';
    rawText: string;
  }>;
}): SoloSourceRecord {
  const latest = row.extracts[0];
  return {
    id: row.id,
    kind: row.kind,
    url: row.url,
    title: row.title,
    status: latest?.status ?? 'NEEDS_PASTE',
    rawText: latest?.rawText ?? '',
    createdAtIso: row.createdAt.toISOString(),
  };
}

export { encodeStructuredBriefColumns, decodeStructuredBriefColumns };

export function serializeSoloBrief(row: {
  id: string;
  sourceId: string;
  takeaway: string;
  angle: string;
  focusNote: string | null;
  status: 'DRAFT' | 'APPROVED';
  createdAt: Date;
}): SoloBriefRecord {
  const decoded = decodeStructuredBriefColumns(row);
  return {
    id: row.id,
    sourceId: row.sourceId,
    takeaway: decoded.takeaway,
    angle: decoded.angle,
    focusNote: decoded.focusNote,
    breakdown: decoded.breakdown,
    editorAnswers: decoded.editorAnswers,
    status: row.status,
    createdAtIso: row.createdAt.toISOString(),
  };
}

export function serializeMediaAsset(row: {
  id: string;
  sourceId: string | null;
  draftId: string | null;
  mediaType: 'IMAGE' | 'AUDIO' | 'VIDEO';
  storageRef: string;
  contextNote: string | null;
  createdAt: Date;
}): MediaAssetRecord {
  return {
    id: row.id,
    sourceId: row.sourceId,
    draftId: row.draftId,
    mediaType: row.mediaType,
    storageRef: row.storageRef,
    contextNote: row.contextNote ?? '',
    createdAtIso: row.createdAt.toISOString(),
  };
}

export function serializeSoloDraft(row: {
  id: string;
  briefId: string;
  voiceProfileId: string | null;
  platform: string;
  body: string;
  version: number;
  stage: 'DRAFT' | 'IN_REVIEW' | 'CHANGES_REQUESTED' | 'APPROVED';
  updatedAt: Date;
  mediaAssets?: Array<{
    id: string;
    sourceId: string | null;
    draftId: string | null;
    mediaType: 'IMAGE' | 'AUDIO' | 'VIDEO';
    storageRef: string;
    contextNote: string | null;
    createdAt: Date;
  }>;
}): SoloDraftRecord {
  const media = row.mediaAssets?.[0];
  return {
    id: row.id,
    briefId: row.briefId,
    voiceProfileId: row.voiceProfileId,
    platform: mapPreviewPlatform(row.platform),
    body: row.body,
    version: row.version,
    stage: row.stage,
    mediaAsset: media ? serializeMediaAsset(media) : null,
    updatedAtIso: row.updatedAt.toISOString(),
  };
}
