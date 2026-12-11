import { AgentPlatform, ArticleDetail, QueuedPost, RankedArticle, VoiceRegister } from '../types';

const AMERICAN_SLANG_BLOCKLIST = [
  'folks',
  'super pumped',
  'lowkey',
  'crushing it',
  'hot take',
  "let's unpack",
  "here's the deal",
  "y'all",
  'kinda',
  'gonna',
  'wanna',
  'insane',
  'wild',
];

const DEFAULT_BANNED_CLICHES = [
  'delve',
  "in today's fast-paced world",
  "in today's rapidly evolving",
  'game-changer',
  'game changer',
  'testament to',
  'revolutionary',
  'revolutionize',
  'beacon',
  'tapestry',
  'unleash',
  'paradigm shift',
  'it remains to be seen',
  "it's worth noting",
  'utilize',
  'in conclusion',
];

const DEFAULT_ENGAGEMENT_BAIT = [
  'thoughts?',
  'agree?',
  'comment for pdf',
  'like if you agree',
  'let that sink in',
  "comment 'ai'",
  'comment "ai"',
  "comment 'pdf'",
  'comment "pdf"',
  'like and repost',
  'like and share',
  'retweet if',
  'bookmark if',
  'double tap',
  'follow me',
  'are you using this in your stack?',
  'are you using this in your stack',
  'are you testing this in your stack yet?',
  'what do you think?',
];

