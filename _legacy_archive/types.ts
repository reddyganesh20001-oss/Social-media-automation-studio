
export interface RankedArticle {
  rank: number;
  title: string;
  source: string;
  url: string;
  publishedDate: string;
  publishedTime: string;
  timestamp: number;
  category: string;
  readingTime: string;
  heroImage: string;
  coverageCount?: number;
  relatedSources?: string[];
  contentType?: 'article' | 'video';
  analysis: {
    growthPotential: number; // Score 1-10
    reachSpeed: number; // Score 1-10
    summary: string;
  };
}

export interface BookmarkedStory extends RankedArticle {
  savedAt: number;
  topicLabel?: string;
}

export interface CustomRssFeed {
  id: string;
  name: string;
  url: string;
  topicId: string;
  addedAt: number;
}

export interface AIVideo {
  rank: number;
  title: string;
  channel: string;
  url: string;
  thumbnail: string;
  publishedDate: string;
  timestamp: number;
  duration: string;
  views: string;
  description: string;
  category: string;
}

export type ApiProvider = 'server_default' | 'gemini' | 'openrouter' | 'groq' | 'openai' | 'custom_openai';

export type VoiceRegister = 'plain_global' | 'indian_tech' | 'us_casual' | 'formal_exec';

export interface BrandVoice {
  persona: string;
  targetAudience: string;
  toneStyle: string;
  voiceRegister?: VoiceRegister;
  bannedPhrases: string;
  defaultCta: string;
  samplePosts: string;
  winningPostSamples?: string;
}

export interface BrandVoiceProfile {
  id: string;
  name: string;
  description: string;
  voice: BrandVoice;
  isDefault?: boolean;
}

export type ImageProviderId = 'gemini_svg' | 'openai' | 'openrouter' | 'custom_openai';

export interface ImageProviderStatus {
  id: ImageProviderId;
  label: string;
  configured: boolean;
  defaultModel: string;
  secretHint: string;
  description: string;
}

export type EditorialCardTheme =
  | 'obsidian'
  | 'paper'
  | 'cobalt'
  | 'emerald_lab'
  | 'warm_sand'
  | 'crimson_noir';
export type CarouselTemplateId =
  | 'editorial_cards'
  | 'swiss_grid'
  | 'blueprint_diagram'
  | 'keynote_bold'
  | 'notebook_guide';
export type EditorialCardLayout = 'benchmark' | 'tradeoff' | 'takeaway' | 'digest';
export type EditorialAspectRatio = '16:9' | '1:1' | '4:5';

export type ConceptTrackLevel = 'foundations' | 'core_llm' | 'rag_agents' | 'production';

export interface ConceptLesson {
  id: string;
  weekNumber: number;
  dayLabel: 'Friday' | 'Saturday';
  level: ConceptTrackLevel;
  title: string;
  subtitle: string;
  focusPrompt: string;
  recommendedTemplate: CarouselTemplateId;
  recommendedTheme: EditorialCardTheme;
}

export interface EditorialCardSpec {
  layout: EditorialCardLayout;
  kicker: string;
  headline: string;
  subheadline: string;
  metrics: { label: string; value: string }[];
  leftTitle: string;
  leftItems: string[];
  rightTitle: string;
  rightItems: string[];
  bullets: string[];
  sourceCitation: string;
}

export interface ConceptOutlineItem {
  slideNumber: number;
  role: CarouselSlide['role'];
  kicker: string;
  workingTitle: string;
  teachingGoal: string;
}

export interface ConceptResearchDossier {
  conceptTitle: string;
  executiveThesis: string;
  intuitionAnalogy: string;
  mechanismPipeline: string[];
  keyFactsAndNumbers: string[];
  tradeoffs: {
    pros: string[];
    cons: string[];
  };
  productionPatterns: string[];
  commonMisconceptions: string[];
  groundedSources: {
    label: string;
    url?: string;
    charsExtracted: number;
  }[];
  proposedOutline: ConceptOutlineItem[];
}

export interface CarouselSlide {
  slideNumber: number;
  role:
    | 'cover'
    | 'bottleneck'
    | 'mechanism'
    | 'benchmarks'
    | 'tradeoffs'
    | 'checklist'
    | 'impact'
    | 'cta';
  kicker: string;
  headline: string;
  body: string;
  bullets: string[];
  statValue?: string;
  statLabel?: string;
  diagramNodes?: string[];
  calloutNote?: string;
  leftColumnTitle?: string;
  leftColumnItems?: string[];
  rightColumnTitle?: string;
  rightColumnItems?: string[];
  status?: 'pending' | 'drafted';
}

