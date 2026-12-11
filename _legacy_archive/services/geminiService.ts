import {
  RankedArticle,
  AIVideo,
  UserSettings,
  AgentPlatform,
  SocialPostVersion,
  ArticleDetail,
  PlatformPosts,
  ImageProviderId,
  ImageProviderStatus,
  EditorialAspectRatio,
  EditorialCardLayout,
  EditorialCardSpec,
  CarouselDeckPlan,
  CarouselSlide,
  ConceptOutlineItem,
  ConceptResearchDossier,
  GhostwriterBundle,
  DailyGhostwriteOutput,
  DailyXOutput,
  DailyThreadsOutput,
  DailyLinkedInOutput,
} from '../types';

async function postJsonApi<T>(
  url: string,
  payload: unknown,
  fallbackError: string,
  maxRetries: number = 1
): Promise<T> {
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const contentType = (response.headers.get("content-type") || "").toLowerCase();
      const rawText = await response.text();
      const trimmed = rawText.trimStart();
      const looksLikeHtml =
        trimmed.startsWith("<!") ||
        trimmed.startsWith("<html") ||
        trimmed.startsWith("<HTML") ||
        contentType.includes("text/html");

      if (looksLikeHtml) {
        if (attempt < maxRetries) {
          await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
          continue;
        }
        throw new Error("The server is warming up or reconnecting. Please tap Refresh in a moment.");
      }

      let parsed: any = {};
      if (rawText.trim()) {
        try {
          parsed = JSON.parse(rawText);
        } catch {
          if (attempt < maxRetries) {
            await new Promise((resolve) => setTimeout(resolve, 1200 * (attempt + 1)));
            continue;
          }
          throw new Error(fallbackError);
        }
      }

      if (!response.ok) {
        const isTransientGateway = response.status === 502 || response.status === 503 || response.status === 504;
        if (isTransientGateway && attempt < maxRetries) {
          await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
          continue;
        }
        throw new Error(parsed?.error || `${fallbackError} (HTTP ${response.status}).`);
      }

      return parsed as T;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(fallbackError);
      const isNetworkRetryable =
        lastError.message.includes("Failed to fetch") ||
        lastError.message.includes("NetworkError") ||
        lastError.message.includes("warming up");
      if (isNetworkRetryable && attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
        continue;
      }
      throw lastError;
    }
  }

  throw lastError || new Error(fallbackError);
}

export async function analyzeAndRankAINews(
  settings?: UserSettings,
  forceRefresh: boolean = false,
  topic?: string,
  customFeeds?: { name: string; url: string }[]
): Promise<{ articles: RankedArticle[]; videos: AIVideo[]; topic?: string }> {
  return postJsonApi<{ articles: RankedArticle[]; videos: AIVideo[]; topic?: string }>(
    "/api/analyze",
    { settings, forceRefresh, topic, customFeeds },
    "Unable to fetch live news analysis from server.",
    2
  );
}

export async function fetchArticleSummary(params: {
  title: string;
  source: string;
  url: string;
  summary: string;
  settings?: UserSettings;
}): Promise<{ category: string; readingTime: string; summary: ArticleDetail['summary'] }> {
  return postJsonApi(
    "/api/analyze-summary",
    params,
    "Unable to generate executive brief",
    1
  );
}

export async function fetchPlatformSocialPosts(params: {
  platform: AgentPlatform;
  title: string;
  source: string;
  url: string;
  summary: string;
  settings?: UserSettings;
}): Promise<PlatformPosts> {
  return postJsonApi(
    "/api/analyze-social",
    params,
    `Unable to generate ${params.platform} posts`,
    1
  );
}

export async function refineSocialPost(params: {
  title: string;
  url?: string;
  summary?: string;
  platform: AgentPlatform;
  version?: string;
  currentContent: string;
  instruction: string;
  settings?: UserSettings;
}): Promise<SocialPostVersion> {
  return postJsonApi(
    "/api/refine-post",
    params,
    "Unable to refine post",
    1
  );
}

export async function ingestExternalUrl(
  url: string
): Promise<{ article: RankedArticle; groundedChars: number }> {
  return postJsonApi(
    "/api/ingest-url",
    { url },
    "Unable to ingest URL",
    1
  );
}

export async function validateCustomRssFeed(
  url: string
): Promise<{ valid: boolean; feedTitle: string; itemCount: number; sampleTitles: string[] }> {
  return postJsonApi(
    "/api/validate-rss",
    { url },
    "Unable to validate RSS feed",
    1
  );
}

export async function synthesizeSelectedStories(params: {
  stories: RankedArticle[];
  platform: AgentPlatform;
  topic: string;
  angleInstruction?: string;
  settings?: UserSettings;
}): Promise<{
  post: SocialPostVersion;
  themeTitle: string;
  groundedCount: number;
}> {
  return postJsonApi(
    "/api/synthesize-stories",
    params,
    "Multi-story synthesis could not complete",
    1
  );
}

