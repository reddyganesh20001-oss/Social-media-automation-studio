import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import type { SocialPlatform } from '@prisma/client';
import type { PlatformId } from '@/shared/contracts';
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
import { buildSignedMediaUrl, computeSignedMediaExpiry } from '@/server/media/mediaSigner';
import { getValidBufferToken } from '@/server/publishing/bufferOAuth';
import { BufferAdapter, LINKEDIN_BUFFER_UTF16_CAP } from '@/server/publishing/bufferGraphQL';
import type { LinkedInDocumentAsset } from '@/server/publishing/publisherAdapter';
import { appendSyntheticMediaDisclosure } from '@/server/compliance/syntheticDisclosure';
import { decodeDraftMediaPrompt } from '@/server/media/draftMediaLink';
import { verifyFirstCommentLink } from '@/server/grounding/linkCheck';
import { validateHttpUrlFormat } from '@/shared/linkValidation';
import { validateScheduledAtInput } from '@/shared/scheduleUtils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

function toPrismaPlatform(platform: PlatformId): SocialPlatform {
  if (platform === 'x') return 'X';
  if (platform === 'threads') return 'THREADS';
  return 'LINKEDIN';
}

interface PublishRequestBody {
  draftId?: string;
  carouselId?: string;
  socialAccountId?: string;
  channelId?: string;
  platform?: PlatformId;
  text?: string;
  mode?: 'publish_now' | 'schedule';
  scheduledAtIso?: string;
  replyLink?: string | null;
  topicTag?: string | null;
  firstComment?: string | null;
  documentTitle?: string;
  imageUrl?: string | null;
  imageAltText?: string | null;
  syntheticMediaDisclosure?: boolean;
  disclosureLabel?: string;
  confirmGatedFirstCommentLink?: boolean;
  idempotencyKey?: string;
}