export interface CarouselDeckPlan {
  documentTitle: string;
  companionCaption: string;
  firstComment: string;
  sourceCitation: string;
  slides: CarouselSlide[];
}

export interface UserSettings {
  provider: ApiProvider;
  apiKey: string;
  model: string;
  customBaseUrl?: string;
  brandVoice?: BrandVoice;
  imageProvider?: ImageProviderId;
  imageModel?: string;
  creatorName?: string;
  creatorHandle?: string;
}

export interface SocialPostVersion {
  content: string;
  engagementScore: number; // 1-100
  readabilityScore: number; // 1-100
  optimizationScore: number; // 1-100
}

export interface PlatformPosts {
  highestEngagement: SocialPostVersion;
  educational: SocialPostVersion;
  storytelling: SocialPostVersion;
  founderPerspective: SocialPostVersion;
  developerPerspective: SocialPostVersion;
  breakingNews: SocialPostVersion;
}

export interface ArticleDetail {
  category: string;
  readingTime: string;
  summary: {
    whatHappened: string;
    whyItMatters: string;
    keyAnnouncements: string[];
    companiesInvolved: string[];
    technologyInvolved: string[];
    benefits: string[];
    limitations: string[];
    industryImpact: string;
    futureExpectations: string;
    potentialRisks: string[];
    grounded?: boolean;
  };
  social: {
    x: PlatformPosts;
    threads: PlatformPosts;
    linkedin: PlatformPosts;
  };
}

export type QueueStatus = 'draft' | 'approved' | 'scheduled' | 'published';

export type BufferPublishMode = 'addToQueue' | 'shareNow' | 'customScheduled';

export interface BufferChannel {
  id: string;
  name: string;
  service: string;
  normalizedPlatform: 'x' | 'threads' | 'linkedin' | 'other';
  organizationId: string;
  organizationName: string;
}

export interface SynthesisSourceRef {
  title: string;
  source: string;
  url: string;
}

export interface PostMetricItem {
  type: string;
  name: string;
  value: number;
  unit: 'count' | 'percentage';
}

export interface PostAnalyticsSnapshot {
  impressions: number;
  reactions: number;
  comments: number;
  reposts: number;
  clicks: number;
  engagementRate?: number;
  rawMetrics: PostMetricItem[];
  externalLink?: string;
  bufferStatus?: string;
  sentAt?: string;
  metricsUpdatedAt?: string;
  syncedAt: number;
}

export interface AggregatedBufferMetrics {
  windowDays: number;
  metrics: PostMetricItem[];
  metricsUpdatedAt?: string;
}

export interface QueuedPost {
  id: string;
  articleTitle: string;
  articleUrl: string;
  source: string;
  contentType: 'article' | 'video';
  platform: 'x' | 'threads' | 'linkedin';
  version: string;
  content: string;
  status: QueueStatus;
  createdAt: number;
  updatedAt: number;
  engagementScore: number;
  readabilityScore: number;
  optimizationScore: number;
  heroImage?: string;
  firstComment?: string;
  threadsTopicTag?: string;
  carouselDocumentTitle?: string;
  agentVerified?: boolean;
  agentScore?: number;
  agentAuditNotes?: string;
  wasAutoRevised?: boolean;
  isSynthesis?: boolean;
  synthesisSources?: SynthesisSourceRef[];
  bufferPostId?: string;
  bufferChannelId?: string;
  bufferChannelName?: string;
  scheduledFor?: string;
  publishedAt?: number;
  topic?: string;
  analytics?: PostAnalyticsSnapshot;
  isStarredWinner?: boolean;
}

export type AgentPlatform = 'x' | 'threads' | 'linkedin';

export interface AgentRunConfig {
  goal: string;
  topic?: string;
  platforms: AgentPlatform[];
  storyCount: number;
  includeTrendSynthesis: boolean;
  autoReviseThreshold: number;
  autoPublishToBuffer?: boolean;
  autoPublishMinScore?: number;
  customFeeds?: { name: string; url: string }[];
}

export type AgentStepPhase =
  | 'scout'
  | 'dedupe'
  | 'plan'
  | 'research'
  | 'draft'
  | 'critique'
  | 'revise'
  | 'synthesis'
  | 'publish'
  | 'done'
  | 'error';

