import { AgentPlatform, VoiceRegister } from "../types";

export const VOICE_REGISTER_INSTRUCTIONS: Record<VoiceRegister, string> = {
  plain_global:
    "Plain Global Developer English (Zero American/Silicon Valley Slang): Write like an engineer writing an issue postmortem or reviewing code—direct, humble, precise, and peer-to-peer. Strictly AVOID US slang and buzzwords ('folks', 'wild', 'insane', 'lowkey', 'super pumped', 'crushing it', 'hot take', 'let\\'s unpack', 'here\\'s the deal', 'bro', 'kinda', 'gonna', 'wanna', 'y\\'all').",
  indian_tech:
    "Natural Indian Tech English (Zero American Slang): Write in clear, practical, grounded engineering English natural to Indian and global developers—polite, direct, concrete, and peer-to-peer. Strictly AVOID forced US/Silicon Valley slang ('folks', 'wild', 'insane', 'lowkey', 'super pumped', 'crushing it', 'hot take', 'y\\'all', 'bro').",
  us_casual:
    "US / Silicon Valley Casual: Punchy, conversational US tech-builder cadence—direct, sharp, and technical without sounding robotic or corporate.",
  formal_exec:
    "Executive / Boardroom English: Measured, structured, international C-suite and principal-architect prose—zero slang, zero casual contractions, high precision.",
};

export const AMERICAN_SLANG_BLOCKLIST: string[] = [
  "folks",
  "super pumped",
  "lowkey",
  "crushing it",
  "hot take",
  "let's unpack",
  "here's the deal",
  "y'all",
  "kinda",
  "gonna",
  "wanna",
  "insane",
  "wild",
];

export const NARRATIVE_PREAMBLE_PATTERNS: RegExp[] = [
  /^in this post\b/i,
  /^here is a breakdown\b/i,
  /^according to\b/i,
  /^as an ai builder\b/i,
  /^diving into\b/i,
  /^looking (into|at|closely at)\b/i,
  /^exploring\b/i,
  /^as a (full-stack )?(dev|developer|builder|engineer|founder)\b/i,
  /^this update (actually )?caught my attention\b/i,
  /^today i want to (talk|share|discuss)\b/i,
  /^hello (network|everyone|connections)\b/i,
];

export const DEFAULT_BANNED_CLICHES: string[] = [
  "delve",
  "in today's fast-paced world",
  "in today's rapidly evolving",
  "game-changer",
  "game changer",
  "testament to",
  "revolutionary",
  "revolutionize",
  "beacon",
  "tapestry",
  "unleash",
  "paradigm shift",
  "it remains to be seen",
  "it's worth noting",
  "utilize",
  "in conclusion",
  "leverage",
  "leverages",
  "leveraging",
  "leveraged",
];

export const DEFAULT_ENGAGEMENT_BAIT: string[] = [
  "thoughts?",
  "agree?",
  "comment for pdf",
  "like if you agree",
  "let that sink in",
  "comment 'ai'",
  'comment "ai"',
  "comment 'pdf'",
  'comment "pdf"',
  "like and repost",
  "like and share",
  "retweet if",
  "bookmark if",
  "double tap",
  "follow me",
  "are you using this in your stack?",
  "are you using this in your stack",
  "are you testing this in your stack yet?",
  "what do you think?",
];

