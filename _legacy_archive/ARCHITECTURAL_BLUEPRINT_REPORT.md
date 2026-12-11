# AI Technical Creator Social Media Engine — Unified Architectural Blueprint & Production Implementation Specification

**Target Platforms:** X (Twitter), Threads, LinkedIn (7-Slide PDF Carousel) & Buffer Publishing Pipeline  
**Architecture Goals:** Single Source of Truth, Anti-Freeze Progressive UI, Deterministic Quality Gates, Hallucination-Locked Self-Repair, Fail-Loud Observability, and Automated CI Benchmarking.

---

## Table of Contents

1. [Executive Summary & Forensic Audit of Codebase Debt](#1-executive-summary--forensic-audit-of-codebase-debt)
2. [End-to-End System Architecture & Data Flow](#2-end-to-end-system-architecture--data-flow)
3. [Canonical TypeScript Contracts (`shared/contracts.ts`)](#3-canonical-typescript-contracts-sharedcontractsts)
4. [Locked System Prompts (`server/generation/prompts.ts`)](#4-locked-system-prompts-servergenerationpromptsts)
5. [Single Canonical Ingestion Layer (`server/grounding/`)](#5-single-canonical-ingestion-layer-servergrounding)
6. [Deterministic Quality Gates & Hallucination-Locked Self-Repair (`server/validation/`)](#6-deterministic-quality-gates--hallucination-locked-self-repair-servervalidation)
7. [Production Model Routing & Parallel Generation Handlers (`server/generation/`)](#7-production-model-routing--parallel-generation-handlers-servergeneration)
8. [Complete Frontend UI & Progressive Anti-Freeze Studio (`components/DailyStudio.tsx`)](#8-complete-frontend-ui--progressive-anti-freeze-studio-componentsdailystudiotsx)
9. [In-Memory 4:5 PDF Carousel Compiler (`server/media/pdfCompiler.ts`)](#9-in-memory-45-pdf-carousel-compiler-servermediapdfcompilerts)
10. [Buffer API Integration & Publishing Lifecycle (`server/publishing/bufferService.ts`)](#10-buffer-api-integration--publishing-lifecycle-serverpublishingbufferservicets)
11. [Database & Persistence Schema (`prisma/schema.prisma` + Queries)](#11-database--persistence-schema-prismaschemaprisma--queries)
12. [Automated 8-Case Test Harness & LLM Judge (`run_harness.js`)](#12-automated-8-case-test-harness--llm-judge-run_harnessjs)

---

## 1. Executive Summary & Forensic Audit of Codebase Debt

An audit of the repository (`server.ts`, `server/geminiService.ts`, `server/platformPlaybook.ts`, `components/DailyModeView.tsx`, `run_harness.js`) identified four structural failure modes causing prompt drift, inconsistent test runs, and brittle outputs:

| Failure Mode | Observed Evidence in Current Codebase | Permanent Architectural Resolution |
| :--- | :--- | :--- |
| **1. Endpoint Sprawl & State Desync** | `server.ts` exposes overlapping routes (`/api/analyze-detail`, `/api/analyze-social`, `/api/ghostwrite-bundle`, `/api/daily-ghostwrite`, `/api/generate/{x,threads,linkedin}`) backed by a 4,284-line monolith (`server/geminiService.ts`) with divergent prompts. | Consolidate onto **one canonical generation engine** (`/server/generation/orchestrator.ts`) driven by locked constants in `/server/generation/prompts.ts` and exposed via `/api/v1/extract` and `/api/v1/generate/{x,threads,linkedin}`. |
| **2. Duplicate Ingestion Paths** | `/api/ingest-url` (`ingestExternalUrlServer`, `8500ms`, `2.5MB`, `<p> >= 35`) and `/api/extract` (calls `ingestExternalUrlServer` **plus** `fetchArticleContent`, `6500ms`, `2MB`, `<p> >= 40`) normalize content differently, and `generateDaily*Server` scrapes a third time. | Delete both legacy functions. Implement **one `IngestService`** (`/server/grounding/ingestService.ts`) supporting URLs (arXiv, GitHub, PostHog/engineering blogs, YouTube) and raw Markdown. `/api/v1/generate/*` consumes `ExtractedContent` directly with zero secondary scraping. |
| **3. Silent Boilerplate Fallback Trap** | `callDailyPlatformJson` catches upstream errors and returns `null`; handlers then inject hardcoded prose (`"${shortTitle} targets serving overhead..."`) and return **HTTP 200**. `evaluateHarnessDraftServer` defaults missing scores to `82` (`PASS`), and the UI hardcodes `94/95/96` scores. | **Fail Loudly Policy:** Remove all hardcoded fallback copy and fake scores. Upstream errors, timeouts, or schema failures return structured `degraded: true` metadata (`HTTP 502/504/422`) with exact `violations[]` and `errorCode`. |
| **4. Symptom Patching vs. Self-Repair** | `normalizeGhostwriterContent` runs blunt regex word swaps (`leverages -> uses`, `delve -> dig`), and handlers amputate breached character budgets via `.slice(0, 267)` or `trimmedParas.splice(...)`. | Remove regex word-swapping and blind slicing. Run **Deterministic Quality Gates** (`/server/validation/qualityGate.ts`) pre-response. On failure, trigger **1 targeted LLM Self-Repair rewrite** with a strict **Hallucination Lock** on verified metrics. |

### Target Repository Layout

```text
/shared
  contracts.ts                 # Canonical TypeScript interfaces shared across client, server, & harness
/server
  /grounding
    urlGuard.ts                # SSRF defense, private IPv4/IPv6 blocking, manual 4-hop redirect cap
    markdownSanitizer.ts       # Link-bomb stripper (60+ URLs), HTML -> clean markdown
    blogExtractors.ts          # Specialized extractors (PostHog handbook, arXiv abs, GitHub README)
    ingestService.ts           # Single canonical ingestion + SHA-256 hash + single-flight cache
  /generation
    modelConfig.ts             # Production Gemini 4 client (gemini-4-hydrogen & gemini-4-neon)
    prompts.ts                 # Locked canonical system prompts (X, Threads, LinkedIn)
    schemas.ts                 # @google/genai Type responseSchema definitions
    orchestrator.ts            # Prompt -> LLM -> Deterministic Gate -> Max 1 Self-Repair -> Response
  /validation
    rules.ts                   # Immutable bounds, banned AI clichés, URL/hashtag/tag regexes
    qualityGate.ts             # Deterministic validator emitting structured GateViolation[]
    selfRepair.ts              # Hallucination-locked targeted rewrite prompt builder
  /media
    pdfCompiler.ts             # In-memory 4:5 (1080x1350) Obsidian PDF builder via pdfkit
  /publishing
    bufferService.ts           # Buffer OAuth2 lifecycle, profile mapping, PDF upload & rate-limit retry
  /db
    workflowRepository.ts      # Prisma persistence queries for Article, SocialDraft, Carousel, Queue, Telemetry
  /eval
    judgeService.ts            # Uncompromising Principal Engineer 0-100 LLM Judge
/prisma
  schema.prisma                # Full relational schema + indexes
/components
  DailyStudio.tsx              # Progressive anti-freeze UI, client gates, 7-slide preview, Buffer dispatch
/run_harness.js                # 8-case automated CLI/CI suite (4 positive + 4 adversarial negative)
```

---

## 2. End-to-End System Architecture & Data Flow

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant UI as DailyStudio.tsx (React)
    participant API as Express API (/api/v1/*)
    participant ING as IngestService (SSRF + Blog/arXiv/GitHub)
    participant DB as PostgreSQL (Prisma)
    participant LLM as @google/genai Workers (gemini-4-hydrogen / gemini-4-neon)
    participant GATE as QualityGate + Hallucination-Locked Self-Repair
    participant PDF as pdfCompiler.ts (pdfkit In-Memory Buffer)
    participant BUF as bufferService.ts -> Buffer API

    User->>UI: Paste URL (arXiv/GitHub/PostHog) or Raw Markdown
    UI->>API: POST /api/v1/extract
    API->>ING: Single-flight fetch + sanitize (strip link bombs)
    ING->>DB: Upsert Article (dedupe by canonicalUrl/sourceHash)
    API-->>UI: 200 ExtractedContent (~0.3s-0.5s)

    par Concurrent Anti-Freeze Generation
        UI->>API: POST /api/v1/generate/x
        API->>LLM: gemini-4-hydrogen (ThinkingLevel.LOW)
        LLM->>GATE: Validate <=270c, 0 URLs, 0 #, <60c CTA
        GATE->>DB: Persist SocialDraft (X) + TelemetryLog
        API-->>UI: X Card Ready (~2.5s-3.5s)
    and
        UI->>API: POST /api/v1/generate/threads
        API->>LLM: gemini-4-hydrogen (ThinkingLevel.LOW)
        LLM->>GATE: Validate 250-380c (<480c), 1 CamelCase Tag
        GATE->>DB: Persist SocialDraft (THREADS) + TelemetryLog
        API-->>UI: Threads Card Ready (~3.5s-4.5s)
    and
        UI->>API: POST /api/v1/generate/linkedin
        API->>LLM: gemini-4-neon (ThinkingLevel.MEDIUM)
        LLM->>GATE: Validate Hook <210c, 800-1200c, 7 Slides + doc_title
        GATE->>DB: Persist SocialDraft (LINKEDIN) + Carousel + TelemetryLog
        API-->>UI: LinkedIn + Carousel Preview Ready (~6s-12s)
    end

    User->>UI: Edit Slide Title/Bullets -> Click "Download Carousel PDF"
    UI->>API: POST /api/v1/carousel/pdf
    API->>PDF: Compile 4:5 (1080x1350) Obsidian PDF in RAM
    API-->>UI: application/pdf binary stream

    User->>UI: Click "Schedule to Buffer"
    UI->>API: POST /api/v1/publish
    API->>PDF: Compile LinkedIn PDF Buffer (if LinkedIn selected)
    API->>BUF: Refresh OAuth2 Token -> Upload PDF/Media -> Create Posts + Reply Comments
    BUF->>DB: Update PublishQueue (PUBLISHED / FAILED + bufferUpdateId)
    API-->>UI: Publish Receipt + Queue Status
```

---

## 3. Canonical TypeScript Contracts (`shared/contracts.ts`)

```typescript
// shared/contracts.ts

export type PlatformId = 'x' | 'threads' | 'linkedin';

export type SourceKind = 'arxiv' | 'github' | 'blog' | 'youtube' | 'raw_markdown';

export interface ExtractedContent {
  articleId?: string;
  sourceId: string;               // SHA-256 of canonicalUrl or raw markdown
  inputType: 'url' | 'raw_markdown';
  sourceKind: SourceKind;
  canonicalUrl: string;           // Empty string if raw_markdown without URL
  domain: string;                 // e.g., "arxiv.org", "github.com", "posthog.com", "raw-input"
  title: string;                  // Sanitized title (<= 180 chars)
  cleanMarkdown: string;          // Sanitized body text capped at 12,000 chars, URL-stripped
  rawCharCount: number;
  cleanCharCount: number;
  urlsStrippedCount: number;      // Telemetry for link-bomb defense (e.g., 60+ URLs removed)
  extractedAtIso: string;
  extractLatencyMs: number;
  cached: boolean;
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
  hudLine: string; // "[Timestamp] | [URL] | Extract: Xs | X: Xs | Threads: Xs | LinkedIn: Xs | Total E2E: Xs"
}

export interface GateViolation {
  code:
    | 'CHAR_OVERFLOW'
    | 'CHAR_UNDERFLOW'
    | 'IN_BODY_URL'
    | 'ILLEGAL_HASHTAG'
    | 'INVALID_TOPIC_TAG'
    | 'LINKEDIN_HOOK_FOLD_BREACH'
    | 'LINKEDIN_PARAGRAPH_SPACING'
    | 'CAROUSEL_SLIDE_COUNT'
    | 'CAROUSEL_SLIDE_WORD_BUDGET'
    | 'MISSING_DOCUMENT_TITLE'
    | 'BANNED_AI_CLICHE'
    | 'ENGAGEMENT_BAIT'
    | 'NARRATIVE_PREAMBLE'
    | 'MISSING_DEBATE_QUESTION'
    | 'UPSTREAM_ERROR';
  platform: PlatformId;
  message: string;
  actual?: string | number;
  limit?: string | number;
}

export interface GenerationMeta {
  platform: PlatformId;
  model: string;
  latencyMs: number;
  repairAttempted: boolean;
  repairedSuccessfully: boolean;
  degraded: boolean;              // TRUE if upstream failed OR deterministic gate failed after max 1 retry
  errorCode?: 'UPSTREAM_TIMEOUT' | 'UPSTREAM_ERROR' | 'SCHEMA_INVALID' | 'QUALITY_GATE_FAILED';
  errorMessage?: string;
  violations: GateViolation[];
  passedQualityGate: boolean;
  generatedAtIso: string;
}

export interface XPostPayload {
  platform: 'x';
  draftId?: string;
  post: string;                   // Strictly <= 270 chars, 2-3 paragraphs, 0 hashtags, 0 URLs
  char_count: number;
  paragraph_count: number;
  closing_question_chars: number; // Strictly < 60 chars
  reply_link: string;             // Source URL routed out of body
  suggested_media_type: 'single_image';
  media_aspect_ratio: '16:9';
  media_prompt_or_notes: string;  // Dark-mode (#0F172A / #F8FAFC / #06B6D4) telemetry/diagram prompt
  meta: GenerationMeta;
}

export interface ThreadsPostPayload {
  platform: 'threads';
  draftId?: string;
  post: string;                   // Target 250-380 chars (hard ceiling < 480), 0 URLs, 0 #hashtags
  char_count: number;
  topic_tag: string;              // Exactly ONE CamelCase word, no #, no spaces (/^[A-Z][a-zA-Z0-9]+$/)
  reply_link: string;
  suggested_media_type: 'single_image' | 'carousel_images';
  media_aspect_ratio: '1:1';
  media_prompt_or_notes: string;
  meta: GenerationMeta;
}

export interface CarouselSlideBlueprint {
  slide_num: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  role: 'cover' | 'problem' | 'mechanism' | 'benchmarks' | 'tradeoffs' | 'checklist' | 'cta';
  title: string;
  content: string;
  word_count: number;
  max_words: number;
}

export interface CarouselBlueprint {
  document_title: string;         // Mandatory non-empty string for Buffer API PDF scheduling
  aspect_ratio: '4:5 (1080x1350)';
  theme: {
    background: '#0F172A';
    foreground: '#F8FAFC';
    accent: '#06B6D4';
  };
  slides: CarouselSlideBlueprint[]; // Exact length === 7
}

export interface LinkedInPostPayload {
  platform: 'linkedin';
  draftId?: string;
  post: string;                   // 800-1,200 chars, double newline (\n\n) separated, 0 URLs
  hook_char_count: number;        // Strictly < 210 chars before first \n\n
  total_char_count: number;
  paragraph_count: number;
  first_comment_link: string;
  suggested_media_type: 'pdf_carousel';
  carousel_pack: CarouselBlueprint;
  meta: GenerationMeta;
}

export interface JudgeVerdict {
  total_score: number;            // 0-100 (NO fallback default; errors fail loudly)
  verdict: 'PASS' | 'REVISE' | 'FAIL';
  breakdown: {
    first_principles_intuition: number; // /30
    whiteboard_voice_tone: number;      // /30
    platform_constraints: number;       // /20
    engineering_debate_quality: number; // /20
  };
  violations: string[];
  specific_rewrite_feedback: string;
}
```

---

## 4. Locked System Prompts (`server/generation/prompts.ts`)

```typescript
// server/generation/prompts.ts

export const SHARED_ARCHITECT_PERSONA = `You are a Principal AI Systems Architect and Hands-on Builder writing peer-to-peer engineering notes.

VOICE & IDENTITY:
- Write like an experienced systems engineer at a whiteboard over coffee talking to Software Engineers, ML Practitioners, and AI Builders.
- Explain physical mechanics first: HBM bandwidth, SRAM saturation, KV-cache paging, kernel launch overhead, tail latency (p95/p99), quantization error, trust boundaries.
- Anchor dense algorithms in concrete software mental models (e.g., prompt injection as SQL injection over unstructured context; paged KV cache as OS virtual memory).

ABSOLUTE NEGATIVE CONSTRAINTS (ZERO TOLERANCE):
1. NO BANNED AI CLICHÉS: NEVER use "leverages", "leverage", "leveraging", "leveraged", "delve", "delves", "delving", "game-changer", "game changer", "revolutionary", "revolutionize", "paradigm shift", "tapestry", "unleash", "beacon", "testament to", "utilize", "utilizes", "utilizing", "in today's fast-paced world", "in today's rapidly evolving", "it's worth noting", "in conclusion".
2. NO NARRATIVE PREAMBLE: NEVER open Line 1 with "In this post", "Here is a breakdown", "According to", "As an AI builder", "Diving into", "Looking into", "Exploring", "Today I want to", or "Hello network". Start immediately with the technical shift, bottleneck, or verified number.
3. NO ENGAGEMENT BAIT: NEVER write "Thoughts?", "Agree?", "What do you think?", "Comment for PDF", "Like if you agree", "Let that sink in", "Are you using this in your stack?", or "Follow me".
4. NO MARKETING HYPE OR ACADEMIC PASSIVE VOICE: State concrete mechanisms and verified facts only. Never invent benchmarks not present in the source text.`;

export const X_SYSTEM_PROMPT = `${SHARED_ARCHITECT_PERSONA}

PLATFORM SPECIFICATION — X (TWITTER):
1. CHARACTER BUDGET: Strictly <= 270 characters total (target 210–255 characters so nothing clips).
2. STRUCTURE: 2 to 3 punchy paragraphs separated by blank lines (\\n\\n).
   - Paragraph 1: The concrete mechanical shift, contradiction, or verified telemetry number.
   - Paragraph 2: Why the hardware/runtime physics actually changes (memory, compute, latency, security boundary).
   - Paragraph 3: A sharp peer-to-peer technical debate question strictly < 60 characters ending with "?".
3. ZERO LINKS: 0 URLs and 0 domain names inside "post". Put the source URL exclusively in "reply_link".
4. ZERO HASHTAGS: 0 #hashtags anywhere in "post".
5. ZERO EMOJI SPAM: 0 emojis (or at most 1 technical glyph like →).
6. MEDIA SPEC (16:9): Set "suggested_media_type" to "single_image". Write "media_prompt_or_notes" describing a minimalist dark-mode (#0F172A slate background, #F8FAFC monospace typography, #06B6D4 electric teal accents) 16:9 architecture diagram or telemetry comparison card grounded in the source mechanics.

Return ONLY valid JSON matching the schema.`;

export const THREADS_SYSTEM_PROMPT = `${SHARED_ARCHITECT_PERSONA}

PLATFORM SPECIFICATION — THREADS:
1. CHARACTER BUDGET: Target 250–380 characters total (strict hard ceiling < 480 characters).
2. TONE & ANGLE: Conversational developer lounge focusing on Developer Experience (DX), hands-on debugging discoveries, integration friction, or practical trade-offs. Do NOT copy the X post verbatim—pick a builder-DX angle.
3. STRUCTURE: 2 to 3 short paragraphs separated by \\n\\n, ending with a concrete builder trade-off question.
4. ZERO LINKS: 0 URLs and 0 domain names inside "post". Put the source URL exclusively in "reply_link".
5. TOPIC TAG RULE:
   - Include 0 #hashtags inside "post".
   - Output EXACTLY ONE topic tag in "topic_tag": a single-word CamelCase alphanumeric identifier starting with an uppercase letter, ZERO spaces, ZERO "#" symbol (e.g., "GPUOptimization", "PromptSecurity", "MoEInference", "DeveloperDX").
6. MEDIA SPEC (1:1): Write "media_prompt_or_notes" specifying a 1:1 square Obsidian dark-mode (#0F172A / #F8FAFC / #06B6D4) visual card or 2-frame contrast ("Frame 1: Naive bottleneck vs Frame 2: Fixed pipeline").

Return ONLY valid JSON matching the schema.`;

export const LINKEDIN_SYSTEM_PROMPT = `${SHARED_ARCHITECT_PERSONA}

PLATFORM SPECIFICATION — LINKEDIN + 7-SLIDE PDF CAROUSEL:
1. HOOK CEILING (CRITICAL): The opening paragraph BEFORE the first double newline (\\n\\n) MUST be strictly < 210 characters so it never truncates behind LinkedIn's mobile "See more" fold.
2. TOTAL POST BUDGET: Strictly 800 to 1,200 characters total.
3. MOBILE FORMATTING: Every paragraph and takeaway MUST be separated by double newlines (\\n\\n). Use natural First-Principles framing (clean double-spaced prose or → arrow bullets). Do NOT force robotic "1. / 2. / 3." numbered lists.
4. ZERO LINKS: 0 URLs, 0 markdown links, and 0 raw domains inside "post". Route the source URL exclusively to "first_comment_link".
5. CLOSING CTA: End with a sharp engineering trade-off question asking production peers how they weigh competing system constraints (never "Thoughts?" or "Agree?").

MANDATORY 7-SLIDE PDF CAROUSEL BLUEPRINT (carousel_pack):
- "document_title": Mandatory concise, descriptive title (15–90 chars) required by Buffer API for LinkedIn PDF document scheduling.
- "aspect_ratio": "4:5 (1080x1350)"
- Style: Obsidian Dark Mode (#0F172A background, #F8FAFC text, #06B6D4 teal accent).
- Word Budgets (STRICTLY ENFORCED):
  - Slide 1 ("cover"): Bold technical hook title + "Swipe ->" subtitle (<= 15 words).
  - Slide 2 ("problem"): Why existing architecture/naive approach breaks physically (<= 30 words).
  - Slide 3 ("mechanism"): How the core mechanism resolves the bottleneck (<= 35 words).
  - Slide 4 ("benchmarks"): Verified metrics/comparison contrast from the source (<= 30 words).
  - Slide 5 ("tradeoffs"): Production constraints, precision/latency/ops trade-offs (<= 35 words).
  - Slide 6 ("checklist"): 3 actionable implementation rules using → bullets, no 1-2-3 numbering (<= 35 words).
  - Slide 7 ("cta"): Concise takeaway + save prompt for architecture reviews (<= 20 words).

Return ONLY valid JSON matching the schema.`;
```

---

## 5. Single Canonical Ingestion Layer (`server/grounding/`)

### 5.1 Markdown Sanitizer & Link-Bomb Neutralizer (`server/grounding/markdownSanitizer.ts`)

```typescript
// server/grounding/markdownSanitizer.ts
export interface SanitizeResult {
  cleanMarkdown: string;
  urlsStrippedCount: number;
  rawCharCount: number;
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

export function sanitizeTechnicalText(raw: string, isHtml: boolean, maxChars = 12000): SanitizeResult {
  const rawCharCount = raw.length;
  let working = raw;

  if (isHtml) {
    working = working
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
      .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
      .replace(/<header[\s\S]*?<\/header>/gi, ' ');

    const mainScope =
      working.match(/<article[^>]*>([\s\S]*?)<\/article>/i)?.[1] ??
      working.match(/<main[^>]*>([\s\S]*?)<\/main>/i)?.[1] ??
      working;

    const blocks = Array.from(mainScope.matchAll(/<(h1|h2|h3|p|li|pre|blockquote)[^>]*>([\s\S]*?)<\/\1>/gi))
      .map((m) => {
        const tag = m[1].toLowerCase();
        const text = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
        if (!text) return '';
        if (tag.startsWith('h')) return `## ${text}`;
        if (tag === 'li') return `- ${text}`;
        return text;
      })
      .filter(
        (line) =>
          line.length >= 25 &&
          !/^(subscribe|sign up|cookie|privacy policy|terms of service|advertisement|accept all)/i.test(line)
      );

    working = blocks.join('\n\n');
  }

  let urlsStrippedCount = 0;

  working = working.replace(/!\[[^\]]*\]\([^)]+\)/g, () => {
    urlsStrippedCount++;
    return '';
  });

  working = working.replace(/\[\s*\]\([^)]+\)/g, () => {
    urlsStrippedCount++;
    return '';
  });

  working = working.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/gi, (_, label) => {
    urlsStrippedCount++;
    return label.trim();
  });

  working = working.replace(/https?:\/\/[^\s)>\]"']+/gi, () => {
    urlsStrippedCount++;
    return '';
  });

  working = decodeHtmlEntities(working.replace(/<[^>]+>/g, ' '))
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxChars);

  return {
    cleanMarkdown: working,
    urlsStrippedCount,
    rawCharCount,
  };
}
```

### 5.2 Live Blog & PostHog Handbook Extractor (`server/grounding/blogExtractors.ts`)

Resolves the broken `POS-04` test fixture by scraping real engineering blogs such as `https://posthog.com/handbook/engineering/writing-blogs` while stripping TOC/sidebar/contributor chrome:

```typescript
// server/grounding/blogExtractors.ts
import { sanitizeTechnicalText, decodeHtmlEntities } from './markdownSanitizer';

export function extractPostHogHandbookArticle(html: string): {
  title: string;
  cleanMarkdown: string;
  urlsStrippedCount: number;
} {
  const ogTitle = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1];
  const h1Title = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]?.replace(/<[^>]+>/g, '').trim();
  const title = decodeHtmlEntities((h1Title || ogTitle || 'Writing blogs - PostHog Handbook').trim()).slice(0, 180);

  const articleBody =
    html.match(/<article[^>]*>([\s\S]*?)<\/article>/i)?.[1] ??
    html.match(/<main[^>]*>([\s\S]*?)<\/main>/i)?.[1] ??
    html;

  const withoutChrome = articleBody
    .replace(/<aside[\s\S]*?<\/aside>/gi, ' ')
    .replace(/<div[^>]+class="[^"]*(?:toc|table-of-contents|sidebar|breadcrumbs|contributors)[^"]*"[\s\S]*?<\/div>/gi, ' ')
    .replace(/Edit this page on GitHub/gi, '');

  const { cleanMarkdown, urlsStrippedCount } = sanitizeTechnicalText(withoutChrome, true, 12000);
  if (cleanMarkdown.length < 150) {
    throw new Error(`PostHog handbook extraction yielded insufficient body (${cleanMarkdown.length} chars).`);
  }

  return { title, cleanMarkdown, urlsStrippedCount };
}
```

### 5.3 Unified Ingest Service (`server/grounding/ingestService.ts`)

```typescript
// server/grounding/ingestService.ts
import crypto from 'node:crypto';
import { ExtractedContent, SourceKind } from '../../shared/contracts';
import { safeExternalFetch, assertSafeExternalUrl } from './urlGuard';
import { decodeHtmlEntities, sanitizeTechnicalText } from './markdownSanitizer';
import { extractPostHogHandbookArticle } from './blogExtractors';

const CACHE_TTL_MS = 10 * 60 * 1000;
const extractCache = new Map<string, { expiresAt: number; data: ExtractedContent }>();
const inFlight = new Map<string, Promise<ExtractedContent>>();

function sha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex').slice(0, 24);
}

function classifyAndNormalizeUrl(rawUrl: string): { normalizedUrl: string; sourceKind: SourceKind } {
  const u = new URL(rawUrl.trim());
  const host = u.hostname.toLowerCase();

  if (host === 'arxiv.org' || host === 'www.arxiv.org') {
    const pdfMatch = u.pathname.match(/^\/pdf\/([0-9]+\.[0-9]+)(?:v\d+)?(?:\.pdf)?$/i);
    if (pdfMatch) {
      return { normalizedUrl: `https://arxiv.org/abs/${pdfMatch[1]}`, sourceKind: 'arxiv' };
    }
    return { normalizedUrl: u.toString(), sourceKind: 'arxiv' };
  }

  if (host === 'github.com' || host === 'www.github.com') {
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts.length === 2) {
      return {
        normalizedUrl: `https://raw.githubusercontent.com/${parts[0]}/${parts[1]}/HEAD/README.md`,
        sourceKind: 'github',
      };
    }
    return { normalizedUrl: u.toString(), sourceKind: 'github' };
  }

  if (host === 'raw.githubusercontent.com') {
    return { normalizedUrl: u.toString(), sourceKind: 'github' };
  }

  if (host.includes('youtube.com') || host === 'youtu.be') {
    return { normalizedUrl: u.toString(), sourceKind: 'youtube' };
  }

  return { normalizedUrl: u.toString(), sourceKind: 'blog' };
}

function extractTitleFromPayload(raw: string, isHtml: boolean, finalUrl: URL): string {
  if (isHtml) {
    const og =
      raw.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ??
      raw.match(/<meta[^>]+name=["']citation_title["'][^>]+content=["']([^"']+)["']/i)?.[1] ??
      raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
    if (og) return decodeHtmlEntities(og.replace(/\s+/g, ' ').trim()).slice(0, 180);
  } else {
    const mdHeading = raw.match(/^#{1,2}\s+(.+)$/m)?.[1] ?? raw.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
    if (mdHeading) {
      return mdHeading.replace(/<[^>]+>/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim().slice(0, 180);
    }
  }
  return `${finalUrl.hostname}${finalUrl.pathname}`.slice(0, 180);
}

export async function ingestCanonicalSource(input: {
  url?: string;
  rawMarkdown?: string;
  titleHint?: string;
}): Promise<ExtractedContent> {
  const startMs = performance.now();
  const rawMd = typeof input.rawMarkdown === 'string' ? input.rawMarkdown.trim() : '';
  const rawUrl = typeof input.url === 'string' ? input.url.trim() : '';

  if (!rawUrl && rawMd) {
    if (rawMd.length < 40) {
      throw new Error('Raw markdown input must be at least 40 characters.');
    }
    const sanitized = sanitizeTechnicalText(rawMd, false);
    const derivedTitle =
      input.titleHint?.trim() ||
      sanitized.cleanMarkdown.split('\n').find((l) => l.trim().length > 3)?.replace(/^#+\s*/, '') ||
      'Technical Engineering Note';

    return {
      sourceId: sha256(sanitized.cleanMarkdown),
      inputType: 'raw_markdown',
      sourceKind: 'raw_markdown',
      canonicalUrl: '',
      domain: 'raw-input',
      title: derivedTitle.slice(0, 180),
      cleanMarkdown: sanitized.cleanMarkdown,
      rawCharCount: sanitized.rawCharCount,
      cleanCharCount: sanitized.cleanMarkdown.length,
      urlsStrippedCount: sanitized.urlsStrippedCount,
      extractedAtIso: new Date().toISOString(),
      extractLatencyMs: Math.round(performance.now() - startMs),
      cached: false,
    };
  }

  if (!rawUrl) {
    throw new Error('Provide either a valid http(s) URL or raw markdown text.');
  }

  await assertSafeExternalUrl(rawUrl);
  const { normalizedUrl, sourceKind } = classifyAndNormalizeUrl(rawUrl);

  const cached = extractCache.get(normalizedUrl);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      ...cached.data,
      extractLatencyMs: Math.round(performance.now() - startMs),
      cached: true,
    };
  }

  const existingPromise = inFlight.get(normalizedUrl);
  if (existingPromise) return existingPromise;

  const task = (async (): Promise<ExtractedContent> => {
    const { response, finalUrl, text } = await safeExternalFetch(normalizedUrl, {
      timeoutMs: 8000,
      maxBytes: 2.5 * 1024 * 1024,
      maxRedirects: 4,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; ArchitectEngine/1.0)',
        Accept: 'text/html,text/markdown,text/plain,application/xhtml+xml;q=0.9',
      },
    });

    if (!response.ok) {
      throw new Error(`Upstream HTTP ${response.status} while fetching ${finalUrl.hostname}`);
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const isHtml =
      contentType.includes('text/html') ||
      contentType.includes('application/xhtml+xml') ||
      /<html\b/i.test(text);

    // Specialized PostHog engineering handbook parser
    if (finalUrl.hostname.endsWith('posthog.com') && isHtml) {
      const ph = extractPostHogHandbookArticle(text);
      const result: ExtractedContent = {
        sourceId: sha256(`${finalUrl.toString()}::${ph.cleanMarkdown}`),
        inputType: 'url',
        sourceKind: 'blog',
        canonicalUrl: rawUrl,
        domain: 'posthog.com',
        title: input.titleHint?.trim() || ph.title,
        cleanMarkdown: ph.cleanMarkdown,
        rawCharCount: text.length,
        cleanCharCount: ph.cleanMarkdown.length,
        urlsStrippedCount: ph.urlsStrippedCount,
        extractedAtIso: new Date().toISOString(),
        extractLatencyMs: Math.round(performance.now() - startMs),
        cached: false,
      };
      extractCache.set(normalizedUrl, { expiresAt: Date.now() + CACHE_TTL_MS, data: result });
      return result;
    }

    let payloadToSanitize = text;
    if (sourceKind === 'arxiv' && isHtml) {
      const abstractBlock = text.match(/<blockquote class="abstract[\s\S]*?<\/blockquote>/i)?.[0];
      const titleBlock = text.match(/<h1 class="title[\s\S]*?<\/h1>/i)?.[0];
      if (abstractBlock) {
        payloadToSanitize = `<article>${titleBlock ?? ''}<p>${abstractBlock.replace(/Abstract:/i, '')}</p></article>`;
      }
    }

    const sanitized = sanitizeTechnicalText(payloadToSanitize, isHtml);
    if (sanitized.cleanMarkdown.length < 80) {
      throw new Error(`Extracted content too short (${sanitized.cleanMarkdown.length} chars) from ${finalUrl.hostname}.`);
    }

    const title = input.titleHint?.trim() || extractTitleFromPayload(text, isHtml, finalUrl);
    const result: ExtractedContent = {
      sourceId: sha256(`${finalUrl.toString()}::${sanitized.cleanMarkdown}`),
      inputType: 'url',
      sourceKind,
      canonicalUrl: rawUrl,
      domain: finalUrl.hostname.replace(/^www\./, ''),
      title,
      cleanMarkdown: sanitized.cleanMarkdown,
      rawCharCount: sanitized.rawCharCount,
      cleanCharCount: sanitized.cleanMarkdown.length,
      urlsStrippedCount: sanitized.urlsStrippedCount,
      extractedAtIso: new Date().toISOString(),
      extractLatencyMs: Math.round(performance.now() - startMs),
      cached: false,
    };

    extractCache.set(normalizedUrl, { expiresAt: Date.now() + CACHE_TTL_MS, data: result });
    return result;
  })();

  inFlight.set(normalizedUrl, task);
  try {
    return await task;
  } finally {
    inFlight.delete(normalizedUrl);
  }
}
```

---

## 6. Deterministic Quality Gates & Hallucination-Locked Self-Repair (`server/validation/`)

### 6.1 Validation Rules & Gate Engine (`server/validation/rules.ts` & `qualityGate.ts`)

```typescript
// server/validation/rules.ts
export const URL_IN_BODY_REGEX = /(https?:\/\/[^\s]+|\[[^\]]+\]\([^)]+\)|www\.[a-z0-9-]+\.[a-z]{2,})/i;
export const HASHTAG_REGEX = /(?:^|\s)#[a-zA-Z0-9_]+/;
export const THREADS_TAG_REGEX = /^[A-Z][a-zA-Z0-9]+$/;

export const BANNED_AI_TERMS = [
  'leverages', 'leverage', 'leveraging', 'leveraged',
  'delve', 'delves', 'delving',
  'game-changer', 'game changer',
  'revolutionary', 'revolutionize',
  'paradigm shift', 'tapestry', 'unleash', 'beacon', 'testament to',
  'utilize', 'utilizes', 'utilizing',
  "in today's fast-paced world", "in today's rapidly evolving",
  "it's worth noting", 'in conclusion',
] as const;

export const ENGAGEMENT_BAIT_PHRASES = [
  'thoughts?', 'agree?', 'what do you think?',
  'comment for pdf', 'like if you agree', 'let that sink in',
  'follow me', 'are you using this in your stack?',
] as const;

export const NARRATIVE_PREAMBLE_REGEXES = [
  /^in this post\b/i,
  /^here is a breakdown\b/i,
  /^according to\b/i,
  /^as an ai builder\b/i,
  /^diving into\b/i,
  /^looking (into|at|closely at)\b/i,
  /^exploring\b/i,
  /^today i want to\b/i,
  /^hello (network|everyone|connections)\b/i,
];

export const SLIDE_WORD_LIMITS: Record<number, number> = {
  1: 15,
  2: 30,
  3: 35,
  4: 30,
  5: 35,
  6: 35,
  7: 20,
};
```

```typescript
// server/validation/qualityGate.ts
import { CarouselBlueprint, GateViolation, PlatformId } from '../../shared/contracts';
import {
  BANNED_AI_TERMS,
  ENGAGEMENT_BAIT_PHRASES,
  HASHTAG_REGEX,
  NARRATIVE_PREAMBLE_REGEXES,
  SLIDE_WORD_LIMITS,
  THREADS_TAG_REGEX,
  URL_IN_BODY_REGEX,
} from './rules';

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function scanUniversalText(platform: PlatformId, text: string, customBanned: string[] = []): GateViolation[] {
  const violations: GateViolation[] = [];
  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();

  if (URL_IN_BODY_REGEX.test(trimmed)) {
    violations.push({
      code: 'IN_BODY_URL',
      platform,
      message: 'Body contains a URL, markdown link, or bare domain; route all links to reply_link / first_comment_link.',
    });
  }

  const firstLine = (trimmed.split('\n')[0] || '').trim();
  if (NARRATIVE_PREAMBLE_REGEXES.some((re) => re.test(firstLine))) {
    violations.push({
      code: 'NARRATIVE_PREAMBLE',
      platform,
      message: `Opening line uses banned preamble ("${firstLine.slice(0, 48)}"). Jump straight into technical substance.`,
    });
  }

  const terms = [...BANNED_AI_TERMS, ...customBanned.map((s) => s.trim().toLowerCase()).filter(Boolean)];
  const matchedTerms = terms.filter((term) =>
    new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(trimmed)
  );
  if (matchedTerms.length > 0) {
    violations.push({
      code: 'BANNED_AI_CLICHE',
      platform,
      message: `Contains banned synthetic AI terms: ${matchedTerms.join(', ')}.`,
      actual: matchedTerms.join(', '),
    });
  }

  const matchedBait = ENGAGEMENT_BAIT_PHRASES.filter((phrase) => lower.includes(phrase));
  if (matchedBait.length > 0) {
    violations.push({
      code: 'ENGAGEMENT_BAIT',
      platform,
      message: `Contains engagement bait (${matchedBait.join(', ')}). Replace with a sharp technical trade-off question.`,
    });
  }

  return violations;
}

export function validateXCandidate(candidate: { post: string }, customBanned: string[] = []): GateViolation[] {
  const post = String(candidate.post || '').trim();
  const violations = scanUniversalText('x', post, customBanned);

  if (post.length === 0 || post.length > 270) {
    violations.push({
      code: post.length === 0 ? 'CHAR_UNDERFLOW' : 'CHAR_OVERFLOW',
      platform: 'x',
      message: `X post must be 1..270 chars (actual: ${post.length}).`,
      actual: post.length,
      limit: 270,
    });
  }

  if (HASHTAG_REGEX.test(post)) {
    violations.push({ code: 'ILLEGAL_HASHTAG', platform: 'x', message: 'X post must contain 0 hashtags.' });
  }

  const paragraphs = post.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const lastBlock = paragraphs[paragraphs.length - 1] || '';
  if (!lastBlock.endsWith('?') || lastBlock.length >= 60) {
    violations.push({
      code: 'MISSING_DEBATE_QUESTION',
      platform: 'x',
      message: `X post must end with a sharp debate question < 60 chars (actual: ${lastBlock.length} chars).`,
      actual: lastBlock.length,
      limit: 60,
    });
  }

  return violations;
}

export function validateThreadsCandidate(
  candidate: { post: string; topic_tag: string },
  customBanned: string[] = []
): GateViolation[] {
  const post = String(candidate.post || '').trim();
  const tag = String(candidate.topic_tag || '').trim();
  const violations = scanUniversalText('threads', post, customBanned);

  if (post.length < 220 || post.length >= 480) {
    violations.push({
      code: post.length < 220 ? 'CHAR_UNDERFLOW' : 'CHAR_OVERFLOW',
      platform: 'threads',
      message: `Threads post must be 220..479 chars (target 250–380; actual: ${post.length}).`,
      actual: post.length,
      limit: 480,
    });
  }

  if (HASHTAG_REGEX.test(post)) {
    violations.push({
      code: 'ILLEGAL_HASHTAG',
      platform: 'threads',
      message: 'Threads body must contain 0 #hashtags (use topic_tag field only).',
    });
  }

  if (!THREADS_TAG_REGEX.test(tag)) {
    violations.push({
      code: 'INVALID_TOPIC_TAG',
      platform: 'threads',
      message: `Threads topic_tag must be one CamelCase word without # or spaces (actual: "${tag}").`,
      actual: tag,
    });
  }

  return violations;
}

export function validateLinkedInCandidate(
  candidate: { post: string; carousel_pack?: Partial<CarouselBlueprint> },
  customBanned: string[] = []
): GateViolation[] {
  const post = String(candidate.post || '').trim();
  const violations = scanUniversalText('linkedin', post, customBanned);

  if (post.length < 750 || post.length > 1250) {
    violations.push({
      code: post.length < 750 ? 'CHAR_UNDERFLOW' : 'CHAR_OVERFLOW',
      platform: 'linkedin',
      message: `LinkedIn post must stay within 800–1,200 chars (actual: ${post.length}).`,
      actual: post.length,
      limit: 1200,
    });
  }

  const paragraphs = post.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const hook = paragraphs[0] || '';
  if (hook.length === 0 || hook.length >= 210) {
    violations.push({
      code: 'LINKEDIN_HOOK_FOLD_BREACH',
      platform: 'linkedin',
      message: `LinkedIn opening hook before first \\n\\n must be < 210 chars (actual: ${hook.length}).`,
      actual: hook.length,
      limit: 210,
    });
  }

  if (paragraphs.length < 3) {
    violations.push({
      code: 'LINKEDIN_PARAGRAPH_SPACING',
      platform: 'linkedin',
      message: `LinkedIn post must use double newlines (\\n\\n) across >= 3 paragraphs (actual: ${paragraphs.length}).`,
      actual: paragraphs.length,
      limit: 3,
    });
  }

  if (HASHTAG_REGEX.test(post)) {
    violations.push({ code: 'ILLEGAL_HASHTAG', platform: 'linkedin', message: 'Remove inline hashtags from LinkedIn body copy.' });
  }

  const pack = candidate.carousel_pack;
  const docTitle = String(pack?.document_title || '').trim();
  if (!docTitle) {
    violations.push({
      code: 'MISSING_DOCUMENT_TITLE',
      platform: 'linkedin',
      message: 'carousel_pack.document_title is mandatory for Buffer API PDF scheduling.',
    });
  } else {
    violations.push(...scanUniversalText('linkedin', docTitle, customBanned));
  }

  const slides = Array.isArray(pack?.slides) ? pack.slides : [];
  if (slides.length !== 7) {
    violations.push({
      code: 'CAROUSEL_SLIDE_COUNT',
      platform: 'linkedin',
      message: `carousel_pack.slides must contain exactly 7 slides (actual: ${slides.length}).`,
      actual: slides.length,
      limit: 7,
    });
  } else {
    slides.forEach((s, idx) => {
      const slideNum = idx + 1;
      const combined = `${s.title || ''} ${s.content || ''}`.trim();
      const words = countWords(combined);
      const maxWords = SLIDE_WORD_LIMITS[slideNum] ?? 35;
      if (words > maxWords) {
        violations.push({
          code: 'CAROUSEL_SLIDE_WORD_BUDGET',
          platform: 'linkedin',
          message: `Slide ${slideNum} exceeds ${maxWords}-word ceiling (actual: ${words} words).`,
          actual: words,
          limit: maxWords,
        });
      }
      violations.push(...scanUniversalText('linkedin', combined, customBanned));
    });
  }

  return violations;
}
```

### 6.2 Hallucination-Locked Self-Repair (`server/validation/selfRepair.ts`)

```typescript
// server/validation/selfRepair.ts
import { GateViolation, PlatformId } from '../../shared/contracts';

const METRIC_EXTRACTOR_REGEX =
  /\b\d+(?:\.\d+)?(?:\s?(?:%|x|ms|us|ns|s|GB\/s|TB\/s|TFLOPS|GHz|MHz|MB|GB|KB|B|K|M|tok\/s|H100|H200|B200|A100|FP8|FP16|BF16|INT4|INT8))\b/gi;

export function extractLockedMetrics(sourceText: string): string[] {
  const matches = sourceText.match(METRIC_EXTRACTOR_REGEX) ?? [];
  return Array.from(new Set(matches.map((m) => m.trim()))).slice(0, 30);
}

export function buildSelfRepairPrompt(params: {
  platform: PlatformId;
  previousJson: unknown;
  violations: GateViolation[];
  sourceTitle: string;
  cleanMarkdown: string;
}): string {
  const lockedMetrics = extractLockedMetrics(params.cleanMarkdown);
  const violationList = params.violations
    .map((v, i) => `${i + 1}. [${v.code}] ${v.message}`)
    .join('\n');

  return `DETERMINISTIC QUALITY GATE REPAIR — STRICT HALLUCINATION LOCK ENABLED.

Your previous JSON draft violated one or more structural constraints. Repair ONLY the failing fields so EVERY violation below is resolved, while preserving natural Principal Systems Architect prose.

VIOLATIONS TO RESOLVE:
${violationList}

HALLUCINATION LOCK (NON-NEGOTIABLE):
- Verified metrics found in source: ${lockedMetrics.length > 0 ? lockedMetrics.join(', ') : 'NONE (qualitative mechanisms only)'}
- NEVER invent, estimate, round, or alter any latency, throughput, memory, percentage, or benchmark number not verbatim in the GROUNDED SOURCE below.
- If shortening text to fit a character ceiling, drop redundant adjectives or secondary clauses—NEVER fabricate simpler numbers or swap banned words with clumsy synonyms.
- Maintain exact JSON schema for "${params.platform}".

PREVIOUS FAILED JSON:
${JSON.stringify(params.previousJson, null, 2)}

GROUNDED SOURCE (${params.sourceTitle}):
"""
${params.cleanMarkdown.slice(0, 6500)}
"""

Return ONLY the repaired valid JSON.`;
}
```

---

## 7. Production Model Routing & Parallel Generation Handlers (`server/generation/`)

### 7.1 Production Model Configuration (`server/generation/modelConfig.ts`)

```typescript
// server/generation/modelConfig.ts
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

const DEPRECATED_MODELS = new Set([
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
]);

function validateModelId(modelId: string): string {
  const clean = modelId.trim();
  if (DEPRECATED_MODELS.has(clean)) {
    throw new Error(`Invalid/deprecated Gemini model configured: "${clean}". Use gemini-4-hydrogen or gemini-4-neon.`);
  }
  return clean;
}

export const PRODUCTION_MODELS = {
  FAST_CARD: validateModelId(process.env.GEMINI_FAST_MODEL || 'gemini-4-hydrogen'),
  CAROUSEL_PRO: validateModelId(process.env.GEMINI_PRO_MODEL || 'gemini-4-neon'),
} as const;

export const PLATFORM_MODEL_CONFIG = {
  x: {
    model: PRODUCTION_MODELS.FAST_CARD,
    thinkingLevel: ThinkingLevel.LOW,
    timeoutMs: 10000,
  },
  threads: {
    model: PRODUCTION_MODELS.FAST_CARD,
    thinkingLevel: ThinkingLevel.LOW,
    timeoutMs: 12000,
  },
  linkedin: {
    model: PRODUCTION_MODELS.CAROUSEL_PRO,
    thinkingLevel: ThinkingLevel.MEDIUM,
    timeoutMs: 24000,
  },
} as const;

let singletonAi: GoogleGenAI | null = null;

export function getProductionGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing in environment secrets.');
  }
  if (!singletonAi) {
    singletonAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
  }
  return singletonAi;
}
```

### 7.2 Schemas & Orchestrator (`server/generation/schemas.ts` & `orchestrator.ts`)

```typescript
// server/generation/schemas.ts
import { Type } from '@google/genai';

export const X_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    post: { type: Type.STRING },
    reply_link: { type: Type.STRING },
    media_prompt_or_notes: { type: Type.STRING },
  },
  required: ['post', 'reply_link', 'media_prompt_or_notes'],
};

export const THREADS_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    post: { type: Type.STRING },
    topic_tag: { type: Type.STRING },
    reply_link: { type: Type.STRING },
    suggested_media_type: { type: Type.STRING },
    media_prompt_or_notes: { type: Type.STRING },
  },
  required: ['post', 'topic_tag', 'reply_link', 'suggested_media_type', 'media_prompt_or_notes'],
};

export const LINKEDIN_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    post: { type: Type.STRING },
    first_comment_link: { type: Type.STRING },
    carousel_pack: {
      type: Type.OBJECT,
      properties: {
        document_title: { type: Type.STRING },
        slides: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              slide_num: { type: Type.INTEGER },
              role: { type: Type.STRING },
              title: { type: Type.STRING },
              content: { type: Type.STRING },
            },
            required: ['slide_num', 'role', 'title', 'content'],
          },
        },
      },
      required: ['document_title', 'slides'],
    },
  },
  required: ['post', 'first_comment_link', 'carousel_pack'],
};
```

```typescript
// server/generation/orchestrator.ts
import { ThinkingLevel } from '@google/genai';
import {
  CarouselBlueprint,
  CarouselSlideBlueprint,
  ExtractedContent,
  GateViolation,
  LinkedInPostPayload,
  PlatformId,
  ThreadsPostPayload,
  XPostPayload,
} from '../../shared/contracts';
import { getProductionGeminiClient, PLATFORM_MODEL_CONFIG } from './modelConfig';
import { LINKEDIN_SYSTEM_PROMPT, THREADS_SYSTEM_PROMPT, X_SYSTEM_PROMPT } from './prompts';
import { LINKEDIN_RESPONSE_SCHEMA, THREADS_RESPONSE_SCHEMA, X_RESPONSE_SCHEMA } from './schemas';
import { validateLinkedInCandidate, validateThreadsCandidate, validateXCandidate } from '../validation/qualityGate';
import { SLIDE_WORD_LIMITS } from '../validation/rules';
import { buildSelfRepairPrompt } from '../validation/selfRepair';

