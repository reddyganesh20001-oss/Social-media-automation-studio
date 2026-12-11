import type { HomeFeedItem } from '@/shared/contracts';
import type { WorkspaceTxClient } from '@/lib/db/prisma';

export interface WorkspaceStoredMeta {
  creatorHandle: string;
  forYouFeed: HomeFeedItem[];
  savedFeed: HomeFeedItem[];
  feedGeneratedAtIso: string | null;
  legacyBrandVoiceNote?: string;
}

export function normalizeCreatorHandle(raw: string | undefined | null, fallbackSlug?: string): string {
  const cleaned = (raw || '').trim().replace(/^@+/, '').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 40);
  if (cleaned) return `@${cleaned}`;
  const slugPart = (fallbackSlug || 'studio').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 32) || 'studio';
  return `@${slugPart}`;
}

export function parseWorkspaceMeta(
  brandVoiceRaw: string | null | undefined,
  fallbackSlug?: string
): WorkspaceStoredMeta {
  const defaultMeta: WorkspaceStoredMeta = {
    creatorHandle: normalizeCreatorHandle('', fallbackSlug),
    forYouFeed: [],
    savedFeed: [],
    feedGeneratedAtIso: null,
  };

  if (!brandVoiceRaw || !brandVoiceRaw.trim()) {
    return defaultMeta;
  }

  const trimmed = brandVoiceRaw.trim();
  if (!trimmed.startsWith('{')) {
    return {
      ...defaultMeta,
      legacyBrandVoiceNote: trimmed,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as Partial<WorkspaceStoredMeta>;
    return {
      creatorHandle: normalizeCreatorHandle(parsed.creatorHandle, fallbackSlug),
      forYouFeed: Array.isArray(parsed.forYouFeed) ? parsed.forYouFeed : [],
      savedFeed: Array.isArray(parsed.savedFeed) ? parsed.savedFeed : [],
      feedGeneratedAtIso:
        typeof parsed.feedGeneratedAtIso === 'string' ? parsed.feedGeneratedAtIso : null,
      ...(typeof parsed.legacyBrandVoiceNote === 'string'
        ? { legacyBrandVoiceNote: parsed.legacyBrandVoiceNote }
        : {}),
    };
  } catch {
    return defaultMeta;
  }
}

export async function readWorkspaceMetaTx(
  tx: WorkspaceTxClient,
  workspaceId: string
): Promise<{
  workspaceName: string;
  workspaceSlug: string;
  meta: WorkspaceStoredMeta;
}> {
  const ws = await tx.workspace.findFirst({
    where: { id: workspaceId },
    select: { name: true, slug: true, brandVoice: true },
  });
  const slug = ws?.slug || 'studio';
  return {
    workspaceName: ws?.name || 'Editorial Studio',
    workspaceSlug: slug,
    meta: parseWorkspaceMeta(ws?.brandVoice, slug),
  };
}

export async function writeWorkspaceMetaTx(
  tx: WorkspaceTxClient,
  workspaceId: string,
  updater: (prev: WorkspaceStoredMeta, currentName: string) => {
    meta: WorkspaceStoredMeta;
    workspaceName?: string;
  }
): Promise<{ workspaceName: string; meta: WorkspaceStoredMeta }> {
  const current = await readWorkspaceMetaTx(tx, workspaceId);
  const next = updater(current.meta, current.workspaceName);
  const nextName = next.workspaceName?.trim() ? next.workspaceName.trim().slice(0, 80) : current.workspaceName;
  await tx.workspace.update({
    where: { id: workspaceId },
    data: {
      name: nextName,
      brandVoice: JSON.stringify(next.meta),
    },
  });
  return { workspaceName: nextName, meta: next.meta };
}
