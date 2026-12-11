import { RankedArticle } from '../types';

export const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

const TRACKING_QUERY_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'utm_reader',
  'utm_name',
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'ref',
  'ref_src',
  'ref_url',
  'source',
  'oc',
  'rss',
  'cmpid',
  'guccounter',
  'guce_referrer',
  'guce_referrer_sig',
  'taid',
  'ved',
  'usg',
  'si',
  's',
  'feature',
  'ns_mchannel',
  'ns_source',
  'ns_campaign',
  'ncid',
  'sr_share',
  'outputtype',
]);

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'over', 'after',
  'about', 'your', 'will', 'have', 'been', 'more', 'than', 'what', 'when', 'where',
  'how', 'why', 'who', 'new', 'says', 'said', 'say', 'report', 'reports', 'reported',
  'latest', 'today', 'now', 'here', 'just', 'breaking', 'exclusive', 'update',
  'updates', 'updated', 'news', 'first', 'next', 'make', 'makes', 'made', 'using',
  'uses', 'used', 'gets', 'getting', 'could', 'would', 'should', 'being', 'their',
  'they', 'them', 'there', 'also', 'amid', 'still', 'back', 'down', 'away', 'some',
  'most', 'much', 'very', 'like', 'know', 'need', 'want', 'wants', 'take', 'takes',
  'give', 'gives', 'look', 'looks', 'see', 'sees', 'show', 'shows', 'come', 'comes',
  'goes', 'going', 'live', 'watch', 'read', 'full', 'story', 'article', 'via',
  'all', 'are', 'was', 'were', 'has', 'had', 'not', 'but', 'out', 'off', 'can',
  'may', 'its', 'our', 'you', 'his', 'her', 'she', 'him', 'one', 'two', 'three',
]);

/**
 * Normalizes an article URL to a canonical string so tracking parameters,
 * www/m/amp subdomains, fragments, and trailing slashes do not disguise
 * duplicate URLs.
 */
export function canonicalizeArticleUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname
      .toLowerCase()
      .replace(/^(www\.|m\.|mobile\.|amp\.)/, '');

    let pathname = parsed.pathname.replace(/\/{2,}/g, '/');
    if (pathname.length > 1 && pathname.endsWith('/')) {
      pathname = pathname.slice(0, -1);
    }

    const keptParams: [string, string][] = [];
    parsed.searchParams.forEach((val, key) => {
      const lowerKey = key.toLowerCase();
      if (lowerKey.startsWith('utm_') || TRACKING_QUERY_PARAMS.has(lowerKey)) {
        return;
      }
      if (val.trim()) {
        keptParams.push([lowerKey, val.trim()]);
      }
    });
    keptParams.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));

    const query = keptParams.length > 0
      ? `?${keptParams.map(([k, v]) => `${k}=${v}`).join('&')}`
      : '';

    return `${host}${pathname.toLowerCase()}${query}`;
  } catch {
    return trimmed
      .toLowerCase()
      .replace(/^https?:\/\/(www\.)?/, '')
      .replace(/#.*$/, '')
      .replace(/\/+$/, '');
  }
}

/**
 * Strips common trailing publisher attributions (" - TechCrunch", " | Reuters").
 */
function stripPublisherSuffix(title: string): string {
  return (title || '')
    .replace(/\s+[-–—|:]\s+[^-–—|:]{2,42}$/, '')
    .trim();
}

/**
 * Lightweight English stemmer for news headlines so "delays/delayed/delaying",
 * "launches/launched/launching", "models/model", etc. match across outlets.
 */
function lightStem(word: string): string {
  if (word.length <= 4) return word;
  if (word.endsWith('ies') && word.length > 5) return word.slice(0, -3) + 'y';
  if (word.endsWith('ing') && word.length > 6) return word.slice(0, -3);
  if (word.endsWith('ied') && word.length > 5) return word.slice(0, -3) + 'y';
  if (word.endsWith('ed') && word.length > 5) return word.slice(0, -2);
  if (word.endsWith('es') && word.length > 5 && !word.endsWith('ses')) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss') && !word.endsWith('us') && word.length > 4) {
    return word.slice(0, -1);
  }
  return word;
}

