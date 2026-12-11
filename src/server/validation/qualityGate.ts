import {
  SLIDE_WORD_LIMITS,
  type CarouselBlueprint,
  type GateViolation,
  type PlatformId,
} from '@/shared/contracts';
import {
  BANNED_AI_TERMS,
  ENGAGEMENT_BAIT_PHRASES,
  HASHTAG_REGEX,
  NARRATIVE_PREAMBLE_REGEXES,
  STYLIZED_UNICODE_SURROGATE_REGEX,
  THREADS_TAG_REGEX,
  URL_IN_BODY_REGEX,
} from './rules';

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function scanUniversalText(
  platform: PlatformId,
  text: string,
  customBanned: string[] = []
): GateViolation[] {
  const violations: GateViolation[] = [];
  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();

  if (URL_IN_BODY_REGEX.test(trimmed)) {
    violations.push({
      code: 'IN_BODY_URL',
      platform,
      message:
        'Body contains a URL, markdown link, or bare domain; route all links to reply_link / first_comment_link.',
    });
  }

  const firstLine = (trimmed.split('\n')[0] || '').trim();
  if (NARRATIVE_PREAMBLE_REGEXES.some((re) => re.test(firstLine))) {
    violations.push({
      code: 'NARRATIVE_PREAMBLE',
      platform,
      message: `Opening line uses banned preamble ("${firstLine.slice(0, 48)}"). Jump directly into technical substance.`,
    });
  }

  const terms = [
    ...BANNED_AI_TERMS,
    ...customBanned.map((s) => s.trim().toLowerCase()).filter(Boolean),
  ];
  const matchedTerms = terms.filter((term) =>
    new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(trimmed)
  );
  if (matchedTerms.length > 0) {
    violations.push({
      code: 'BANNED_AI_CLICHE',
      platform,
      message: `Contains banned AI terms: ${matchedTerms.join(', ')}.`,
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

export function validateXCandidate(
  candidate: { post: string },
  customBanned: string[] = []
): GateViolation[] {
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
    violations.push({
      code: 'ILLEGAL_HASHTAG',
      platform: 'x',
      message: 'X post must contain 0 hashtags.',
    });
  }

  const paragraphs = post
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const lastBlock = paragraphs[paragraphs.length - 1] || '';
  if (!lastBlock.endsWith('?') || lastBlock.length >= 60) {
    violations.push({
      code: 'MISSING_DEBATE_QUESTION',
      platform: 'x',
      message: `X post must end with a sharp technical question < 60 chars ending in "?" (actual: ${lastBlock.length} chars).`,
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
      message: `Threads post must be 220..479 chars (target 250-380; actual: ${post.length}).`,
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

export function validateCarouselPack(
  pack: Partial<CarouselBlueprint> | undefined,
  customBanned: string[] = []
): GateViolation[] {
  const violations: GateViolation[] = [];
  const docTitle = String(pack?.document_title || '').trim();
  if (!docTitle || docTitle.length < 15 || docTitle.length > 90) {
    violations.push({
      code: 'MISSING_DOCUMENT_TITLE',
      platform: 'linkedin',
      message: `carousel_pack.document_title must be 15-90 chars for Buffer PDF scheduling (actual: ${docTitle.length}).`,
      actual: docTitle.length,
      limit: 90,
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
      const title = String(s.title || '').trim();
      const content = String(s.content || '').trim();
      const combined = `${title} ${content}`.trim();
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
      if (slideNum === 6 && (!content.includes('→') || /(?:^|\n)\s*1\.\s+/.test(content))) {
        violations.push({
          code: 'CAROUSEL_SLIDE_FORMAT',
          platform: 'linkedin',
          message: 'Slide 6 (checklist) must use → arrow bullets without 1. / 2. / 3. numbering.',
        });
      }
      if (STYLIZED_UNICODE_SURROGATE_REGEX.test(combined)) {
        violations.push({
          code: 'STYLIZED_UNICODE_SURROGATE',
          platform: 'linkedin',
          message: `Slide ${slideNum} contains stylized Unicode surrogate characters; use plain UTF-8 text.`,
        });
      }
      violations.push(...scanUniversalText('linkedin', combined, customBanned));
    });
  }

  return violations;
}

export function validateLinkedInCandidate(
  candidate: {
    post: string;
    includeCarousel?: boolean;
    carousel_pack?: Partial<CarouselBlueprint>;
  },
  customBanned: string[] = []
): GateViolation[] {
  const post = String(candidate.post || '').trim();
  const violations = scanUniversalText('linkedin', post, customBanned);

  if (STYLIZED_UNICODE_SURROGATE_REGEX.test(post)) {
    violations.push({
      code: 'STYLIZED_UNICODE_SURROGATE',
      platform: 'linkedin',
      message:
        'LinkedIn post contains stylized Unicode bold/italic surrogate characters that inflate Buffer UTF-16 code-unit length; use plain ASCII/UTF-8 prose.',
    });
  }

  // Strictly enforce 800-1,200 UTF-16 code units (str.length) to stay safely under Buffer's 1,248 UTF-16 cap
  if (post.length < 800 || post.length > 1200) {
    violations.push({
      code: post.length < 800 ? 'CHAR_UNDERFLOW' : 'CHAR_OVERFLOW',
      platform: 'linkedin',
      message: `LinkedIn post must stay within 800-1,200 UTF-16 code units (actual: ${post.length}).`,
      actual: post.length,
      limit: 1200,
    });
  }

  const paragraphs = post
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const hook = paragraphs[0] || '';
  if (hook.length === 0 || hook.length >= 210) {
    violations.push({
      code: 'LINKEDIN_HOOK_FOLD_BREACH',
      platform: 'linkedin',
      message: `LinkedIn opening hook before first double newline must be < 210 chars (actual: ${hook.length}).`,
      actual: hook.length,
      limit: 210,
    });
  }

  if (paragraphs.length < 3) {
    violations.push({
      code: 'LINKEDIN_PARAGRAPH_SPACING',
      platform: 'linkedin',
      message: `LinkedIn post must use double newlines across >= 3 paragraphs (actual: ${paragraphs.length}).`,
      actual: paragraphs.length,
      limit: 3,
    });
  }

  if (HASHTAG_REGEX.test(post)) {
    violations.push({
      code: 'ILLEGAL_HASHTAG',
      platform: 'linkedin',
      message: 'Remove inline hashtags from LinkedIn body copy.',
    });
  }

  if (candidate.includeCarousel === true || candidate.carousel_pack !== undefined) {
    violations.push(...validateCarouselPack(candidate.carousel_pack, customBanned));
  }

  return violations;
}