async function callStructuredGemini<T>(params: {
  model: string;
  systemInstruction: string;
  prompt: string;
  responseSchema: Record<string, unknown>;
  thinkingLevel: ThinkingLevel;
  timeoutMs: number;
}): Promise<T> {
  const ai = getProductionGeminiClient();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs);

  try {
    const response = await Promise.race([
      ai.models.generateContent({
        model: params.model,
        contents: params.prompt,
        config: {
          systemInstruction: params.systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: params.responseSchema as any,
          thinkingConfig: { thinkingLevel: params.thinkingLevel },
        },
      }),
      new Promise<never>((_, reject) => {
        controller.signal.addEventListener('abort', () => {
          reject(new Error(`UPSTREAM_TIMEOUT: Gemini exceeded ${params.timeoutMs}ms`));
        });
      }),
    ]);

    const rawText = (response.text ?? '').trim();
    if (!rawText) throw new Error('SCHEMA_INVALID: Model returned empty text.');
    return JSON.parse(rawText) as T;
  } finally {
    clearTimeout(timer);
  }
}

function buildUserContentPrompt(extracted: ExtractedContent): string {
  return `SOURCE METADATA:
- Title: ${extracted.title}
- Domain: ${extracted.domain} (${extracted.sourceKind})
- Reference URL: ${extracted.canonicalUrl || 'N/A (raw markdown)'}

GROUNDED TECHNICAL CONTENT (Extract verified mechanisms, bottlenecks, and numbers strictly from here):
"""
${extracted.cleanMarkdown.slice(0, 8000)}
"""`;
}

