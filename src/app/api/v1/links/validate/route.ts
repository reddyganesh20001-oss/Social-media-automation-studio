import { NextResponse } from 'next/server';
import { verifyExternalLink } from '@/server/grounding/linkCheck';
import { authorizeSoloRequest } from '@/server/solo/soloContext';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const auth = await authorizeSoloRequest(request, true);
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => null)) as {
      url?: unknown;
      skipCache?: unknown;
    } | null;

    const rawUrl = typeof body?.url === 'string' ? body.url.trim() : '';
    if (!rawUrl) {
      return NextResponse.json(
        {
          ok: false,
          validFormat: false,
          normalizedUrl: '',
          reachable: false,
          paywallDetected: false,
          blocked: false,
          error: 'Enter a URL to validate.',
          reason: 'Enter a URL to validate.',
        },
        { status: 400 }
      );
    }

    const result = await verifyExternalLink(rawUrl, {
      skipCache: Boolean(body?.skipCache),
    });

    return NextResponse.json({
      ...result,
      ...(result.reason ? { error: result.reason } : {}),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to validate link.';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
