export type PlatformId = 'x' | 'threads' | 'linkedin';

export type SourceKind = 'arxiv' | 'github' | 'blog' | 'youtube' | 'raw_markdown';

export type DraftStatus = 'DRAFT' | 'IN_REVIEW' | 'APPROVED' | 'SCHEDULED' | 'PUBLISHED';

export type WorkspaceRole = 'ADMIN' | 'CREATOR' | 'REVIEWER';

export type CarouselSlideRole =
  | 'cover'
  | 'problem'
  | 'mechanism'
  | 'benchmarks'
  | 'tradeoffs'
  | 'checklist'
  | 'cta';

export const SLIDE_WORD_LIMITS: Record<number, number> = {
  1: 15,
  2: 30,
  3: 35,
  4: 30,
  5: 35,
  6: 35,
  7: 20,
};

export const SLIDE_ROLE_BY_INDEX: Record<number, CarouselSlideRole> = {
  1: 'cover',
  2: 'problem',
  3: 'mechanism',
  4: 'benchmarks',
  5: 'tradeoffs',
  6: 'checklist',
  7: 'cta',
};

export interface ExtractedContent {
  articleId?: string;
  sourceId: string;
  inputType: 'url' | 'raw_markdown';
  sourceKind: SourceKind;
  canonicalUrl: string;
  domain: string;
  title: string;
  cleanMarkdown: string;
  rawCharCount: number;
  cleanCharCount: number;
  urlsStrippedCount: number;
  extractedAtIso: string;
  extractLatencyMs: number;
  cached: boolean;
}

export type GateViolationCode =
  | 'CHAR_OVERFLOW'
  | 'CHAR_UNDERFLOW'
  | 'IN_BODY_URL'
  | 'ILLEGAL_HASHTAG'
  | 'INVALID_TOPIC_TAG'
  | 'STYLIZED_UNICODE_SURROGATE'
  | 'LINKEDIN_HOOK_FOLD_BREACH'
  | 'LINKEDIN_PARAGRAPH_SPACING'
  | 'CAROUSEL_SLIDE_COUNT'
  | 'CAROUSEL_SLIDE_WORD_BUDGET'
  | 'CAROUSEL_SLIDE_FORMAT'
  | 'MISSING_DOCUMENT_TITLE'
  | 'BANNED_AI_CLICHE'
  | 'ENGAGEMENT_BAIT'
  | 'NARRATIVE_PREAMBLE'
  | 'MISSING_DEBATE_QUESTION'
  | 'UPSTREAM_ERROR';

export interface GateViolation {
  code: GateViolationCode;
  platform: PlatformId;
  message: string;
  actual?: string | number;
  limit?: string | number;
}

export interface CycleTelemetry {
  id: string;
  actionType: string;
  label: string;
  model: string | null;
  durationMs: number;
  tokensIn: number;
  tokensOut: number;
  thoughtTokens?: number;
  groundingQueries: number;
  costUsd: number;
  costInr: number;
  createdAtIso: string;
}

export interface GenerationMeta {
  platform: PlatformId;
  model: string;
  latencyMs: number;
  repairAttempted: boolean;
  repairedSuccessfully: boolean;
  degraded: boolean;
  errorCode?: 'UPSTREAM_TIMEOUT' | 'UPSTREAM_ERROR' | 'EMPTY_RESPONSE' | 'SCHEMA_INVALID' | 'QUALITY_GATE_FAILED';
  errorMessage?: string;
  violations: GateViolation[];
  passedQualityGate: boolean;
  generatedAtIso: string;
  telemetry?: CycleTelemetry;
}

export interface XPostPayload {
  platform: 'x';
  draftId?: string;
  post: string;
  char_count: number;
  paragraph_count: number;
  closing_question_chars: number;
  reply_link: string;
  suggested_media_type: 'single_image';
  media_aspect_ratio: '16:9';
  media_prompt_or_notes: string;
  meta: GenerationMeta;
}

export interface ThreadsPostPayload {
  platform: 'threads';
  draftId?: string;
  post: string;
  char_count: number;
  topic_tag: string;
  reply_link: string;
  suggested_media_type: 'single_image' | 'carousel_images';
  media_aspect_ratio: '1:1';
  media_prompt_or_notes: string;
  meta: GenerationMeta;
}

export interface CarouselSlideBlueprint {
  slide_num: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  role: CarouselSlideRole;
  title: string;
  content: string;
  word_count: number;
  max_words: number;
}

export interface CarouselBlueprint {
  document_title: string;
  aspect_ratio: '4:5 (1080x1350)';
  theme: {
    background: '#0F172A';
    foreground: '#F8FAFC';
    accent: '#06B6D4';
  };
  slides: CarouselSlideBlueprint[];
}

export interface LinkedInPostPayload {
  platform: 'linkedin';
  draftId?: string;
  carouselId?: string;
  post: string;
  hook_char_count: number;
  total_char_count: number;
  paragraph_count: number;
  first_comment_link: string | null;
  suggested_media_type: 'pdf_carousel' | 'none';
  carousel_pack?: CarouselBlueprint;
  meta: GenerationMeta;
}

