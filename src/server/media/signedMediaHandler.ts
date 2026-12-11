import { NextResponse } from 'next/server';
import {
  SLIDE_ROLE_BY_INDEX,
  SLIDE_WORD_LIMITS,
  type CarouselBlueprint,
  type CarouselSlideBlueprint,
  type CarouselSlideRole,
} from '@/shared/contracts';
import { isDatabaseConfigured, withWorkspaceTx } from '@/lib/db/prisma';
import { compileCarouselPdfBuffer } from '@/server/media/pdfCompiler';
import { renderSlideOneCoverPngBuffer } from '@/server/media/coverRenderer';
import { type MediaAssetKind, verifyMediaSignature } from '@/server/media/mediaSigner';

export interface ScopedCarouselRecord {
  blueprint: CarouselBlueprint;
  brandSlug: string;
}

export type ScopedCarouselLoader = (
  workspaceId: string,
  carouselId: string
) => Promise<ScopedCarouselRecord | null>;

function coerceBlueprint(row: {
  documentTitle: string;
  aspectRatio: string;
  themeJson: unknown;
  slidesJson: unknown;
}): CarouselBlueprint | null {
  if (!Array.isArray(row.slidesJson) || row.slidesJson.length === 0) {
    return null;
  }

  const slides: CarouselSlideBlueprint[] = [];
  for (let i = 0; i < row.slidesJson.length; i += 1) {
    const raw = row.slidesJson[i] as Record<string, unknown> | null;
    if (!raw || typeof raw !== 'object') return null;
    const slideNum = Math.min(Math.max(i + 1, 1), 7) as 1 | 2 | 3 | 4 | 5 | 6 | 7;
    const title = typeof raw.title === 'string' ? raw.title : typeof raw.headline === 'string' ? raw.headline : '';
    const content = typeof raw.content === 'string' ? raw.content : typeof raw.body === 'string' ? raw.body : '';
    slides.push({
      slide_num: slideNum,
      role: (typeof raw.role === 'string' ? raw.role : SLIDE_ROLE_BY_INDEX[slideNum] || 'cover') as CarouselSlideRole,
      title,
      content,
      word_count: typeof raw.word_count === 'number' ? raw.word_count : 0,
      max_words: typeof raw.max_words === 'number' ? raw.max_words : SLIDE_WORD_LIMITS[slideNum] ?? 35,
    });
  }

  return {
    document_title: row.documentTitle,
    aspect_ratio: '4:5 (1080x1350)',
    theme: {
      background: '#0F172A',
      foreground: '#F8FAFC',
      accent: '#06B6D4',
    },
    slides,
  };
}

/**
 * Default loader executing strictly inside an `app_runtime` (NOBYPASSRLS) RLS transaction
 * scoped to `workspaceId` via `SELECT set_config('app.workspace_id', $1, true)`.
 */
export async function loadScopedCarouselViaRls(
  workspaceId: string,
  carouselId: string
): Promise<ScopedCarouselRecord | null> {
  if (!isDatabaseConfigured()) {
    return null;
  }

  return withWorkspaceTx(workspaceId, async (tx) => {
    const row = await tx.carousel.findFirst({
      where: {
        id: carouselId,
        workspaceId,
      },
      include: {
        workspace: {
          select: { slug: true },
        },
      },
    });

    if (!row) return null;
    const blueprint = coerceBlueprint(row);
    if (!blueprint) return null;

    return {
      blueprint,
      brandSlug: row.workspace?.slug || 'social-engine',
    };
  });
}

export interface SignedMediaRouteParams {
  workspaceId: string;
  carouselId: string;
  exp: string;
  sig: string;
}

/**
 * Handles Buffer-fetchable signed media delivery for both `carousel.pdf` and `cover.png`:
 * 1. Verifies HMAC-SHA256 signature (`crypto.timingSafeEqual`) & expiry BEFORE touching Postgres.
 * 2. Opens `withWorkspaceTx(workspaceId, ...)` under `app_runtime` (`NOBYPASSRLS`).
 * 3. Compiles PDF or PNG strictly in RAM and returns 200 OK (zero redirects, zero RLS bypass).
 */
export async function handleSignedMediaRequest(
  params: SignedMediaRouteParams,
  assetKind: MediaAssetKind,
  deps?: {
    loadCarousel?: ScopedCarouselLoader;
    nowUnix?: number;
    secretOverride?: string;
  }
): Promise<NextResponse> {
  // Step 1: Validate signature and expiry BEFORE any DB access
  const verification = verifyMediaSignature({
    workspaceId: params.workspaceId,
    carouselId: params.carouselId,
    assetKind,
    exp: params.exp,
    sig: params.sig,
    nowUnix: deps?.nowUnix,
    secretOverride: deps?.secretOverride,
  });

  if (!verification.valid) {
    return NextResponse.json(
      { error: verification.reason || 'Forbidden: invalid or expired media signature.' },
      {
        status: 403,
        headers: {
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      }
    );
  }

  // Step 2: Load scoped carousel strictly under tenant RLS (`app_runtime` NOBYPASSRLS)
  const loader = deps?.loadCarousel ?? loadScopedCarouselViaRls;
  const record = await loader(params.workspaceId, params.carouselId);

  if (!record) {
    return NextResponse.json(
      { error: 'Carousel asset not found in workspace scope.' },
      {
        status: 404,
        headers: {
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      }
    );
  }

  // Step 3: Compile in RAM and return 200 OK with exact Buffer-friendly headers
  const buffer =
    assetKind === 'carousel.pdf'
      ? await compileCarouselPdfBuffer(record.blueprint, { brandSlug: record.brandSlug })
      : await renderSlideOneCoverPngBuffer(record.blueprint, { brandSlug: record.brandSlug });

  const contentType = assetKind === 'carousel.pdf' ? 'application/pdf' : 'image/png';

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(buffer.byteLength),
      'Cache-Control': 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