export async function fetchImageProvidersStatus(): Promise<{ providers: ImageProviderStatus[] }> {
  const response = await fetch("/api/media/providers", {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error("Unable to load image provider status.");
  }
  return response.json();
}

export async function generateAiIllustration(params: {
  provider: ImageProviderId;
  prompt: string;
  aspectRatio: EditorialAspectRatio;
  stylePreset: string;
  modelOverride?: string;
}): Promise<{
  imageDataUrl: string;
  mimeType: string;
  providerUsed: ImageProviderId;
  modelUsed: string;
}> {
  return postJsonApi(
    "/api/media/generate-image",
    params,
    "Unable to generate AI illustration",
    0
  );
}

export async function planLinkedInCarousel(params: {
  title: string;
  source: string;
  url?: string;
  summary?: string;
  draftContent?: string;
  mode?: "news" | "concept";
  level?: string;
  episodeLabel?: string;
  slideCount?: number;
  settings?: UserSettings;
}): Promise<CarouselDeckPlan> {
  return postJsonApi(
    "/api/carousel/plan",
    params,
    "Unable to structure LinkedIn carousel deck",
    1
  );
}

export async function planEditorialVisualCard(params: {
  title: string;
  source: string;
  summary?: string;
  draftContent?: string;
  layout: EditorialCardLayout;
  settings?: UserSettings;
}): Promise<EditorialCardSpec> {
  return postJsonApi(
    "/api/visual-card/plan",
    params,
    "Unable to draft visual card copy",
    1
  );
}

export async function researchConceptDocument(params: {
  title: string;
  level?: string;
  episodeLabel?: string;
  focusPrompt?: string;
  slideCount?: number;
  referenceUrls?: string[];
  sourceDocumentText?: string;
  settings?: UserSettings;
}): Promise<ConceptResearchDossier> {
  return postJsonApi(
    "/api/carousel/research",
    params,
    "Unable to complete deep concept research",
    1
  );
}

export async function draftSingleCarouselSlide(params: {
  title: string;
  level?: string;
  episodeLabel?: string;
  dossier: ConceptResearchDossier;
  outlineItem: ConceptOutlineItem;
  totalSlides: number;
  previousSlides?: { slideNumber: number; kicker: string; headline: string }[];
  feedbackInstruction?: string;
  settings?: UserSettings;
}): Promise<CarouselSlide> {
  return postJsonApi(
    "/api/carousel/draft-slide",
    params,
    "Unable to craft slide",
    1
  );
}

export async function draftCarouselCompanion(params: {
  title: string;
  episodeLabel?: string;
  dossier: ConceptResearchDossier;
  slides: CarouselSlide[];
  settings?: UserSettings;
}): Promise<{
  documentTitle: string;
  companionCaption: string;
  firstComment: string;
  sourceCitation: string;
}> {
  return postJsonApi(
    "/api/carousel/companion",
    params,
    "Unable to draft companion LinkedIn post",
    1
  );
}

export async function generateGhostwriterBundle(params: {
  title: string;
  source: string;
  url: string;
  summary: string;
  settings?: UserSettings;
}): Promise<GhostwriterBundle> {
  return postJsonApi(
    "/api/ghostwrite-bundle",
    params,
    "Unable to generate strict JSON ghostwriter bundle",
    1
  );
}

export async function fetchDailyX(params: {
  title: string;
  source: string;
  url: string;
  summary: string;
  settings?: UserSettings;
}): Promise<DailyXOutput> {
  return postJsonApi(
    "/api/generate/x",
    params,
    "Unable to generate X draft & 16:9 visual prompt",
    1
  );
}

export async function fetchDailyThreads(params: {
  title: string;
  source: string;
  url: string;
  summary: string;
  settings?: UserSettings;
}): Promise<DailyThreadsOutput> {
  return postJsonApi(
    "/api/generate/threads",
    params,
    "Unable to generate Threads draft & 1:1 visual prompt",
    1
  );
}

export async function fetchDailyLinkedIn(params: {
  title: string;
  source: string;
  url: string;
  summary: string;
  settings?: UserSettings;
}): Promise<DailyLinkedInOutput> {
  return postJsonApi(
    "/api/generate/linkedin",
    params,
    "Unable to generate LinkedIn draft & 7-slide PDF carousel",
    1
  );
}

export async function fetchDailyGhostwrite(params: {
  title: string;
  source: string;
  url: string;
  summary: string;
  settings?: UserSettings;
}): Promise<DailyGhostwriteOutput> {
  return postJsonApi(
    "/api/daily-ghostwrite",
    params,
    "Unable to generate daily X, Threads & LinkedIn drafts",
    1
  );
}
