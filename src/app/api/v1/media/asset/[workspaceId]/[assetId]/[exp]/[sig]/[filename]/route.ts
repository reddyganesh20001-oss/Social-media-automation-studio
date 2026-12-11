import { NextResponse } from 'next/server';
import { isDatabaseConfigured, withWorkspaceTx } from '@/lib/db/prisma';
import { verifyUploadedAssetSignature } from '@/server/media/mediaSigner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  context: {
    params: Promise<{
      workspaceId: string;
      assetId: string;
      exp: string;
      sig: string;
      filename: string;
    }>;
  }
) {
  try {
    const { workspaceId, assetId, exp, sig } = await context.params;
    const verification = verifyUploadedAssetSignature({
      workspaceId,
      assetId,
      exp,
      sig,
    });

    if (!verification.valid) {
      return NextResponse.json(
        { error: verification.reason || 'Invalid or expired signed asset URL.' },
        { status: 403 }
      );
    }

    if (!isDatabaseConfigured()) {
      return NextResponse.json({ error: 'Database storage is not active.' }, { status: 404 });
    }

    const row = await withWorkspaceTx(workspaceId, async (tx) => {
      return tx.mediaAsset.findFirst({
        where: { id: assetId, workspaceId },
        select: { storageRef: true, contextNote: true },
      });
    });

    if (!row?.contextNote) {
      return NextResponse.json({ error: 'Media asset not found.' }, { status: 404 });
    }

    let mimeType = 'image/png';
    let dataUri = '';
    try {
      const parsed = JSON.parse(row.contextNote) as { mimeType?: string; dataUri?: string };
      if (typeof parsed.mimeType === 'string') mimeType = parsed.mimeType;
      if (typeof parsed.dataUri === 'string') dataUri = parsed.dataUri;
    } catch {
      return NextResponse.json({ error: 'Corrupted media asset metadata.' }, { status: 500 });
    }

    const match = dataUri.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) {
      return NextResponse.json({ error: 'Invalid stored image payload.' }, { status: 500 });
    }

    const buf = Buffer.from(match[2], 'base64');
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': mimeType,
        'Content-Length': String(buf.length),
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to serve media asset.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