export async function POST(request: Request) {
  try {
    const tokenInfo = extractSessionToken(request);
    if (tokenInfo?.authSource === 'cookie' && !isSafeCookieMutation(request)) {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
    }

    const dbEnabled = isDatabaseConfigured();
    const workspaceCtx = await resolveWorkspaceContext(request);
    if (dbEnabled) {
      if (!workspaceCtx) {
        return NextResponse.json(
          { error: 'Authentication required to publish drafts.' },
          { status: 401 }
        );
      }
      if (workspaceCtx.role !== 'ADMIN') {
        return NextResponse.json(
          { error: 'Only workspace ADMIN members can publish or schedule to Buffer.' },
          { status: 403 }
        );
      }
    }

    const body = (await request.json().catch(() => null)) as PublishRequestBody | null;
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const platform = body.platform;
    if (platform !== 'x' && platform !== 'threads' && platform !== 'linkedin') {
      return NextResponse.json(
        { error: 'platform must be one of "x", "threads", or "linkedin".' },
        { status: 400 }
      );
    }

    let text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text) {
      return NextResponse.json({ error: 'Post text is required.' }, { status: 400 });
    }

    const rawReplyLink = typeof body.replyLink === 'string' ? body.replyLink.trim() : '';
    const replyLinkCheck = validateHttpUrlFormat(rawReplyLink);
    if (!replyLinkCheck.ok) {
      return NextResponse.json(
        { error: replyLinkCheck.error, code: 'INVALID_FIRST_COMMENT_LINK' },
        { status: 400 }
      );
    }

    const rawFirstComment =
      platform === 'linkedin' && typeof body.firstComment === 'string'
        ? body.firstComment.trim()
        : '';
    const firstCommentCheck = validateHttpUrlFormat(rawFirstComment);
    if (!firstCommentCheck.ok) {
      return NextResponse.json(
        { error: firstCommentCheck.error, code: 'INVALID_FIRST_COMMENT_LINK' },
        { status: 400 }
      );
    }

    const candidateCommentUrl = replyLinkCheck.normalizedUrl || firstCommentCheck.normalizedUrl;
    if (candidateCommentUrl) {
      const linkHealth = await verifyFirstCommentLink(candidateCommentUrl);
      if (!linkHealth.ok && !body.confirmGatedFirstCommentLink) {
        return NextResponse.json(
          {
            ok: false,
            code: 'FIRST_COMMENT_LINK_BLOCKED',
            paywallDetected: linkHealth.paywallDetected,
            blocked: linkHealth.blocked,
            statusCode: linkHealth.statusCode,
            error: linkHealth.reason
              ? `First comment link warning: ${linkHealth.reason} Confirm if you still want to publish with this link.`
              : 'First comment link appears gated or unreachable. Confirm before publishing.',
          },
          { status: 422 }
        );
      }
    }

    let disclosureEnabled = Boolean(body.syntheticMediaDisclosure);
    let disclosureLabel =
      typeof body.disclosureLabel === 'string' ? body.disclosureLabel.trim() : undefined;

    if (
      dbEnabled &&
      workspaceCtx &&
      body.draftId &&
      !body.draftId.startsWith('draft-') &&
      body.syntheticMediaDisclosure === undefined
    ) {
      const complianceReady = await hasChatAndComplianceSchema();
      const draftMeta = await withWorkspaceTx(workspaceCtx.workspaceId, async (tx) => {
        return tx.socialDraft.findFirst({
          where: { id: body.draftId, workspaceId: workspaceCtx.workspaceId },
          select: complianceReady
            ? {
                mediaPrompt: true,
                syntheticMediaDisclosure: true,
                disclosureLabel: true,
              }
            : { mediaPrompt: true },
        });
      });
      if (draftMeta) {
        const decoded = decodeDraftMediaPrompt(draftMeta.mediaPrompt);
        const colEnabled =
          'syntheticMediaDisclosure' in draftMeta &&
          typeof draftMeta.syntheticMediaDisclosure === 'boolean'
            ? draftMeta.syntheticMediaDisclosure
            : undefined;
        const colLabel =
          'disclosureLabel' in draftMeta && typeof draftMeta.disclosureLabel === 'string'
            ? draftMeta.disclosureLabel
            : undefined;
        disclosureEnabled = Boolean(colEnabled ?? decoded.syntheticMediaDisclosure);
        disclosureLabel = disclosureLabel || colLabel || decoded.disclosureLabel;
      }
    }

    text = appendSyntheticMediaDisclosure(text, platform, disclosureEnabled, disclosureLabel);

    // Strict LinkedIn Buffer UTF-16 code unit pre-flight check (<= 1,248)
    if (platform === 'linkedin' && text.length > LINKEDIN_BUFFER_UTF16_CAP) {
      return NextResponse.json(
        {
          error: `LinkedIn post exceeds Buffer's ${LINKEDIN_BUFFER_UTF16_CAP} UTF-16 code unit limit (actual: ${text.length}). Shorten the post before publishing.`,
          code: 'LINKEDIN_UTF16_LIMIT_EXCEEDED',
        },
        { status: 422 }
      );
    }

    const publishMode: 'publish_now' | 'schedule' | undefined =
      body.mode === 'publish_now' || body.mode === 'schedule' ? body.mode : undefined;

    let validScheduledAtIso: string | undefined;
    if (publishMode === 'schedule') {
      const check = validateScheduledAtInput(body.scheduledAtIso);
      if (!check.ok) {
        return NextResponse.json({ error: check.error }, { status: 400 });
      }
      validScheduledAtIso = check.iso;
    } else if (
      publishMode !== 'publish_now' &&
      typeof body.scheduledAtIso === 'string' &&
      body.scheduledAtIso.trim()
    ) {
      const check = validateScheduledAtInput(body.scheduledAtIso);
      if (!check.ok) {
        return NextResponse.json({ error: check.error }, { status: 400 });
      }
      validScheduledAtIso = check.iso;
    }

    const workspaceId = workspaceCtx?.workspaceId || 'ws-local-preview';
    let channelId = typeof body.channelId === 'string' ? body.channelId.trim() : '';
    let socialAccountId =
      typeof body.socialAccountId === 'string' && body.socialAccountId.trim()
        ? body.socialAccountId.trim()
        : 'env-fallback';

    let resolvedCarouselId =
      typeof body.carouselId === 'string' && body.carouselId.trim()
        ? body.carouselId.trim()
        : undefined;
    let resolvedDocumentTitle =
      typeof body.documentTitle === 'string' && body.documentTitle.trim()
        ? body.documentTitle.trim().slice(0, 120)
        : undefined;
    let resolvedImageUrl =
      typeof body.imageUrl === 'string' && body.imageUrl.trim() ? body.imageUrl.trim() : undefined;

    // Brief read transaction (when DB is configured) to resolve channelId & carousel/image metadata
    if (dbEnabled && workspaceCtx) {
      const lookup = await withWorkspaceTx(workspaceId, async (tx) => {
        const account =
          socialAccountId !== 'env-fallback'
            ? await tx.tenantSocialAccount.findFirst({
                where: { id: socialAccountId, workspaceId, isActive: true },
                select: { id: true, externalChannelId: true },
              })
            : await tx.tenantSocialAccount.findFirst({
                where: {
                  workspaceId,
                  provider: 'buffer',
                  platform: toPrismaPlatform(platform),
                  isActive: true,
                },
                select: { id: true, externalChannelId: true },
              });

        const carousel =
          platform === 'linkedin' && (resolvedCarouselId || body.draftId)
            ? await tx.carousel.findFirst({
                where: resolvedCarouselId
                  ? { id: resolvedCarouselId, workspaceId }
                  : { draftId: body.draftId, workspaceId },
                select: { id: true, documentTitle: true },
              })
            : null;

        const draftRow =
          !resolvedImageUrl && body.draftId && !body.draftId.startsWith('draft-')
            ? await tx.socialDraft.findFirst({
                where: { id: body.draftId, workspaceId },
                select: { mediaPrompt: true },
              })
            : null;

        return { account, carousel, draftRow };
      });

      if (lookup.account) {
        socialAccountId = lookup.account.id;
        channelId = channelId || lookup.account.externalChannelId;
      }
      if (lookup.carousel) {
        resolvedCarouselId = lookup.carousel.id;
        resolvedDocumentTitle = resolvedDocumentTitle || lookup.carousel.documentTitle;
      }
      if (!resolvedImageUrl && lookup.draftRow?.mediaPrompt) {
        const decoded = decodeDraftMediaPrompt(lookup.draftRow.mediaPrompt);
        if (decoded.imageAsset?.url) {
          resolvedImageUrl = decoded.imageAsset.url;
        }
      }
    }

    // Acquire valid Buffer token (uses FOR UPDATE row lock in DB mode, env fallback in solo MVP)
    const tokenResult = await getValidBufferToken(workspaceId, socialAccountId);
    const adapter = new BufferAdapter();

    // Auto-resolve matching platform channelId when using solo BUFFER_API_KEY fallback
    if (!channelId && tokenResult.source === 'env_fallback') {
      const remoteChannels = await adapter.listChannels(tokenResult.accessToken);
      const matched = remoteChannels.find((ch) => ch.platform === platform);
      if (matched) {
        channelId = matched.externalChannelId;
      }
    }

    if (!channelId) {
      return NextResponse.json(
        {
          error: `No connected Buffer ${platform.toUpperCase()} channel found. Connect your ${platform.toUpperCase()} profile in Buffer first, or connect Buffer OAuth.`,
        },
        { status: 400 }
      );
    }

    // Build path-segment HMAC-signed media URLs for LinkedIn PDF + Cover PNG
    let documentAsset: LinkedInDocumentAsset | null = null;
    if (platform === 'linkedin' && resolvedCarouselId) {
      const exp = computeSignedMediaExpiry(validScheduledAtIso);
      const signedPdf = buildSignedMediaUrl({
        workspaceId,
        carouselId: resolvedCarouselId,
        assetKind: 'carousel.pdf',
        exp,
      });
      const signedCover = buildSignedMediaUrl({
        workspaceId,
        carouselId: resolvedCarouselId,
        assetKind: 'cover.png',
        exp,
      });
      documentAsset = {
        url: signedPdf.url,
        thumbnailUrl: signedCover.url,
        title: resolvedDocumentTitle || 'Architecture Breakdown',
      };
    }

    let imageAsset: import('@/server/publishing/publisherAdapter').PublishImageAsset | null = null;
    if (resolvedImageUrl && !documentAsset) {
      const publicBase = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
      const absoluteImageUrl = resolvedImageUrl.startsWith('/')
        ? publicBase
          ? `${publicBase}${resolvedImageUrl}`
          : `${new URL(request.url).origin}${resolvedImageUrl}`
        : resolvedImageUrl;
      imageAsset = {
        url: absoluteImageUrl,
        ...(typeof body.imageAltText === 'string' && body.imageAltText.trim()
          ? { altText: body.imageAltText.trim().slice(0, 140) }
          : {}),
      };
    }

    const resolvedMode = publishMode || (validScheduledAtIso ? 'schedule' : 'publish_now');
    const idempotencyKey =
      typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
        ? body.idempotencyKey.trim().slice(0, 128)
        : crypto
            .createHash('sha256')
            .update(
              `${workspaceId}:${body.draftId || 'ad-hoc'}:${platform}:${channelId}:${resolvedMode}:${validScheduledAtIso || 'now'}:${text}`
            )
            .digest('hex')
            .slice(0, 48);

    // Execute external Buffer GraphQL createPost OUTSIDE any DB transaction
    try {
      const publishResult = await adapter.publishPost(
        {
          channelId,
          platform,
          text,
          publishMode,
          scheduledAtIso: validScheduledAtIso,
          replyLink: platform !== 'linkedin' ? replyLinkCheck.normalizedUrl || null : null,
          topicTag: platform === 'threads' ? body.topicTag ?? null : null,
          firstComment:
            platform === 'linkedin'
              ? firstCommentCheck.normalizedUrl || replyLinkCheck.normalizedUrl || null
              : null,
          documentAsset,
          imageAsset,
        },
        tokenResult.accessToken
      );

      let queueId: string | undefined;
      if (dbEnabled && workspaceCtx && body.draftId && !body.draftId.startsWith('draft-')) {
        const draftId = body.draftId;
        queueId = await withWorkspaceTx(workspaceId, async (tx) => {
          const existingDraft = await tx.socialDraft.findFirst({
            where: { id: draftId, workspaceId },
            select: { id: true },
          });
          if (!existingDraft) return undefined;

          const queueRow = await tx.publishQueue.upsert({
            where: { idempotencyKey },
            create: {
              workspaceId,
              draftId,
              socialAccountId: socialAccountId !== 'env-fallback' ? socialAccountId : null,
              platform: toPrismaPlatform(platform),
              status: 'DISPATCHED',
              idempotencyKey,
              scheduledAt: validScheduledAtIso ? new Date(validScheduledAtIso) : null,
              externalPostId: publishResult.externalPostId,
              attemptCount: 1,
              dispatchedAt: new Date(),
            },
            update: {
              status: 'DISPATCHED',
              externalPostId: publishResult.externalPostId,
              attemptCount: { increment: 1 },
              lastError: null,
              dispatchedAt: new Date(),
            },
            select: { id: true },
          });

          const isPublishedNow =
            publishMode === 'publish_now' || publishResult.status === 'PUBLISHED';

          await tx.socialDraft.updateMany({
            where: { id: draftId, workspaceId },
            data: {
              status: isPublishedNow ? 'PUBLISHED' : 'SCHEDULED',
              scheduledAt: isPublishedNow
                ? null
                : validScheduledAtIso
                  ? new Date(validScheduledAtIso)
                  : undefined,
              publishedAt: isPublishedNow ? new Date() : undefined,
            },
          });

          return queueRow.id;
        });
      }

      return NextResponse.json({
        ok: true,
        queueId,
        idempotencyKey,
        tokenSource: tokenResult.source,
        tokenRotated: tokenResult.rotated,
        documentAsset,
        result: publishResult,
      });
    } catch (publishErr) {
      const errorMsg =
        publishErr instanceof Error ? publishErr.message : 'Buffer publish failed.';

      if (dbEnabled && workspaceCtx && body.draftId && !body.draftId.startsWith('draft-')) {
        const draftId = body.draftId;
        await withWorkspaceTx(workspaceId, async (tx) => {
          const existingDraft = await tx.socialDraft.findFirst({
            where: { id: draftId, workspaceId },
            select: { id: true },
          });
          if (!existingDraft) return;

          await tx.publishQueue.upsert({
            where: { idempotencyKey },
            create: {
              workspaceId,
              draftId,
              socialAccountId: socialAccountId !== 'env-fallback' ? socialAccountId : null,
              platform: toPrismaPlatform(platform),
              status: 'FAILED',
              idempotencyKey,
              scheduledAt: validScheduledAtIso ? new Date(validScheduledAtIso) : null,
              attemptCount: 1,
              lastError: errorMsg.slice(0, 500),
            },
            update: {
              status: 'FAILED',
              attemptCount: { increment: 1 },
              lastError: errorMsg.slice(0, 500),
            },
          });
        });
      }

      return NextResponse.json(
        {
          ok: false,
          error: errorMsg,
          idempotencyKey,
        },
        { status: 502 }
      );
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Publish request failed.';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
