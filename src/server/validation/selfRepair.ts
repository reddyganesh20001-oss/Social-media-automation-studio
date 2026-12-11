import type { GateViolation, PlatformId } from '@/shared/contracts';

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
  voiceInstructions?: string;
  customBanned?: string[];
}): string {
  const lockedMetrics = extractLockedMetrics(params.cleanMarkdown);
  const violationList = params.violations
    .map((v, i) => `${i + 1}. [${v.code}] ${v.message}`)
    .join('\n');

  const marginHints: string[] = [];
  if (params.violations.some((v) => v.code === 'CHAR_OVERFLOW')) {
    if (params.platform === 'x') {
      marginHints.push(
        '- CHAR_OVERFLOW MARGIN (X): Compress the entire X post to <= 235 characters total (cut at least 35 characters from any >270 draft) by tightening clauses while keeping all verified numbers and the <55-char closing question.'
      );
    } else if (params.platform === 'threads') {
      marginHints.push(
        '- CHAR_OVERFLOW MARGIN (Threads): Compress the Threads post to 280–360 characters total (well below the 480 ceiling).'
      );
    } else if (params.platform === 'linkedin') {
      marginHints.push(
        '- CHAR_OVERFLOW MARGIN (LinkedIn): Compress the LinkedIn post to 900–1,100 UTF-16 characters total (well below the 1,200 ceiling).'
      );
    }
  }
  if (params.violations.some((v) => v.code === 'CHAR_UNDERFLOW')) {
    if (params.platform === 'linkedin') {
      const prevPost =
        params.previousJson &&
        typeof params.previousJson === 'object' &&
        'post' in params.previousJson &&
        typeof (params.previousJson as { post?: unknown }).post === 'string'
          ? (params.previousJson as { post: string }).post.trim()
          : '';
      const prevLen = prevPost.length;
      const neededToTarget = Math.max(1020 - prevLen, 140);
      marginHints.push(
        `- CHAR_UNDERFLOW MARGIN (LinkedIn): Your previous "post" was ONLY ${prevLen} UTF-16 code units (below the 800 minimum). You MUST add AT LEAST ${neededToTarget} more UTF-16 code units (~${Math.ceil(neededToTarget / 5.5)} more words) across the middle body paragraphs (Paragraphs 2–4) until total "post" length reaches 980–1,140 UTF-16 code units (~165–185 words across 5 double-spaced paragraphs). Keep Paragraph 1 strictly < 210 code units and obey the Hallucination Lock.`
      );
    } else if (params.platform === 'threads') {
      marginHints.push(
        '- CHAR_UNDERFLOW MARGIN (Threads): Expand the Threads post to 280–360 characters total using grounded builder-DX details from the source.'
      );
    }
  }
  if (params.violations.some((v) => v.code === 'LINKEDIN_HOOK_FOLD_BREACH')) {
    marginHints.push(
      '- HOOK MARGIN (LinkedIn): Shorten Paragraph 1 (before the first \\n\\n) to <= 170 characters so it clears the 210-character mobile fold with margin.'
    );
  }
  if (params.violations.some((v) => v.code === 'CAROUSEL_SLIDE_WORD_BUDGET')) {
    marginHints.push(
      '- SLIDE WORD BUDGET MARGIN: For EVERY slide flagged above, cut redundant words across BOTH title and content combined so each flagged slide lands at least 4–6 words BELOW its limit (Slide 1 <= 11 words, Slide 2/4 <= 25 words, Slide 3/5/6 <= 28 words, Slide 7 <= 15 words).'
    );
  }
  if (params.violations.some((v) => v.code === 'CAROUSEL_SLIDE_FORMAT')) {
    marginHints.push(
      '- SLIDE 6 FORMAT: Rewrite Slide 6 content as 3 concise lines each starting with "→ " (Unicode arrow) and ZERO "1. / 2. / 3." numbering.'
    );
  }
  if (params.violations.some((v) => v.code === 'MISSING_DOCUMENT_TITLE')) {
    marginHints.push(
      '- DOCUMENT TITLE: Set carousel_pack.document_title to a crisp 30–70 character technical title with zero URLs or banned terms.'
    );
  }

  const voicePreservationNote = params.voiceInstructions?.trim()
    ? 'while strictly preserving the creator’s calibrated voice, niche framing, target audience, tone/attitude, and structure/pacing.'
    : 'while preserving natural, peer-to-peer practitioner prose.';
  const bannedList = Array.from(
    new Set((params.customBanned || []).map((t) => t.trim()).filter(Boolean))
  );

  return `DETERMINISTIC QUALITY GATE REPAIR — STRICT HALLUCINATION LOCK ENABLED.

Your previous JSON draft violated one or more structural constraints. Repair ONLY the failing fields so EVERY violation below is resolved, ${voicePreservationNote}

VIOLATIONS TO RESOLVE:
${violationList}
${marginHints.length > 0 ? `\nREQUIRED SAFETY MARGINS:\n${marginHints.join('\n')}` : ''}${
    params.voiceInstructions?.trim()
      ? `\nCALIBRATED VOICE RULES TO PRESERVE:\n${params.voiceInstructions.trim()}`
      : ''
  }${bannedList.length > 0 ? `\nCUSTOM BANNED TERMS TO EXCLUDE: ${bannedList.join(', ')}` : ''}

HALLUCINATION LOCK (NON-NEGOTIABLE):
- Verified metrics found in source: ${lockedMetrics.length > 0 ? lockedMetrics.join(', ') : 'NONE (qualitative claims only)'}
- NEVER invent, estimate, round, or alter any latency, throughput, memory, percentage, or benchmark number not verbatim in the GROUNDED SOURCE below.
- If shortening text to fit a character or word ceiling, drop redundant adjectives or secondary clauses — NEVER fabricate simpler numbers or swap banned terms with clumsy synonyms.
- Preserve all already-passing fields verbatim (do NOT remove "→ " arrows from Slide 6 or alter passing slide word counts) and maintain the exact JSON schema for "${params.platform}".

PREVIOUS FAILED JSON:
${JSON.stringify(params.previousJson, null, 2)}

GROUNDED SOURCE (${params.sourceTitle}):
"""
${params.cleanMarkdown.slice(0, 6500)}
"""

Return ONLY the repaired valid JSON.`;
}
