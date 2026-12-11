import type { PlatformId } from '@/shared/contracts';
import type {
  PublishPostRequest,
  PublishPostResult,
  PublisherAdapter,
  PublisherChannel,
  RemotePostStatus,
} from '@/server/publishing/publisherAdapter';

export const BUFFER_GRAPHQL_ENDPOINT = 'https://api.buffer.com';
export const LINKEDIN_BUFFER_UTF16_CAP = 1248;

const MAX_RETRIES = 3;
const BASE_BACKOFF_MS = 400;

export interface BufferGraphQLOptions {
  endpoint?: string;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryDelayMs(headers: Headers, attempt: number): number {
  const retryAfter = headers.get('retry-after');
  if (retryAfter) {
    const asSeconds = Number.parseFloat(retryAfter);
    if (Number.isFinite(asSeconds) && asSeconds >= 0) {
      return Math.min(Math.round(asSeconds * 1000), 15_000);
    }
    const asDate = Date.parse(retryAfter);
    if (!Number.isNaN(asDate)) {
      const delta = asDate - Date.now();
      if (delta > 0) return Math.min(delta, 15_000);
    }
  }

  const rateLimitReset =
    headers.get('ratelimit-reset') ||
    headers.get('x-ratelimit-reset') ||
    headers.get('ratelimit');
  if (rateLimitReset) {
    // Handle RFC RateLimit header (`limit=..., remaining=..., reset=12`) or bare seconds
    const resetMatch = rateLimitReset.match(/reset=(\d+)/i);
    const rawNum = resetMatch ? Number.parseInt(resetMatch[1], 10) : Number.parseInt(rateLimitReset, 10);
    if (Number.isFinite(rawNum) && rawNum > 0) {
      const ms = rawNum > 1e9 ? Math.max(0, rawNum * 1000 - Date.now()) : rawNum * 1000;
      return Math.min(Math.max(ms, 200), 15_000);
    }
  }

  return Math.min(BASE_BACKOFF_MS * Math.pow(2, attempt), 8_000);
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: Array<{ message?: string; extensions?: Record<string, unknown> }>;
}

export async function executeBufferGraphQL<T>(
  query: string,
  variables: Record<string, unknown>,
  authToken: string,
  options: BufferGraphQLOptions = {}
): Promise<T> {
  const endpoint = options.endpoint || BUFFER_GRAPHQL_ENDPOINT;
  const fetchFn = options.fetchImpl ?? fetch;
  const sleepFn = options.sleepImpl ?? defaultSleep;

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    const response = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ query, variables }),
    });

    if (response.status === 429 || (response.status >= 500 && response.status < 600)) {
      if (attempt < MAX_RETRIES) {
        const delayMs = parseRetryDelayMs(response.headers, attempt);
        await sleepFn(delayMs);
        continue;
      }
      throw new Error(`Buffer GraphQL rate-limited or unavailable (HTTP ${response.status}).`);
    }

    const payload = (await response.json().catch(() => null)) as GraphQLResponse<T> | null;
    if (!response.ok) {
      const msg =
        payload?.errors?.[0]?.message || `Buffer GraphQL returned HTTP ${response.status}.`;
      throw new Error(msg);
    }

    if (payload?.errors && payload.errors.length > 0) {
      const msg = payload.errors.map((e) => e.message || 'GraphQL error').join('; ');
      throw new Error(`Buffer GraphQL error: ${msg}`);
    }

    if (!payload?.data) {
      lastError = new Error('Buffer GraphQL returned an empty data payload.');
      break;
    }

    return payload.data;
  }

  throw lastError || new Error('Buffer GraphQL request failed.');
}

function mapBufferServiceToPlatform(service: string): PlatformId | null {
  const normalized = (service || '').trim().toLowerCase();
  if (normalized === 'twitter' || normalized === 'x' || normalized.includes('twitter')) return 'x';
  if (normalized === 'threads' || normalized.includes('threads')) return 'threads';
  if (normalized === 'linkedin' || normalized.includes('linkedin')) return 'linkedin';
  return null;
}

