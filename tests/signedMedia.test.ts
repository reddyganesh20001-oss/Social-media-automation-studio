import { describe, expect, it, vi } from 'vitest';
import type { CarouselBlueprint } from '@/shared/contracts';
import {
  computeSignedMediaExpiry,
  signMediaToken,
} from '@/server/media/mediaSigner';
import { handleSignedMediaRequest } from '@/server/media/signedMediaHandler';
import { GET as getCarouselPdfRoute } from '@/app/api/v1/media/carousel/[workspaceId]/[carouselId]/[exp]/[sig]/carousel.pdf/route';
import { GET as getCoverPngRoute } from '@/app/api/v1/media/carousel/[workspaceId]/[carouselId]/[exp]/[sig]/cover.png/route';

const TEST_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const FIXTURE_BLUEPRINT: CarouselBlueprint = {
  document_title: 'RLS-Safe Signed Carousel Delivery',
  aspect_ratio: '4:5 (1080x1350)',
  theme: {
    background: '#0F172A',
    foreground: '#F8FAFC',
    accent: '#06B6D4',
  },
  slides: [
    {
      slide_num: 1,
      role: 'cover',
      title: 'Zero-Bypass Signed Media',
      content: 'HMAC verification before app_runtime RLS transaction.',
      word_count: 10,
      max_words: 15,
    },
    {
      slide_num: 2,
      role: 'checklist',
      title: 'Checklist',
      content: '→ Verify timingSafeEqual first\n→ Set app.workspace_id',
      word_count: 9,
      max_words: 35,
    },
  ],
};