const NARRATIVE_PREAMBLE_PATTERNS: RegExp[] = [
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

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findBlocklistMatches(text: string, terms: string[]): string[] {
  return terms.filter((term) => {
    const clean = term.trim();
    if (!clean) return false;
    if (/^[a-z0-9\s'-]+$/i.test(clean)) {
      const re = new RegExp(`\\b${escapeRegex(clean)}\\b`, 'i');
      return re.test(text);
    }
    return text.toLowerCase().includes(clean.toLowerCase());
  });
}

function extractLinkedInHookBeforeFold(text: string): string {
  return (text.split(/\n\s*\n/)[0] || text.split('\n')[0] || '').trim();
}

export interface GateCheckItem {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface ClientGateReport {
  items: GateCheckItem[];
  failCount: number;
  warnCount: number;
  charCount: number;
  firstLineLength: number;
  hasUrl: boolean;
  hashtagCount: number;
  fixInstructions: string[];
}

export function evaluateClientPlatformGates(
  platform: AgentPlatform,
  content: string,
  customBannedRaw?: string,
  voiceRegister: VoiceRegister = 'plain_global'
): ClientGateReport {
  const trimmed = content.trim();
  const lower = trimmed.toLowerCase();
  const hasUrl = /https?:\/\/|\[[^\]]+\]\([^)]+\)/i.test(trimmed);
  const hashtagMatches = trimmed.match(/(?:^|\s)#[a-zA-Z0-9_]+/g);
  const hashtagCount = hashtagMatches ? hashtagMatches.length : 0;
  const firstLine = (trimmed.split('\n')[0] || '').trim();
  const firstLineLength =
    platform === 'linkedin' ? extractLinkedInHookBeforeFold(trimmed).length : firstLine.length;

  const items: GateCheckItem[] = [];
  const fixInstructions: string[] = [];

  // Gate 1: Zero URLs or markdown links in main body
  if (hasUrl) {
    items.push({
      id: 'no-url',
      label: 'Zero body links',
      status: 'fail',
      detail: 'Remove URLs or markdown links from post body and keep them in the Reply / First Comment field.',
    });
    fixInstructions.push(
      'Remove all http://, https://, and markdown [text](url) links from the main body; keep the post 100% self-contained.'
    );
  } else {
    items.push({
      id: 'no-url',
      label: 'Link-free body',
      status: 'pass',
      detail: 'Zero outbound URLs or markdown links.',
    });
  }

  // Gate 2: Platform budgets, hashtags & structural rules
  if (platform === 'x') {
    const isThread = /\b1\/\d/.test(trimmed);
    if (!isThread && trimmed.length > 270) {
      items.push({
        id: 'length',
        label: `X length (${trimmed.length}/270)`,
        status: 'fail',
        detail: `${trimmed.length} chars exceeds strict 270-char X ceiling.`,
      });
      fixInstructions.push(
        'Tighten strictly to <= 270 characters across 2–3 punchy blank-line-separated sentences: open with mechanical contradiction/telemetry and end with a technical debate question (<60 chars).'
      );
    } else {
      items.push({
        id: 'length',
        label: `X length (${trimmed.length}/270)`,
        status: 'pass',
        detail: `${trimmed.length} chars fits strictly within 270-char X budget.`,
      });
    }

    if (hashtagCount > 0) {
      items.push({
        id: 'hashtags',
        label: `Hashtags (${hashtagCount}/0)`,
        status: 'fail',
        detail: 'X requires 0 hashtags.',
      });
      fixInstructions.push('Remove all hashtags from the X post.');
    } else {
      items.push({
        id: 'hashtags',
        label: '0 hashtags',
        status: 'pass',
        detail: 'Clean 0-hashtag X format.',
      });
    }
  } else if (platform === 'threads') {
    const isChain = /\b1\/\d/.test(trimmed);
    if (!isChain && trimmed.length > 380) {
      items.push({
        id: 'length',
        label: `Length (${trimmed.length}/380)`,
        status: trimmed.length >= 480 ? 'fail' : 'warn',
        detail: `${trimmed.length} chars exceeds 250–380 Threads target (hard ceiling <480).`,
      });
      fixInstructions.push('Tighten post to 250–380 characters in a conversational developer-lounge voice focusing on DX or practical trade-offs.');
    } else if (!isChain && trimmed.length < 250) {
      items.push({
        id: 'length',
        label: `Length (${trimmed.length}/250–380)`,
        status: 'warn',
        detail: `${trimmed.length} chars is under the 250–380 char Threads sweet spot.`,
      });
    } else {
      items.push({
        id: 'length',
        label: `Length (${trimmed.length}/380)`,
        status: 'pass',
        detail: `${trimmed.length} chars fits cleanly within 250–380 char Threads range.`,
      });
    }

    if (hashtagCount > 0) {
      items.push({
        id: 'hashtags',
        label: `No #hashtags (${hashtagCount})`,
        status: 'fail',
        detail: 'Keep #hashtags out of the post body; set 1 SingleWordCamelCase tag in topic_tag.',
      });
      fixInstructions.push('Remove all #hashtag symbols from the Threads post body.');
    } else {
      items.push({
        id: 'hashtags',
        label: 'Zero #hashtag spam',
        status: 'pass',
        detail: 'Clean plain-text Threads format.',
      });
    }
  } else {
    // LinkedIn
    if (firstLineLength >= 210) {
      items.push({
        id: 'fold',
        label: `Fold hook (${firstLineLength}/210)`,
        status: 'fail',
        detail: 'Opening hook before the first blank line must be < 210 chars to sit above "...see more".',
      });
      fixInstructions.push('Shorten the opening hook strictly under 210 characters.');
    } else if (firstLineLength > 0) {
      items.push({
        id: 'fold',
        label: `Fold hook (${firstLineLength}/210)`,
        status: 'pass',
        detail: 'Lands cleanly above "...see more".',
      });
    }

    const paragraphs = trimmed
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);
    const hasLongWallOfText = paragraphs.some((p) => p.length > 480);

    if (paragraphs.length < 3 || hasLongWallOfText) {
      items.push({
        id: 'spacing',
        label: 'Mobile \\n\\n spacing',
        status: 'fail',
        detail: 'Separate every paragraph and takeaway with double newlines (\\n\\n) so mobile readers never hit a wall of text.',
      });
      fixInstructions.push(
        'Break the post into concise double-spaced paragraphs (\\n\\n) following Hook -> Mechanical Breakdown -> Builder Impact -> Engineering Discussion Question (use → or • if helpful, without forcing a robotic 1-2-3 list).'
      );
    } else {
      items.push({
        id: 'spacing',
        label: 'Mobile \\n\\n spacing',
        status: 'pass',
        detail: 'Clean double-spaced paragraphs for mobile readability.',
      });
    }

    if (trimmed.length > 1200) {
      items.push({
        id: 'length',
        label: `Length (${trimmed.length}/1200)`,
        status: trimmed.length > 1250 ? 'fail' : 'warn',
        detail: `${trimmed.length} chars exceeds 800–1,200 LinkedIn budget.`,
      });
      if (trimmed.length > 1250) {
        fixInstructions.push('Tighten LinkedIn post within the 800–1,200 character budget.');
      }
    } else if (trimmed.length < 800) {
      items.push({
        id: 'length',
        label: `Length (${trimmed.length}/800–1200)`,
        status: 'warn',
        detail: `${trimmed.length} chars is slightly below 800–1,200 LinkedIn target.`,
      });
    } else {
      items.push({
        id: 'length',
        label: `Length (${trimmed.length}/1200)`,
        status: 'pass',
        detail: `${trimmed.length} chars fits right inside 800–1,200 LinkedIn budget.`,
      });
    }
  }

  // Gate 3: Voice, clichés, trivial CTA, preamble
  const customBanned = (customBannedRaw || '')
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  const allBanned = Array.from(new Set([...DEFAULT_BANNED_CLICHES, ...customBanned]));
  const bannedFound = findBlocklistMatches(trimmed, allBanned);
  const baitFound = DEFAULT_ENGAGEMENT_BAIT.filter((p) => lower.includes(p));
  const slangFound =
    voiceRegister !== 'us_casual' ? findBlocklistMatches(trimmed, AMERICAN_SLANG_BLOCKLIST) : [];
  const hasPreamble = NARRATIVE_PREAMBLE_PATTERNS.some((re) => re.test(firstLine));

  if (bannedFound.length > 0 || baitFound.length > 0 || slangFound.length > 0 || hasPreamble) {
    const reasons: string[] = [];
    if (hasPreamble) reasons.push('opening preamble on line 1');
    if (baitFound.length > 0) reasons.push(`engagement bait (${baitFound.slice(0, 2).join(', ')})`);
    if (bannedFound.length > 0) reasons.push(`hype word (${bannedFound.slice(0, 2).join(', ')})`);
    if (slangFound.length > 0) reasons.push(`slang (${slangFound.slice(0, 2).join(', ')})`);
    items.push({
      id: 'voice',
      label: 'Voice & anti-slop',
      status: 'fail',
      detail: `Fix: ${reasons.join(' · ')}.`,
    });
    fixInstructions.push(
      `Remove these violations (${reasons.join('; ')}) and write like a Principal AI Systems Architect explaining things clearly to a peer engineer.`
    );
  } else {
    items.push({
      id: 'voice',
      label: 'Voice & anti-slop',
      status: 'pass',
      detail: 'Clean peer-to-peer systems tone, zero preamble or engagement bait.',
    });
  }

  return {
    items,
    failCount: items.filter((i) => i.status === 'fail').length,
    warnCount: items.filter((i) => i.status === 'warn').length,
    charCount: trimmed.length,
    firstLineLength,
    hasUrl,
    hashtagCount,
    fixInstructions,
  };
}

export function buildDefaultFirstComment(
  platform: AgentPlatform,
  source: string,
  url?: string,
  extraSources?: { title: string; source: string; url: string }[]
): string {
  if (extraSources && extraSources.length > 1) {
    const lines = extraSources.slice(0, 5).map((s) => `- ${s.source}: ${s.url}`);
    return `Primary sources referenced in this breakdown:\n${lines.join('\n')}`;
  }
  if (!url) return `Source: ${source}`;
  if (platform === 'x') {
    return `Full source (${source}): ${url}`;
  }
  if (platform === 'threads') {
    return `Reference link (${source}): ${url}`;
  }
  return `Primary source & full technical details (${source}):\n${url}`;
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/markdown;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;

  // Attempt synchronous execCommand first so active user gesture is preserved in iFrames
  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '-9999px';
      textarea.style.left = '-9999px';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      textarea.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      if (ok) return true;
    } catch {
      // Fall through to async Clipboard API
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  return false;
}

export function buildArticleBriefMarkdown(
  article: RankedArticle,
  summary: ArticleDetail['summary'] | null,
  drafts?: Partial<Record<AgentPlatform, string>>
): string {
  const lines: string[] = [
    `# ${article.title}`,
    '',
    `- **Source:** ${article.source}`,
    `- **Category:** ${article.category}`,
    `- **Published:** ${article.publishedDate || 'Recent'}`,
    `- **URL:** ${article.url}`,
    '',
  ];

  if (summary) {
    lines.push('## What Happened', '', summary.whatHappened, '');
    lines.push('## Why It Matters', '', summary.whyItMatters, '');
    if (summary.keyAnnouncements.length > 0) {
      lines.push('## Key Takeaways', '');
      summary.keyAnnouncements.forEach((k) => lines.push(`- ${k}`));
      lines.push('');
    }
    if (summary.benefits.length > 0) {
      lines.push('## Upside & Opportunities', '');
      summary.benefits.forEach((b) => lines.push(`- ${b}`));
      lines.push('');
    }
    if (summary.limitations.length > 0) {
      lines.push('## Limitations & Risks', '');
      summary.limitations.forEach((l) => lines.push(`- ${l}`));
      lines.push('');
    }
    lines.push('## Industry Impact', '', summary.industryImpact, '');
    lines.push('## What to Watch Next', '', summary.futureExpectations, '');
  } else {
    lines.push('## Summary', '', article.analysis.summary, '');
  }

  if (drafts) {
    const entries = Object.entries(drafts).filter(([, v]) => Boolean(v && v.trim()));
    if (entries.length > 0) {
      lines.push('---', '', '## Social Drafts', '');
      for (const [plat, body] of entries) {
        lines.push(`### ${plat.toUpperCase()}`, '', body || '', '');
      }
    }
  }

  return lines.join('\n');
}

export function buildQueueMarkdown(posts: QueuedPost[]): string {
  const lines: string[] = [
    `# AI News Analyst — Content Queue Export`,
    `Exported: ${new Date().toLocaleString()} · Total Posts: ${posts.length}`,
    '',
  ];

  posts.forEach((p, idx) => {
    lines.push(
      `---`,
      '',
      `## ${idx + 1}. [${p.platform.toUpperCase()}] ${p.articleTitle}`,
      `- **Status:** ${p.status}`,
      `- **Source:** ${p.source}${p.articleUrl ? ` (${p.articleUrl})` : ''}`,
      p.threadsTopicTag ? `- **Threads Topic Tag:** ${p.threadsTopicTag}` : '',
      p.carouselDocumentTitle ? `- **Carousel Document Title:** ${p.carouselDocumentTitle}` : '',
      '',
      p.content,
      '',
      p.firstComment ? `> **First Comment / Self-Reply:**\n> ${p.firstComment.replace(/\n/g, '\n> ')}\n` : ''
    );
  });

  return lines.filter((l) => l !== '').join('\n');
}
