import type { DeviceView, PreviewPlatformId } from './contracts';

export interface PlatformRuleSpec {
  id: PreviewPlatformId;
  label: string;
  charCap: number;
  mobileDocCap?: number;
  attachmentCap?: number;
  foldMarker: string | null;
  mobileFoldChars: number | null;
  desktopFoldChars: number | null;
  countingRuleNote: string;
}

export interface PlatformEvaluation {
  spec: PlatformRuleSpec;
  weightedCount: number;
  rawCharCount: number;
  remaining: number;
  overLimit: boolean;
  foldTriggered: boolean;
  foldIndex: number | null;
  visiblePrefix: string;
  hiddenSuffix: string;
  threadChunks: string[];
  mentionsPastFoldCount: number;
  usesTextAttachment: boolean;
  warnings: string[];
}

export const PLATFORM_RULE_SPECS: Record<PreviewPlatformId, PlatformRuleSpec> = {
  linkedin: {
    id: 'linkedin',
    label: 'LinkedIn',
    charCap: 3000,
    foldMarker: '...see more',
    mobileFoldChars: 140,
    desktopFoldChars: 210,
    countingRuleNote:
      '3,000 char cap · ~140 mobile / ~210 desktop fold · spaces & early line breaks pull fold earlier',
  },
  x_free: {
    id: 'x_free',
    label: 'X (Free)',
    charCap: 280,
    foldMarker: null,
    mobileFoldChars: null,
    desktopFoldChars: null,
    countingRuleNote:
      '280 weighted chars · URL = 23, emoji = 2, media = 0 · longer text splits into thread posts',
  },
  x_premium: {
    id: 'x_premium',
    label: 'X (Premium)',
    charCap: 25000,
    mobileDocCap: 4000,
    foldMarker: 'Show more',
    mobileFoldChars: 280,
    desktopFoldChars: 280,
    countingRuleNote:
      'Up to 25,000 weighted chars (4,000 mobile note) · ~280 timeline fold · @mentions past 280 do not notify',
  },
  threads: {
    id: 'threads',
    label: 'Threads',
    charCap: 500,
    attachmentCap: 10000,
    foldMarker: null,
    mobileFoldChars: null,
    desktopFoldChars: null,
    countingRuleNote:
      '500 chars per post · emojis count by UTF-8 byte weight · text-only posts without polls allow 10,000-char attachment',
  },
  instagram: {
    id: 'instagram',
    label: 'Instagram',
    charCap: 2200,
    foldMarker: '...more',
    mobileFoldChars: 125,
    desktopFoldChars: 125,
    countingRuleNote:
      '2,200 caption cap · ~125 mobile fold · letters, spaces, line breaks, emojis, mentions, hashtags all count',
  },
};

const utf8Encoder = new TextEncoder();
const URL_REGEX = /https?:\/\/[^\s]+/gi;
const EMOJI_CLUSTER_REGEX =
  /\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*/gu;

function splitGraphemes(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
    return Array.from(segmenter.segment(text), (s) => s.segment);
  }
  return Array.from(text);
}

function isEmojiCluster(segment: string): boolean {
  EMOJI_CLUSTER_REGEX.lastIndex = 0;
  return EMOJI_CLUSTER_REGEX.test(segment);
}

/**
 * Counts X weighted characters per BRD Section 4:
 * - URLs = 23 each
 * - Emoji clusters = 2 each
 * - Media = 0 (never included in body string)
 * - Other characters = 1 each
 */
export function countXWeightedChars(text: string): number {
  if (!text) return 0;
  let count = 0;
  let cursor = 0;
  const matches = Array.from(text.matchAll(URL_REGEX));

  const countNonUrlSegment = (chunk: string): number => {
    if (!chunk) return 0;
    let total = 0;
    for (const grapheme of splitGraphemes(chunk)) {
      if (isEmojiCluster(grapheme)) {
        total += 2;
      } else {
        total += grapheme.length;
      }
    }
    return total;
  };

  for (const m of matches) {
    const start = m.index ?? 0;
    if (start > cursor) {
      count += countNonUrlSegment(text.slice(cursor, start));
    }
    count += 23;
    cursor = start + m[0].length;
  }

  if (cursor < text.length) {
    count += countNonUrlSegment(text.slice(cursor));
  }

  return count;
}

/**
 * Counts Threads characters per BRD Section 4:
 * Emojis count by UTF-8 byte length; standard text counts character length.
 */
export function countThreadsChars(text: string): number {
  if (!text) return 0;
  let total = 0;
  for (const grapheme of splitGraphemes(text)) {
    if (isEmojiCluster(grapheme)) {
      total += utf8Encoder.encode(grapheme).length;
    } else {
      total += grapheme.length;
    }
  }
  return total;
}