describe('Slice 3 RLS-Safe Path-Segment Signed Media Endpoints', () => {
  it('computes exp = Math.max(scheduledAt + 72h, now + 14d)', () => {
    const nowUnix = 1_750_000_000;
    // Near-term schedule -> clamped up to now + 14 days
    const nearSchedule = nowUnix + 3600;
    expect(computeSignedMediaExpiry(nearSchedule, nowUnix)).toBe(nowUnix + 14 * 86400);

    // Far-future schedule (30 days out) -> scheduledAt + 72 hours
    const farSchedule = nowUnix + 30 * 86400;
    expect(computeSignedMediaExpiry(farSchedule, nowUnix)).toBe(farSchedule + 72 * 3600);
  });

  it('returns 403 BEFORE touching Postgres when signature is tampered', async () => {
    const nowUnix = 1_750_000_000;
    const exp = nowUnix + 14 * 86400;
    const validSig = signMediaToken({
      workspaceId: 'ws_alpha',
      carouselId: 'car_123',
      assetKind: 'carousel.pdf',
      exp,
      secretOverride: TEST_SECRET,
    });
    const tamperedSig = `${validSig.slice(0, -2)}XX`;

    const rlsLoader = vi.fn();
    const res = await handleSignedMediaRequest(
      {
        workspaceId: 'ws_alpha',
        carouselId: 'car_123',
        exp: String(exp),
        sig: tamperedSig,
      },
      'carousel.pdf',
      { loadCarousel: rlsLoader, nowUnix, secretOverride: TEST_SECRET }
    );

    expect(res.status).toBe(403);
    expect(rlsLoader).not.toHaveBeenCalled();
  });

  it('returns 403 BEFORE touching Postgres when signed URL is expired', async () => {
    const nowUnix = 1_750_000_000;
    const expiredExp = nowUnix - 60;
    const sig = signMediaToken({
      workspaceId: 'ws_alpha',
      carouselId: 'car_123',
      assetKind: 'carousel.pdf',
      exp: expiredExp,
      secretOverride: TEST_SECRET,
    });

    const rlsLoader = vi.fn();
    const res = await handleSignedMediaRequest(
      {
        workspaceId: 'ws_alpha',
        carouselId: 'car_123',
        exp: String(expiredExp),
        sig,
      },
      'carousel.pdf',
      { loadCarousel: rlsLoader, nowUnix, secretOverride: TEST_SECRET }
    );

    expect(res.status).toBe(403);
    expect(rlsLoader).not.toHaveBeenCalled();
  });

  it('returns 403 BEFORE touching Postgres when workspaceId is swapped (cross-tenant attempt)', async () => {
    const nowUnix = 1_750_000_000;
    const exp = nowUnix + 14 * 86400;
    const sigForAlpha = signMediaToken({
      workspaceId: 'ws_alpha',
      carouselId: 'car_123',
      assetKind: 'cover.png',
      exp,
      secretOverride: TEST_SECRET,
    });

    const rlsLoader = vi.fn();
    const res = await handleSignedMediaRequest(
      {
        workspaceId: 'ws_beta',
        carouselId: 'car_123',
        exp: String(exp),
        sig: sigForAlpha,
      },
      'cover.png',
      { loadCarousel: rlsLoader, nowUnix, secretOverride: TEST_SECRET }
    );

    expect(res.status).toBe(403);
    expect(rlsLoader).not.toHaveBeenCalled();
  });

  it('returns 200 OK with exact Content-Type, Content-Length, Cache-Control, and RLS-scoped lookup on valid URLs', async () => {
    const nowUnix = 1_750_000_000;
    const exp = nowUnix + 14 * 86400;

    // Simulates app_runtime (NOBYPASSRLS) tenant isolation: only ws_alpha owns car_123
    const rlsStore = vi.fn(async (workspaceId: string, carouselId: string) => {
      if (workspaceId === 'ws_alpha' && carouselId === 'car_123') {
        return { blueprint: FIXTURE_BLUEPRINT, brandSlug: 'alpha-eng' };
      }
      return null;
    });

    const pdfSig = signMediaToken({
      workspaceId: 'ws_alpha',
      carouselId: 'car_123',
      assetKind: 'carousel.pdf',
      exp,
      secretOverride: TEST_SECRET,
    });

    const pdfRes = await handleSignedMediaRequest(
      {
        workspaceId: 'ws_alpha',
        carouselId: 'car_123',
        exp: String(exp),
        sig: pdfSig,
      },
      'carousel.pdf',
      { loadCarousel: rlsStore, nowUnix, secretOverride: TEST_SECRET }
    );

    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get('content-type')).toBe('application/pdf');
    expect(pdfRes.headers.get('cache-control')).toBe('public, max-age=3600');
    const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
    expect(Number(pdfRes.headers.get('content-length'))).toBe(pdfBytes.byteLength);
    expect(pdfBytes.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(rlsStore).toHaveBeenCalledWith('ws_alpha', 'car_123');

    const pngSig = signMediaToken({
      workspaceId: 'ws_alpha',
      carouselId: 'car_123',
      assetKind: 'cover.png',
      exp,
      secretOverride: TEST_SECRET,
    });

    const pngRes = await handleSignedMediaRequest(
      {
        workspaceId: 'ws_alpha',
        carouselId: 'car_123',
        exp: String(exp),
        sig: pngSig,
      },
      'cover.png',
      { loadCarousel: rlsStore, nowUnix, secretOverride: TEST_SECRET }
    );

    expect(pngRes.status).toBe(200);
    expect(pngRes.headers.get('content-type')).toBe('image/png');
    expect(pngRes.headers.get('cache-control')).toBe('public, max-age=3600');
    const pngBytes = Buffer.from(await pngRes.arrayBuffer());
    expect(Number(pngRes.headers.get('content-length'))).toBe(pngBytes.byteLength);
    expect(
      pngBytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    ).toBe(true);
  });

  it('mounts both App Router signed media GET route handlers and rejects invalid signatures with 403', async () => {
    const exp = String(Math.floor(Date.now() / 1000) + 86400);
    const req = new Request(`https://example.com/api/v1/media/carousel/ws_1/car_1/${exp}/bad_sig/carousel.pdf`);

    const pdfRes = await getCarouselPdfRoute(req, {
      params: Promise.resolve({
        workspaceId: 'ws_1',
        carouselId: 'car_1',
        exp,
        sig: 'invalid_sig_value',
      }),
    });
    expect(pdfRes.status).toBe(403);

    const pngRes = await getCoverPngRoute(req, {
      params: Promise.resolve({
        workspaceId: 'ws_1',
        carouselId: 'car_1',
        exp,
        sig: 'invalid_sig_value',
      }),
    });
    expect(pngRes.status).toBe(403);
  });
});