export type CrewRoleId =
  | 'chief_editor'
  | 'researcher'
  | 'ghostwriter'
  | 'fact_checker'
  | 'growth_editor';

export interface CrewChiefEditorArtifact {
  goal: string;
  topic: string;
  trendTheme?: string;
  duplicatesSkipped: number;
  totalScouted: number;
  selections: {
    id: string;
    title: string;
    source: string;
    reason: string;
    coverageCount: number;
  }[];
}

export interface CrewResearcherArtifact {
  articlesGrounded: number;
  totalSelected: number;
  dossiers: {
    id: string;
    title: string;
    source: string;
    url: string;
    grounded: boolean;
    charCount: number;
    excerpt: string;
  }[];
}

export interface CrewGhostwriterItem {
  id: string;
  storyTitle: string;
  source: string;
  platform: AgentPlatform;
  angle: string;
  content: string;
  charCount: number;
  isSynthesis?: boolean;
}

export interface CrewFactCheckerItem {
  id: string;
  storyTitle: string;
  platform: AgentPlatform;
  overallScore: number;
  factualAccuracyScore: number;
  voiceMatchScore: number;
  platformComplianceScore: number;
  needsRevision: boolean;
  issues: string[];
  auditSummary: string;
}

export interface CrewGrowthEditorItem {
  id: string;
  storyTitle: string;
  platform: AgentPlatform;
  wasAutoRevised: boolean;
  beforeContent?: string;
  afterContent: string;
  initialScore: number;
  finalScore: number;
  auditNote: string;
  bufferQueued?: boolean;
  bufferChannelName?: string;
}

export interface CrewArtifactEvent {
  role: CrewRoleId;
  status: 'running' | 'completed' | 'warning';
  timestamp: number;
  payload: any;
}

export interface AgentStepEvent {
  id: string;
  phase: AgentStepPhase;
  role?: CrewRoleId;
  status: 'running' | 'completed' | 'warning' | 'error';
  title: string;
  detail?: string;
  timestamp: number;
}

export interface AgentRunSummary {
  scoutedCount: number;
  duplicatesSkipped: number;
  selectedCount: number;
  articlesGrounded: number;
  postsCreated: number;
  autoRevisedCount: number;
  synthesisCreated: boolean;
  bufferAutoQueuedCount?: number;
}

export interface GhostwriterCarouselSlide {
  slide_num: number;
  title: string;
  content: string;
}

export type XSuggestedMediaType = 'none' | 'single_image' | 'video';
export type ThreadsSuggestedMediaType = 'none' | 'single_image' | 'carousel_images' | 'vertical_video';
export type LinkedInSuggestedMediaType = 'text_only' | 'pdf_carousel' | 'native_video';

export interface GhostwriterBundle {
  x_post: {
    body: string;
    char_count: number;
    suggested_media_type: XSuggestedMediaType;
    media_prompt_or_notes: string;
    reply_link: string;
  };
  threads_post: {
    body: string;
    topic_tag: string;
    char_count: number;
    suggested_media_type: ThreadsSuggestedMediaType;
    media_prompt_or_notes: string;
    reply_link: string;
  };
  linkedin_post: {
    body: string;
    hook_char_count: number;
    total_char_count: number;
    suggested_media_type: LinkedInSuggestedMediaType;
    first_comment_link: string;
  };
  carousel_pack: {
    document_title: string;
    aspect_ratio: '4:5 (1080x1350)';
    slides: GhostwriterCarouselSlide[];
  };
}

export interface DailyXOutput {
  post: string;
  reply_link: string;
  suggested_media_type: XSuggestedMediaType;
  media_prompt_or_notes: string;
}

export interface DailyThreadsOutput {
  post: string;
  topic_tag: string;
  reply_link: string;
  suggested_media_type: ThreadsSuggestedMediaType;
  media_prompt_or_notes: string;
}

export interface DailyLinkedInOutput {
  post: string;
  first_comment_link: string;
  suggested_media_type: LinkedInSuggestedMediaType;
  carousel_pack: {
    document_title: string;
    aspect_ratio: '4:5 (1080x1350)';
    slides: GhostwriterCarouselSlide[];
  };
}

export interface DailyGhostwriteOutput {
  x: DailyXOutput;
  threads: DailyThreadsOutput;
  linkedin: DailyLinkedInOutput;
}


