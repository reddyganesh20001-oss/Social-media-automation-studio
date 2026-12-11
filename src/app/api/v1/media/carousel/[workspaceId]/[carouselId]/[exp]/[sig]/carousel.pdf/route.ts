import { NextResponse } from 'next/server';
import { handleSignedMediaRequest } from '@/server/media/signedMediaHandler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(
  _request: Request,
  context: {
    params: Promise<{
      workspaceId: string;
      carouselId: string;
      exp: string;
      sig: string;
    }>;
  }
) {
  try {
    const params = await context.params;
    return await handleSignedMediaRequest(params, 'carousel.pdf');
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to render signed carousel PDF.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