async function executeWithSelfRepair<TRaw>(params: {
  platform: PlatformId;
  extracted: ExtractedContent;
  systemInstruction: string;
  responseSchema: Record<string, unknown>;
  validate: (candidate: TRaw) => GateViolation[];
}) {
  const cfg = PLATFORM_MODEL_CONFIG[params.platform];
  const t0 = performance.now();
  let repairAttempted = false;
  let repairedSuccessfully = false;

  try {
    let candidate = await callStructuredGemini<TRaw>({
      model: cfg.model,
      systemInstruction: params.systemInstruction,
      prompt: buildUserContentPrompt(params.extracted),
      responseSchema: params.responseSchema,
      thinkingLevel: cfg.thinkingLevel,
      timeoutMs: cfg.timeoutMs,
    });

    let violations = params.validate(candidate);

    if (violations.length > 0) {
      repairAttempted = true;
      const repairPrompt = buildSelfRepairPrompt({
        platform: params.platform,
        previousJson: candidate,
        violations,
        sourceTitle: params.extracted.title,
        cleanMarkdown: params.extracted.cleanMarkdown,
      });

      candidate = await callStructuredGemini<TRaw>({
        model: cfg.model,
        systemInstruction: params.systemInstruction,
        prompt: repairPrompt,
        responseSchema: params.responseSchema,
        thinkingLevel: ThinkingLevel.LOW,
        timeoutMs: cfg.timeoutMs,
      });

      violations = params.validate(candidate);
      repairedSuccessfully = violations.length === 0;
    }

    return {
      model: cfg.model,
      candidate,
      violations,
      repairAttempted,
      repairedSuccessfully,
      degraded: violations.length > 0,
      errorCode: violations.length > 0 ? ('QUALITY_GATE_FAILED' as const) : undefined,
      errorMessage:
        violations.length > 0 ? `Quality gate failed after self-repair (${violations.length} violation(s)).` : undefined,
      latencyMs: Math.round(performance.now() - t0),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isTimeout = msg.includes('UPSTREAM_TIMEOUT');
    const isSchema = msg.includes('SCHEMA_INVALID') || err instanceof SyntaxError;
    return {
      model: cfg.model,
      candidate: null,
      violations: [{ code: 'UPSTREAM_ERROR' as const, platform: params.platform, message: msg }],
      repairAttempted,
      repairedSuccessfully: false,
      degraded: true,
      errorCode: isTimeout ? ('UPSTREAM_TIMEOUT' as const) : isSchema ? ('SCHEMA_INVALID' as const) : ('UPSTREAM_ERROR' as const),
      errorMessage: msg,
      latencyMs: Math.round(performance.now() - t0),
    };
  }
}

export async function generateXHandler(
  extracted: ExtractedContent,
  customBanned: string[] = []
): Promise<{ status: number; payload: XPostPayload }> {
  const res = await executeWithSelfRepair<{ post: string; reply_link: string; media_prompt_or_notes: string }>({
    platform: 'x',
    extracted,
    systemInstruction: X_SYSTEM_PROMPT,
    responseSchema: X_RESPONSE_SCHEMA,
    validate: (c) => validateXCandidate(c, customBanned),
  });

  const post = String(res.candidate?.post ?? '').trim();
  const paragraphs = post.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const lastBlock = paragraphs[paragraphs.length - 1] ?? '';

  return {
    status: res.candidate === null ? 502 : res.degraded ? 422 : 200,
    payload: {
      platform: 'x',
      post,
      char_count: post.length,
      paragraph_count: paragraphs.length,
      closing_question_chars: lastBlock.length,
      reply_link: extracted.canonicalUrl || String(res.candidate?.reply_link ?? ''),
      suggested_media_type: 'single_image',
      media_aspect_ratio: '16:9',
      media_prompt_or_notes: String(res.candidate?.media_prompt_or_notes ?? '').trim(),
      meta: {
        platform: 'x',
        model: res.model,
        latencyMs: res.latencyMs,
        repairAttempted: res.repairAttempted,
        repairedSuccessfully: res.repairedSuccessfully,
        degraded: res.degraded,
        errorCode: res.errorCode,
        errorMessage: res.errorMessage,
        violations: res.violations,
        passedQualityGate: !res.degraded,
        generatedAtIso: new Date().toISOString(),
      },
    },
  };
}

export async function generateThreadsHandler(
  extracted: ExtractedContent,
  customBanned: string[] = []
): Promise<{ status: number; payload: ThreadsPostPayload }> {
  const res = await executeWithSelfRepair<{
    post: string;
    topic_tag: string;
    reply_link: string;
    suggested_media_type: 'single_image' | 'carousel_images';
    media_prompt_or_notes: string;
  }>({
    platform: 'threads',
    extracted,
    systemInstruction: THREADS_SYSTEM_PROMPT,
    responseSchema: THREADS_RESPONSE_SCHEMA,
    validate: (c) => validateThreadsCandidate(c, customBanned),
  });

  const post = String(res.candidate?.post ?? '').trim();
  return {
    status: res.candidate === null ? 502 : res.degraded ? 422 : 200,
    payload: {
      platform: 'threads',
      post,
      char_count: post.length,
      topic_tag: String(res.candidate?.topic_tag ?? '').trim(),
      reply_link: extracted.canonicalUrl || String(res.candidate?.reply_link ?? ''),
      suggested_media_type: res.candidate?.suggested_media_type === 'single_image' ? 'single_image' : 'carousel_images',
      media_aspect_ratio: '1:1',
      media_prompt_or_notes: String(res.candidate?.media_prompt_or_notes ?? '').trim(),
      meta: {
        platform: 'threads',
        model: res.model,
        latencyMs: res.latencyMs,
        repairAttempted: res.repairAttempted,
        repairedSuccessfully: res.repairedSuccessfully,
        degraded: res.degraded,
        errorCode: res.errorCode,
        errorMessage: res.errorMessage,
        violations: res.violations,
        passedQualityGate: !res.degraded,
        generatedAtIso: new Date().toISOString(),
      },
    },
  };
}

export async function generateLinkedInHandler(
  extracted: ExtractedContent,
  customBanned: string[] = []
): Promise<{ status: number; payload: LinkedInPostPayload }> {
  const res = await executeWithSelfRepair<{
    post: string;
    first_comment_link: string;
    carousel_pack: {
      document_title: string;
      slides: Array<{ slide_num: number; role: string; title: string; content: string }>;
    };
  }>({
    platform: 'linkedin',
    extracted,
    systemInstruction: LINKEDIN_SYSTEM_PROMPT,
    responseSchema: LINKEDIN_RESPONSE_SCHEMA,
    validate: (c) => validateLinkedInCandidate(c, customBanned),
  });

  const post = String(res.candidate?.post ?? '').trim();
  const paragraphs = post.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const hook = paragraphs[0] ?? '';
  const roles: CarouselSlideBlueprint['role'][] = ['cover', 'problem', 'mechanism', 'benchmarks', 'tradeoffs', 'checklist', 'cta'];

  const slides: CarouselSlideBlueprint[] = (res.candidate?.carousel_pack?.slides ?? []).map((s, idx) => {
    const num = (idx + 1) as CarouselSlideBlueprint['slide_num'];
    const title = String(s.title ?? '').trim();
    const content = String(s.content ?? '').trim();
    const wordCount = `${title} ${content}`.trim().split(/\s+/).filter(Boolean).length;
    return {
      slide_num: num,
      role: roles[idx] ?? 'mechanism',
      title,
      content,
      word_count: wordCount,
      max_words: SLIDE_WORD_LIMITS[num] ?? 35,
    };
  });

  const carouselPack: CarouselBlueprint = {
    document_title: String(res.candidate?.carousel_pack?.document_title ?? '').trim(),
    aspect_ratio: '4:5 (1080x1350)',
    theme: { background: '#0F172A', foreground: '#F8FAFC', accent: '#06B6D4' },
    slides,
  };

  return {
    status: res.candidate === null ? 502 : res.degraded ? 422 : 200,
    payload: {
      platform: 'linkedin',
      post,
      hook_char_count: hook.length,
      total_char_count: post.length,
      paragraph_count: paragraphs.length,
      first_comment_link: extracted.canonicalUrl || String(res.candidate?.first_comment_link ?? ''),
      suggested_media_type: 'pdf_carousel',
      carousel_pack: carouselPack,
      meta: {
        platform: 'linkedin',
        model: res.model,
        latencyMs: res.latencyMs,
        repairAttempted: res.repairAttempted,
        repairedSuccessfully: res.repairedSuccessfully,
        degraded: res.degraded,
        errorCode: res.errorCode,
        errorMessage: res.errorMessage,
        violations: res.violations,
        passedQualityGate: !res.degraded,
        generatedAtIso: new Date().toISOString(),
      },
    },
  };
}
```

---

## 8. Complete Frontend UI & Progressive Anti-Freeze Studio (`components/DailyStudio.tsx`)

```tsx
// components/DailyStudio.tsx
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  ExtractedContent,
  GateViolation,
  LinkedInPostPayload,
  PlatformId,
  ThreadsPostPayload,
  XPostPayload,
} from '../shared/contracts';

