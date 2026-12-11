import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { withWorkspaceTx } from '@/lib/db/prisma';
import { buildSignedUploadedAssetUrl } from '@/server/media/mediaSigner';
import { authorizeSoloRequest } from '@/server/solo/soloContext';
import type { UploadedImageAsset } from '@/shared/contracts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB

function detectImageMimeFromBytes(buf: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // WEBP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

export async function POST(request: Request) {
  try {
    const auth = await authorizeSoloRequest(request, true);
    if (!auth.ok) return auth.response;

    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json({ error: 'Expected multipart form-data upload.' }, { status: 400 });
    }

    const fileEntry = formData.get('file');
    if (!(fileEntry instanceof File)) {
      return NextResponse.json({ error: 'Select a PNG, JPEG, or WebP image file.' }, { status: 400 });
    }

    if (fileEntry.size <= 0 || fileEntry.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: 'Image must be between 1 byte and 4 MB.' },
        { status: 400 }
      );
    }

    const bytes = Buffer.from(await fileEntry.arrayBuffer());
    const detectedMime = detectImageMimeFromBytes(bytes);
    if (!detectedMime) {
      return NextResponse.json(
        { error: 'Unsupported file format. Only PNG, JPEG, and WebP images are allowed.' },
        { status: 400 }
      );
    }

    const safeFileName = (fileEntry.name || `upload.${detectedMime.split('/')[1]}`)
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 80);
    const dataUri = `data:${detectedMime};base64,${bytes.toString('base64')}`;

    if (!auth.dbEnabled || !auth.phase1Ready) {
      const asset: UploadedImageAsset = {
        id: `img_${crypto.randomUUID().slice(0, 10)}`,
        url: dataUri,
        fileName: safeFileName,
        mimeType: detectedMime,
        sizeBytes: bytes.length,
      };
      return NextResponse.json({ ok: true, asset });
    }

    const storedPayload = JSON.stringify({
      fileName: safeFileName,
      mimeType: detectedMime,
      sizeBytes: bytes.length,
      dataUri,
    });

    const created = await withWorkspaceTx(auth.workspaceId, async (tx) => {
      return tx.mediaAsset.create({
        data: {
          workspaceId: auth.workspaceId,
          mediaType: 'IMAGE',
          storageRef: safeFileName,
          contextNote: storedPayload,
        },
        select: { id: true },
      });
    });

    const signed = buildSignedUploadedAssetUrl({
      workspaceId: auth.workspaceId,
      assetId: created.id,
      fileName: safeFileName,
    });

    const asset: UploadedImageAsset = {
      id: created.id,
      url: signed.url,
      fileName: safeFileName,
      mimeType: detectedMime,
      sizeBytes: bytes.length,
    };

    return NextResponse.json({ ok: true, asset });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to upload image.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
