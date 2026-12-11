import {
  AggregatedBufferMetrics,
  BufferChannel,
  BufferPublishMode,
  PostAnalyticsSnapshot,
  PostMetricItem,
} from "../types";

const BUFFER_GRAPHQL_ENDPOINT = "https://api.buffer.com";
const CHANNELS_CACHE_TTL_MS = 60 * 1000;

interface ChannelsCacheEntry {
  timestamp: number;
  channels: BufferChannel[];
  accountEmail?: string;
}

let channelsCache: ChannelsCacheEntry | null = null;

export function getBufferApiKey(): string {
  const key = (process.env.BUFFER_API_KEY || "").trim();
  if (!key || key === "undefined" || key === "null" || key.includes("YOUR_")) {
    return "";
  }
  return key;
}

export function isBufferConfigured(): boolean {
  return Boolean(getBufferApiKey());
}

function normalizeBufferService(service: string): BufferChannel["normalizedPlatform"] {
  const lower = (service || "").toLowerCase().trim();
  if (lower === "twitter" || lower === "x" || lower.includes("twitter")) return "x";
  if (lower === "linkedin" || lower.includes("linkedin")) return "linkedin";
  if (lower === "threads" || lower.includes("threads")) return "threads";
  return "other";
}

async function callBufferGraphQL<T>(
  query: string,
  variables?: Record<string, unknown>,
  timeoutMs = 15000
): Promise<T> {
  const apiKey = getBufferApiKey();
  if (!apiKey) {
    throw new Error(
      "Buffer API key is not configured. Add BUFFER_API_KEY in Settings > Secrets to enable publishing."
    );
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(BUFFER_GRAPHQL_ENDPOINT, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ query, variables }),
    });

    const rawText = await response.text();
    let parsed: any;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new Error(`Buffer API returned non-JSON response (HTTP ${response.status}).`);
    }

    if (!response.ok) {
      const msg =
        parsed?.errors?.[0]?.message ||
        parsed?.message ||
        `Buffer API request failed with HTTP ${response.status}.`;
      throw new Error(msg);
    }

    if (Array.isArray(parsed?.errors) && parsed.errors.length > 0) {
      throw new Error(parsed.errors[0]?.message || "Buffer GraphQL query failed.");
    }

    return parsed.data as T;
  } catch (err: any) {
    if (err?.name === "AbortError") {
      throw new Error("Buffer API request timed out. Please try again.");
    }
    throw err instanceof Error ? err : new Error(String(err));
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function fetchBufferChannels(forceRefresh = false): Promise<{
  configured: boolean;
  channels: BufferChannel[];
  accountEmail?: string;
  error?: string;
}> {
  if (!isBufferConfigured()) {
    return { configured: false, channels: [] };
  }

  if (
    !forceRefresh &&
    channelsCache &&
    Date.now() - channelsCache.timestamp < CHANNELS_CACHE_TTL_MS
  ) {
    return {
      configured: true,
      channels: channelsCache.channels,
      accountEmail: channelsCache.accountEmail,
    };
  }

  const orgsQuery = `
    query GetOrganizations {
      account {
        id
        email
        organizations {
          id
          name
        }
      }
    }
  `;

  const channelsQuery = `
    query GetChannels($input: ChannelsInput!) {
      channels(input: $input) {
        id
        name
        service
      }
    }
  `;

  try {
    const orgData = await callBufferGraphQL<{
      account?: {
        id?: string;
        email?: string;
        organizations?: Array<{ id: string; name?: string }>;
      };
    }>(orgsQuery);

    const accountEmail = orgData?.account?.email ? String(orgData.account.email) : undefined;
    const orgs = orgData?.account?.organizations || [];
    const channels: BufferChannel[] = [];

    const orgResults = await Promise.all(
      orgs.map(async (org) => {
        if (!org?.id) return [];
        const chData = await callBufferGraphQL<{
          channels?: Array<{ id: string; name?: string; service?: string }>;
        }>(channelsQuery, { input: { organizationId: org.id } });

        return (chData?.channels || [])
          .filter((ch) => Boolean(ch?.id))
          .map((ch): BufferChannel => {
            const service = String(ch.service || "unknown");
            return {
              id: String(ch.id),
              name: String(ch.name || service),
              service,
              normalizedPlatform: normalizeBufferService(service),
              organizationId: String(org.id),
              organizationName: String(org.name || "Buffer Workspace"),
            };
          });
      })
    );

    for (const list of orgResults) {
      channels.push(...list);
    }

    channelsCache = { timestamp: Date.now(), channels, accountEmail };
    return { configured: true, channels, accountEmail };
  } catch (err) {
    return {
      configured: true,
      channels: channelsCache?.channels || [],
      accountEmail: channelsCache?.accountEmail,
      error: err instanceof Error ? err.message : "Failed to load Buffer channels.",
    };
  }
}

export function findMatchingBufferChannel(
  channels: BufferChannel[],
  platform: "x" | "threads" | "linkedin"
): BufferChannel | undefined {
  return channels.find((c) => c.normalizedPlatform === platform);
}

export interface PublishToBufferInput {
  channelId: string;
  text: string;
  mode: BufferPublishMode;
  dueAt?: string;
  imageUrl?: string;
}

export interface PublishToBufferOutput {
  success: boolean;
  postId?: string;
  dueAt?: string;
  status?: string;
  error?: string;
}

export async function publishToBuffer(
  params: PublishToBufferInput
): Promise<PublishToBufferOutput> {
  const channelId = (params.channelId || "").trim();
  const text = (params.text || "").trim();
  const mode: BufferPublishMode =
    params.mode === "shareNow" || params.mode === "customScheduled"
      ? params.mode
      : "addToQueue";

  if (!channelId) {
    return { success: false, error: "Missing Buffer channel ID." };
  }
  if (!text) {
    return { success: false, error: "Post text cannot be empty." };
  }
  if (text.length > 5000) {
    return { success: false, error: "Post text exceeds maximum length (5000 chars)." };
  }

  const input: Record<string, unknown> = {
    channelId,
    text,
    schedulingType: "automatic",
    mode,
  };

  if (mode === "customScheduled") {
    if (!params.dueAt) {
      return { success: false, error: "Scheduled date and time (dueAt) is required." };
    }
    const parsedDate = new Date(params.dueAt);
    if (isNaN(parsedDate.getTime())) {
      return { success: false, error: "Invalid scheduled date/time format." };
    }
    if (parsedDate.getTime() < Date.now() - 60_000) {
      return { success: false, error: "Scheduled time must be in the future." };
    }
    input.dueAt = parsedDate.toISOString();
  }

  if (params.imageUrl && /^https?:\/\//i.test(params.imageUrl.trim())) {
    input.assets = [
      {
        image: {
          url: params.imageUrl.trim(),
        },
      },
    ];
  }

  const mutation = `
    mutation CreateBufferPost($input: CreatePostInput!) {
      createPost(input: $input) {
        ... on PostActionSuccess {
          post {
            id
            text
            dueAt
            status
          }
        }
        ... on MutationError {
          message
        }
      }
    }
  `;

  try {
    const data = await callBufferGraphQL<{
      createPost?: {
        post?: { id: string; text?: string; dueAt?: string; status?: string };
        message?: string;
      };
    }>(mutation, { input }, 20000);

    const result = data?.createPost;
    if (result?.post?.id) {
      return {
        success: true,
        postId: result.post.id,
        dueAt: result.post.dueAt || (typeof input.dueAt === "string" ? input.dueAt : undefined),
        status: result.post.status || (mode === "shareNow" ? "sent" : "scheduled"),
      };
    }

    return {
      success: false,
      error: result?.message || "Buffer did not return a created post ID.",
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to publish post to Buffer.",
    };
  }
}

function normalizePostMetrics(rawList: any[]): {
  impressions: number;
  reactions: number;
  comments: number;
  reposts: number;
  clicks: number;
  engagementRate?: number;
  rawMetrics: PostMetricItem[];
} {
  const rawMetrics: PostMetricItem[] = [];
  let impressions = 0;
  let reactions = 0;
  let comments = 0;
  let reposts = 0;
  let clicks = 0;
  let engagementRate: number | undefined;

  for (const item of Array.isArray(rawList) ? rawList : []) {
    if (!item || typeof item.value !== "number" || Number.isNaN(item.value)) continue;
    const type = String(item.type || "").toLowerCase();
    const name = String(item.name || item.type || "Metric");
    const unit: "count" | "percentage" =
      String(item.unit || "").toLowerCase() === "percentage" ? "percentage" : "count";
    const value = Number(item.value);
    rawMetrics.push({ type, name, value, unit });

    if (type.includes("impression") || type.includes("view") || type === "reach") {
      impressions = Math.max(impressions, value);
    } else if (type.includes("reaction") || type.includes("like")) {
      reactions = Math.max(reactions, value);
    } else if (type.includes("comment") || type.includes("repl")) {
      comments = Math.max(comments, value);
    } else if (type.includes("repost") || type.includes("retweet") || type.includes("share")) {
      reposts = Math.max(reposts, value);
    } else if (type.includes("click")) {
      clicks = Math.max(clicks, value);
    } else if (type.includes("engagement_rate") || (type.includes("engagement") && unit === "percentage")) {
      engagementRate = value;
    }
  }

  if (engagementRate === undefined && impressions > 0) {
    const totalEngagements = reactions + comments + reposts + clicks;
    engagementRate = Number(((totalEngagements / impressions) * 100).toFixed(2));
  }

  return {
    impressions,
    reactions,
    comments,
    reposts,
    clicks,
    engagementRate,
    rawMetrics,
  };
}

export async function fetchBufferPostMetrics(postIds: string[]): Promise<{
  configured: boolean;
  byPostId: Record<string, PostAnalyticsSnapshot>;
  warning?: string;
}> {
  if (!isBufferConfigured()) {
    return { configured: false, byPostId: {} };
  }

  const uniqueIds = Array.from(
    new Set(postIds.map((id) => String(id || "").trim()).filter(Boolean))
  ).slice(0, 50);

  if (uniqueIds.length === 0) {
    return { configured: true, byPostId: {} };
  }

  const singlePostQuery = `
    query GetPostMetrics($input: PostInput!) {
      post(input: $input) {
        id
        status
        dueAt
        sentAt
        externalLink
        metricsUpdatedAt
        metrics {
          type
          name
          value
          unit
        }
      }
    }
  `;

  const byPostId: Record<string, PostAnalyticsSnapshot> = {};
  let warning: string | undefined;

  // Bounded concurrency (4 at a time)
  for (let i = 0; i < uniqueIds.length; i += 4) {
    const batch = uniqueIds.slice(i, i + 4);
    await Promise.all(
      batch.map(async (postId) => {
        try {
          const data = await callBufferGraphQL<{
            post?: {
              id?: string;
              status?: string;
              dueAt?: string;
              sentAt?: string;
              externalLink?: string;
              metricsUpdatedAt?: string;
              metrics?: any[];
            };
          }>(singlePostQuery, { input: { id: postId } }, 12000);

          const post = data?.post;
          if (!post) return;
          const normalized = normalizePostMetrics(post.metrics || []);
          byPostId[postId] = {
            ...normalized,
            externalLink: post.externalLink || undefined,
            bufferStatus: post.status || undefined,
            sentAt: post.sentAt || undefined,
            metricsUpdatedAt: post.metricsUpdatedAt || undefined,
            syncedAt: Date.now(),
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (!warning && (msg.toLowerCase().includes("scope") || msg.toLowerCase().includes("insight") || msg.toLowerCase().includes("permission"))) {
            warning = "Your Buffer personal API key needs the insightsRead scope (or a Buffer plan with Analytics) to return per-post metrics.";
          } else if (!warning) {
            warning = msg;
          }
        }
      })
    );
  }

  return { configured: true, byPostId, warning };
}

export async function fetchAggregatedBufferMetrics(
  windowDays: 7 | 30 | 90 = 30
): Promise<{
  configured: boolean;
  aggregated: AggregatedBufferMetrics | null;
  warning?: string;
}> {
  if (!isBufferConfigured()) {
    return { configured: false, aggregated: null };
  }

  const chState = await fetchBufferChannels(false);
  if (!chState.configured || chState.channels.length === 0) {
    return { configured: true, aggregated: null };
  }

  const end = new Date();
  const start = new Date(end.getTime() - windowDays * 24 * 60 * 60 * 1000);

  const byOrg = new Map<string, string[]>();
  for (const ch of chState.channels) {
    if (!ch.organizationId) continue;
    const list = byOrg.get(ch.organizationId) || [];
    list.push(ch.id);
    byOrg.set(ch.organizationId, list);
  }

  const aggQuery = `
    query GetAggregatedMetrics($input: AggregatedPostMetricsInput!) {
      aggregatedPostMetrics(input: $input) {
        metrics {
          type
          name
          value
          unit
        }
        metricsUpdatedAt
      }
    }
  `;

  const totalsByType = new Map<string, PostMetricItem>();
  let latestUpdatedAt: string | undefined;
  let warning: string | undefined;

  for (const [organizationId, channelIds] of byOrg.entries()) {
    try {
      const data = await callBufferGraphQL<{
        aggregatedPostMetrics?: {
          metrics?: any[];
          metricsUpdatedAt?: string;
        };
      }>(
        aggQuery,
        {
          input: {
            organizationId,
            channelIds,
            startDateTime: start.toISOString(),
            endDateTime: end.toISOString(),
          },
        },
        12000
      );

      const block = data?.aggregatedPostMetrics;
      if (block?.metricsUpdatedAt && (!latestUpdatedAt || block.metricsUpdatedAt > latestUpdatedAt)) {
        latestUpdatedAt = block.metricsUpdatedAt;
      }

      for (const m of block?.metrics || []) {
        if (!m || typeof m.value !== "number" || Number.isNaN(m.value)) continue;
        const type = String(m.type || "").toLowerCase();
        const unit: "count" | "percentage" =
          String(m.unit || "").toLowerCase() === "percentage" ? "percentage" : "count";
        const existing = totalsByType.get(type);
        if (existing) {
          existing.value = unit === "percentage"
            ? Number(((existing.value + m.value) / 2).toFixed(2))
            : existing.value + m.value;
        } else {
          totalsByType.set(type, {
            type,
            name: String(m.name || m.type || "Metric"),
            value: m.value,
            unit,
          });
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!warning) warning = msg;
    }
  }

  if (totalsByType.size === 0) {
    return { configured: true, aggregated: null, warning };
  }

  return {
    configured: true,
    aggregated: {
      windowDays,
      metrics: Array.from(totalsByType.values()),
      metricsUpdatedAt: latestUpdatedAt,
    },
    warning,
  };
}