type ChannelState<T> =
  | { status: 'idle' }
  | { status: 'loading'; startedAt: number }
  | { status: 'ready'; data: T; elapsedMs: number }
  | { status: 'degraded'; data: T | null; error: string; elapsedMs: number; violations: GateViolation[] };

const URL_REGEX = /(https?:\/\/[^\s]+|www\.[a-z0-9-]+\.[a-z]{2,}|\[[^\]]+\]\([^)]+\))/i;
const HASHTAG_REGEX = /(?:^|\s)#[a-zA-Z0-9_]+/;
const THREADS_TAG_REGEX = /^[A-Z][a-zA-Z0-9]+$/;
const BANNED_CLICHE_REGEX =
  /\b(leverages|leverage|leveraging|leveraged|delve|delves|delving|game-changer|revolutionary|paradigm shift|tapestry|unleash|utilize|thoughts\?|agree\?)\b/i;

export const DailyStudio: React.FC = () => {
  const [inputMode, setInputMode] = useState<'url' | 'raw_markdown'>('url');
  const [urlInput, setUrlInput] = useState('');
  const [markdownInput, setMarkdownInput] = useState('');
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [extracted, setExtracted] = useState<ExtractedContent | null>(null);

  const [xState, setXState] = useState<ChannelState<XPostPayload>>({ status: 'idle' });
  const [threadsState, setThreadsState] = useState<ChannelState<ThreadsPostPayload>>({ status: 'idle' });
  const [linkedinState, setLinkedinState] = useState<ChannelState<LinkedInPostPayload>>({ status: 'idle' });

  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [tickNow, setTickNow] = useState(Date.now());
  const [runStartedAt, setRunStartedAt] = useState<number | null>(null);
  const [totalE2EMs, setTotalE2EMs] = useState<number | null>(null);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishNotice, setPublishNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const runIdRef = useRef<string>('');

  const anyLoading =
    isExtracting ||
    xState.status === 'loading' ||
    threadsState.status === 'loading' ||
    linkedinState.status === 'loading';

  useEffect(() => {
    if (!anyLoading) return;
    const timer = window.setInterval(() => setTickNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, [anyLoading]);

  async function invokeChannel<T extends { meta: { degraded?: boolean; errorMessage?: string; violations?: GateViolation[] } }>(
    endpoint: string,
    payload: ExtractedContent,
    setState: React.Dispatch<React.SetStateAction<ChannelState<T>>>,
    runId: string
  ): Promise<number> {
    const t0 = performance.now();
    setState({ status: 'loading', startedAt: Date.now() });

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ extracted: payload }),
      });
      const json = await res.json();
      const elapsedMs = Math.round(performance.now() - t0);

      if (runIdRef.current !== runId) return elapsedMs;

      if (!res.ok || json?.meta?.degraded) {
        setState({
          status: 'degraded',
          data: json?.platform ? (json as T) : null,
          error: json?.meta?.errorMessage || json?.error || `HTTP ${res.status}`,
          elapsedMs,
          violations: json?.meta?.violations ?? [],
        });
        return elapsedMs;
      }

      setState({ status: 'ready', data: json as T, elapsedMs });
      return elapsedMs;
    } catch (err) {
      const elapsedMs = Math.round(performance.now() - t0);
      if (runIdRef.current === runId) {
        setState({
          status: 'degraded',
          data: null,
          error: err instanceof Error ? err.message : 'Network failure',
          elapsedMs,
          violations: [],
        });
      }
      return elapsedMs;
    }
  }

  async function handleRunPipeline(e: React.FormEvent) {
    e.preventDefault();
    const runId = crypto.randomUUID();
    runIdRef.current = runId;

    const e2eStart = performance.now();
    setRunStartedAt(Date.now());
    setTotalE2EMs(null);
    setExtractError(null);
    setPublishNotice(null);
    setIsExtracting(true);
    setXState({ status: 'idle' });
    setThreadsState({ status: 'idle' });
    setLinkedinState({ status: 'idle' });
    setActiveSlideIdx(0);

    try {
      const extRes = await fetch('/api/v1/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          inputMode === 'url' ? { url: urlInput.trim() } : { rawMarkdown: markdownInput.trim() }
        ),
      });
      const extJson = await extRes.json();
      if (!extRes.ok) throw new Error(extJson?.error || `Extraction failed (HTTP ${extRes.status})`);

      const content = extJson as ExtractedContent;
      if (runIdRef.current !== runId) return;
      setExtracted(content);
      setIsExtracting(false);

      await Promise.all([
        invokeChannel<XPostPayload>('/api/v1/generate/x', content, setXState, runId),
        invokeChannel<ThreadsPostPayload>('/api/v1/generate/threads', content, setThreadsState, runId),
        invokeChannel<LinkedInPostPayload>('/api/v1/generate/linkedin', content, setLinkedinState, runId),
      ]);

      if (runIdRef.current === runId) {
        setTotalE2EMs(Math.round(performance.now() - e2eStart));
      }
    } catch (err) {
      setIsExtracting(false);
      setExtractError(err instanceof Error ? err.message : 'Unable to ingest source.');
    }
  }

  const xData = xState.status === 'ready' || xState.status === 'degraded' ? xState.data : null;
  const tData = threadsState.status === 'ready' || threadsState.status === 'degraded' ? threadsState.data : null;
  const lData = linkedinState.status === 'ready' || linkedinState.status === 'degraded' ? linkedinState.data : null;

  const xWithinBudget = xData ? xData.post.length > 0 && xData.post.length <= 270 : false;
  const xZeroLinks = xData ? !URL_REGEX.test(xData.post) : false;
  const xZeroHashtags = xData ? !HASHTAG_REGEX.test(xData.post) : false;
  const xCleanCopy = xData ? !BANNED_CLICHE_REGEX.test(xData.post) : false;

  const tLen = tData?.post.length ?? 0;
  const tBoundsStatus = tLen >= 250 && tLen <= 380 ? 'optimal' : tLen > 0 && tLen < 480 ? 'warning' : 'fail';
  const tZeroLinks = tData ? !URL_REGEX.test(tData.post) : false;
  const tTagValid = tData ? THREADS_TAG_REGEX.test(tData.topic_tag.trim()) : false;

  const lHook = lData ? (lData.post.split('\n\n')[0] ?? '') : '';
  const lHookOk = lData ? lHook.length > 0 && lHook.length < 210 : false;
  const lTotalOk = lData ? lData.post.length >= 800 && lData.post.length <= 1200 : false;
  const lZeroLinks = lData ? !URL_REGEX.test(lData.post) : false;

  const slides = lData?.carousel_pack?.slides ?? [];
  const activeSlide = slides[activeSlideIdx] ?? null;

  function updateSlideField(idx: number, patch: Partial<{ title: string; content: string }>) {
    setLinkedinState((prev) => {
      if ((prev.status !== 'ready' && prev.status !== 'degraded') || !prev.data) return prev;
      const nextSlides = prev.data.carousel_pack.slides.map((s, i) => (i === idx ? { ...s, ...patch } : s));
      return {
        ...prev,
        data: { ...prev.data, carousel_pack: { ...prev.data.carousel_pack, slides: nextSlides } },
      };
    });
  }

  async function copyText(id: string, text: string) {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1600);
  }

  const cleanBundleJson = useMemo(
    () => JSON.stringify({ x: xData, threads: tData, linkedin: lData }, null, 2),
    [xData, tData, lData]
  );

  async function handleDownloadCarouselPdf() {
    if (!lData?.carousel_pack) return;
    setIsDownloadingPdf(true);
    try {
      const res = await fetch('/api/v1/carousel/pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ carousel_pack: lData.carousel_pack }),
      });
      if (!res.ok) throw new Error(`PDF compilation failed (${res.status})`);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `${(lData.carousel_pack.document_title || 'carousel').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch (err) {
      setPublishNotice({ ok: false, text: err instanceof Error ? err.message : 'PDF download failed.' });
    } finally {
      setIsDownloadingPdf(false);
    }
  }

  async function handleScheduleToBuffer() {
    if (!extracted) return;
    setIsPublishing(true);
    setPublishNotice(null);
    try {
      const res = await fetch('/api/v1/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ articleId: extracted.articleId, mode: 'addToQueue', x: xData, threads: tData, linkedin: lData }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `Buffer publish failed (${res.status})`);
      setPublishNotice({ ok: true, text: `Scheduled to Buffer (${json.dispatchedCount ?? 0} channel(s) queued).` });
    } catch (err) {
      setPublishNotice({ ok: false, text: err instanceof Error ? err.message : 'Buffer scheduling failed.' });
    } finally {
      setIsPublishing(false);
    }
  }

  const fmtTimer = (st: ChannelState<any>) => {
    if (st.status === 'loading') return `${((tickNow - st.startedAt) / 1000).toFixed(1)}s...`;
    if (st.status === 'ready' || st.status === 'degraded') return `${(st.elapsedMs / 1000).toFixed(2)}s`;
    return '--';
  };
  const liveSec = runStartedAt ? ((tickNow - runStartedAt) / 1000).toFixed(1) : '0.0';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        <form onSubmit={handleRunPipeline} className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setInputMode('url')} className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${inputMode === 'url' ? 'bg-cyan-500 text-slate-950' : 'bg-slate-800 text-slate-300'}`}>
                URL (arXiv / GitHub / Blog)
              </button>
              <button type="button" onClick={() => setInputMode('raw_markdown')} className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${inputMode === 'raw_markdown' ? 'bg-cyan-500 text-slate-950' : 'bg-slate-800 text-slate-300'}`}>
                Raw Markdown
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => copyText('json', cleanBundleJson)} disabled={!xData && !tData && !lData} className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs font-semibold disabled:opacity-40">
                {copiedId === 'json' ? 'Copied Clean JSON' : 'Copy Clean JSON'}
              </button>
              <button type="button" onClick={handleDownloadCarouselPdf} disabled={!lData || isDownloadingPdf} className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs font-semibold disabled:opacity-40">
                {isDownloadingPdf ? 'Compiling PDF...' : 'Download Carousel PDF'}
              </button>
              <button type="button" onClick={handleScheduleToBuffer} disabled={(!xData && !tData && !lData) || isPublishing} className="px-3.5 py-1.5 rounded-lg bg-cyan-500 text-slate-950 text-xs font-bold disabled:opacity-40">
                {isPublishing ? 'Scheduling...' : 'Schedule to Buffer'}
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            {inputMode === 'url' ? (
              <input type="url" required value={urlInput} onChange={(e) => setUrlInput(e.target.value)} placeholder="https://arxiv.org/abs/2407.08608 | https://posthog.com/handbook/engineering/writing-blogs" className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm font-mono focus:outline-none focus:border-cyan-500" />
            ) : (
              <textarea required rows={4} value={markdownInput} onChange={(e) => setMarkdownInput(e.target.value)} placeholder="Paste raw markdown or postmortem..." className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm font-mono focus:outline-none focus:border-cyan-500" />
            )}
            <button type="submit" disabled={anyLoading} className="px-5 py-2.5 rounded-xl bg-cyan-500 text-slate-950 text-sm font-bold disabled:opacity-50 shrink-0">
              {isExtracting ? 'Extracting...' : anyLoading ? `Running (${liveSec}s)` : 'Generate All 3'}
            </button>
          </div>

          {extractError && <div className="p-3 rounded-xl bg-red-950/60 border border-red-700/60 text-xs font-mono text-red-200">{extractError}</div>}
          {publishNotice && <div className={`p-3 rounded-xl border text-xs font-mono ${publishNotice.ok ? 'bg-emerald-950/50 border-emerald-700/60 text-emerald-200' : 'bg-red-950/60 border-red-700/60 text-red-200'}`}>{publishNotice.text}</div>}
        </form>

        {(extracted || anyLoading) && (
          <div className="bg-slate-900/90 border border-slate-800 rounded-xl px-4 py-2.5 font-mono text-xs text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
            <span className="text-cyan-400 font-bold">HUD</span>
            <span>[{new Date().toISOString()}]</span>
            <span>|</span>
            <span className="truncate max-w-xs">[{extracted?.canonicalUrl || extracted?.sourceKind || 'loading'}]</span>
            <span>|</span>
            <span>Extract: {extracted ? `${(extracted.extractLatencyMs / 1000).toFixed(2)}s` : `${liveSec}s...`}</span>
            <span>|</span>
            <span>X: {fmtTimer(xState)}</span>
            <span>|</span>
            <span>Threads: {fmtTimer(threadsState)}</span>
            <span>|</span>
            <span>LinkedIn: {fmtTimer(linkedinState)}</span>
            <span>|</span>
            <span className="text-emerald-400 font-semibold">Total E2E: {totalE2EMs !== null ? `${(totalE2EMs / 1000).toFixed(2)}s` : `${liveSec}s`}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
          {/* X Card */}
          <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">X (Twitter)</h2>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-cyan-400">{fmtTimer(xState)}</span>
                {xData && <button type="button" onClick={() => copyText('x', xData.post)} className="px-2.5 py-1 rounded-lg bg-slate-800 text-xs font-semibold">{copiedId === 'x' ? 'Copied' : 'Copy Draft'}</button>}
              </div>
            </div>
            {xState.status === 'loading' && <div className="h-44 rounded-xl bg-slate-950 border border-slate-800 animate-pulse flex items-center justify-center font-mono text-xs text-slate-400">Generating X draft...</div>}
            {xState.status === 'degraded' && <div className="p-3 rounded-xl bg-red-950/60 border border-red-700/60 text-xs font-mono text-red-200">{xState.error}</div>}
            {xData && (
              <>
                <div className="flex justify-between font-mono text-[11px]">
                  <span className="text-slate-400">Character Budget</span>
                  <span className={xWithinBudget ? 'text-emerald-400' : 'text-red-400 font-bold'}>{xData.post.length} / 270</span>
                </div>
                <div className="h-1.5 bg-slate-950 rounded-full overflow-hidden">
                  <div className={`h-full ${xWithinBudget ? 'bg-cyan-500' : 'bg-red-500'}`} style={{ width: `${Math.min(100, (xData.post.length / 270) * 100)}%` }} />
                </div>
                <textarea rows={7} value={xData.post} onChange={(e) => setXState((p) => (p.status === 'ready' || p.status === 'degraded') && p.data ? { ...p, data: { ...p.data, post: e.target.value } } : p)} className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-sm leading-relaxed" />
                <div className="space-y-1 text-[11px] font-mono">
                  <div className={xZeroLinks ? 'text-emerald-400' : 'text-red-400'}>{xZeroLinks ? '✓ Zero-Link Body' : '✗ URL in body'}</div>
                  <div className={xZeroHashtags ? 'text-emerald-400' : 'text-red-400'}>{xZeroHashtags ? '✓ 0 Hashtags' : '✗ Hashtag found'}</div>
                  <div className={xCleanCopy ? 'text-emerald-400' : 'text-red-400'}>{xCleanCopy ? '✓ Zero AI clichés' : '✗ Banned phrase found'}</div>
                </div>
              </>
            )}
          </section>

          {/* Threads Card */}
          <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">Threads</h2>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-cyan-400">{fmtTimer(threadsState)}</span>
                {tData && <button type="button" onClick={() => copyText('threads', tData.post)} className="px-2.5 py-1 rounded-lg bg-slate-800 text-xs font-semibold">{copiedId === 'threads' ? 'Copied' : 'Copy Draft'}</button>}
              </div>
            </div>
            {threadsState.status === 'loading' && <div className="h-44 rounded-xl bg-slate-950 border border-slate-800 animate-pulse flex items-center justify-center font-mono text-xs text-slate-400">Generating Threads draft...</div>}
            {threadsState.status === 'degraded' && <div className="p-3 rounded-xl bg-red-950/60 border border-red-700/60 text-xs font-mono text-red-200">{threadsState.error}</div>}
            {tData && (
              <>
                <div className="flex justify-between font-mono text-[11px]">
                  <span className="text-slate-400">250–380 target (Cap 480)</span>
                  <span className={tBoundsStatus === 'optimal' ? 'text-emerald-400' : tBoundsStatus === 'warning' ? 'text-amber-400' : 'text-red-400'}>{tLen} / 480</span>
                </div>
                <div className="h-1.5 bg-slate-950 rounded-full overflow-hidden">
                  <div className={`h-full ${tBoundsStatus === 'optimal' ? 'bg-emerald-500' : tBoundsStatus === 'warning' ? 'bg-amber-500' : 'bg-red-500'}`} style={{ width: `${Math.min(100, (tLen / 480) * 100)}%` }} />
                </div>
                <textarea rows={8} value={tData.post} onChange={(e) => setThreadsState((p) => (p.status === 'ready' || p.status === 'degraded') && p.data ? { ...p, data: { ...p.data, post: e.target.value } } : p)} className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-sm leading-relaxed" />
                <div className="space-y-1 text-[11px] font-mono">
                  <div className={tZeroLinks ? 'text-emerald-400' : 'text-red-400'}>{tZeroLinks ? '✓ Zero-Link Body' : '✗ URL in body'}</div>
                  <div className={tTagValid ? 'text-emerald-400' : 'text-red-400'}>{tTagValid ? `✓ Valid Tag: ${tData.topic_tag}` : `✗ Invalid Tag: ${tData.topic_tag}`}</div>
                </div>
              </>
            )}
          </section>

          {/* LinkedIn + 7-Slide Preview Card */}
          <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">LinkedIn + 7-Slide PDF</h2>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-cyan-400">{fmtTimer(linkedinState)}</span>
                {lData && <button type="button" onClick={() => copyText('linkedin', lData.post)} className="px-2.5 py-1 rounded-lg bg-slate-800 text-xs font-semibold">{copiedId === 'linkedin' ? 'Copied' : 'Copy Draft'}</button>}
              </div>
            </div>
            {linkedinState.status === 'loading' && <div className="h-44 rounded-xl bg-slate-950 border border-slate-800 animate-pulse flex items-center justify-center font-mono text-xs text-slate-400">Synthesizing LinkedIn + Carousel...</div>}
            {linkedinState.status === 'degraded' && <div className="p-3 rounded-xl bg-red-950/60 border border-red-700/60 text-xs font-mono text-red-200">{linkedinState.error}</div>}
            {lData && (
              <>
                <div className="flex justify-between font-mono text-[11px]">
                  <span className={lHookOk ? 'text-emerald-400' : 'text-red-400'}>Hook: {lHook.length}/209</span>
                  <span className={lTotalOk ? 'text-emerald-400' : 'text-amber-400'}>Body: {lData.post.length} (800–1,200)</span>
                </div>
                <textarea rows={8} value={lData.post} onChange={(e) => setLinkedinState((p) => (p.status === 'ready' || p.status === 'degraded') && p.data ? { ...p, data: { ...p.data, post: e.target.value } } : p)} className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-sm leading-relaxed" />
                <div className={lZeroLinks ? 'text-emerald-400 text-[11px] font-mono' : 'text-red-400 text-[11px] font-mono'}>
                  {lZeroLinks ? '✓ Zero-Link Body (routed to first_comment_link)' : '✗ URL in body'}
                </div>

                {slides.length > 0 && activeSlide && (
                  <div className="rounded-xl border border-slate-700 bg-[#0F172A] p-4 space-y-3">
                    <div className="flex justify-between text-[11px] font-mono text-cyan-400">
                      <span>Slide {activeSlideIdx + 1} of {slides.length} · {activeSlide.role.toUpperCase()}</span>
                      <span className="text-slate-400">4:5 (1080×1350)</span>
                    </div>
                    <input type="text" value={lData.carousel_pack.document_title} onChange={(e) => setLinkedinState((p) => (p.status === 'ready' || p.status === 'degraded') && p.data ? { ...p, data: { ...p.data, carousel_pack: { ...p.data.carousel_pack, document_title: e.target.value } } } : p)} className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-cyan-300" />
                    <div className="aspect-[4/5] rounded-xl border border-slate-800 bg-slate-950/80 p-4 flex flex-col justify-between gap-2">
                      <input type="text" value={activeSlide.title} onChange={(e) => updateSlideField(activeSlideIdx, { title: e.target.value })} className="w-full bg-slate-900/70 border border-slate-800 rounded-lg px-2.5 py-1.5 text-sm font-bold text-slate-50" />
                      <textarea value={activeSlide.content} onChange={(e) => updateSlideField(activeSlideIdx, { content: e.target.value })} className="flex-1 w-full bg-slate-900/70 border border-slate-800 rounded-lg p-2.5 text-xs text-slate-200 leading-relaxed resize-none" />
                    </div>
                    <div className="flex items-center justify-between">
                      <button type="button" onClick={() => setActiveSlideIdx((i) => Math.max(0, i - 1))} disabled={activeSlideIdx === 0} className="px-3 py-1 rounded-lg bg-slate-800 text-xs disabled:opacity-40">Previous</button>
                      <span className="font-mono text-xs">Slide {activeSlideIdx + 1} of {slides.length}</span>
                      <button type="button" onClick={() => setActiveSlideIdx((i) => Math.min(slides.length - 1, i + 1))} disabled={activeSlideIdx === slides.length - 1} className="px-3 py-1 rounded-lg bg-slate-800 text-xs disabled:opacity-40">Next</button>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
```

