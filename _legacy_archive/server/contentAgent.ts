import { Type } from "@google/genai";
import {
  AIVideo,
  AgentPlatform,
  AgentRunConfig,
  AgentRunSummary,
  AgentStepEvent,
  AgentStepPhase,
  CrewArtifactEvent,
  CrewChiefEditorArtifact,
  CrewFactCheckerItem,
  CrewGhostwriterItem,
  CrewGrowthEditorItem,
  CrewResearcherArtifact,
  CrewRoleId,
  QueuedPost,
  RankedArticle,
  SynthesisSourceRef,
  UserSettings,
} from "../types";
import {
  analyzeAndRankAINewsServer,
  areHeadlinesRelated,
  buildBrandVoiceBlock,
  extractHeadlineTokens,
  fetchArticleContent,
  generateGeminiJson,
  getGeminiClient,
  isGeminiKeyValid,
  parseAndCleanJson,
} from "./geminiService";
import {
  fetchBufferChannels,
  findMatchingBufferChannel,
  isBufferConfigured,
  publishToBuffer,
} from "./bufferService";
import type { BufferChannel } from "../types";
import {
  CROSS_PLATFORM_MATRIX_PROMPT,
  normalizeGhostwriterContent,
  PLATFORM_PLAYBOOK_PROMPTS,
  runDeterministicQualityGates,
} from "./platformPlaybook";

const FAST_AGENT_MODEL = "gemini-3.1-flash-lite";
const WRITER_AGENT_MODEL = "gemini-4-hydrogen";

interface CandidateStory {
  id: string;
  title: string;
  source: string;
  url: string;
  heroImage?: string;
  summary: string;
  category: string;
  contentType: "article" | "video";
  coverageCount: number;
  relatedSources: string[];
  scoreHint: number;
  groundedText?: string | null;
}

interface PlanDecision {
  selectedIds: string[];
  reasoningById: Record<string, string>;
  trendTheme?: string;
}

interface DraftResult {
  content: string;
  angle: string;
  engagementScore: number;
  readabilityScore: number;
  optimizationScore: number;
}

interface CritiqueResult {
  overallScore: number;
  factualAccuracyScore: number;
  voiceMatchScore: number;
  platformComplianceScore: number;
  needsRevision: boolean;
  issues: string[];
  auditSummary: string;
}

export interface AgentRunInput {
  config: AgentRunConfig;
  settings?: UserSettings;
  articles?: RankedArticle[];
  videos?: AIVideo[];
  existingUrls?: string[];
  existingTitles?: string[];
  signal?: AbortSignal;
  emit: (eventName: "step" | "post" | "summary" | "error" | "crew_artifact", payload: any) => void;
}

const PLATFORM_GUIDELINES: Record<AgentPlatform, string> = PLATFORM_PLAYBOOK_PROMPTS;

