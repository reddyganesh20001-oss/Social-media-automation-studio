import crypto from 'node:crypto';
import type { Prisma, SocialPlatform } from '@prisma/client';
import type {
  CarouselBlueprint,
  ExtractedContent,
  LinkedInPostPayload,
  ThreadsPostPayload,
  XPostPayload,
} from '@/shared/contracts';
import { hasChatAndComplianceSchema, withWorkspaceTx } from '@/lib/db/prisma';

type GeneratedPayload = XPostPayload | ThreadsPostPayload | LinkedInPostPayload;

function toPrismaPlatform(platform: GeneratedPayload['platform']): SocialPlatform {
  if (platform === 'x') return 'X';
  if (platform === 'threads') return 'THREADS';
  return 'LINKEDIN';
}

/**
 * Persists SocialDraft, optional LinkedIn Carousel (with denormalized workspace_id),
 * and TelemetryLog inside a single sub-50ms RLS-scoped workspace transaction.
 * MUST only be called AFTER Gemini generation + QualityGate finish (zero DB connection held during LLM).
 */
export async function persistGeneratedDraft(params: {
  workspaceId: string;
  extracted: ExtractedContent;
  payload: GeneratedPayload;
  runId?: string;
}): Promise<{ draftId: string; carouselId?: string }> {
  const { workspaceId, extracted, payload } = params;
  const runId = params.runId?.trim() || crypto.randomUUID();
  const prismaPlatform = toPrismaPlatform(payload.platform);

  return withWorkspaceTx(workspaceId, async (tx) => {
    const replyLink =
      payload.platform === 'linkedin'
        ? payload.first_comment_link
        : payload.reply_link || null;

    const topicTag = payload.platform === 'threads' ? payload.topic_tag : null;
    const mediaPrompt =
      payload.platform === 'linkedin'
        ? payload.carousel_pack
          ? `7-slide 4:5 PDF carousel: ${payload.carousel_pack.document_title}`
          : 'LinkedIn text post (no carousel attached)'
        : payload.media_prompt_or_notes;

    const verifiedArticle =
      extracted.articleId && extracted.articleId.trim()
        ? await tx.article.findFirst({
            where: { id: extracted.articleId.trim(), workspaceId },
            select: { id: true },
          })
        : null;
    const safeArticleId = verifiedArticle?.id ?? null;

    const complianceReady = await hasChatAndComplianceSchema(tx);
    let draftId: string;

    if (complianceReady) {
      const draft = await tx.socialDraft.create({
        data: {
          workspaceId,
          articleId: safeArticleId,
          platform: prismaPlatform,
          status: 'DRAFT',
          postBody: payload.post,
          replyLink,
          topicTag,
          mediaPrompt,
          modelUsed: payload.meta.model,
          passedQualityGate: payload.meta.passedQualityGate,
          repairAttempted: payload.meta.repairAttempted,
          gateViolationsJson: payload.meta.violations as unknown as Prisma.InputJsonValue,
        },
        select: { id: true },
      });
      draftId = draft.id;
    } else {
      draftId = crypto.randomUUID();
      await tx.$executeRaw`
        INSERT INTO public.social_drafts (
          id, workspace_id, article_id, platform, status, post_body,
          reply_link, topic_tag, media_prompt, model_used,
          passed_quality_gate, repair_attempted, gate_violations_json,
          created_at, updated_at
        ) VALUES (
          ${draftId},
          ${workspaceId},
          ${safeArticleId},
          ${prismaPlatform}::"SocialPlatform",
          'DRAFT'::"DraftStatus",
          ${payload.post},
          ${replyLink},
          ${topicTag},
          ${mediaPrompt},
          ${payload.meta.model},
          ${payload.meta.passedQualityGate},
          ${payload.meta.repairAttempted},
          ${JSON.stringify(payload.meta.violations)}::jsonb,
          NOW(),
          NOW()
        )
      `;
    }

    const draft = { id: draftId };

    let carouselId: string | undefined;
    if (payload.platform === 'linkedin' && payload.carousel_pack) {
      const carousel = await tx.carousel.create({
        data: {
          workspaceId,
          draftId: draft.id,
          documentTitle: payload.carousel_pack.document_title,
          aspectRatio: payload.carousel_pack.aspect_ratio,
          themeJson: payload.carousel_pack.theme as unknown as Prisma.InputJsonValue,
          slidesJson: payload.carousel_pack.slides as unknown as Prisma.InputJsonValue,
          slideCount: payload.carousel_pack.slides.length,
        },
        select: { id: true },
      });
      carouselId = carousel.id;
    }

    await tx.telemetryLog.create({
      data: {
        workspaceId,
        runId,
        platform: prismaPlatform,
        model: payload.meta.model,
        extractLatencyMs: extracted.extractLatencyMs,
        genLatencyMs: payload.meta.latencyMs,
        repairAttempted: payload.meta.repairAttempted,
        degraded: payload.meta.degraded,
        errorCode: payload.meta.errorCode ?? null,
      },
    });

    return { draftId: draft.id, carouselId };
  });
}

export async function persistCarouselForDraft(params: {
  workspaceId: string;
  draftId: string;
  carouselPack: CarouselBlueprint;
}): Promise<{ carouselId?: string }> {
  const { workspaceId, draftId, carouselPack } = params;
  return withWorkspaceTx(workspaceId, async (tx) => {
    const draft = await tx.socialDraft.findFirst({
      where: { id: draftId, workspaceId },
      select: { id: true },
    });
    if (!draft) return {};

    await tx.socialDraft.update({
      where: { id: draft.id },
      data: {
        mediaPrompt: `7-slide 4:5 PDF carousel: ${carouselPack.document_title}`,
      },
    });

    const saved = await tx.carousel.upsert({
      where: { draftId: draft.id },
      update: {
        documentTitle: carouselPack.document_title,
        aspectRatio: carouselPack.aspect_ratio,
        themeJson: carouselPack.theme as unknown as Prisma.InputJsonValue,
        slidesJson: carouselPack.slides as unknown as Prisma.InputJsonValue,
        slideCount: carouselPack.slides.length,
      },
      create: {
        workspaceId,
        draftId: draft.id,
        documentTitle: carouselPack.document_title,
        aspectRatio: carouselPack.aspect_ratio,
        themeJson: carouselPack.theme as unknown as Prisma.InputJsonValue,
        slidesJson: carouselPack.slides as unknown as Prisma.InputJsonValue,
        slideCount: carouselPack.slides.length,
      },
      select: { id: true },
    });

    return { carouselId: saved.id };
  });
}