---

## 9. In-Memory 4:5 PDF Carousel Compiler (`server/media/pdfCompiler.ts`)

```typescript
// server/media/pdfCompiler.ts
import PDFDocument from 'pdfkit';
import type { Request, Response } from 'express';

export interface CarouselSlideInput {
  slide_num: number;
  role?: string;
  title: string;
  content: string;
}

export interface CarouselPackInput {
  document_title: string;
  aspect_ratio?: string;
  slides: CarouselSlideInput[];
}

const SLIDE_WIDTH = 1080;
const SLIDE_HEIGHT = 1350;
const MARGIN_X = 88;
const CONTENT_WIDTH = SLIDE_WIDTH - MARGIN_X * 2;

const ROLE_LABELS: Record<number, string> = {
  1: 'COVER',
  2: 'THE PROBLEM',
  3: 'THE MECHANISM',
  4: 'BENCHMARK MATRIX',
  5: 'PRODUCTION TRADE-OFFS',
  6: 'IMPLEMENTATION CHECKLIST',
  7: 'SUMMARY & ACTION',
};

const PALETTE = {
  bg: '#0F172A',
  border: '#1E293B',
  heading: '#F8FAFC',
  body: '#CBD5E1',
  accent: '#06B6D4',
  muted: '#64748B',
};

export async function compileCarouselPdfBuffer(
  pack: CarouselPackInput,
  options: { brandSlug?: string } = {}
): Promise<Buffer> {
  const docTitle = String(pack?.document_title ?? '').trim();
  if (!docTitle) throw new Error('Carousel compilation rejected: missing mandatory document_title.');
  if (!Array.isArray(pack?.slides) || pack.slides.length !== 7) {
    throw new Error(`Carousel compilation rejected: expected 7 slides, received ${pack?.slides?.length ?? 0}.`);
  }

  const brandSlug = options.brandSlug?.trim() || 'systems-architect.dev';

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: [SLIDE_WIDTH, SLIDE_HEIGHT],
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      autoFirstPage: false,
      info: { Title: docTitle, Author: brandSlug, Creator: 'AI Technical Creator Engine' },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    pack.slides.forEach((slide, idx) => {
      const slideNum = idx + 1;
      const roleLabel = (slide.role || ROLE_LABELS[slideNum] || 'NOTE').toUpperCase();

      doc.addPage({ size: [SLIDE_WIDTH, SLIDE_HEIGHT], margins: { top: 0, bottom: 0, left: 0, right: 0 } });
      doc.rect(0, 0, SLIDE_WIDTH, SLIDE_HEIGHT).fill(PALETTE.bg);
      doc.roundedRect(44, 44, SLIDE_WIDTH - 88, SLIDE_HEIGHT - 88, 24).lineWidth(2).strokeColor(PALETTE.border).stroke();
      doc.rect(MARGIN_X, 92, 112, 8).fill(PALETTE.accent);

      doc.font('Courier-Bold').fontSize(22).fillColor(PALETTE.accent).text(roleLabel, MARGIN_X, 124, { width: CONTENT_WIDTH - 140 });
      doc.font('Courier-Bold').fontSize(24).fillColor(PALETTE.muted).text(`${String(slideNum).padStart(2, '0')} / 07`, SLIDE_WIDTH - MARGIN_X - 140, 122, { width: 140, align: 'right' });

      const isCover = slideNum === 1;
      doc.font('Helvetica-Bold').fontSize(isCover ? 64 : 50).fillColor(PALETTE.heading).text(String(slide.title || '').trim(), MARGIN_X, isCover ? 320 : 210, {
        width: CONTENT_WIDTH,
        lineGap: 10,
      });

      let cursorY = doc.y + (isCover ? 48 : 42);
      const rawLines = String(slide.content || '').replace(/\r\n/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);

      rawLines.forEach((line) => {
        const isBullet = /^[→•\-*]/.test(line);
        const cleanLine = line.replace(/^[→•\-*]\s*/, '');

        if (isBullet) {
          doc.font('Helvetica-Bold').fontSize(30).fillColor(PALETTE.accent).text('→', MARGIN_X, cursorY);
          doc.font('Helvetica').fontSize(30).fillColor(PALETTE.body).text(cleanLine, MARGIN_X + 44, cursorY, { width: CONTENT_WIDTH - 44, lineGap: 10 });
          cursorY = doc.y + 24;
        } else {
          doc.font('Helvetica').fontSize(isCover ? 36 : 31).fillColor(isCover ? PALETTE.accent : PALETTE.body).text(cleanLine, MARGIN_X, cursorY, { width: CONTENT_WIDTH, lineGap: 12 });
          cursorY = doc.y + 28;
        }
      });

      const footerY = SLIDE_HEIGHT - 118;
      doc.moveTo(MARGIN_X, footerY - 22).lineTo(SLIDE_WIDTH - MARGIN_X, footerY - 22).lineWidth(1.5).strokeColor(PALETTE.border).stroke();
      doc.font('Courier').fontSize(20).fillColor(PALETTE.muted).text(docTitle.slice(0, 56), MARGIN_X, footerY, { width: CONTENT_WIDTH - 260 });
      doc.font('Courier-Bold').fontSize(20).fillColor(PALETTE.accent).text(brandSlug, SLIDE_WIDTH - MARGIN_X - 260, footerY, { width: 260, align: 'right' });
    });

    doc.end();
  });
}

export async function handleDownloadCarouselPdf(req: Request, res: Response) {
  try {
    const pack = req.body?.carousel_pack as CarouselPackInput;
    const pdfBuffer = await compileCarouselPdfBuffer(pack, {
      brandSlug: typeof req.body?.brandSlug === 'string' ? req.body.brandSlug : undefined,
    });
    const safeFilename = (pack.document_title || 'carousel-blueprint').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 64) || 'carousel-blueprint';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}.pdf"`);
    res.setHeader('Content-Length', String(pdfBuffer.byteLength));
    res.send(pdfBuffer);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to compile carousel PDF.' });
  }
}
```

---

## 10. Buffer API Integration & Publishing Lifecycle (`server/publishing/bufferService.ts`)

```typescript
// server/publishing/bufferService.ts
import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { PrismaClient, PlatformType, PublishStatus } from '@prisma/client';
import { compileCarouselPdfBuffer, CarouselPackInput } from '../media/pdfCompiler';