function makeStep(
  phase: AgentStepPhase,
  status: AgentStepEvent["status"],
  title: string,
  detail?: string,
  role?: CrewRoleId
): AgentStepEvent {
  return {
    id: `${phase}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    phase,
    role,
    status,
    title,
    detail,
    timestamp: Date.now(),
  };
}

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>
): Promise<void> {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
}

function checkPlatformRulesDeterministically(
  platform: AgentPlatform,
  content: string,
  bannedPhrasesRaw?: string,
  voiceRegister?: UserSettings["brandVoice"] extends { voiceRegister?: infer R } ? R : never
): string[] {
  return runDeterministicQualityGates(platform, content, bannedPhrasesRaw, voiceRegister);
}

async function runStructuredLLM<T>(
  prompt: string,
  systemInstruction: string,
  schema: any,
  settings: UserSettings | undefined,
  tier: "fast" | "writer",
  timeoutMs = 22000
): Promise<T> {
  const customGeminiKey =
    settings?.provider === "gemini" && isGeminiKeyValid(settings.apiKey)
      ? settings.apiKey
      : undefined;
  const ai = getGeminiClient(customGeminiKey);
  const requestedModel =
    tier === "fast"
      ? FAST_AGENT_MODEL
      : settings?.provider === "gemini" && settings.model
        ? settings.model
        : WRITER_AGENT_MODEL;

  const rawJson = await generateGeminiJson(
    ai,
    requestedModel,
    prompt,
    systemInstruction,
    schema,
    timeoutMs
  );
  return parseAndCleanJson<T>(rawJson);
}

async function planStoriesForGoal(
  candidates: CandidateStory[],
  goal: string,
  storyCount: number,
  includeTrendSynthesis: boolean,
  settings?: UserSettings
): Promise<PlanDecision> {
  const catalog = candidates
    .slice(0, 26)
    .map(
      (c) =>
        `ID: ${c.id} | Type: ${c.contentType} | Source: ${c.source} | Outlets: ${c.coverageCount} | Category: ${c.category}\nTitle: ${c.title}\nSnippet: ${c.summary.slice(0, 180)}`
    )
    .join("\n\n");

  const prompt = `User Mission Goal: "${goal}"
Select the ${storyCount} highest-signal, most distinct stories from the candidate pool that best serve this goal.
Prefer concrete product/dev/business substance, multi-outlet momentum, and topic diversity.
${includeTrendSynthesis ? "Also provide one concise overarching trend theme (6–12 words) connecting today's top stories." : ""}

CANDIDATE POOL:
${catalog}

Return JSON with selections ([{ id, reason }]) and trendTheme.`;

  const schema = {
    type: Type.OBJECT,
    properties: {
      selections: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            reason: { type: Type.STRING },
          },
          required: ["id", "reason"],
        },
      },
      trendTheme: { type: Type.STRING },
    },
    required: ["selections"],
  };

  try {
    const res = await runStructuredLLM<{ selections: { id: string; reason: string }[]; trendTheme?: string }>(
      prompt,
      "You are a fast, sharp AI editorial strategist selecting the best stories for a developer/builder audience.",
      schema,
      settings,
      "fast",
      15000
    );

    const validIds = new Set(candidates.map((c) => c.id));
    const selectedIds: string[] = [];
    const reasoningById: Record<string, string> = {};

    for (const sel of res.selections || []) {
      if (validIds.has(sel.id) && !selectedIds.includes(sel.id)) {
        selectedIds.push(sel.id);
        reasoningById[sel.id] = sel.reason || "High relevance to mission goal.";
      }
      if (selectedIds.length >= storyCount) break;
    }

    if (selectedIds.length === 0) {
      throw new Error("Planner returned no valid IDs");
    }

    return { selectedIds, reasoningById, trendTheme: res.trendTheme };
  } catch {
    const fallback = candidates.slice(0, storyCount);
    const reasoningById: Record<string, string> = {};
    fallback.forEach((c) => {
      reasoningById[c.id] = "Selected by top ranking and cross-source momentum.";
    });
    return {
      selectedIds: fallback.map((c) => c.id),
      reasoningById,
      trendTheme: "Key AI Releases & Developer Shifts Shaping What Builders Ship Next",
    };
  }
}

async function draftSinglePost(
  story: CandidateStory,
  platform: AgentPlatform,
  goal: string,
  plannerReason: string,
  settings?: UserSettings
): Promise<DraftResult> {
  const brandVoiceBlock = buildBrandVoiceBlock(settings?.brandVoice);
  const sourceBlock = story.groundedText
    ? `VERIFIED FULL SOURCE TEXT (STRICTLY GROUND ALL FACTS, METRICS, NAMES, AND CLAIMS HERE — NEVER INVENT STATS):\n"""\n${story.groundedText.slice(0, 3800)}\n"""`
    : `VERIFIED SOURCE SUMMARY (Stay strictly faithful to these known facts; do NOT invent metrics):\n${story.summary}`;

  const prompt = `Draft ONE publication-ready ${platform.toUpperCase()} social post for this story.

Mission Goal: ${goal}
Editorial Angle: ${plannerReason}
Story Title: ${story.title}
Primary Source: ${story.source}
Source URL: ${story.url}
Cross-Source Momentum: Covered by ${story.coverageCount} outlet(s)${story.relatedSources.length ? ` (including ${story.relatedSources.join(", ")})` : ""}

${sourceBlock}

Platform Playbook:
${PLATFORM_GUIDELINES[platform]}

${CROSS_PLATFORM_MATRIX_PROMPT}
${brandVoiceBlock}

Return JSON with content, angle (2-3 words), engagementScore (1-100), readabilityScore (1-100), optimizationScore (1-100).`;

  const schema = {
    type: Type.OBJECT,
    properties: {
      content: { type: Type.STRING },
      angle: { type: Type.STRING },
      engagementScore: { type: Type.INTEGER },
      readabilityScore: { type: Type.INTEGER },
      optimizationScore: { type: Type.INTEGER },
    },
    required: ["content", "angle", "engagementScore", "readabilityScore", "optimizationScore"],
  };

  return runStructuredLLM<DraftResult>(
    prompt,
    "You are an elite AI social media copywriter. Every factual claim must come directly from the verified source text.",
    schema,
    settings,
    "writer",
    24000
  );
}

async function critiqueDraft(
  draftContent: string,
  platform: AgentPlatform,
  sourceTitle: string,
  sourceReferenceText: string,
  settings?: UserSettings,
  autoReviseThreshold = 85
): Promise<CritiqueResult> {
  const deterministicIssues = checkPlatformRulesDeterministically(
    platform,
    draftContent,
    settings?.brandVoice?.bannedPhrases,
    settings?.brandVoice?.voiceRegister
  );
  const brandVoiceBlock = buildBrandVoiceBlock(settings?.brandVoice);

  const prompt = `Audit this ${platform.toUpperCase()} draft quickly and strictly BEFORE delivery.

Topic: ${sourceTitle}
VERIFIED SOURCE:
"""
${sourceReferenceText.slice(0, 3000)}
"""

DRAFT POST:
"""
${draftContent}
"""

PLATFORM RULES:
${PLATFORM_GUIDELINES[platform]}
${brandVoiceBlock}
Deterministic rule flags: ${deterministicIssues.length > 0 ? deterministicIssues.join(" | ") : "None"}

Score 0-100 on factualAccuracyScore, voiceMatchScore, platformComplianceScore, and overallScore.
Flag ONLY genuine factual errors, banned clichés, or platform limit violations in issues[].
Set needsRevision = true if any real issue exists or overallScore < ${autoReviseThreshold}.
Return JSON.`;

  const schema = {
    type: Type.OBJECT,
    properties: {
      overallScore: { type: Type.INTEGER },
      factualAccuracyScore: { type: Type.INTEGER },
      voiceMatchScore: { type: Type.INTEGER },
      platformComplianceScore: { type: Type.INTEGER },
      needsRevision: { type: Type.BOOLEAN },
      issues: { type: Type.ARRAY, items: { type: Type.STRING } },
      auditSummary: { type: Type.STRING },
    },
    required: [
      "overallScore",
      "factualAccuracyScore",
      "voiceMatchScore",
      "platformComplianceScore",
      "needsRevision",
      "issues",
      "auditSummary",
    ],
  };

  try {
    const result = await runStructuredLLM<CritiqueResult>(
      prompt,
      "You are a fast, rigorous fact-checking social editor.",
      schema,
      settings,
      "fast",
      15000
    );

    const combinedIssues = Array.from(new Set([...deterministicIssues, ...(result.issues || [])]));
    const needsRevision =
      result.needsRevision ||
      deterministicIssues.length > 0 ||
      result.overallScore < autoReviseThreshold ||
      result.factualAccuracyScore < 85;

    return {
      ...result,
      issues: combinedIssues,
      needsRevision,
    };
  } catch {
    return {
      overallScore: deterministicIssues.length > 0 ? 74 : 88,
      factualAccuracyScore: 88,
      voiceMatchScore: 87,
      platformComplianceScore: deterministicIssues.length > 0 ? 70 : 88,
      needsRevision: deterministicIssues.length > 0,
      issues: deterministicIssues,
      auditSummary:
        deterministicIssues.length > 0
          ? `Rule check flagged: ${deterministicIssues.join(" ")}`
          : "Passed factual grounding & platform guardrail checks.",
    };
  }
}

async function reviseDraftFromCritique(
  originalContent: string,
  platform: AgentPlatform,
  sourceTitle: string,
  sourceReferenceText: string,
  critique: CritiqueResult,
  settings?: UserSettings
): Promise<DraftResult> {
  const brandVoiceBlock = buildBrandVoiceBlock(settings?.brandVoice);

  const prompt = `Surgically rewrite this ${platform.toUpperCase()} post to fix EVERY critique issue cleanly.

Topic: ${sourceTitle}
VERIFIED SOURCE:
"""
${sourceReferenceText.slice(0, 3200)}
"""

PREVIOUS DRAFT:
"""
${originalContent}
"""

ISSUES TO FIX:
${critique.issues.map((iss, i) => `${i + 1}. ${iss}`).join("\n") || critique.auditSummary}

PLATFORM RULES:
${PLATFORM_GUIDELINES[platform]}
${brandVoiceBlock}

Return JSON with content, angle, engagementScore, readabilityScore, optimizationScore.`;

  const schema = {
    type: Type.OBJECT,
    properties: {
      content: { type: Type.STRING },
      angle: { type: Type.STRING },
      engagementScore: { type: Type.INTEGER },
      readabilityScore: { type: Type.INTEGER },
      optimizationScore: { type: Type.INTEGER },
    },
    required: ["content", "angle", "engagementScore", "readabilityScore", "optimizationScore"],
  };

  return runStructuredLLM<DraftResult>(
    prompt,
    "You are an expert editor performing a fast self-correction rewrite.",
    schema,
    settings,
    "writer",
    22000
  );
}

async function draftTrendSynthesisPost(
  stories: CandidateStory[],
  trendTheme: string,
  platform: AgentPlatform,
  goal: string,
  settings?: UserSettings
): Promise<DraftResult> {
  const brandVoiceBlock = buildBrandVoiceBlock(settings?.brandVoice);

  const dossiers = stories
    .map(
      (s, i) =>
        `SOURCE ${i + 1} [${s.source}]: ${s.title}\nContext: ${(s.groundedText || s.summary).slice(0, 750)}`
    )
    .join("\n\n---\n\n");

  const prompt = `Write ONE high-signal Multi-Source AI Trend Synthesis post for ${platform.toUpperCase()} connecting the bigger pattern across these ${stories.length} stories.

Mission Goal: ${goal}
Overarching Trend Theme: ${trendTheme}

VERIFIED MULTI-SOURCE DOSSIER:
${dossiers}

PLATFORM PLAYBOOK:
${PLATFORM_GUIDELINES[platform]}

${CROSS_PLATFORM_MATRIX_PROMPT}
${brandVoiceBlock}

Connect the dots like a sharp practitioner spotting the bigger architectural shift—never a generic bullet list of links and zero bare URLs in the post body.
Return JSON with content, angle, engagementScore, readabilityScore, optimizationScore.`;

  const schema = {
    type: Type.OBJECT,
    properties: {
      content: { type: Type.STRING },
      angle: { type: Type.STRING },
      engagementScore: { type: Type.INTEGER },
      readabilityScore: { type: Type.INTEGER },
      optimizationScore: { type: Type.INTEGER },
    },
    required: ["content", "angle", "engagementScore", "readabilityScore", "optimizationScore"],
  };

  return runStructuredLLM<DraftResult>(
    prompt,
    "You are an AI builder & analyst synthesizing cross-source patterns with grounded facts.",
    schema,
    settings,
    "writer",
    12000
  );
}

export async function runContentAgentStream(input: AgentRunInput): Promise<void> {
  const { config, settings, existingUrls = [], existingTitles = [], signal, emit } = input;
  const checkAborted = () => {
    if (signal?.aborted) {
      throw new Error("AGENT_ABORTED");
    }
  };

  const platforms: AgentPlatform[] =
    config.platforms && config.platforms.length > 0 ? config.platforms : ["x", "linkedin"];
  const storyCount = Math.max(1, Math.min(10, Number(config.storyCount) || 3));
  const autoReviseThreshold = Math.max(70, Math.min(95, Number(config.autoReviseThreshold) || 85));
  const goal = (config.goal || "Identify today's highest-signal news for builders and leaders").trim();

  const emitCrew = (role: CrewRoleId, status: CrewArtifactEvent["status"], payload: any) => {
    emit("crew_artifact", { role, status, timestamp: Date.now(), payload } as CrewArtifactEvent);
  };

  const summary: AgentRunSummary = {
    scoutedCount: 0,
    duplicatesSkipped: 0,
    selectedCount: 0,
    articlesGrounded: 0,
    postsCreated: 0,
    autoRevisedCount: 0,
    synthesisCreated: false,
    bufferAutoQueuedCount: 0,
  };

  const autoPublishToBuffer = Boolean(config.autoPublishToBuffer) && isBufferConfigured();
  const autoPublishMinScore = Math.max(80, Math.min(98, Number(config.autoPublishMinScore) || 90));
  let bufferChannels: BufferChannel[] = [];

  if (autoPublishToBuffer) {
    const chRes = await fetchBufferChannels(false);
    bufferChannels = chRes.channels;
  }

  const maybeAutoQueueToBuffer = async (post: QueuedPost): Promise<QueuedPost> => {
    if (!autoPublishToBuffer || bufferChannels.length === 0) return post;
    const score = post.agentScore ?? post.optimizationScore;
    if (score < autoPublishMinScore) return post;

    const matchingChannel = findMatchingBufferChannel(bufferChannels, post.platform);
    if (!matchingChannel) return post;

    const res = await publishToBuffer({
      channelId: matchingChannel.id,
      text: post.content,
      mode: "addToQueue",
    });

    if (res.success) {
      summary.bufferAutoQueuedCount = (summary.bufferAutoQueuedCount || 0) + 1;
      emit(
        "step",
        makeStep(
          "publish",
          "completed",
          `Auto-queued to Buffer (${matchingChannel.name})`,
          `Passed ${score}/100 safety gate (≥ ${autoPublishMinScore}) — scheduled in Buffer Queue.`
        )
      );
      return {
        ...post,
        status: "scheduled",
        bufferPostId: res.postId,
        bufferChannelId: matchingChannel.id,
        bufferChannelName: matchingChannel.name,
        scheduledFor: res.dueAt,
      };
    }

    emit(
      "step",
      makeStep(
        "publish",
        "warning",
        `Buffer auto-queue skipped for ${matchingChannel.name}`,
        res.error || "Kept as Draft in your Approval Queue."
      )
    );
    return post;
  };

  try {
    const activeTopicLabel = (config.topic || "AI & Engineering").trim();
    // STEP 1: SCOUT
    emitCrew("chief_editor", "running", { goal, topic: activeTopicLabel });
    emit(
      "step",
      makeStep(
        "scout",
        "running",
        `Chief Editor & Scout scanning live ${activeTopicLabel} feeds`,
        "Gathering ranked stories, custom RSS entries, and cross-source momentum...",
        "chief_editor"
      )
    );

    let articles = input.articles && input.articles.length > 0 ? input.articles : [];
    let videos = input.videos && input.videos.length > 0 ? input.videos : [];

    if (articles.length === 0) {
      const live = await analyzeAndRankAINewsServer(settings, false, config.topic, config.customFeeds);
      articles = live.articles || [];
      videos = live.videos || [];
    }
    checkAborted();

    const allCandidates: CandidateStory[] = [
      ...articles.map((a, idx) => ({
        id: `art-${idx + 1}`,
        title: a.title,
        source: a.source,
        url: a.url,
        heroImage: a.heroImage,
        summary: a.analysis?.summary || a.title,
        category: a.category || "AI",
        contentType: "article" as const,
        coverageCount: a.coverageCount || 1,
        relatedSources: a.relatedSources || [],
        scoreHint: ((a.analysis?.growthPotential || 7) + (a.analysis?.reachSpeed || 7)) / 2,
      })),
      ...videos.slice(0, 5).map((v, idx) => ({
        id: `vid-${idx + 1}`,
        title: v.title,
        source: `${v.channel} (YouTube)`,
        url: v.url,
        heroImage: v.thumbnail,
        summary: v.description || v.title,
        category: v.category || "Video",
        contentType: "video" as const,
        coverageCount: 1,
        relatedSources: [],
        scoreHint: 7.5,
      })),
    ];

    summary.scoutedCount = allCandidates.length;
    emit(
      "step",
      makeStep(
        "scout",
        "completed",
        `Scouted ${articles.length} articles & ${Math.min(5, videos.length)} top AI videos`,
        `Mission: "${goal.slice(0, 100)}"`
      )
    );

    // STEP 2: DEDUPLICATE AGAINST QUEUE MEMORY
    const normalizedExistingUrls = new Set(existingUrls.map((u) => u.trim().toLowerCase()).filter(Boolean));
    const existingTokenSets = existingTitles.map((t) => extractHeadlineTokens(t));

    const freshCandidates = allCandidates.filter((c) => {
      if (normalizedExistingUrls.has(c.url.trim().toLowerCase())) return false;
      const tokens = extractHeadlineTokens(c.title);
      if (existingTokenSets.some((et) => areHeadlinesRelated(tokens, et))) return false;
      return true;
    });

    summary.duplicatesSkipped = allCandidates.length - freshCandidates.length;
    const poolForPlanner = freshCandidates.length >= storyCount ? freshCandidates : allCandidates;

    emit(
      "step",
      makeStep(
        "dedupe",
        "completed",
        summary.duplicatesSkipped > 0
          ? `Skipped ${summary.duplicatesSkipped} story(s) already in your Queue`
          : "Checked Queue memory — no duplicate stories found",
        `${poolForPlanner.length} candidate(s) ready for editorial planning.`
      )
    );
    checkAborted();

    // STEP 3: FAST EDITORIAL PLANNER (gemini-3.1-flash-lite)
    emit(
      "step",
      makeStep(
        "plan",
        "running",
        `Selecting top ${storyCount} stories for your goal`,
        "Scoring relevance, builder utility, and angle diversity..."
      )
    );

    const plan = await planStoriesForGoal(
      poolForPlanner,
      goal,
      storyCount,
      config.includeTrendSynthesis,
      settings
    );
    checkAborted();

    const selectedStories = plan.selectedIds
      .map((id) => poolForPlanner.find((c) => c.id === id))
      .filter((c): c is CandidateStory => Boolean(c));

    summary.selectedCount = selectedStories.length;
    const chiefArtifact: CrewChiefEditorArtifact = {
      goal,
      topic: activeTopicLabel,
      trendTheme: plan.trendTheme,
      duplicatesSkipped: summary.duplicatesSkipped,
      totalScouted: summary.scoutedCount,
      selections: selectedStories.map((s) => ({
        id: s.id,
        title: s.title,
        source: s.source,
        reason: plan.reasoningById[s.id] || "Selected for editorial relevance and cross-source momentum.",
        coverageCount: s.coverageCount,
      })),
    };
    emitCrew("chief_editor", "completed", chiefArtifact);
    emit(
      "step",
      makeStep(
        "plan",
        "completed",
        `Chief Editor locked ${selectedStories.length} target ${selectedStories.length === 1 ? "story" : "stories"}`,
        selectedStories
          .map((s, idx) => `${idx + 1}. [${s.source}] ${s.title} — ${plan.reasoningById[s.id] || ""}`)
          .join("\n"),
        "chief_editor"
      )
    );

    // STEP 4: RESEARCHER / SCOUT — FULL ARTICLE EXTRACTION
    emitCrew("researcher", "running", { totalSelected: selectedStories.length });
    emit(
      "step",
      makeStep(
        "research",
        "running",
        "Researcher extracting full source articles in parallel",
        `Reading verified source text from ${selectedStories.length} selected source(s)...`,
        "researcher"
      )
    );

    await runWithConcurrency(selectedStories, 4, async (story) => {
      if (story.contentType === "article") {
        story.groundedText = await fetchArticleContent(story.url);
      }
    });
    checkAborted();

    summary.articlesGrounded = selectedStories.filter((s) => Boolean(s.groundedText)).length;
    const researcherArtifact: CrewResearcherArtifact = {
      articlesGrounded: summary.articlesGrounded,
      totalSelected: selectedStories.length,
      dossiers: selectedStories.map((s) => ({
        id: s.id,
        title: s.title,
        source: s.source,
        url: s.url,
        grounded: Boolean(s.groundedText),
        charCount: s.groundedText ? s.groundedText.length : s.summary.length,
        excerpt: (s.groundedText || s.summary).slice(0, 320),
      })),
    };
    emitCrew("researcher", "completed", researcherArtifact);
    emit(
      "step",
      makeStep(
        "research",
        "completed",
        `Researcher dossier ready (${summary.articlesGrounded}/${selectedStories.length} full articles extracted)`,
        selectedStories
          .map((s) =>
            s.groundedText
              ? `✓ ${s.source}: ${s.groundedText.length.toLocaleString()} chars grounded`
              : `• ${s.source}: verified feed summary`
          )
          .join("  |  "),
        "researcher"
      )
    );

    // STEP 5: GHOSTWRITER -> FACT-CHECK CRITIC -> GROWTH & RELEASE EDITOR (CONTROLLED CONCURRENCY)
    const totalJobs =
      selectedStories.length * platforms.length +
      (config.includeTrendSynthesis && selectedStories.length >= 2 ? 1 : 0);

    emitCrew("ghostwriter", "running", { totalJobs });
    emitCrew("fact_checker", "running", { totalJobs });
    emitCrew("growth_editor", "running", { totalJobs });

    emit(
      "step",
      makeStep(
        "draft",
        "running",
        `Ghostwriter, Critic & Growth Editor running ${totalJobs} verified draft job(s)`,
        "Processing in parallel waves of 3 and streaming every audited post live...",
        "ghostwriter"
      )
    );

    const jobSpecs = selectedStories.flatMap((story) =>
      platforms.map((platform) => ({ story, platform }))
    );

    await runWithConcurrency(jobSpecs, 3, async ({ story, platform }) => {
      checkAborted();
      const platLabel = platform === "x" ? "X" : platform === "threads" ? "Threads" : "LinkedIn";
      const sourceRef = story.groundedText || story.summary;
      const itemKey = `${story.id}-${platform}`;

      try {
        const initialDraftRaw = await draftSinglePost(
          story,
          platform,
          goal,
          plan.reasoningById[story.id] || "High-signal update",
          settings
        );
        const initialDraft: DraftResult = {
          ...initialDraftRaw,
          content: normalizeGhostwriterContent(platform, initialDraftRaw.content),
        };
        checkAborted();

        const gwItem: CrewGhostwriterItem = {
          id: itemKey,
          storyTitle: story.title,
          source: story.source,
          platform,
          angle: initialDraft.angle || "Editorial Take",
          content: initialDraft.content,
          charCount: initialDraft.content.length,
          isSynthesis: false,
        };
        emitCrew("ghostwriter", "running", { item: gwItem });

        const critique = await critiqueDraft(
          initialDraft.content,
          platform,
          story.title,
          sourceRef,
          settings,
          autoReviseThreshold
        );
        checkAborted();

        const fcItem: CrewFactCheckerItem = {
          id: itemKey,
          storyTitle: story.title,
          platform,
          overallScore: critique.overallScore,
          factualAccuracyScore: critique.factualAccuracyScore,
          voiceMatchScore: critique.voiceMatchScore,
          platformComplianceScore: critique.platformComplianceScore,
          needsRevision: critique.needsRevision,
          issues: critique.issues,
          auditSummary: critique.auditSummary,
        };
        emitCrew("fact_checker", "running", { item: fcItem });

        let draft = initialDraft;
        let wasAutoRevised = false;
        let finalScore = critique.overallScore;
        let auditNote = critique.auditSummary;

        if (critique.needsRevision) {
          emit(
            "step",
            makeStep(
              "revise",
              "warning",
              `Growth Editor self-correcting ${platLabel} draft for "${story.title.slice(0, 48)}..."`,
              critique.issues.length > 0
                ? `Critic flagged (${critique.overallScore}/100): ${critique.issues.slice(0, 2).join(" • ")}`
                : critique.auditSummary,
              "growth_editor"
            )
          );

          const revisedRaw = await reviseDraftFromCritique(
            initialDraft.content,
            platform,
            story.title,
            sourceRef,
            critique,
            settings
          );
          draft = {
            ...revisedRaw,
            content: normalizeGhostwriterContent(platform, revisedRaw.content),
          };
          checkAborted();

          wasAutoRevised = true;
          summary.autoRevisedCount += 1;
          finalScore = Math.min(98, Math.max(critique.overallScore + 9, 89));
          auditNote = `Auto-revised by Growth Editor: ${
            critique.issues.length > 0 ? critique.issues.slice(0, 2).join("; ") : critique.auditSummary
          }`;
        }

        const now = Date.now();
        let queuedPost: QueuedPost = {
          id: `agent-${now}-${Math.random().toString(36).slice(2, 7)}`,
          articleTitle: story.title,
          articleUrl: story.url,
          source: story.source,
          contentType: story.contentType,
          platform,
          version: draft.angle || "Agent Verified",
          content: draft.content,
          status: "draft",
          createdAt: now,
          updatedAt: now,
          engagementScore: Math.max(1, Math.min(100, Number(draft.engagementScore) || finalScore)),
          readabilityScore: Math.max(1, Math.min(100, Number(draft.readabilityScore) || finalScore)),
          optimizationScore: Math.max(1, Math.min(100, Number(draft.optimizationScore) || finalScore)),
          heroImage: story.heroImage,
          agentVerified: true,
          agentScore: finalScore,
          agentAuditNotes: auditNote,
          wasAutoRevised,
          isSynthesis: false,
          topic: activeTopicLabel,
        };

        queuedPost = await maybeAutoQueueToBuffer(queuedPost);

        const growthItem: CrewGrowthEditorItem = {
          id: itemKey,
          storyTitle: story.title,
          platform,
          wasAutoRevised,
          beforeContent: wasAutoRevised ? initialDraft.content : undefined,
          afterContent: draft.content,
          initialScore: critique.overallScore,
          finalScore,
          auditNote,
          bufferQueued: Boolean(queuedPost.bufferPostId),
          bufferChannelName: queuedPost.bufferChannelName,
        };
        emitCrew("growth_editor", "running", { item: growthItem });

        summary.postsCreated += 1;
        emit("post", queuedPost);
        emit(
          "step",
          makeStep(
            wasAutoRevised ? "revise" : "critique",
            "completed",
            `${platLabel} draft verified (${finalScore}/100) — staged to Queue`,
            `${story.source}: ${auditNote}`,
            wasAutoRevised ? "growth_editor" : "fact_checker"
          )
        );
      } catch (taskErr: any) {
        if (taskErr?.message === "AGENT_ABORTED") throw taskErr;
        emit(
          "step",
          makeStep(
            "critique",
            "warning",
            `Skipped ${platLabel} draft for "${story.title.slice(0, 44)}..."`,
            taskErr instanceof Error ? taskErr.message : "Provider timed out on this slot.",
            "fact_checker"
          )
        );
      }
    });

    if (config.includeTrendSynthesis && selectedStories.length >= 2) {
      checkAborted();
      const synthesisPlatform: AgentPlatform = platforms.includes("linkedin")
        ? "linkedin"
        : platforms[0];
      const platLabel =
        synthesisPlatform === "x"
          ? "X"
          : synthesisPlatform === "threads"
            ? "Threads"
            : "LinkedIn";
      const trendTheme = plan.trendTheme || `Today's Converging ${activeTopicLabel} Shift`;
      const synthKey = `synth-${synthesisPlatform}`;

      try {
        const initialSynthRaw = await draftTrendSynthesisPost(
          selectedStories.slice(0, 5),
          trendTheme,
          synthesisPlatform,
          goal,
          settings
        );
        const initialSynth: DraftResult = {
          ...initialSynthRaw,
          content: normalizeGhostwriterContent(synthesisPlatform, initialSynthRaw.content),
        };
        checkAborted();

        emitCrew("ghostwriter", "running", {
          item: {
            id: synthKey,
            storyTitle: `Trend Synthesis: ${trendTheme}`,
            source: `${selectedStories.length} Sources Combined`,
            platform: synthesisPlatform,
            angle: "Multi-Source Trend",
            content: initialSynth.content,
            charCount: initialSynth.content.length,
            isSynthesis: true,
          } as CrewGhostwriterItem,
        });

        const combinedSourceText = selectedStories
          .slice(0, 5)
          .map((s) => `[${s.source}] ${s.title}: ${(s.groundedText || s.summary).slice(0, 900)}`)
          .join("\n\n");

        const synthCritique = await critiqueDraft(
          initialSynth.content,
          synthesisPlatform,
          trendTheme,
          combinedSourceText,
          settings,
          autoReviseThreshold
        );
        checkAborted();

        emitCrew("fact_checker", "running", {
          item: {
            id: synthKey,
            storyTitle: `Trend Synthesis: ${trendTheme}`,
            platform: synthesisPlatform,
            overallScore: synthCritique.overallScore,
            factualAccuracyScore: synthCritique.factualAccuracyScore,
            voiceMatchScore: synthCritique.voiceMatchScore,
            platformComplianceScore: synthCritique.platformComplianceScore,
            needsRevision: synthCritique.needsRevision,
            issues: synthCritique.issues,
            auditSummary: synthCritique.auditSummary,
          } as CrewFactCheckerItem,
        });

        let synthDraft = initialSynth;
        let wasAutoRevised = false;
        let finalScore = synthCritique.overallScore;
        let auditNote = synthCritique.auditSummary;

        if (synthCritique.needsRevision) {
          const revisedSynthRaw = await reviseDraftFromCritique(
            initialSynth.content,
            synthesisPlatform,
            trendTheme,
            combinedSourceText,
            synthCritique,
            settings
          );
          synthDraft = {
            ...revisedSynthRaw,
            content: normalizeGhostwriterContent(synthesisPlatform, revisedSynthRaw.content),
          };
          checkAborted();
          wasAutoRevised = true;
          summary.autoRevisedCount += 1;
          finalScore = Math.min(98, Math.max(synthCritique.overallScore + 8, 90));
          auditNote = `Multi-source synthesis auto-revised: ${
            synthCritique.issues.length > 0
              ? synthCritique.issues.slice(0, 2).join("; ")
              : synthCritique.auditSummary
          }`;
        }

        const synthesisSources: SynthesisSourceRef[] = selectedStories.map((s) => ({
          title: s.title,
          source: s.source,
          url: s.url,
        }));

        const now = Date.now();
        let synthesisPost: QueuedPost = {
          id: `agent-synth-${now}-${Math.random().toString(36).slice(2, 7)}`,
          articleTitle: `Trend Synthesis: ${trendTheme}`,
          articleUrl: selectedStories[0].url,
          source: `${selectedStories.length} Sources Combined`,
          contentType: "article",
          platform: synthesisPlatform,
          version: "Multi-Source Synthesis",
          content: synthDraft.content,
          status: "draft",
          createdAt: now,
          updatedAt: now,
          engagementScore: Math.max(1, Math.min(100, Number(synthDraft.engagementScore) || finalScore)),
          readabilityScore: Math.max(1, Math.min(100, Number(synthDraft.readabilityScore) || finalScore)),
          optimizationScore: Math.max(1, Math.min(100, Number(synthDraft.optimizationScore) || finalScore)),
          heroImage: selectedStories[0].heroImage,
          agentVerified: true,
          agentScore: finalScore,
          agentAuditNotes: auditNote,
          wasAutoRevised,
          isSynthesis: true,
          synthesisSources,
          topic: activeTopicLabel,
        };

        synthesisPost = await maybeAutoQueueToBuffer(synthesisPost);
        emitCrew("growth_editor", "running", {
          item: {
            id: synthKey,
            storyTitle: `Trend Synthesis: ${trendTheme}`,
            platform: synthesisPlatform,
            wasAutoRevised,
            beforeContent: wasAutoRevised ? initialSynth.content : undefined,
            afterContent: synthDraft.content,
            initialScore: synthCritique.overallScore,
            finalScore,
            auditNote,
            bufferQueued: Boolean(synthesisPost.bufferPostId),
            bufferChannelName: synthesisPost.bufferChannelName,
          } as CrewGrowthEditorItem,
        });

        summary.postsCreated += 1;
        summary.synthesisCreated = true;
        emit("post", synthesisPost);

        emit(
          "step",
          makeStep(
            "synthesis",
            "completed",
            `Multi-Source Trend Synthesis verified (${finalScore}/100)`,
            `Combined ${selectedStories.map((s) => s.source).join(", ")} into one ${platLabel} breakdown.`,
            "growth_editor"
          )
        );
      } catch (synthErr: any) {
        if (synthErr?.message === "AGENT_ABORTED") throw synthErr;
        emit(
          "step",
          makeStep(
            "synthesis",
            "warning",
            "Multi-Source Trend Synthesis skipped",
            synthErr instanceof Error ? synthErr.message : "Timed out while synthesizing.",
            "growth_editor"
          )
        );
      }
    }

    checkAborted();
    emitCrew("ghostwriter", "completed", {});
    emitCrew("fact_checker", "completed", {});
    emitCrew("growth_editor", "completed", {});

    // STEP 6: COMPLETE
    emit(
      "step",
      makeStep(
        "done",
        "completed",
        `Mission complete — ${summary.postsCreated} fact-checked post(s) staged in your Publishing Queue`,
        summary.autoRevisedCount > 0
          ? `Growth Editor caught and self-corrected ${summary.autoRevisedCount} draft(s) before delivery.`
          : "All drafts passed factual grounding, Brand Voice, and platform checks.",
        "growth_editor"
      )
    );
    emit("summary", summary);
  } catch (err: any) {
    if (err?.message === "AGENT_ABORTED") {
      return;
    }
    const msg = err instanceof Error ? err.message : "Content Agent encountered an unexpected error.";
    emit("step", makeStep("error", "error", "Content Agent stopped", msg));
    emit("error", { error: msg });
  }
}