/**
 * Pure builder for Buffer 2026 `createPost` input matching every platform invariant:
 * - LinkedIn: enforces `<= 1,248` UTF-16 code units pre-flight, attaches `assets: [{ document: { url, thumbnailUrl, title } }]`
 *   (never passing `linkAttachment` alongside `assets`), plus optional `metadata.linkedin.firstComment`.
 * - X: when `replyLink` is set, sets `metadata.twitter.thread` with `thread[0].text === input.text` and `thread[1].text` containing the source URL.
 * - Threads: sets `metadata.threads.topic` (if present) and when `replyLink` is set, sets `metadata.threads.thread`
 *   with `thread[0].text === input.text` and `thread[1].text` containing the source URL.
 */
export function buildBufferCreatePostInput(req: PublishPostRequest): Record<string, unknown> {
  const text = (req.text || '').trim();
  if (!text) {
    throw new Error('Cannot publish an empty post body to Buffer.');
  }

  if (req.platform === 'linkedin' && text.length > LINKEDIN_BUFFER_UTF16_CAP) {
    throw new Error(
      `LINKEDIN_UTF16_LIMIT_EXCEEDED: LinkedIn post is ${text.length} UTF-16 code units (Buffer cap is ${LINKEDIN_BUFFER_UTF16_CAP}).`
    );
  }

  const isPublishNow = req.publishMode === 'publish_now';
  const input: Record<string, unknown> = {
    channelId: req.channelId,
    text,
    schedulingType: 'automatic',
    mode: isPublishNow ? 'shareNow' : req.scheduledAtIso ? 'customScheduled' : 'addToQueue',
  };

  if (!isPublishNow && req.scheduledAtIso) {
    input.dueAt = req.scheduledAtIso;
  }

  const replyLink = (req.replyLink || '').trim();

  if (req.platform === 'x') {
    if (replyLink) {
      input.metadata = {
        twitter: {
          thread: [{ text }, { text: replyLink }],
        },
      };
    }
  } else if (req.platform === 'threads') {
    const threadsMeta: Record<string, unknown> = {};
    if (req.topicTag && req.topicTag.trim()) {
      threadsMeta.topic = req.topicTag.trim().replace(/^#/, '');
    }
    if (replyLink) {
      threadsMeta.thread = [{ text }, { text: replyLink }];
    }
    if (Object.keys(threadsMeta).length > 0) {
      input.metadata = { threads: threadsMeta };
    }
  } else if (req.platform === 'linkedin') {
    if (req.documentAsset) {
      // Never pass linkAttachment alongside assets on LinkedIn document carousels
      input.assets = [
        {
          document: {
            url: req.documentAsset.url,
            thumbnailUrl: req.documentAsset.thumbnailUrl,
            title: req.documentAsset.title,
          },
        },
      ];
    }

    const firstComment = (req.firstComment || '').trim();
    if (firstComment) {
      input.metadata = {
        linkedin: {
          firstComment,
        },
      };
    }
  }

  if (req.imageAsset && req.imageAsset.url.trim() && !input.assets) {
    input.assets = [
      {
        image: {
          url: req.imageAsset.url.trim(),
          ...(req.imageAsset.altText?.trim() ? { altText: req.imageAsset.altText.trim() } : {}),
        },
      },
    ];
  }

  return input;
}

const LIST_ORGANIZATIONS_QUERY = `
  query GetOrganizations {
    account {
      organizations {
        id
        name
      }
    }
  }
`;

const LIST_CHANNELS_BY_ORG_QUERY = `
  query GetChannels($organizationId: OrganizationId!) {
    channels(input: { organizationId: $organizationId }) {
      id
      name
      displayName
      service
      avatar
    }
  }
`;

const CREATE_POST_MUTATION = `
  mutation CreateSocialPost($input: CreatePostInput!) {
    createPost(input: $input) {
      __typename
      ... on PostActionSuccess {
        post {
          id
          status
          dueAt
        }
      }
      ... on MutationError {
        message
      }
      ... on InvalidInputError {
        message
      }
      ... on LimitReachedError {
        message
      }
      ... on UnauthorizedError {
        message
      }
    }
  }
`;

const GET_POST_STATUS_QUERY = `
  query GetPostStatus($id: PostId!) {
    post(input: { id: $id }) {
      id
      status
      sentAt
      externalLink
    }
  }
`;

export interface BufferChannelDiscoveryResult {
  organizationsCount: number;
  totalRemoteChannels: number;
  rawServices: string[];
  channels: PublisherChannel[];
}

export class BufferAdapter implements PublisherAdapter {
  public readonly provider = 'buffer' as const;
  private readonly options: BufferGraphQLOptions;

  constructor(options: BufferGraphQLOptions = {}) {
    this.options = options;
  }

  async listChannelsWithDiagnostics(authToken: string): Promise<BufferChannelDiscoveryResult> {
    const orgData = await executeBufferGraphQL<{
      account?: {
        organizations?: Array<{
          id: string;
          name?: string;
        }>;
      };
    }>(LIST_ORGANIZATIONS_QUERY, {}, authToken, this.options);

    const organizations = orgData.account?.organizations ?? [];
    const channels: PublisherChannel[] = [];
    const rawServices: string[] = [];
    let totalRemoteChannels = 0;

    for (const org of organizations) {
      if (!org.id) continue;
      const channelData = await executeBufferGraphQL<{
        channels?: Array<{
          id: string;
          name?: string;
          displayName?: string;
          service: string;
          avatar?: string;
        }>;
      }>(LIST_CHANNELS_BY_ORG_QUERY, { organizationId: org.id }, authToken, this.options);

      for (const ch of channelData.channels ?? []) {
        totalRemoteChannels += 1;
        if (ch.service) rawServices.push(ch.service);
        const platform = mapBufferServiceToPlatform(ch.service);
        if (!platform) continue;
        channels.push({
          externalChannelId: ch.id,
          platform,
          displayHandle: ch.displayName || ch.name || ch.id,
          avatarUrl: ch.avatar,
        });
      }
    }

    return {
      organizationsCount: organizations.length,
      totalRemoteChannels,
      rawServices,
      channels,
    };
  }

  async listChannels(authToken: string): Promise<PublisherChannel[]> {
    const res = await this.listChannelsWithDiagnostics(authToken);
    return res.channels;
  }

  async publishPost(input: PublishPostRequest, authToken: string): Promise<PublishPostResult> {
    const createPostInput = buildBufferCreatePostInput(input);
    const data = await executeBufferGraphQL<{
      createPost?: {
        __typename?: string;
        post?: {
          id: string;
          status?: string;
          dueAt?: string;
        };
        message?: string;
      };
    }>(CREATE_POST_MUTATION, { input: createPostInput }, authToken, this.options);

    const outcome = data.createPost;
    if (!outcome) {
      throw new Error('Buffer createPost returned an empty response.');
    }

    if (outcome.message && !outcome.post) {
      throw new Error(`Buffer createPost rejected (${outcome.__typename || 'Error'}): ${outcome.message}`);
    }

    if (!outcome.post?.id) {
      throw new Error('Buffer createPost succeeded without a post ID.');
    }

    const remoteStatus = (outcome.post.status || '').toUpperCase();
    const mappedStatus: PublishPostResult['status'] =
      input.publishMode === 'publish_now' ||
      remoteStatus === 'SENT' ||
      remoteStatus === 'PUBLISHED'
        ? 'PUBLISHED'
        : input.scheduledAtIso || outcome.post.dueAt
          ? 'SCHEDULED'
          : 'QUEUED';

    return {
      provider: 'buffer',
      externalPostId: outcome.post.id,
      status: mappedStatus,
      scheduledAtIso:
        input.publishMode === 'publish_now'
          ? undefined
          : outcome.post.dueAt || input.scheduledAtIso,
      rawPayload: outcome.post,
    };
  }

  async fetchPostStatus(externalPostId: string, authToken: string): Promise<RemotePostStatus> {
    const data = await executeBufferGraphQL<{
      post?: {
        id: string;
        status?: string;
        sentAt?: string;
        externalLink?: string;
      } | null;
    }>(GET_POST_STATUS_QUERY, { id: externalPostId }, authToken, this.options);

    const post = data.post;
    if (!post) {
      return { externalPostId, status: 'UNKNOWN' };
    }

    const normalized = (post.status || '').toUpperCase();
    const status: RemotePostStatus['status'] =
      normalized === 'SENT' || normalized === 'PUBLISHED'
        ? 'PUBLISHED'
        : normalized === 'ERROR' || normalized === 'FAILED'
          ? 'FAILED'
          : normalized === 'SCHEDULED' || normalized === 'BUFFER' || normalized === 'QUEUED'
            ? 'SCHEDULED'
            : 'UNKNOWN';

    return {
      externalPostId: post.id,
      status,
      publishedAtIso: post.sentAt || undefined,
      externalUrl: post.externalLink || undefined,
    };
  }
}