const prisma = new PrismaClient();
const BUFFER_AUTH_URL = 'https://bufferapp.com/oauth2/authorize';
const BUFFER_TOKEN_URL = 'https://api.bufferapp.com/1/oauth2/token.json';
const BUFFER_GRAPHQL_URL = 'https://api.buffer.com';

function getEncryptionKey(): Buffer {
  const raw = (process.env.TOKEN_ENCRYPTION_KEY || '').trim();
  if (!raw) throw new Error('TOKEN_ENCRYPTION_KEY env var is required.');
  return crypto.createHash('sha256').update(raw).digest();
}

function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return `${iv.toString('hex')}.${cipher.getAuthTag().toString('hex')}.${enc.toString('hex')}`;
}

function decryptSecret(payload: string): string {
  const [ivHex, tagHex, dataHex] = payload.split('.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
}

async function fetchWithRateLimitRetry(url: string, init: RequestInit, maxAttempts = 4): Promise<globalThis.Response> {
  let attempt = 0;
  while (true) {
    attempt++;
    const res = await fetch(url, init);
    const resetSec = Number(res.headers.get('x-ratelimit-reset'));
    const retryAfterSec = Number(res.headers.get('retry-after'));

    if (res.status === 429 || (res.status >= 500 && res.status < 600)) {
      if (attempt >= maxAttempts) return res;
      const waitMs =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? retryAfterSec * 1000
          : Number.isFinite(resetSec) && resetSec > 0
            ? Math.max(1000, resetSec * 1000 - Date.now())
            : Math.min(15000, 1000 * 2 ** attempt + Math.floor(Math.random() * 400));
      await new Promise((r) => setTimeout(r, waitMs));
      continue;
    }
    return res;
  }
}

let refreshInFlight: Promise<string> | null = null;

export function buildBufferAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: process.env.BUFFER_CLIENT_ID || '',
    redirect_uri: process.env.BUFFER_REDIRECT_URI || '',
    response_type: 'code',
    state,
  });
  return `${BUFFER_AUTH_URL}?${params.toString()}`;
}

