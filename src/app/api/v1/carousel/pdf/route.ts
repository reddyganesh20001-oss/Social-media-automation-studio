import { NextResponse } from 'next/server';
import {
  SLIDE_ROLE_BY_INDEX,
  SLIDE_WORD_LIMITS,
  type CarouselBlueprint,
  type CarouselSlideBlueprint,
  type CarouselSlideRole,
} from '@/shared/contracts';
import { isDatabaseConfigured, withWorkspaceTx } from '@/lib/db/prisma';
import {
  extractSessionToken,
  isSafeCookieMutation,
  resolveWorkspaceContext,
} from '@/lib/auth/session';
import { compileCarouselPdfBuffer } from '@/server/media/pdfCompiler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

function sanitizeFilename(title: string): string {
  const slug = (title || 'carousel')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `${slug || 'carousel'}.pdf`;
}

function validateBlueprint(raw: unknown): CarouselBlueprint | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.slides) || obj.slides.length === 0 || obj.slides.length > 12) return null;
  const docTitle =
    typeof obj.document_title === 'string' && obj.document_title.trim()
      ? obj.document_title.trim().slice(0, 120)
      : 'Technical Architecture Brief';

  const slides: CarouselSlideBlueprint[] = [];
  for (let i = 0; i < obj.slides.length; i += 1) {
    const s = obj.slides[i] as Record<string, unknown> | null;
    if (!s || typeof s !== 'object') return null;
    const title = typeof s.title === 'string' ? s.title : typeof s.headline === 'string' ? s.headline : '';
    const content = typeof s.content === 'string' ? s.content : typeof s.body === 'string' ? s.body : '';

    const slideNum = Math.min(Math.max(i + 1, 1), 7) as 1 | 2 | 3 | 4 | 5 | 6 | 7;
    slides.push({
      slide_num: slideNum,
      role: (typeof s.role === 'string' && s.role.trim()
        ? s.role.trim()
        : SLIDE_ROLE_BY_INDEX[slideNum] || 'cover') as CarouselSlideRole,
      title: title.trim().slice(0, 300),
      content: content.trim().slice(0, 1200),
      word_count: typeof s.word_count === 'number' ? s.word_count : 0,
      max_words: typeof s.max_words === 'number' ? s.max_words : SLIDE_WORD_LIMITS[slideNum] ?? 35,
    });
  }

  return {
    document_title: docTitle,
    aspect_ratio: '4:5 (1080x1350)',
    theme: {
      background: '#0F172A',
      foreground: '#F8FAFC',
      accent: '#06B6D4',
    },
    slides,
  };
}

export async function POST(request: Request) {
  try {
    const tokenInfo = extractSessionToken(request);
    if (tokenInfo?.authSource === 'cookie' && !isSafeCookieMutation(request)) {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
    }

    const workspaceCtx = await resolveWorkspaceContext(request);
    if (isDatabaseConfigured() && !workspaceCtx) {
      return NextResponse.json(
        { error: 'Authentication required to compile carousel PDF.' },
        { status: 401 }
      );
    }

    const body = (await request.json().catch(() => null)) as {
      carousel?: unknown;
      carouselId?: unknown;
      brandSlug?: unknown;
    } | null;

    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    let blueprint = validateBlueprint(body.carousel);
    let brandSlug =
      typeof body.brandSlug === 'string' && body.brandSlug.trim()
        ? body.brandSlug.trim().slice(0, 48)
        : undefined;

    if (!blueprint && typeof body.carouselId === 'string' && body.carouselId.trim()) {
      if (!workspaceCtx) {
        return NextResponse.json(
          { error: 'Workspace authentication is required to look up a stored carouselId.' },
          { status: 401 }
        );
      }

      const carouselId = body.carouselId.trim();
      const row = await withWorkspaceTx(workspaceCtx.workspaceId, async (tx) => {
        return tx.carousel.findFirst({
          where: { id: carouselId, workspaceId: workspaceCtx.workspaceId },
          include: {
            workspace: {
              select: { slug: true },
            },
          },
        });
      });

      if (!row) {
        return NextResponse.json({ error: 'Carousel not found.' }, { status: 404 });
      }

      brandSlug = brandSlug || row.workspace?.slug || 'social-engine';
      blueprint = validateBlueprint({
        document_title: row.documentTitle,
        aspect_ratio: row.aspectRatio,
        theme: row.themeJson,
        slides: row.slidesJson,
      });
    }

    if (!blueprint) {
      return NextResponse.json(
        { error: 'Provide a valid carousel blueprint with document_title and slides.' },
        { status: 400 }
      );
    }

    const pdfBuffer = await compileCarouselPdfBuffer(blueprint, { brandSlug });
    const filename = sanitizeFilename(blueprint.document_title);

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Length': String(pdfBuffer.byteLength),
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'PDF compilation failed.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
