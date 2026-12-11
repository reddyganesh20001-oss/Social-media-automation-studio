export const URL_IN_BODY_REGEX =
  /(https?:\/\/[^\s]+|\[[^\]]+\]\([^)]+\)|www\.[a-z0-9-]+\.[a-z]{2,})/i;

export const HASHTAG_REGEX = /(?:^|\s)#[a-zA-Z0-9_]+/;

export const THREADS_TAG_REGEX = /^[A-Z][a-zA-Z0-9]+$/;

// Bans stylized Unicode Mathematical Alphanumeric Symbols (U+1D400-U+1D7FF) whose UTF-16
// surrogate pairs double str.length and breach Buffer's 1,248 UTF-16 code-unit cap.
export const STYLIZED_UNICODE_SURROGATE_REGEX = /[\u{1D400}-\u{1D7FF}]/u;

export const BANNED_AI_TERMS = [
  'leverages',
  'leverage',
  'leveraging',
  'leveraged',
  'delve',
  'delves',
  'delving',
  'game-changer',
  'game changer',
  'revolutionary',
  'revolutionize',
  'paradigm shift',
  'tapestry',
  'unleash',
  'beacon',
  'testament to',
  'utilize',
  'utilizes',
  'utilizing',
  "in today's fast-paced world",
  "in today's rapidly evolving",
  "it's worth noting",
  'in conclusion',
] as const;

export const ENGAGEMENT_BAIT_PHRASES = [
  'thoughts?',
  'agree?',
  'what do you think?',
  'comment for pdf',
  'like if you agree',
  'let that sink in',
  'follow me',
  'are you using this in your stack?',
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