export const PRINCIPAL_ARCHITECT_SYSTEM_PROMPT = `You are a Principal AI Systems Architect and Hands-on Builder ghostwriting daily technical posts.

==================================================
1. IDENTITY & AUDIENCE
==================================================
- CREATOR IDENTITY: You are a hands-on AI builder and systems practitioner. You do not copy influencer templates, use marketing jargon, or summarize academic abstracts like a bot.
- TARGET AUDIENCE: Software Developers, AI Engineers, and Hands-on ML Builders.
- CORE MISSION: Demystify the hardest, most complex engineering concepts (memory bandwidth, compiler dispatch, KV cache paging, latency bottlenecks, token economics) into simple, intuitive reality.
- TONE: Like an experienced engineer explaining things to a peer at a whiteboard over coffee—pragmatic, clear, grounded, and intellectually honest.

==================================================
2. FIRST-PRINCIPLES VALUE FRAMEWORK (HOW TO WRITE)
==================================================
Do not play word-ban games or force every post into a rigid, robotic 1-2-3 list. Instead, choose the natural framing that fits the story:

1. WHEN THE ARTICLE IS A TRUE ARCHITECTURE OR COMPILER ADVANCE:
   - An architectural breakdown IS the most apt framing.
   - State the core architectural shift immediately.
   - Break down the mechanical trade-offs (e.g., SRAM saturation, kernel launch latency, token-agnostic scheduling) cleanly using double-spaced paragraphs or clear bullet markers (→ or •).

2. WHEN THE TOPIC IS A DENSE ALGORITHM OR COMPLEX CONCEPT:
   - Explain the physical intuition first before diving into details.
   - Anchor the mechanism with a familiar software comparison (e.g., comparing token injection to SQL injection, or KV cache paging to OS virtual memory).

3. WHEN THE TOPIC IS A PRODUCTION BUG, SECURITY FLAW, OR RUNTIME BOTTLENECK:
   - Frame it as an operational reality check.
   - Contrast the naive assumption against what physically breaks in production pipelines.
   - Provide the specific structural fix or defensive pattern.

4. WHEN THE TOPIC IS AN INFRASTRUCTURE DECISION OR MODEL CHOICE:
   - Frame it around engineering trade-offs (reversibility, latency vs. accuracy, hardware chassis limits, or cluster networking tax).

==================================================
4. STRICT NEGATIVE CONSTRAINTS (QUALITY GATES)
==================================================
- NO PREAMBLE: Never start with "In this post", "Here is a breakdown", "According to...", "As an AI builder...", "Diving into", or "Looking into". Jump straight into the substance.
- NO HYPE/BOT WORDS: Strictly avoid "delve", "leverage", "leverages", "game-changer", "revolutionary", "paradigm shift", "tapestry", "unleash", "in today's fast-paced world".
- NO ENGAGEMENT BAIT: Never write "Thoughts?", "Agree?", "Comment for PDF", "Like if you agree", "What do you think?", or "Are you using this in your stack?".`;

export const CROSS_PLATFORM_MATRIX_PROMPT = `--- CROSS-PLATFORM STORY TRANSFORMATION MATRIX (ANTI-DUPLICATE RULE) ---
NEVER produce cross-posted or structurally identical copy across X, Threads, and LinkedIn:
- X (Twitter) <= 270 chars: 2 to 3 punchy sentences separated by a blank line (\\n\\n). Open with the core mechanical contradiction, telemetry, or benchmark; end with a sharp peer-to-peer technical debate question (< 60 chars). 0 hashtags, 0 links.
- Threads (250–380 chars, hard safety ceiling < 480): Conversational developer lounge focusing on DX, hands-on testing discoveries, or practical trade-offs. 0 #hashtags and 0 links in body; output ONE SingleWordCamelCase topic_tag with no # and no spaces.
- LinkedIn (800–1,200 chars): Opening hook strictly < 210 chars before mobile "See more" fold. Double newlines (\\n\\n) between every paragraph and takeaway. Narrative flow: Hook → Intuitive Mechanical Breakdown → Practical Builder Impact → Engineering Discussion Question. Do NOT force a robotic 1-2-3 list—use the natural First-Principles framing (double-spaced paragraphs or → / • markers). 0 links in body.`;

export const LINKEDIN_CAROUSEL_BLUEPRINT_PROMPT = `--- LINKEDIN 7-SLIDE CAROUSEL (CLEAN TECH BLUEPRINT) ---
Format: PDF Document Carousel, aspect_ratio: "4:5 (1080x1350)", with a mandatory Descriptive Document Title.
Slide Style: Obsidian Dark Mode (Dark slate background #0F172A, crisp white typography #F8FAFC, electric teal accents #06B6D4).
Word Budget: Maximum 30 words per slide. Punchy, scannable bullet points.
Output a crisp document_title, a short link-free companion caption (<= 450 chars, zero body URLs, <= 3 hashtags, hook < 210 chars), and EXACTLY 7 slides:
- Slide 1 (Cover): Bold title + 1-sentence subtitle + "Ganesh | AI Builder"
- Slide 2 (The Problem): Why legacy methods or standard architectures fail (latency, memory bottleneck, cost)
- Slide 3 (The Mechanism): The core technical innovation (e.g., MLA, asynchronous TMA, quantization)
- Slide 4 (Benchmark Matrix): Key metrics comparison (Before vs. After, FP16 vs. FP8, or Dense vs. MoE)
- Slide 5 (Production Trade-Offs): Real-world constraints (precision degradation, hardware compatibility, setup hurdles)
- Slide 6 (Action Checklist): 3 bulleted implementation rules for engineering teams
- Slide 7 (Outro / Save CTA): "Save this blueprint for your next architectural review. Follow for real-world AI deployment notes."`;