function normalizeTextToTokens(text: string): Set<string> {
  const cleaned = (text || '')
    .replace(/['’]s\b/gi, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/-/g, ' ');

  const tokens = new Set<string>();
  for (const raw of cleaned.split(/\s+/)) {
    if (!raw) continue;
    const isAlphanumericId = /\d/.test(raw) && raw.length >= 2;
    if (!isAlphanumericId && raw.length < 3) continue;
    if (STOP_WORDS.has(raw)) continue;
    const stemmed = isAlphanumericId ? raw : lightStem(raw);
    if (stemmed.length >= 2 && !STOP_WORDS.has(stemmed)) {
      tokens.add(stemmed);
    }
  }
  return tokens;
}

/**
 * Extracts high-signal entities (capitalized proper nouns, acronyms, version/model
 * identifiers, and monetary/numeric tokens) from the original headline casing.
 */
function extractHeadlineEntities(rawTitle: string): Set<string> {
  const stripped = stripPublisherSuffix(rawTitle);
  const entities = new Set<string>();
  const words = stripped.split(/\s+/);

  words.forEach((rawWord, idx) => {
    const clean = rawWord.replace(/^[^A-Za-z0-9$]+|[^A-Za-z0-9]+$/g, '').replace(/['’]s$/i, '');
    if (clean.length < 2) return;

    const lower = clean.toLowerCase();
    if (STOP_WORDS.has(lower)) return;

    const hasDigit = /\d/.test(clean);
    const isAllCapsAcronym = /^[A-Z0-9]{2,8}$/.test(clean);
    const isMidSentenceProperNoun = idx > 0 && /^[A-Z][a-zA-Z0-9]+$/.test(clean);
    const isStrongLeadEntity = idx === 0 && /^[A-Z][a-zA-Z0-9]{3,}$/.test(clean);

    if (hasDigit || isAllCapsAcronym || isMidSentenceProperNoun || isStrongLeadEntity) {
      entities.add(hasDigit ? lower : lightStem(lower));
    }
  });

  return entities;
}

interface ArticleFingerprint {
  canonicalUrl: string;
  exactHeadline: string;
  titleTokens: Set<string>;
  entityTokens: Set<string>;
  combinedTokens: Set<string>;
  timestamp: number;
}

function buildFingerprint(article: RankedArticle): ArticleFingerprint {
  const cleanTitle = stripPublisherSuffix(article.title || '');
  const exactHeadline = cleanTitle
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/[^a-z0-9]/g, '');

  const titleTokens = normalizeTextToTokens(cleanTitle);
  const entityTokens = extractHeadlineEntities(article.title || '');
  const summaryText = article.analysis?.summary || '';
  const combinedTokens = normalizeTextToTokens(`${cleanTitle} ${summaryText.slice(0, 260)}`);

  return {
    canonicalUrl: canonicalizeArticleUrl(article.url),
    exactHeadline,
    titleTokens,
    entityTokens,
    combinedTokens,
    timestamp: typeof article.timestamp === 'number' && article.timestamp > 0 ? article.timestamp : 0,
  };
}

function countIntersection(a: Set<string>, b: Set<string>): number {
  let count = 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const token of small) {
    if (large.has(token)) count += 1;
  }
  return count;
}

export type DuplicateReason = 'url' | 'same_news' | null;

function classifyDuplicate(
  a: ArticleFingerprint,
  b: ArticleFingerprint,
  windowMs: number
): DuplicateReason {
  // Enforce the 24-hour deduplication window when both items carry timestamps
  if (a.timestamp > 0 && b.timestamp > 0) {
    if (Math.abs(a.timestamp - b.timestamp) > windowMs) {
      return null;
    }
  }

  // 1. Canonical URL match within the same 24-hour window
  if (a.canonicalUrl && b.canonicalUrl && a.canonicalUrl === b.canonicalUrl) {
    return 'url';
  }

  // 2. Exact normalized headline match (different URL / publisher syndication)
  if (a.exactHeadline.length >= 16 && a.exactHeadline === b.exactHeadline) {
    return 'same_news';
  }

  // 3. Cross-outlet headline token + entity similarity
  const minTitleLen = Math.min(a.titleTokens.size, b.titleTokens.size);
  if (minTitleLen >= 2) {
    const titleOverlap = countIntersection(a.titleTokens, b.titleTokens);
    const titleUnion = a.titleTokens.size + b.titleTokens.size - titleOverlap;
    const titleJaccard = titleUnion > 0 ? titleOverlap / titleUnion : 0;
    const titleContainment = titleOverlap / minTitleLen;
    const entityOverlap = countIntersection(a.entityTokens, b.entityTokens);

    if (titleOverlap >= 4 && (titleJaccard >= 0.34 || titleContainment >= 0.55)) {
      return 'same_news';
    }
    if (titleOverlap >= 3 && (titleJaccard >= 0.44 || titleContainment >= 0.65)) {
      return 'same_news';
    }
    if (titleOverlap >= 3 && entityOverlap >= 2 && titleContainment >= 0.5) {
      return 'same_news';
    }
    if (titleOverlap >= 2 && entityOverlap >= 2 && minTitleLen <= 4 && titleContainment >= 0.5) {
      return 'same_news';
    }

    // 4. Paraphrased headline confirmed by shared entities + summary context
    if (entityOverlap >= 2) {
      const combinedOverlap = countIntersection(a.combinedTokens, b.combinedTokens);
      const minCombined = Math.min(a.combinedTokens.size, b.combinedTokens.size);
      const combinedUnion = a.combinedTokens.size + b.combinedTokens.size - combinedOverlap;
      const combinedContainment = minCombined > 0 ? combinedOverlap / minCombined : 0;
      const combinedJaccard = combinedUnion > 0 ? combinedOverlap / combinedUnion : 0;

      if (combinedOverlap >= 5 && (combinedContainment >= 0.38 || combinedJaccard >= 0.24)) {
        return 'same_news';
      }
    }
  }

  return null;
}

/**
 * Checks whether two articles are either duplicate URLs or different articles
 * reporting the same news story within the configured time window (default 24h).
 */
export function areArticlesSameStory(
  a: RankedArticle,
  b: RankedArticle,
  windowMs: number = TWENTY_FOUR_HOURS_MS
): boolean {
  return classifyDuplicate(buildFingerprint(a), buildFingerprint(b), windowMs) !== null;
}

function isNewerOrBetter(candidate: RankedArticle, incumbent: RankedArticle): boolean {
  const tsCand = candidate.timestamp || 0;
  const tsInc = incumbent.timestamp || 0;
  if (tsCand !== tsInc) {
    return tsCand > tsInc;
  }
  const candSummaryLen = (candidate.analysis?.summary || '').length;
  const incSummaryLen = (incumbent.analysis?.summary || '').length;
  if (candSummaryLen !== incSummaryLen) {
    return candSummaryLen > incSummaryLen;
  }
  return (candidate.rank || 999) < (incumbent.rank || 999);
}

export interface ArticleCleanupResult {
  articles: RankedArticle[];
  urlDuplicatesRemoved: number;
  sameNewsDuplicatesRemoved: number;
  totalRemoved: number;
}

/**
 * Scans an articles array for:
 *  1) Duplicate canonical URLs appearing within the same 24-hour window
 *  2) Different articles / publishers covering the exact same news story within 24 hours
 *
 * Keeps ONLY the most recent version of each story while merging multi-outlet
 * coverage counts (`coverageCount` and `relatedSources`) and preserving top rank order.
 */
export function deduplicateArticles24h(
  articles: RankedArticle[],
  windowMs: number = TWENTY_FOUR_HOURS_MS
): ArticleCleanupResult {
  if (!Array.isArray(articles) || articles.length <= 1) {
    return {
      articles: articles || [],
      urlDuplicatesRemoved: 0,
      sameNewsDuplicatesRemoved: 0,
      totalRemoved: 0,
    };
  }

  interface StoryCluster {
    winner: RankedArticle;
    winnerFp: ArticleFingerprint;
    firstIndex: number;
    allMembers: { article: RankedArticle; fp: ArticleFingerprint }[];
    mergedSources: Set<string>;
    maxGrowth: number;
    maxReach: number;
    fallbackHeroImage: string;
  }

  const clusters: StoryCluster[] = [];
  let urlDuplicatesRemoved = 0;
  let sameNewsDuplicatesRemoved = 0;

  articles.forEach((article, idx) => {
    const fp = buildFingerprint(article);

    let matchedCluster: StoryCluster | null = null;
    let matchedReason: DuplicateReason = null;

    for (const cluster of clusters) {
      // Compare against the cluster winner and members so multi-outlet chains merge cleanly
      const directReason = classifyDuplicate(fp, cluster.winnerFp, windowMs);
      if (directReason) {
        matchedCluster = cluster;
        matchedReason = directReason;
        break;
      }
      for (const member of cluster.allMembers) {
        const reason = classifyDuplicate(fp, member.fp, windowMs);
        if (reason) {
          matchedCluster = cluster;
          matchedReason = reason;
          break;
        }
      }
      if (matchedCluster) break;
    }

    if (!matchedCluster) {
      const mergedSources = new Set<string>();
      if (article.source) mergedSources.add(article.source);
      for (const rel of article.relatedSources || []) {
        if (rel) mergedSources.add(rel);
      }

      clusters.push({
        winner: article,
        winnerFp: fp,
        firstIndex: idx,
        allMembers: [{ article, fp }],
        mergedSources,
        maxGrowth: article.analysis?.growthPotential || 7,
        maxReach: article.analysis?.reachSpeed || 7,
        fallbackHeroImage: article.heroImage || '',
      });
      return;
    }

    // Duplicate detected! Track reason and merge into cluster keeping the most recent version
    if (matchedReason === 'url') {
      urlDuplicatesRemoved += 1;
    } else {
      sameNewsDuplicatesRemoved += 1;
    }

    matchedCluster.allMembers.push({ article, fp });
    if (article.source) matchedCluster.mergedSources.add(article.source);
    for (const rel of article.relatedSources || []) {
      if (rel) matchedCluster.mergedSources.add(rel);
    }

    matchedCluster.maxGrowth = Math.max(
      matchedCluster.maxGrowth,
      article.analysis?.growthPotential || 7
    );
    matchedCluster.maxReach = Math.max(
      matchedCluster.maxReach,
      article.analysis?.reachSpeed || 7
    );

    if (!matchedCluster.fallbackHeroImage && article.heroImage) {
      matchedCluster.fallbackHeroImage = article.heroImage;
    }

    if (isNewerOrBetter(article, matchedCluster.winner)) {
      matchedCluster.winner = article;
      matchedCluster.winnerFp = fp;
    }
  });

  const totalRemoved = urlDuplicatesRemoved + sameNewsDuplicatesRemoved;
  if (totalRemoved === 0) {
    return {
      articles,
      urlDuplicatesRemoved: 0,
      sameNewsDuplicatesRemoved: 0,
      totalRemoved: 0,
    };
  }

  clusters.sort((a, b) => a.firstIndex - b.firstIndex);

  const cleanedArticles: RankedArticle[] = clusters.map((cluster, idx) => {
    const winner = cluster.winner;
    const winnerSourceLower = (winner.source || '').trim().toLowerCase();
    const relatedSources = Array.from(cluster.mergedSources).filter(
      (src) => src.trim().toLowerCase() !== winnerSourceLower
    );
    const coverageCount = Math.max(
      winner.coverageCount || 1,
      1 + relatedSources.length
    );

    return {
      ...winner,
      rank: idx + 1,
      heroImage: winner.heroImage || cluster.fallbackHeroImage,
      coverageCount,
      relatedSources,
      analysis: {
        ...winner.analysis,
        growthPotential: Math.max(winner.analysis?.growthPotential || 7, cluster.maxGrowth),
        reachSpeed: Math.max(winner.analysis?.reachSpeed || 7, cluster.maxReach),
      },
    };
  });

  return {
    articles: cleanedArticles,
    urlDuplicatesRemoved,
    sameNewsDuplicatesRemoved,
    totalRemoved,
  };
}
