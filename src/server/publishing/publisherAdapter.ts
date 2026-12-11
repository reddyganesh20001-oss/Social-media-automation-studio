import type { PlatformId } from '@/shared/contracts';

export type PublisherProvider = 'buffer' | 'linkedin_direct' | 'threads_direct';

export interface PublisherChannel {
  externalChannelId: string;
  platform: PlatformId;
  displayHandle: string;
  avatarUrl?: string;
}

export interface LinkedInDocumentAsset {
  url: string;
  thumbnailUrl: string;
  title: string;
}

export interface PublishImageAsset {
  url: string;
  altText?: string;
}

export interface PublishPostRequest {
  channelId: string;
  platform: PlatformId;
  text: string;
  publishMode?: 'publish_now' | 'schedule';
  scheduledAtIso?: string;
  replyLink?: string | null;
  topicTag?: string | null;
  firstComment?: string | null;
  documentAsset?: LinkedInDocumentAsset | null;
  imageAsset?: PublishImageAsset | null;
}

export interface PublishPostResult {
  provider: PublisherProvider;
  externalPostId: string;
  status: 'SCHEDULED' | 'PUBLISHED' | 'QUEUED';
  scheduledAtIso?: string;
  rawPayload?: unknown;
}

export interface RemotePostStatus {
  externalPostId: string;
  status: 'SCHEDULED' | 'PUBLISHED' | 'FAILED' | 'UNKNOWN';
  publishedAtIso?: string;
  externalUrl?: string;
}

/**
 * Provider-agnostic publishing seam.
 * Slice 3 ships `BufferAdapter`; future `LinkedInDirectAdapter` and `ThreadsDirectAdapter`
 * plug into the exact same contract without changing routes or queue persistence.
 */
export interface PublisherAdapter {
  readonly provider: PublisherProvider;
  listChannels(authToken: string): Promise<PublisherChannel[]>;
  publishPost(input: PublishPostRequest, authToken: string): Promise<PublishPostResult>;
  fetchPostStatus(externalPostId: string, authToken: string): Promise<RemotePostStatus>;
}