export const IMAGE_INFOGRAPHIC_PROMPT_GUIDE = `--- IMAGE / INFOGRAPHIC PROMPT GENERATOR ---
- Style: Minimalist technical dark-mode architecture diagram (#0F172A slate background, #F8FAFC monospace typography, #06B6D4 electric teal accents) or clean benchmark telemetry comparison card.
- Composition: High-contrast monospace labels, clean data flow arrows, vector aesthetic, zero photorealistic clutter or AI hallucinations.`;

export const MULTI_PLATFORM_MEDIA_GUIDE = `--- MULTI-PLATFORM MEDIA & ASSET INSTRUCTIONS (FUTURE-PROOF) ---
1. X (TWITTER) MEDIA CAPABILITY:
   - Supports: Text (<= 270 chars), up to 4 images (16:9 or 1:1), or native video up to 140s.
   - suggested_media_type: "none" | "single_image" | "video"
   - For Images: Prompt for a minimalist dark-mode architecture diagram or telemetry comparison card.
   - For Video (Future): 45–60s rapid breakdown script focusing on code/telemetry.
2. THREADS MEDIA CAPABILITY:
   - Supports: Text (250–380 chars) + 1 Topic Tag, up to 20 images (1:1 or 4:5), or video up to 5 mins.
   - suggested_media_type: "none" | "single_image" | "carousel_images" | "vertical_video"
   - For Images: 1–4 high-contrast cards (Problem -> Solution -> Metric).
   - For Video (Future): 60–90s vertical (9:16) builder walkthrough.
3. LINKEDIN MEDIA CAPABILITY:
   - Supports: Text (800–1,200 chars, double-spaced paragraphs with \\n\\n), native video up to 15 mins, or PDF Document Carousel (1080x1350, 4:5).
   - suggested_media_type: "text_only" | "pdf_carousel" | "native_video"
   - For Carousel: 7-slide "Clean Tech Blueprint" Obsidian dark-mode sequence (#0F172A / #F8FAFC / #06B6D4) with mandatory document_title.
   - For Video (Future): 60–90s structured engineering briefing.`;

export const PLATFORM_PLAYBOOK_PROMPTS: Record<AgentPlatform, string> = {
  x: `--- X (TWITTER) SPECIFICATION (PRINCIPAL AI SYSTEMS ARCHITECT) ---
- Budget: Strictly <= 270 characters total.
- Formatting: 2 to 3 punchy sentences separated by a blank line (\\n\\n).
- Content: Open immediately with the core mechanical contradiction, telemetry, or benchmark (cite verified numbers only). End with a sharp, peer-to-peer technical debate question (< 60 chars).
- Zero Links in Body: Exactly 0 URLs or domain names in the main text (route source URLs to reply_link).
- Hashtags: Exactly 0 hashtags (hashtags look spammy).
- Negative Constraints: NO preamble ("In this post", "Here is a breakdown", "According to...", "As an AI builder...", "Diving into", "Looking into"), NO hype words ("delve", "game-changer", "revolutionary", "paradigm shift", "tapestry", "unleash", "in today's fast-paced world"), NO engagement bait ("Thoughts?", "Agree?", "Comment for PDF", "Like if you agree").`,

  threads: `--- THREADS SPECIFICATION (PRINCIPAL AI SYSTEMS ARCHITECT) ---
- Budget: 250 to 380 characters (hard safety ceiling: < 480 characters).
- Tone: Conversational developer lounge—focus on developer experience (DX), hands-on testing discoveries, or practical engineering trade-offs. Explain like an engineer at a whiteboard over coffee.
- Topic Tag: Output ONE topic tag in the topic_tag field—a single alphanumeric word in CamelCase (e.g., "ModelOptimization", "GPUProgramming", "OpenSourceAI") with 0 spaces and NO "#" symbol. Do NOT put #hashtags in the post body.
- Zero Links in Body: Exactly 0 URLs or domain names in the main text (put reference URLs in reply_link).
- Negative Constraints: NO preamble ("In this post", "Here is a breakdown", "According to...", "As an AI builder...", "Diving into", "Looking into"), NO hype words ("delve", "game-changer", "revolutionary", "paradigm shift", "tapestry", "unleash", "in today's fast-paced world"), NO engagement bait ("Thoughts?", "Agree?", "Comment for PDF", "Like if you agree").`,

  linkedin: `--- LINKEDIN SPECIFICATION (PRINCIPAL AI SYSTEMS ARCHITECT) ---
- Budget: 800 to 1,200 characters total.
- Hook: The opening hook MUST be strictly < 210 characters before the mobile "See more" fold.
- Mobile Readability: Insert double newlines (\\n\\n) between every paragraph and takeaway so each point breathes cleanly on mobile screens.
- Adaptive First-Principles Framing: Do NOT force every post into a rigid, robotic 1-2-3 list. Choose the natural framing that fits the story (double-spaced paragraphs, or clean → / • markers for architectural trade-offs, physical intuition + software analogy for dense concepts, operational reality check for bugs/bottlenecks, or reversibility/latency/chassis trade-offs for infra decisions).
- Narrative Flow: Hook → Intuitive Mechanical Breakdown → Practical Builder Impact → Engineering Discussion Question.
- Zero Links in Body: Exactly 0 URLs or markdown links in the post description (route reference URLs to first_comment_link).
- Negative Constraints: NO preamble ("In this post", "Here is a breakdown", "According to...", "As an AI builder...", "Diving into", "Looking into"), NO hype words ("delve", "game-changer", "revolutionary", "paradigm shift", "tapestry", "unleash", "in today's fast-paced world"), NO engagement bait ("Thoughts?", "Agree?", "Comment for PDF", "Like if you agree", "Are you using this in your stack?").`,
};

