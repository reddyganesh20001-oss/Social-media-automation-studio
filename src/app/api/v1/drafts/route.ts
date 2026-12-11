import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import type { DraftStatus as PrismaDraftStatus, Prisma } from '@prisma/client';
import type { CarouselBlueprint, DraftStatus, PlatformId } from '@/shared/contracts';
import {
  hasChatAndComplianceSchema,
  isDatabaseConfigured,
  withWorkspaceTx,
} from '@/lib/db/prisma';
import {
  extractSessionToken,
  isSafeCookieMutation,
  resolveWorkspaceContext,
} from '@/lib/auth/session';
import {
  getDraftSelect,
  mapDraftRowToRecord,
  toPrismaPlatform,
} from '@/server/drafts/draftMapper';
import { encodeDraftMediaPrompt } from '@/server/media/draftMediaLink';
import { validateHttpUrlFormat } from '@/shared/linkValidation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    if (!isDatabaseConfigured()) {
      return NextResponse.json({ ok: true, drafts: [] });
    }

    const workspaceCtx = await resolveWorkspaceContext(request);
    if (!workspaceCtx) {
      return NextResponse.json(
        { error: 'Authentication required to load workspace drafts.' },
        { status: 401 }
      );
    }

    const complianceReady = await hasChatAndComplianceSchema();

    const rows = await withWorkspaceTx(workspaceCtx.workspaceId, async (tx) => {
      return tx.socialDraft.findMany({
        where: { workspaceId: workspaceCtx.workspaceId },
        select: getDraftSelect(complianceReady),
        orderBy: { updatedAt: 'desc' },
        take: 100,
      });
    });

    return NextResponse.json({
      ok: true,
      drafts: rows.map(mapDraftRowToRecord),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to load drafts.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const tokenInfo = extractSessionToken(request);
    if (tokenInfo?.authSource === 'cookie' && !isSafeCookieMutation(request)) {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
    }

    if (!isDatabaseConfigured()) {
      return NextResponse.json(
        { error: 'Database is not configured; drafts stay in local preview storage.' },
        { status: 400 }
      );
    }

    const workspaceCtx = await resolveWorkspaceContext(request);
    if (!workspaceCtx) {
      return NextResponse.json(
        { error: 'Authentication required to save drafts.' },
        { status: 401 }
      );
    }

    if (workspaceCtx.role === 'REVIEWER') {
      return NextResponse.json(
        { error: 'Reviewers cannot create or modify drafts; ask a Creator or Admin.' },
        { status: 403 }
      );
    }

    const body = (await request.json().catch(() => null)) as {
      id?: unknown;
      articleId?: unknown;
      platform?: unknown;
      status?: unknown;
      post?: unknown;
      replyLink?: unknown;
      topicTag?: unknown;
      mediaPrompt?: unknown;
      imageAsset?: unknown;
      carouselPack?: unknown;
      syntheticMediaDisclosure?: unknown;
      disclosureLabel?: unknown;
    } | null;

    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const platform = body.platform as PlatformId;
    if (platform !== 'x' && platform !== 'threads' && platform !== 'linkedin') {
      return NextResponse.json({ error: 'Invalid platform.' }, { status: 400 });
    }

    const postBody = typeof body.post === 'string' ? body.post.trim() : '';
    if (!postBody) {
      return NextResponse.json({ error: 'Draft post body is required.' }, { status: 400 });
    }

    const requestedStatus: DraftStatus =
      body.status === 'IN_REVIEW' ? 'IN_REVIEW' : 'DRAFT';

    const existingDraftId =
      typeof body.id === 'string' && body.id.trim() && !body.id.startsWith('draft-')
        ? body.id.trim()
        : undefined;
    const articleId =
      typeof body.articleId === 'string' && body.articleId.trim()
        ? body.articleId.trim()
        : undefined;
    const rawReplyLink = typeof body.replyLink === 'string' ? body.replyLink.trim() : '';
    const replyLinkCheck = validateHttpUrlFormat(rawReplyLink);
    if (!replyLinkCheck.ok) {
      return NextResponse.json({ error: replyLinkCheck.error }, { status: 400 });
    }
    const replyLink = replyLinkCheck.normalizedUrl || null;
    const topicTag = typeof body.topicTag === 'string' ? body.topicTag.trim() : null;
    const rawMediaPrompt = typeof body.mediaPrompt === 'string' ? body.mediaPrompt.trim() : '';
    const imageAsset =
      body.imageAsset && typeof body.imageAsset === 'object'
        ? (body.imageAsset as import('@/shared/contracts').UploadedImageAsset)
        : null;
    const syntheticMediaDisclosure = Boolean(body.syntheticMediaDisclosure);
    const disclosureLabel =
      typeof body.disclosureLabel === 'string' && body.disclosureLabel.trim()
        ? body.disclosureLabel.trim().slice(0, 180)
        : null;

    const complianceReady = await hasChatAndComplianceSchema();
    const mediaPrompt =
      encodeDraftMediaPrompt(
        rawMediaPrompt,
        imageAsset,
        complianceReady
          ? undefined
          : { syntheticMediaDisclosure, disclosureLabel: disclosureLabel || undefined }
      ) || null;
    const carouselPack =
      platform === 'linkedin' && body.carouselPack && typeof body.carouselPack === 'object'
        ? (body.carouselPack as CarouselBlueprint)
        : undefined;

    const saved = await withWorkspaceTx(workspaceCtx.workspaceId, async (tx) => {
      if (existingDraftId) {
        const existing = await tx.socialDraft.findFirst({
          where: { id: existingDraftId, workspaceId: workspaceCtx.workspaceId },
          select: { id: true },
        });
        if (existing) {
          await tx.socialDraft.update({
            where: { id: existing.id },
            data: {
              postBody,
              status: requestedStatus as PrismaDraftStatus,
              replyLink,
              topicTag,
              mediaPrompt,
              ...(complianceReady
                ? { syntheticMediaDisclosure, disclosureLabel }
                : {}),
            },
            select: { id: true },
          });

          if (carouselPack) {
            await tx.carousel.upsert({
              where: { draftId: existing.id },
              update: {
                documentTitle: carouselPack.document_title || 'Editorial Brief',
                aspectRatio: carouselPack.aspect_ratio || '4:5 (1080x1350)',
                themeJson: carouselPack.theme as unknown as Prisma.InputJsonValue,
                slidesJson: carouselPack.slides as unknown as Prisma.InputJsonValue,
                slideCount: Array.isArray(carouselPack.slides) ? carouselPack.slides.length : 7,
              },
              create: {
                workspaceId: workspaceCtx.workspaceId,
                draftId: existing.id,
                documentTitle: carouselPack.document_title || 'Editorial Brief',
                aspectRatio: carouselPack.aspect_ratio || '4:5 (1080x1350)',
                themeJson: carouselPack.theme as unknown as Prisma.InputJsonValue,
                slidesJson: carouselPack.slides as unknown as Prisma.InputJsonValue,
                slideCount: Array.isArray(carouselPack.slides) ? carouselPack.slides.length : 7,
              },
            });
          }

          return tx.socialDraft.findUniqueOrThrow({
            where: { id: existing.id },
            select: getDraftSelect(complianceReady),
          });
        }
      }

      const verifiedArticle = articleId
        ? await tx.article.findFirst({
            where: { id: articleId, workspaceId: workspaceCtx.workspaceId },
            select: { id: true },
          })
        : null;
      const safeArticleId = verifiedArticle?.id ?? null;

      let createdId: string;
      if (complianceReady) {
        const created = await tx.socialDraft.create({
          data: {
            workspaceId: workspaceCtx.workspaceId,
            articleId: safeArticleId,
            platform: toPrismaPlatform(platform),
            status: requestedStatus as PrismaDraftStatus,
            postBody,
            replyLink,
            topicTag,
            mediaPrompt,
            syntheticMediaDisclosure,
            disclosureLabel,
          },
          select: { id: true },
        });
        createdId = created.id;
      } else {
        createdId = crypto.randomUUID();
        const prismaPlatform = toPrismaPlatform(platform);
        await tx.$executeRaw`
          INSERT INTO public.social_drafts (
            id, workspace_id, article_id, platform, status, post_body,
            reply_link, topic_tag, media_prompt, created_at, updated_at
          ) VALUES (
            ${createdId},
            ${workspaceCtx.workspaceId},
            ${safeArticleId},
            ${prismaPlatform}::"SocialPlatform",
            ${requestedStatus}::"DraftStatus",
            ${postBody},
            ${replyLink},
            ${topicTag},
            ${mediaPrompt},
            NOW(),
            NOW()
          )
        `;
      }

      if (carouselPack) {
        await tx.carousel.create({
          data: {
            workspaceId: workspaceCtx.workspaceId,
            draftId: createdId,
            documentTitle: carouselPack.document_title || 'Editorial Brief',
            aspectRatio: carouselPack.aspect_ratio || '4:5 (1080x1350)',
            themeJson: carouselPack.theme as unknown as Prisma.InputJsonValue,
            slidesJson: carouselPack.slides as unknown as Prisma.InputJsonValue,
            slideCount: Array.isArray(carouselPack.slides) ? carouselPack.slides.length : 7,
          },
        });
      }

      return tx.socialDraft.findUniqueOrThrow({
        where: { id: createdId },
        select: getDraftSelect(complianceReady),
      });
    });

    return NextResponse.json({
      ok: true,
      draft: mapDraftRowToRecord(saved),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to save draft.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
