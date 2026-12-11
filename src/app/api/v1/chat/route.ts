import { NextResponse } from 'next/server';
import {
  deleteWorkspaceChatSession,
  listWorkspaceChatSessions,
  normalizeChatModel,
  normalizeChatThinkingLevel,
  runStreamingChatTurn,
} from '@/server/chat/chatService';
import { authorizeSoloRequest, resolveActiveVoiceProfile } from '@/server/solo/soloContext';
import type { VoiceProfileRecord } from '@/shared/contracts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request) {
  try {
    const auth = await authorizeSoloRequest(request, false);
    if (!auth.ok) return auth.response;

    const result = await listWorkspaceChatSessions(auth.workspaceId);
    return NextResponse.json({
      ok: true,
      schemaReady: result.schemaReady,
      sessions: result.sessions,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to load chat sessions.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const auth = await authorizeSoloRequest(request, true);
    if (!auth.ok) return auth.response;

    const url = new URL(request.url);
    const sessionId = url.searchParams.get('sessionId')?.trim() || undefined;
    await deleteWorkspaceChatSession(auth.workspaceId, sessionId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to delete chat session.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await authorizeSoloRequest(request, true);
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => null)) as {
    sessionId?: unknown;
    sessionTitle?: unknown;
    message?: unknown;
    history?: unknown;
    rollingSummary?: unknown;
    model?: unknown;
    thinkingLevel?: unknown;
    voiceProfile?: VoiceProfileRecord | null;
  } | null;

  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const userMessageText = typeof body.message === 'string' ? body.message.trim() : '';
  if (!userMessageText) {
    return NextResponse.json({ error: 'Enter a prompt to continue.' }, { status: 400 });
  }
  if (userMessageText.length > 8000) {
    return NextResponse.json({ error: 'Prompt must be 8,000 characters or fewer.' }, { status: 400 });
  }

  const voiceProfile = await resolveActiveVoiceProfile(
    auth.dbEnabled,
    auth.workspaceId,
    body.voiceProfile
  );

  const history = Array.isArray(body.history)
    ? body.history
        .filter(
          (m): m is { role: 'user' | 'assistant' | 'system'; content: string } =>
            Boolean(m) &&
            typeof m === 'object' &&
            ((m as { role?: unknown }).role === 'user' ||
              (m as { role?: unknown }).role === 'assistant') &&
            typeof (m as { content?: unknown }).content === 'string'
        )
        .slice(-30)
    : [];

  const model = normalizeChatModel(body.model);
  const thinkingLevel = normalizeChatThinkingLevel(body.thinkingLevel, 'LOW');
  const sessionId =
    typeof body.sessionId === 'string' && body.sessionId.trim()
      ? body.sessionId.trim()
      : undefined;
  const sessionTitle =
    typeof body.sessionTitle === 'string' && body.sessionTitle.trim()
      ? body.sessionTitle.trim().slice(0, 80)
      : undefined;
  const rollingSummary =
    typeof body.rollingSummary === 'string' && body.rollingSummary.trim()
      ? body.rollingSummary.trim().slice(0, 1800)
      : null;

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const sendEvent = (event: string, data: unknown) => {
        if (closed) return;
        try {
          const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
          controller.enqueue(encoder.encode(payload));
        } catch {
          closed = true;
        }
      };

      try {
        await runStreamingChatTurn(
          {
            workspaceId: auth.workspaceId,
            userId: auth.ctx?.userId ?? null,
            sessionId,
            sessionTitle,
            userMessageText,
            history,
            rollingSummary,
            model,
            thinkingLevel,
            voiceProfile,
            signal: request.signal,
          },
          {
            onStep: (steps, activeLabel, elapsedMs) => {
              sendEvent('step', { steps, activeLabel, elapsedMs });
            },
            onToken: (delta) => {
              sendEvent('token', { delta });
            },
            onTelemetry: (cycle) => {
              sendEvent('telemetry', { cycle });
            },
            onDone: (payload) => {
              sendEvent('done', payload);
              if (!closed) {
                closed = true;
                controller.close();
              }
            },
            onError: (message, statusCode) => {
              sendEvent('error', { message, statusCode: statusCode ?? 500 });
              if (!closed) {
                closed = true;
                controller.close();
              }
            },
          }
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Chat stream failed.';
        sendEvent('error', { message, statusCode: 500 });
        if (!closed) {
          closed = true;
          controller.close();
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
      Connection: 'keep-alive',
    },
  });
}