/**
 * Finds the string index where X weighted count crosses `threshold`.
 */
function findIndexAtXWeight(text: string, threshold: number): number | null {
  let weight = 0;
  let cursor = 0;
  const matches = Array.from(text.matchAll(URL_REGEX));

  const walkSegment = (chunk: string, baseOffset: number): number | null => {
    let localOffset = 0;
    for (const grapheme of splitGraphemes(chunk)) {
      const w = isEmojiCluster(grapheme) ? 2 : grapheme.length;
      if (weight + w > threshold) {
        return baseOffset + localOffset;
      }
      weight += w;
      localOffset += grapheme.length;
    }
    return null;
  };

  for (const m of matches) {
    const start = m.index ?? 0;
    if (start > cursor) {
      const hit = walkSegment(text.slice(cursor, start), cursor);
      if (hit !== null) return hit;
    }
    if (weight + 23 > threshold) {
      return start;
    }
    weight += 23;
    cursor = start + m[0].length;
  }

  if (cursor < text.length) {
    return walkSegment(text.slice(cursor), cursor);
  }
  return null;
}

/**
 * Splits long X (Free) copy into <= 280-weighted-char thread chunks along sentence/word boundaries.
 */
export function splitXThreadChunks(text: string, maxWeight = 280): string[] {
  const clean = text.trim();
  if (!clean) return [''];
  if (countXWeightedChars(clean) <= maxWeight) return [clean];

  const paragraphs = clean.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = '';

  const pushWords = (block: string) => {
    const words = block.split(/\s+/).filter(Boolean);
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (countXWeightedChars(candidate) <= maxWeight) {
        current = candidate;
      } else {
        if (current) chunks.push(current);
        if (countXWeightedChars(word) <= maxWeight) {
          current = word;
        } else {
          // Very long token fallback slice
          let slice = '';
          for (const g of splitGraphemes(word)) {
            if (countXWeightedChars(slice + g) > maxWeight) {
              if (slice) chunks.push(slice);
              slice = g;
            } else {
              slice += g;
            }
          }
          current = slice;
        }
      }
    }
  };

  for (const para of paragraphs) {
    const candidate = current ? `${current}\n\n${para}` : para;
    if (countXWeightedChars(candidate) <= maxWeight) {
      current = candidate;
    } else {
      pushWords(para);
    }
  }
  if (current) chunks.push(current);

  return chunks;
}

/**
 * Computes LinkedIn fold index taking both char limit (140 mobile / 210 desktop)
 * and early line breaks into account (early line breaks pull the fold higher).
 */
function findLinkedInFoldIndex(text: string, device: DeviceView): number | null {
  const charThreshold = device === 'mobile' ? 140 : 210;
  const maxEarlyLines = 3;

  let linesSeen = 1;
  let earlyLineCutoff: number | null = null;
  for (let i = 0; i < Math.min(text.length, charThreshold); i++) {
    if (text[i] === '\n') {
      linesSeen += 1;
      if (linesSeen > maxEarlyLines) {
        earlyLineCutoff = i;
        break;
      }
    }
  }

  if (earlyLineCutoff !== null) {
    return earlyLineCutoff;
  }
  if (text.length > charThreshold) {
    // Snap cleanly backwards to nearest whitespace if near word boundary
    const slice = text.slice(0, charThreshold);
    const lastSpace = slice.lastIndexOf(' ');
    return lastSpace > charThreshold - 24 ? lastSpace : charThreshold;
  }
  return null;
}