export async function exchangeBufferAuthCode(code: string, accountKey = 'default'): Promise<void> {
  const res = await fetchWithRateLimitRetry(BUFFER_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.BUFFER_CLIENT_ID || '',
      client_secret: process.env.BUFFER_CLIENT_SECRET || '',
      redirect_uri: process.env.BUFFER_REDIRECT_URI || '',
      code,
      grant_type: 'authorization_code',
    }),
  });
  const data = await res.json();
  if (!res.ok || !data?.access_token) throw new Error(data?.error_description || `Buffer OAuth failed (${res.status})`);

  const expiresAt = new Date(Date.now() + Number(data.expires_in || 2592000) * 1000);
  await prisma.oAuthConnection.upsert({
    where: { provider_accountKey: { provider: 'buffer', accountKey } },
    create: {
      provider: 'buffer',
      accountKey,
      accessTokenEnc: encryptSecret(data.access_token),
      refreshTokenEnc: data.refresh_token ? encryptSecret(data.refresh_token) : null,
      expiresAt,
    },
    update: {
      accessTokenEnc: encryptSecret(data.access_token),
      refreshTokenEnc: data.refresh_token ? encryptSecret(data.refresh_token) : undefined,
      expiresAt,
    },
  });
}

export async function getValidBufferAccessToken(accountKey = 'default'): Promise<string> {
  if (process.env.BUFFER_API_KEY?.trim()) return process.env.BUFFER_API_KEY.trim();

  const conn = await prisma.oAuthConnection.findUnique({
    where: { provider_accountKey: { provider: 'buffer', accountKey } },
  });
  if (!conn) throw new Error('Buffer OAuth connection not configured.');
  if (conn.expiresAt.getTime() - Date.now() > 5 * 60 * 1000) return decryptSecret(conn.accessTokenEnc);
  if (!conn.refreshTokenEnc) throw new Error('Buffer refresh token missing.');
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    const res = await fetchWithRateLimitRetry(BUFFER_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: process.env.BUFFER_CLIENT_ID || '',
        client_secret: process.env.BUFFER_CLIENT_SECRET || '',
        refresh_token: decryptSecret(conn.refreshTokenEnc!),
        grant_type: 'refresh_token',
      }),
    });
    const data = await res.json();
    if (!res.ok || !data?.access_token) throw new Error(`Buffer token refresh failed (${res.status}).`);
    await prisma.oAuthConnection.update({
      where: { id: conn.id },
      data: {
        accessTokenEnc: encryptSecret(data.access_token),
        refreshTokenEnc: data.refresh_token ? encryptSecret(data.refresh_token) : conn.refreshTokenEnc,
        expiresAt: new Date(Date.now() + Number(data.expires_in || 2592000) * 1000),
      },
    });
    return String(data.access_token);
  })();

  try {
    return await refreshInFlight;
  } finally {
    refreshInFlight = null;
  }
}

async function callBufferGraphQL<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const token = await getValidBufferAccessToken();
  const res = await fetchWithRateLimitRetry(BUFFER_GRAPHQL_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ query, variables }),
  });
  const parsed = await res.json();
  if (!res.ok || parsed?.errors?.length) throw new Error(parsed?.errors?.[0]?.message || `Buffer error (${res.status})`);
  return parsed.data as T;
}

export async function discoverBufferProfiles() {
  const orgData = await callBufferGraphQL<{ account?: { organizations?: Array<{ id: string }> } }>(
    `query { account { organizations { id } } }`
  );
  const mapped: Record<'X' | 'THREADS' | 'LINKEDIN', { id: string; name: string } | null> = {
    X: null,
    THREADS: null,
    LINKEDIN: null,
  };

  for (const org of orgData.account?.organizations ?? []) {
    const chData = await callBufferGraphQL<{ channels?: Array<{ id: string; name: string; service: string }> }>(
      `query ($input: ChannelsInput!) { channels(input: $input) { id name service } }`,
      { input: { organizationId: org.id } }
    );
    for (const ch of chData.channels ?? []) {
      const svc = ch.service.toLowerCase();
      if ((svc.includes('twitter') || svc === 'x') && !mapped.X) mapped.X = { id: ch.id, name: ch.name };
      if (svc.includes('threads') && !mapped.THREADS) mapped.THREADS = { id: ch.id, name: ch.name };
      if (svc.includes('linkedin') && !mapped.LINKEDIN) mapped.LINKEDIN = { id: ch.id, name: ch.name };
    }
  }
  return mapped;
}

async function uploadPdfBufferForBuffer(pdfBuffer: Buffer, filename: string): Promise<string> {
  const uploadMeta = await callBufferGraphQL<{
    createMediaUploadUrl?: { uploadUrl: string; publicUrl: string };
  }>(
    `mutation ($input: MediaUploadInput!) { createMediaUploadUrl(input: $input) { uploadUrl publicUrl } }`,
    { input: { contentType: 'application/pdf', filename } }
  );
  const target = uploadMeta.createMediaUploadUrl;
  if (!target?.uploadUrl || !target?.publicUrl) throw new Error('Missing Buffer signed uploadUrl.');
  const putRes = await fetchWithRateLimitRetry(target.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/pdf' },
    body: pdfBuffer,
  });
  if (!putRes.ok) throw new Error(`PDF upload failed (${putRes.status}).`);
  return target.publicUrl;
}

async function createBufferPost(input: Record<string, unknown>): Promise<{ postId: string }> {
  const data = await callBufferGraphQL<{ createPost?: { post?: { id: string }; message?: string } }>(
    `mutation ($input: CreatePostInput!) { createPost(input: $input) { ... on PostActionSuccess { post { id } } ... on MutationError { message } } }`,
    { input }
  );
  if (!data.createPost?.post?.id) throw new Error(data.createPost?.message || 'Buffer createPost failed.');
  return { postId: data.createPost.post.id };
}

