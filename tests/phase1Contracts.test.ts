import { describe, expect, it } from 'vitest';
import {
  buildYouTubeThumbnailUrl,
  extractYouTubeVideoId,
  isYouTubeUrl,
} from '@/server/solo/youtubeParser';
import {
  decodeDraftMediaPrompt,
  encodeDraftMediaPrompt,
} from '@/server/media/draftMediaLink';
import {
  buildSignedUploadedAssetUrl,
  signUploadedAssetToken,
  verifyUploadedAssetSignature,
} from '@/server/media/mediaSigner';
import {
  normalizeCreatorHandle,
  parseWorkspaceMeta,
} from '@/server/workspace/workspaceMeta';
import { buildBufferCreatePostInput } from '@/server/publishing/bufferGraphQL';

const TEST_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describe('Phase 1 YouTube Parser, Draft Image Marker, Signed Upload URL & Workspace Meta', () => {
  it('extracts YouTube video IDs across watch, youtu.be, shorts, live, and rejects non-YouTube URLs', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s')).toBe(
      'dQw4w9WgXcQ'
    );
    expect(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?si=abc')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://youtube.com/shorts/abc123_XYZ')).toBe('abc123_XYZ');
    expect(extractYouTubeVideoId('https://m.youtube.com/live/liveStream99')).toBe('liveStream99');
    expect(isYouTubeUrl('https://arxiv.org/abs/2407.08608')).toBe(false);
    expect(buildYouTubeThumbnailUrl('dQw4w9WgXcQ')).toBe(
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
    );
  });

  it('round-trips uploaded imageAsset metadata inside SocialDraft.mediaPrompt without breaking clean prompts', () => {
    const asset = {
      id: 'asset_123',
      url: '/api/v1/media/asset/ws_1/asset_123/1750000000/sig123/diagram.png',
      fileName: 'diagram.png',
      mimeType: 'image/png',
      sizeBytes: 42000,
    };

    const encoded = encodeDraftMediaPrompt('Minimal architectural diagram', asset);
    const decoded = decodeDraftMediaPrompt(encoded);

    expect(decoded.mediaPrompt).toBe('Minimal architectural diagram');
    expect(decoded.imageAsset).toEqual(asset);

    const plainDecoded = decodeDraftMediaPrompt('Plain prompt without marker');
    expect(plainDecoded).toEqual({
      mediaPrompt: 'Plain prompt without marker',
      imageAsset: null,
    });
  });

  it('signs and verifies uploaded photo asset URLs with tenant isolation and expiry enforcement', () => {
    const nowUnix = 1_750_000_000;
    const exp = nowUnix + 86400;
    const sig = signUploadedAssetToken({
      workspaceId: 'ws_alpha',
      assetId: 'asset_99',
      exp,
      secretOverride: TEST_SECRET,
    });

    expect(
      verifyUploadedAssetSignature({
        workspaceId: 'ws_alpha',
        assetId: 'asset_99',
        exp,
        sig,
        nowUnix,
        secretOverride: TEST_SECRET,
      }).valid
    ).toBe(true);

    // Cross-tenant swap fails verification
    expect(
      verifyUploadedAssetSignature({
        workspaceId: 'ws_beta',
        assetId: 'asset_99',
        exp,
        sig,
        nowUnix,
        secretOverride: TEST_SECRET,
      }).valid
    ).toBe(false);

    const built = buildSignedUploadedAssetUrl({
      workspaceId: 'ws_alpha',
      assetId: 'asset_99',
      fileName: 'my screenshot.png',
      exp,
      secretOverride: TEST_SECRET,
    });
    expect(built.url).toContain('/api/v1/media/asset/ws_alpha/asset_99/');
    expect(built.url.endsWith('/my_screenshot.png')).toBe(true);
  });

  it('normalizes creator handles and parses workspace metadata safely', () => {
    expect(normalizeCreatorHandle('  @@alex_voss ', 'fallback')).toBe('@alex_voss');
    expect(normalizeCreatorHandle('', 'studio-ops')).toBe('@studio-ops');

    const parsed = parseWorkspaceMeta(
      JSON.stringify({
        creatorHandle: '@editorial_team',
        forYouFeed: [],
        savedFeed: [],
        feedGeneratedAtIso: null,
      }),
      'fallback'
    );
    expect(parsed.creatorHandle).toBe('@editorial_team');
  });

  it('attaches uploaded imageAsset to Buffer createPost input for single-image posts when no LinkedIn PDF carousel is attached', () => {
    const xWithImage = buildBufferCreatePostInput({
      channelId: 'ch_x',
      platform: 'x',
      text: 'Architecture trade-offs from our latency benchmark.',
      imageAsset: {
        url: 'https://app.example.com/api/v1/media/asset/ws_1/a1/999/sig/chart.png',
      },
    });

    expect(xWithImage.assets).toEqual([
      {
        image: {
          url: 'https://app.example.com/api/v1/media/asset/ws_1/a1/999/sig/chart.png',
        },
      },
    ]);
  });
});