export function evaluatePlatformPost(
  text: string,
  platform: PreviewPlatformId,
  device: DeviceView = 'mobile',
  options?: { hasPoll?: boolean }
): PlatformEvaluation {
  const spec = PLATFORM_RULE_SPECS[platform];
  const rawCharCount = text.length;
  const warnings: string[] = [];

  if (platform === 'x_free') {
    const weightedCount = countXWeightedChars(text);
    const threadChunks = splitXThreadChunks(text, 280);
    const overLimit = weightedCount > spec.charCap;
    if (overLimit) {
      warnings.push(
        `Exceeds single 280-weighted-char X (Free) post — splits into a ${threadChunks.length}-post thread.`
      );
    }
    return {
      spec,
      weightedCount,
      rawCharCount,
      remaining: spec.charCap - weightedCount,
      overLimit,
      foldTriggered: false,
      foldIndex: null,
      visiblePrefix: text,
      hiddenSuffix: '',
      threadChunks,
      mentionsPastFoldCount: 0,
      usesTextAttachment: false,
      warnings,
    };
  }

  if (platform === 'x_premium') {
    const weightedCount = countXWeightedChars(text);
    const foldIndex = weightedCount > 280 ? findIndexAtXWeight(text, 280) : null;
    const foldTriggered = foldIndex !== null && foldIndex < text.length;
    const visiblePrefix = foldTriggered ? text.slice(0, foldIndex) : text;
    const hiddenSuffix = foldTriggered ? text.slice(foldIndex) : '';
    const mentionsPastFold = hiddenSuffix.match(/@[A-Za-z0-9_]+/g) ?? [];
    if (mentionsPastFold.length > 0) {
      warnings.push(
        `${mentionsPastFold.length} @mention(s) appear past weighted char 280 and will not trigger notifications.`
      );
    }
    if (weightedCount > 4000 && weightedCount <= spec.charCap) {
      warnings.push('Exceeds 4,000-char mobile doc guideline (25,000 max on web).');
    }
    const overLimit = weightedCount > spec.charCap;
    if (overLimit) {
      warnings.push(`Exceeds X (Premium) ${spec.charCap.toLocaleString()} weighted char limit.`);
    }
    return {
      spec,
      weightedCount,
      rawCharCount,
      remaining: spec.charCap - weightedCount,
      overLimit,
      foldTriggered,
      foldIndex,
      visiblePrefix,
      hiddenSuffix,
      threadChunks: [text],
      mentionsPastFoldCount: mentionsPastFold.length,
      usesTextAttachment: false,
      warnings,
    };
  }

  if (platform === 'linkedin') {
    const weightedCount = text.length;
    const foldIndex = findLinkedInFoldIndex(text, device);
    const foldTriggered = foldIndex !== null && foldIndex < text.length;
    const visiblePrefix = foldTriggered ? text.slice(0, foldIndex) : text;
    const hiddenSuffix = foldTriggered ? text.slice(foldIndex) : '';
    const overLimit = weightedCount > spec.charCap;
    if (overLimit) {
      warnings.push(`Exceeds LinkedIn ${spec.charCap.toLocaleString()}-character post limit.`);
    }
    return {
      spec,
      weightedCount,
      rawCharCount,
      remaining: spec.charCap - weightedCount,
      overLimit,
      foldTriggered,
      foldIndex,
      visiblePrefix,
      hiddenSuffix,
      threadChunks: [text],
      mentionsPastFoldCount: 0,
      usesTextAttachment: false,
      warnings,
    };
  }

  if (platform === 'threads') {
    const weightedCount = countThreadsChars(text);
    const overStandardPost = weightedCount > spec.charCap;
    const hasPoll = Boolean(options?.hasPoll);
    const attachmentAllowed = !hasPoll && weightedCount <= (spec.attachmentCap ?? 10000);
    const usesTextAttachment = overStandardPost && attachmentAllowed;
    const overLimit = overStandardPost && (hasPoll || !attachmentAllowed);

    if (overStandardPost) {
      if (hasPoll) {
        warnings.push('Exceeds 500 chars on Threads (text attachments are unavailable with polls).');
      } else if (attachmentAllowed) {
        warnings.push(
          'Exceeds 500-char standard Threads post — fits as a text-only post attachment (up to 10,000 chars) or split thread.'
        );
      } else {
        warnings.push('Exceeds Threads 10,000-char text attachment ceiling.');
      }
    }

    return {
      spec,
      weightedCount,
      rawCharCount,
      remaining: spec.charCap - weightedCount,
      overLimit,
      foldTriggered: false,
      foldIndex: null,
      visiblePrefix: text,
      hiddenSuffix: '',
      threadChunks: [text],
      mentionsPastFoldCount: 0,
      usesTextAttachment,
      warnings,
    };
  }

  // Instagram
  const weightedCount = text.length;
  const foldChar = spec.mobileFoldChars ?? 125;
  const foldTriggered = text.length > foldChar;
  const visiblePrefix = foldTriggered ? text.slice(0, foldChar) : text;
  const hiddenSuffix = foldTriggered ? text.slice(foldChar) : '';
  const overLimit = weightedCount > spec.charCap;
  if (overLimit) {
    warnings.push(`Exceeds Instagram ${spec.charCap.toLocaleString()}-character caption cap.`);
  }

  return {
    spec,
    weightedCount,
    rawCharCount,
    remaining: spec.charCap - weightedCount,
    overLimit,
    foldTriggered,
    foldIndex: foldTriggered ? foldChar : null,
    visiblePrefix,
    hiddenSuffix,
    threadChunks: [text],
    mentionsPastFoldCount: 0,
    usesTextAttachment: false,
    warnings,
  };
}