export interface DraftComment {
  id: string;
  authorName: string;
  authorRole: WorkspaceRole;
  body: string;
  createdAtIso: string;
}

export interface UploadedImageAsset {
  id: string;
  url: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface WorkspaceDraftRecord {
  id: string;
  workspaceId: string;
  platform: PlatformId;
  status: DraftStatus;
  sourceTitle: string;
  sourceDomain: string;
  sourceUrl: string;
  post: string;
  replyLink: string;
  topicTag?: string;
  mediaPrompt: string;
  imageAsset?: UploadedImageAsset | null;
  carouselId?: string;
  carouselPack?: CarouselBlueprint;
  syntheticMediaDisclosure?: boolean;
  disclosureLabel?: string;
  scheduledAtIso?: string;
  publishedAtIso?: string;
  comments: DraftComment[];
  lastGateViolations: GateViolation[];
  createdAtIso: string;
  updatedAtIso: string;
}

export interface TelemetryLogEntry {
  runId: string;
  timestampIso: string;
  urlOrSource: string;
  extractMs: number;
  xMs: number | null;
  threadsMs: number | null;
  linkedinMs: number | null;
  totalE2EMs: number;
}

export interface JudgeVerdict {
  platform: PlatformId;
  judgeModel: string;
  faithfulnessScore: number; // 1-5
  voiceScore: number; // 1-5
  formattingScore: number; // 1-5
  passed: boolean;
  hallucinatedClaims: string[];
  rationale: string;
  evaluatedAtIso: string;
}

// ---------------------------------------------------------------------------
// Phase 1 BRD: Solo Loop, Voice Calibration, Platform Read-Mode Preview & Usage
// ---------------------------------------------------------------------------

export type WorkspaceMode = 'SOLO' | 'AGENCY_CLIENT';

export type PreviewPlatformId =
  | 'linkedin'
  | 'x_free'
  | 'x_premium'
  | 'threads'
  | 'instagram';

export type DeviceView = 'mobile' | 'desktop';

export type SoloSourceKind = 'FAVORITE_LINK' | 'SUGGESTED_CARD' | 'MANUAL_PASTE' | 'MEDIA';
export type SourceExtractStatus = 'READY' | 'BLOCKED_FALLBACK' | 'NEEDS_PASTE';
export type VoiceSentiment = 'KEEP' | 'AVOID' | 'SAMPLE';
export type BriefStatus = 'DRAFT' | 'APPROVED';
export type SoloDraftStage = 'DRAFT' | 'IN_REVIEW' | 'CHANGES_REQUESTED' | 'APPROVED';
export type MediaAssetType = 'IMAGE' | 'AUDIO' | 'VIDEO';

export interface VoiceSliders {
  directness: number; // 0-100
  technicalDepth: number; // 0-100
  warmth: number; // 0-100
  punchiness: number; // 0-100
}

export interface CalibrationQuestionAnswer {
  id: string;
  prompt: string;
  answer: string;
}

export interface VoiceExampleRecord {
  id: string;
  excerpt: string;
  sentiment: VoiceSentiment;
  createdAtIso: string;
}

export type VoiceDimensionKey =
  | 'hook_style'
  | 'stance_skepticism'
  | 'structure_cadence'
  | 'taboo_boundaries';

export interface VoiceStarterAnswers {
  primaryNiche: string;
  targetReader: string;
  petPeeves: string;
}

export interface VoiceDimensions {
  hookStyle: string;
  stanceSkepticism: string;
  structureCadence: string;
  tabooBoundaries: string;
}

export interface VoiceChatTurn {
  id: string;
  role: 'assistant' | 'user';
  content: string;
  targetDimensions?: VoiceDimensionKey[];
  createdAtIso: string;
}

export interface AdaptiveVoiceProfileJson {
  starterAnswers: VoiceStarterAnswers;
  pastPostsCount: number;
  ingestionMode: 'paste' | 'file' | 'clipboard' | 'skipped' | 'none';
  dimensions: VoiceDimensions;
  resolvedDimensions: VoiceDimensionKey[];
  styleSummary: string;
  sampleTopic: string;
  liveSamplePost: string;
  chatTurns: VoiceChatTurn[];
  turnCount: number;
}

export interface VoiceProfileRecord {
  id: string;
  name: string;
  sliders: VoiceSliders;
  bannedTerms: string[];
  calibrationAnswers: CalibrationQuestionAnswer[];
  examples: VoiceExampleRecord[];
  voiceLocked: boolean;
  voiceConfidence: number; // 0-100
  voiceProfileJson: AdaptiveVoiceProfileJson;
  updatedAtIso: string;
}

export interface SoloSourceRecord {
  id: string;
  kind: SoloSourceKind;
  url: string | null;
  title: string;
  status: SourceExtractStatus;
  rawText: string;
  fallbackMessage?: string;
  paywallDetected?: boolean;
  paywallReason?: string;
  telemetry?: CycleTelemetry;
  createdAtIso: string;
}

export type SoloStage = 'source' | 'breakdown' | 'questions' | 'draft';

export interface BreakdownItem {
  id: string;
  text: string;
  selected: boolean;
}

export interface SoloEditorAnswers {
  selectedAngle: string;
  customAngle: string;
  targetAudience: string;
  trimNote: string;
  includeCarousel: boolean;
}

export interface SoloBreakdown {
  overview: string;
  takeaways: BreakdownItem[];
  drawbacks: BreakdownItem[];
  suggestedAngles: string[];
}

export interface SoloBriefRecord {
  id: string;
  sourceId: string;
  takeaway: string;
  angle: string;
  focusNote: string;
  breakdown?: SoloBreakdown;
  editorAnswers?: SoloEditorAnswers;
  status: BriefStatus;
  createdAtIso: string;
}

export interface SoloToMultiHandoff {
  id: string;
  sourceId?: string;
  sourceUrl?: string;
  sourceTitle?: string;
  sourceText: string;
  preselectCarousel: boolean;
  sourceBlocked?: boolean;
  blockedReason?: string;
  breakdown?: SoloBreakdown;
  prefillBrief?: SoloBriefRecord;
}

export interface MediaAssetRecord {
  id: string;
  sourceId?: string | null;
  draftId?: string | null;
  mediaType: MediaAssetType;
  storageRef: string;
  contextNote: string;
  createdAtIso: string;
}

export interface SoloDraftRecord {
  id: string;
  briefId: string;
  voiceProfileId?: string | null;
  platform: PreviewPlatformId;
  body: string;
  version: number;
  stage: SoloDraftStage;
  mediaAsset?: MediaAssetRecord | null;
  updatedAtIso: string;
}

export interface UsageLogSummary {
  totalRuns: number;
  totalTokensIn: number;
  totalTokensOut: number;
  totalThoughtTokens?: number;
  totalGroundingQueries?: number;
  totalDurationMs?: number;
  totalEstimatedCostUsd: number;
  totalEstimatedCostInr?: number;
  recent: Array<{
    id: string;
    actionType: string;
    label?: string;
    model: string | null;
    tokensIn: number;
    tokensOut: number;
    thoughtTokens?: number;
    groundingQueries?: number;
    durationMs?: number;
    estimatedCost: number;
    costInr?: number;
    createdAtIso: string;
  }>;
}

export type HomeFeedTabId = 'for_you' | 'saved' | 'active_briefs';

export interface HomeFeedItem {
  id: string;
  url: string | null;
  domain: string;
  title: string;
  summary: string;
  imageUrl: string | null;
  publishedAtLabel: string;
  saved: boolean;
  sourceType: 'article' | 'youtube' | 'brief';
  briefId?: string;
  sourceId?: string;
  prefillSourceText?: string;
  prefillBreakdown?: SoloBreakdown;
  blocked?: boolean;
  paywallDetected?: boolean;
  blockedReason?: string;
}

export interface HomeFeedResponse {
  ok: boolean;
  niche: string;
  forYou: HomeFeedItem[];
  saved: HomeFeedItem[];
  activeBriefs: HomeFeedItem[];
  generatedAtIso: string | null;
  warning?: string;
  telemetry?: CycleTelemetry;
}

export interface WorkspaceSettingsRecord {
  workspaceId: string;
  workspaceName: string;
  creatorHandle: string;
  voiceLocked: boolean;
  voiceConfidence: number;
  voiceProfileName: string;
}

export interface HealthSubsystemCheck {
  id: string;
  name: string;
  status: 'Active' | 'Degraded';
  latencyMs: number;
  timestampUtc: string;
  detail: string;
}

// ---------------------------------------------------------------------------
// Chat Architecture, Two-State Thinking Timeline & India IT Rules Compliance
// ---------------------------------------------------------------------------

export const DEFAULT_SYNTHETIC_MEDIA_DISCLOSURE =
  'Disclosure: Created or adapted with AI assistance.';

export type ChatModelId = 'gemini-4-hydrogen' | 'gemini-4-neon';

export type ChatThinkingLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'XHIGH';

export type ThoughtStepStatus = 'pending' | 'active' | 'completed';

export interface ThoughtStep {
  id: string;
  label: string;
  status: ThoughtStepStatus;
  summary: string;
}

export interface ChatMessageRecord {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  model?: ChatModelId | null;
  thinkingLevel?: ChatThinkingLevel | null;
  thoughtSteps?: ThoughtStep[];
  durationMs?: number;
  tokensIn?: number;
  tokensOut?: number;
  thoughtTokens?: number;
  costUsd?: number;
  costInr?: number;
  stopped?: boolean;
  errorMessage?: string;
  createdAtIso: string;
}

export interface ChatSessionRecord {
  id: string;
  workspaceId: string;
  title: string;
  voiceProfileId?: string | null;
  lockedVoiceName?: string | null;
  rollingSummary?: string | null;
  activeModel: ChatModelId;
  activeThinkingLevel: ChatThinkingLevel;
  messages: ChatMessageRecord[];
  updatedAtIso: string;
  createdAtIso: string;
}