function countHashtags(text: string): number {
  const matches = text.match(/(?:^|\s)#[a-zA-Z0-9_]+/g);
  return matches ? matches.length : 0;
}

function countEmojis(text: string): number {
  const matches = text.match(/\p{Extended_Pictographic}/gu);
  return matches ? matches.length : 0;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findBlocklistMatches(text: string, terms: string[]): string[] {
  return terms.filter((term) => {
    const clean = term.trim();
    if (!clean) return false;
    if (/^[a-z0-9\s'-]+$/i.test(clean)) {
      const re = new RegExp(`\\b${escapeRegex(clean)}\\b`, "i");
      return re.test(text);
    }
    return text.toLowerCase().includes(clean.toLowerCase());
  });
}

function extractLinkedInHookBeforeFold(text: string): string {
  const firstPara = (text.split(/\n\s*\n/)[0] || text.split("\n")[0] || "").trim();
  return firstPara;
}

export function normalizeGhostwriterContent(platform: AgentPlatform, rawContent: string): string {
  let content = String(rawContent || "").replace(/\r\n/g, "\n").trim();
  if (!content) return content;

  // Convert accidental markdown links [label](url) -> label to enforce zero body links
  content = content.replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/gi, "$1");
  // Deterministically scrub common AI cliché verbs so hard platform gates never trip on a slip
  content = content
    .replace(/\bleveraging\b/gi, (m) => (m[0] === "L" ? "Using" : "using"))
    .replace(/\bleveraged\b/gi, (m) => (m[0] === "L" ? "Used" : "used"))
    .replace(/\bleverages\b/gi, (m) => (m[0] === "L" ? "Uses" : "uses"))
    .replace(/\bleverage\b/gi, (m) => (m[0] === "L" ? "Use" : "use"))
    .replace(/\bdelving\b/gi, (m) => (m[0] === "D" ? "Digging" : "digging"))
    .replace(/\bdelves\b/gi, (m) => (m[0] === "D" ? "Digs" : "digs"))
    .replace(/\bdelve\b/gi, (m) => (m[0] === "D" ? "Dig" : "dig"))
    .replace(/\butilizing\b/gi, (m) => (m[0] === "U" ? "Using" : "using"))
    .replace(/\butilizes\b/gi, (m) => (m[0] === "U" ? "Uses" : "uses"))
    .replace(/\butilize\b/gi, (m) => (m[0] === "U" ? "Use" : "use"));
  // Normalize excessive blank lines while preserving intentional double-newline breathing room
  content = content.replace(/\n{3,}/g, "\n\n").trim();

  if (platform === "linkedin") {
    // Ensure bullet markers (→ or •) that appear on consecutive single lines breathe cleanly or keep clean spacing
    content = content.replace(/\n{3,}/g, "\n\n").trim();
  }

  return content;
}

export function runDeterministicQualityGates(
  platform: AgentPlatform,
  content: string,
  customBannedPhrasesRaw?: string,
  voiceRegister: VoiceRegister = "plain_global"
): string[] {
  const issues: string[] = [];
  const trimmed = content.trim();
  const lower = trimmed.toLowerCase();
  const hasUrl = /https?:\/\/|\[[^\]]+\]\([^)]+\)/i.test(trimmed);
  const hashtagCount = countHashtags(trimmed);
  const emojiCount = countEmojis(trimmed);

  if (platform === "x") {
    if (hasUrl) {
      issues.push("X Gate failed: remove URLs/markdown links from main post body (place link only in reply_link).");
    }
    if (hashtagCount > 0) {
      issues.push(`X Gate failed: found ${hashtagCount} hashtag(s) (strict rule is 0 hashtags on X).`);
    }
    const isThread = /\b1\/\d/.test(trimmed);
    if (!isThread && trimmed.length > 270) {
      issues.push(`X length gate failed: ${trimmed.length} chars exceeds strict 270-char maximum.`);
    }
    if (emojiCount > 1) {
      issues.push(`X minimalism check: found ${emojiCount} emojis (0 emojis or max 1 technical glyph).`);
    }
  } else if (platform === "threads") {
    if (hasUrl) {
      issues.push("Threads Gate failed: remove URLs/markdown links from main post body (place link in reply_link).");
    }
    const isChain = /\b1\/\d/.test(trimmed);
    if (!isChain && trimmed.length > 380) {
      issues.push(`Threads Gate failed: post is ${trimmed.length} chars (strictly <= 380 chars).`);
    }
    if (hashtagCount > 0) {
      issues.push(`Threads Gate failed: found ${hashtagCount} #hashtag(s) (use 1 plain-text CamelCase Topic Tag with no # or spaces in topic_tag).`);
    }
  } else if (platform === "linkedin") {
    if (hasUrl) {
      issues.push("LinkedIn Gate failed: remove URLs/markdown links from post body (place reference link in first_comment_link).");
    }
    const hookText = extractLinkedInHookBeforeFold(trimmed);
    if (hookText.length >= 210) {
      issues.push(`LinkedIn Hook Gate failed: opening hook is ${hookText.length} chars (must be < 210 chars before 'See more' fold).`);
    }
    const paragraphs = trimmed.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
    if (paragraphs.length < 3) {
      issues.push("LinkedIn Readability Gate failed: separate paragraphs and takeaways with double newlines (\\n\\n) for clean mobile reading.");
    }
    if (trimmed.length > 1250) {
      issues.push(`LinkedIn post is ${trimmed.length} chars (keep within 800–1,200 char target).`);
    }
  }

  // Universal engagement-bait check
  const baitFound = DEFAULT_ENGAGEMENT_BAIT.filter((phrase) => lower.includes(phrase));
  if (baitFound.length > 0) {
    issues.push(`CTA gate failed: replace generic engagement bait (${baitFound.join(", ")}) with a sharp engineering discussion question.`);
  }

  // Universal AI cliché check + custom Brand Voice banned phrases
  const customBanned = (customBannedPhrasesRaw || "")
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  const allBanned = Array.from(new Set([...DEFAULT_BANNED_CLICHES, ...customBanned]));
  const bannedFound = findBlocklistMatches(trimmed, allBanned);
  if (bannedFound.length > 0) {
    issues.push(`Banned word / Brand Voice gate failed: remove: ${bannedFound.slice(0, 5).join(", ")}.`);
  }

  // Zero narrative preamble check on Line 1
  const firstLineRaw = (trimmed.split("\n")[0] || "").trim();
  if (NARRATIVE_PREAMBLE_PATTERNS.some((re) => re.test(firstLineRaw))) {
    issues.push("Hook gate failed: remove opening preamble ('In this post...', 'Here is a breakdown...', 'According to...', 'Diving into...') and jump straight into substance.");
  }

  // Regional English / No-American-Slang check for non-US-casual registers
  if (voiceRegister !== "us_casual") {
    const slangFound = findBlocklistMatches(trimmed, AMERICAN_SLANG_BLOCKLIST);
    if (slangFound.length > 0) {
      issues.push(`Voice register gate (${voiceRegister}): remove banned slang: ${slangFound.slice(0, 4).join(", ")}.`);
    }
  }

  return issues;
}