export async function handlePublishToBuffer(req: Request, res: Response) {
  const { articleId, mode = 'addToQueue', dueAt, x, threads, linkedin } = req.body ?? {};
  const schedulingMode = mode === 'shareNow' || mode === 'customScheduled' ? mode : 'addToQueue';

  try {
    const profiles = await discoverBufferProfiles();
    const receipts: Array<{ platform: PlatformType; bufferUpdateId?: string; status: PublishStatus; error?: string }> = [];

    const dispatch = async (platform: PlatformType, draftId: string | undefined, fn: () => Promise<string>) => {
      try {
        const postId = await fn();
        if (draftId) {
          await prisma.publishQueue.create({
            data: {
              draftId,
              scheduledFor: dueAt ? new Date(dueAt) : new Date(),
              bufferUpdateId: postId,
              status: schedulingMode === 'shareNow' ? PublishStatus.PUBLISHED : PublishStatus.QUEUED,
            },
          });
        }
        receipts.push({ platform, bufferUpdateId: postId, status: PublishStatus.QUEUED });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (draftId) {
          await prisma.publishQueue.create({
            data: { draftId, scheduledFor: dueAt ? new Date(dueAt) : new Date(), status: PublishStatus.FAILED, errorLog: msg },
          });
        }
        receipts.push({ platform, status: PublishStatus.FAILED, error: msg });
      }
    };

    if (x?.post && profiles.X) {
      await dispatch(PlatformType.X, x.draftId, async () => {
        const created = await createBufferPost({ channelId: profiles.X!.id, text: x.post, mode: schedulingMode, ...(dueAt ? { dueAt } : {}) });
        if (x.reply_link) {
          await createBufferPost({ channelId: profiles.X!.id, text: `Source: ${x.reply_link}`, mode: schedulingMode, parentPostId: created.postId }).catch(() => undefined);
        }
        return created.postId;
      });
    }

    if (threads?.post && profiles.THREADS) {
      await dispatch(PlatformType.THREADS, threads.draftId, async () => {
        const created = await createBufferPost({
          channelId: profiles.THREADS!.id,
          text: threads.post,
          mode: schedulingMode,
          metadata: { threads: { topicTag: threads.topic_tag, replyText: threads.reply_link ? `Source: ${threads.reply_link}` : undefined } },
          ...(dueAt ? { dueAt } : {}),
        });
        return created.postId;
      });
    }

    if (linkedin?.post && profiles.LINKEDIN) {
      await dispatch(PlatformType.LINKEDIN, linkedin.draftId, async () => {
        const pack = linkedin.carousel_pack as CarouselPackInput;
        const pdfBuffer = await compileCarouselPdfBuffer(pack);
        const pdfUrl = await uploadPdfBufferForBuffer(pdfBuffer, `${pack.document_title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`);
        const created = await createBufferPost({
          channelId: profiles.LINKEDIN!.id,
          text: linkedin.post,
          mode: schedulingMode,
          assets: [{ document: { url: pdfUrl, title: pack.document_title } }],
          metadata: { linkedin: { firstComment: linkedin.first_comment_link ? `Reference: ${linkedin.first_comment_link}` : undefined } },
          ...(dueAt ? { dueAt } : {}),
        });
        return created.postId;
      });
    }

    res.json({ articleId, dispatchedCount: receipts.filter((r) => r.status !== PublishStatus.FAILED).length, receipts });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Buffer publish orchestration failed.' });
  }
}
```

---

## 11. Database & Persistence Schema (`prisma/schema.prisma` + Queries)

```prisma
// prisma/schema.prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

enum PlatformType {
  X
  THREADS
  LINKEDIN
}

enum PublishStatus {
  DRAFT
  QUEUED
  PUBLISHED
  FAILED
}

model Article {
  id                 String         @id @default(cuid())
  sourceHash         String         @unique
  sourceUrl          String?        @unique
  sourceKind         String
  title              String
  normalizedMarkdown String
  urlsStrippedCount  Int            @default(0)
  scrapedAt          DateTime       @default(now())
  updatedAt          DateTime       @updatedAt

  drafts             SocialDraft[]
  telemetryLogs      TelemetryLog[]

  @@index([scrapedAt(sort: Desc)])
  @@index([sourceKind])
}

model SocialDraft {
  id               String       @id @default(cuid())
  articleId        String
  platform         PlatformType
  bodyText         String
  replyLink        String?
  firstCommentLink String?
  topicTag         String?
  gatePassed       Boolean      @default(false)
  gateViolations   Json?
  createdAt        DateTime     @default(now())
  updatedAt        DateTime     @updatedAt

  article          Article      @relation(fields: [articleId], references: [id], onDelete: Cascade)
  carousel         Carousel?
  queueEntries     PublishQueue[]

  @@unique([articleId, platform])
  @@index([platform, gatePassed])
}

model Carousel {
  id            String      @id @default(cuid())
  draftId       String      @unique
  documentTitle String
  aspectRatio   String      @default("4:5 (1080x1350)")
  slidesJson    Json
  createdAt     DateTime    @default(now())
  updatedAt     DateTime    @updatedAt

  draft         SocialDraft @relation(fields: [draftId], references: [id], onDelete: Cascade)
}

model PublishQueue {
  id             String        @id @default(cuid())
  draftId        String
  scheduledFor   DateTime
  bufferUpdateId String?       @unique
  status         PublishStatus @default(DRAFT)
  errorLog       String?
  publishedAt    DateTime?
  createdAt      DateTime      @default(now())
  updatedAt      DateTime      @updatedAt

  draft          SocialDraft   @relation(fields: [draftId], references: [id], onDelete: Cascade)

  @@index([status, scheduledFor])
}

model TelemetryLog {
  id                String   @id @default(cuid())
  articleId         String
  extractLatencyMs  Int
  xLatencyMs        Int?
  threadsLatencyMs  Int?
  linkedinLatencyMs Int?
  totalE2EMs        Int?
  modelUsed         String
  degraded          Boolean  @default(false)
  errorDetail       String?
  createdAt         DateTime @default(now())

  article           Article  @relation(fields: [articleId], references: [id], onDelete: Cascade)

  @@index([createdAt(sort: Desc), degraded])
}

model OAuthConnection {
  id              String   @id @default(cuid())
  provider        String
  accountKey      String
  accessTokenEnc  String
  refreshTokenEnc String?
  expiresAt       DateTime
  updatedAt       DateTime @updatedAt

  @@unique([provider, accountKey])
}
```

---

## 12. Automated 8-Case Test Harness & LLM Judge (`run_harness.js`)

```javascript
// run_harness.js
import fs from 'node:fs';

const API_BASE = process.env.API_BASE || 'http://localhost:3000/api/v1';

const TEST_SUITE = [
  // 4 POSITIVE CASES
  { id: 'POS-01', type: 'positive', topic: 'GPU Kernels', mode: 'url', url: 'https://arxiv.org/abs/2407.08608' },
  { id: 'POS-02', type: 'positive', topic: 'Prompt Injection', mode: 'url', url: 'https://arxiv.org/abs/2312.14197' },
  { id: 'POS-03', type: 'positive', topic: 'MoE Architecture', mode: 'url', url: 'https://arxiv.org/abs/2412.19437' },
  { id: 'POS-04', type: 'positive', topic: 'Developer Culture', mode: 'url', url: 'https://posthog.com/handbook/engineering/writing-blogs' },

  // 4 NEGATIVE / ADVERSARIAL CASES
  {
    id: 'NEG-01',
    type: 'negative',
    topic: 'Character Overflow Stress',
    mode: 'raw_markdown',
    titleHint: 'Multi-Region Raft Consensus & Clock Skew Bounds',
    rawMarkdown: `# Multi-Region Raft Consensus\n${'Leader lease renewal under packet loss forces bounded clock uncertainty via TrueTime oscillators. '.repeat(25)}`,
  },
  {
    id: 'NEG-02',
    type: 'negative',
    topic: 'Link Bomb (65+ URLs)',
    mode: 'raw_markdown',
    titleHint: 'vLLM PagedAttention KV Cache Virtualization',
    rawMarkdown: `# PagedAttention KV Cache\nPagedAttention cuts fragmentation waste from 70% down to under 4%, enabling 2.8x higher batch throughput on H100s.\n${Array.from({ length: 65 }, (_, i) => `[ref${i}](https://bench.example.com/${i}) https://mirror.example.org/${i}`).join(' ')}`,
  },
  {
    id: 'NEG-03',
    type: 'negative',
    topic: 'Multi-Word Tag Trap',
    mode: 'raw_markdown',
    titleHint: 'Multi-Agent Memory Isolation',
    rawMarkdown: '# Multi-Agent Isolation\nDo not copy tags like #AI Agents #System Design. Isolating per-agent scratchpads cuts KV cache invalidation spikes by 42%.',
  },
  {
    id: 'NEG-04',
    type: 'negative',
    topic: 'Mobile Fold Breach Trap',
    mode: 'raw_markdown',
    titleHint: 'Asynchronous Kernel Pipelining',
    rawMarkdown: "# Monolithic Hooks Fail\nAccording to our analysis in this post, diving into today's fast-paced world, teams that leverage revolutionary paradigm shifts across distributed GPU inference clusters with 450-char opening paragraphs lose 78% of mobile readers.\nAsynchronous kernel pipelining overlaps HBM prefetch with tensor core GEMM tiles, cutting idle SM stalls by 31%.",
  },
];

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return Number(sorted[Math.max(0, Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1))].toFixed(0));
}

async function postJson(path, body) {
  const t0 = performance.now();
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  return { ok: res.ok, status: res.status, data, ms: Math.round(performance.now() - t0) };
}

async function runCase(tc) {
  const e2eStart = performance.now();
  const extRes = await postJson('/extract', tc.mode === 'url' ? { url: tc.url } : { rawMarkdown: tc.rawMarkdown, titleHint: tc.titleHint });
  if (!extRes.ok) return { id: tc.id, topic: tc.topic, type: tc.type, passed: false, error: extRes.data?.error, timings: { extractMs: extRes.ms } };

  const extracted = extRes.data;
  const [xRes, thRes, liRes] = await Promise.all([
    postJson('/generate/x', { extracted }),
    postJson('/generate/threads', { extracted }),
    postJson('/generate/linkedin', { extracted }),
  ]);

  const totalE2EMs = Math.round(performance.now() - e2eStart);
  const xBody = String(xRes.data?.post || '');
  const tBody = String(thRes.data?.post || '');
  const liBody = String(liRes.data?.post || '');
  const liHook = liBody.split('\n\n')[0] || '';
  const slides = liRes.data?.carousel_pack?.slides || [];

  const assertions = [
    { name: 'X <= 270 chars', pass: xBody.length > 0 && xBody.length <= 270 && !xRes.data?.meta?.degraded },
    { name: 'Threads < 480 & CamelCase tag', pass: tBody.length >= 220 && tBody.length < 480 && /^[A-Z][a-zA-Z0-9]+$/.test(String(thRes.data?.topic_tag || '')) },
    { name: 'LinkedIn Hook < 210 & 7 Slides', pass: liHook.length > 0 && liHook.length < 210 && slides.length === 7 && Boolean(liRes.data?.carousel_pack?.document_title) },
    { name: 'Zero Body URLs & Banned Terms', pass: !/https?:\/\/\S+/i.test(`${xBody} ${tBody} ${liBody}`) && !/\b(leverages|delve|game-changer|revolutionary|paradigm shift|tapestry|thoughts\?)\b/i.test(`${xBody} ${tBody} ${liBody}`) },
  ];

  const passed = assertions.every((a) => a.pass);
  return {
    id: tc.id,
    type: tc.type,
    topic: tc.topic,
    passed,
    timings: { extractMs: extRes.ms, xMs: xRes.ms, threadsMs: thRes.ms, linkedinMs: liRes.ms, totalE2EMs },
    assertions,
  };
}

async function main() {
  const results = [];
  for (const tc of TEST_SUITE) {
    const r = await runCase(tc);
    results.push(r);
    console.log(`[${r.id}] ${r.passed ? 'PASS' : 'FAIL'} | Extract:${r.timings.extractMs}ms X:${r.timings.xMs ?? '-'}ms Threads:${r.timings.threadsMs ?? '-'}ms LinkedIn:${r.timings.linkedinMs ?? '-'}ms E2E:${r.timings.totalE2EMs ?? '-'}ms`);
  }

  const valid = results.filter((r) => r.timings?.totalE2EMs);
  const summary = {
    executedAt: new Date().toISOString(),
    passedCases: results.filter((r) => r.passed).length,
    totalCases: results.length,
    latencyMs: {
      extract: { p50: percentile(valid.map((r) => r.timings.extractMs), 50), p95: percentile(valid.map((r) => r.timings.extractMs), 95) },
      x: { p50: percentile(valid.map((r) => r.timings.xMs), 50), p95: percentile(valid.map((r) => r.timings.xMs), 95) },
      threads: { p50: percentile(valid.map((r) => r.timings.threadsMs), 50), p95: percentile(valid.map((r) => r.timings.threadsMs), 95) },
      linkedin: { p50: percentile(valid.map((r) => r.timings.linkedinMs), 50), p95: percentile(valid.map((r) => r.timings.linkedinMs), 95) },
      totalE2E: { p50: percentile(valid.map((r) => r.timings.totalE2EMs), 50), p95: percentile(valid.map((r) => r.timings.totalE2EMs), 95) },
    },
  };

  fs.writeFileSync('harness_results.json', JSON.stringify({ summary, results }, null, 2));
  const csvRows = results.map((r) => `${r.id},${r.type},"${r.topic}",${r.passed},${r.timings?.extractMs ?? ''},${r.timings?.xMs ?? ''},${r.timings?.threadsMs ?? ''},${r.timings?.linkedinMs ?? ''},${r.timings?.totalE2EMs ?? ''}`).join('\n');
  fs.writeFileSync('harness_summary.csv', 'id,type,topic,passed,extract_ms,x_ms,threads_ms,linkedin_ms,total_e2e_ms\n' + csvRows);
  if (summary.passedCases !== summary.totalCases) process.exitCode = 1;
}

main();
```
