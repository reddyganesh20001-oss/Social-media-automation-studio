import type { Prisma, SocialPlatform } from '@prisma/client';
import type {
  CarouselBlueprint,
  DraftStatus,
  GateViolation,
  PlatformId,
  WorkspaceDraftRecord,
  WorkspaceRole,
} from '@/shared/contracts';
import { DEFAULT_SYNTHETIC_MEDIA_DISCLOSURE } from '@/shared/contracts';
import { decodeDraftMediaPrompt } from '@/server/media/draftMediaLink';

export function fromPrismaPlatform(platform: SocialPlatform): PlatformId {
  if (platform === 'X') return 'x';
  if (platform === 'THREADS') return 'threads';
  return 'linkedin';
}

export function toPrismaPlatform(platform: PlatformId): SocialPlatform {
  if (platform === 'x') return 'X';
  if (platform === 'threads') return 'THREADS';
  return 'LINKEDIN';
}

export const draftInclude = {
  article: {
    select: {
      title: true,
      domain: true,
      canonicalUrl: true,
    },
  },
  carousel: {
    select: {
      id: true,
      documentTitle: true,
      aspectRatio: true,
      themeJson: true,
      slidesJson: true,
    },
  },
  comments: {
    orderBy: { createdAt: 'asc' as const },
    select: {
      id: true,
      authorRole: true,
      body: true,
      createdAt: true,
      author: {
        select: {
          displayName: true,
          email: true,
        },
      },
    },
  },
} satisfies Prisma.SocialDraftInclude;

export const baseDraftSelect = {
  id: true,
  workspaceId: true,
  articleId: true,
  platform: true,
  status: true,
  postBody: true,
  replyLink: true,
  topicTag: true,
  mediaPrompt: true,
  modelUsed: true,
  passedQualityGate: true,
  repairAttempted: true,
  gateViolationsJson: true,
  scheduledAt: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  ...draftInclude,
} satisfies Prisma.SocialDraftSelect;

export const fullDraftSelect = {
  ...baseDraftSelect,
  syntheticMediaDisclosure: true,
  disclosureLabel: true,
} satisfies Prisma.SocialDraftSelect;

export function getDraftSelect(includeComplianceColumns: boolean) {
  return includeComplianceColumns ? fullDraftSelect : baseDraftSelect;
}

export type DraftRowCompat = Prisma.SocialDraftGetPayload<{
  select: typeof baseDraftSelect;
}> & {
  syntheticMediaDisclosure?: boolean;
  disclosureLabel?: string | null;
};

export function mapDraftRowToRecord(row: DraftRowCompat): WorkspaceDraftRecord {
  const carouselPack: CarouselBlueprint | undefined = row.carousel
    ? {
        document_title: row.carousel.documentTitle,
        aspect_ratio: '4:5 (1080x1350)',
        theme: (row.carousel.themeJson as CarouselBlueprint['theme']) || {
          background: '#0F172A',
          foreground: '#F8FAFC',
          accent: '#06B6D4',
        },
        slides: Array.isArray(row.carousel.slidesJson)
          ? (row.carousel.slidesJson as unknown as CarouselBlueprint['slides'])
          : [],
      }
    : undefined;

  const status: DraftStatus =
    row.status === 'FAILED' ? 'DRAFT' : (row.status as DraftStatus);
  const decodedMedia = decodeDraftMediaPrompt(row.mediaPrompt);
  const syntheticMediaDisclosure =
    typeof row.syntheticMediaDisclosure === 'boolean'
      ? row.syntheticMediaDisclosure
      : Boolean(decodedMedia.syntheticMediaDisclosure);
  const disclosureLabel =
    (typeof row.disclosureLabel === 'string' && row.disclosureLabel.trim()) ||
    decodedMedia.disclosureLabel ||
    (syntheticMediaDisclosure ? DEFAULT_SYNTHETIC_MEDIA_DISCLOSURE : undefined);

  return {
    id: row.id,
    workspaceId: row.workspaceId,
    platform: fromPrismaPlatform(row.platform),
    status,
    sourceTitle: row.article?.title || 'Editorial Source',
    sourceDomain: row.article?.domain || 'source',
    sourceUrl: row.article?.canonicalUrl || '',
    post: row.postBody,
    replyLink: row.replyLink || '',
    topicTag: row.topicTag || undefined,
    mediaPrompt: decodedMedia.mediaPrompt,
    imageAsset: decodedMedia.imageAsset,
    carouselId: row.carousel?.id,
    carouselPack,
    syntheticMediaDisclosure,
    disclosureLabel,
    scheduledAtIso: row.scheduledAt ? row.scheduledAt.toISOString() : undefined,
    publishedAtIso: row.publishedAt ? row.publishedAt.toISOString() : undefined,
    comments: row.comments.map((c) => ({
      id: c.id,
      authorName: c.author?.displayName || c.author?.email || 'Workspace Member',
      authorRole: c.authorRole as WorkspaceRole,
      body: c.body,
      createdAtIso: c.createdAt.toISOString(),
    })),
    lastGateViolations: Array.isArray(row.gateViolationsJson)
      ? (row.gateViolationsJson as unknown as GateViolation[])
      : [],
    createdAtIso: row.createdAt.toISOString(),
    updatedAtIso: row.updatedAt.toISOString(),
  };
}
