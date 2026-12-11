import type {
  CalibrationQuestionAnswer,
  PreviewPlatformId,
  VoiceProfileRecord,
  VoiceSliders,
} from '@/shared/contracts';

export const DEFAULT_VOICE_SLIDERS: VoiceSliders = {
  directness: 78,
  technicalDepth: 72,
  warmth: 45,
  punchiness: 76,
};

export const DEFAULT_BANNED_TERMS: string[] = [];

export const DEFAULT_CALIBRATION_QUESTIONS: CalibrationQuestionAnswer[] = [];

export const STARTER_VOICE_EXAMPLES: Array<{
  excerpt: string;
  sentiment: 'KEEP' | 'AVOID' | 'SAMPLE';
}> = [];

export const OPENING_VOICE_QUESTION =
  'What do you write about and who reads it? Share your niche, typical reader, any tone preferences—or paste past posts below.';

export const STARTER_SAMPLE_BREAKDOWN = {
  overview:
    'Teams waste hours rewriting stiff AI drafts because calibration tools start with abstract forms instead of concrete claims, caveats, and editing choices.',
  takeaways: [
    {
      id: 'tk_starter_1',
      text: 'Showing a concrete starter draft and letting creators tag specific claims cuts onboarding friction compared to blank questionnaires.',
      selected: true,
    },
    {
      id: 'tk_starter_2',
      text: 'Listing source limitations alongside takeaways gives operators sharper, more credible angles than one-sided summaries.',
      selected: true,
    },
    {
      id: 'tk_starter_3',
      text: 'Answering 3–4 focused editor questions (hook, audience, trim) eliminates repetitive post-generation rewrites.',
      selected: false,
    },
  ],
  drawbacks: [
    {
      id: 'db_starter_1',
      text: 'Short note inputs still need explicit audience context so drafts do not sound overly generic.',
      selected: true,
    },
    {
      id: 'db_starter_2',
      text: 'Skipping caveat review makes technical posts read like hype instead of grounded engineering notes.',
      selected: false,
    },
  ],
  suggestedAngles: [
    'Lead with why abstract tone questionnaires fail creators before the first draft.',
    'Frame honest caveats as the fastest way to earn trust with senior technical readers.',
    'Compare 3–4 line generic briefs against structured claim + drawback interrogation.',
  ],
};

export const STARTER_EDITOR_ANSWERS = {
  selectedAngle: STARTER_SAMPLE_BREAKDOWN.suggestedAngles[0],
  customAngle: '',
  targetAudience: '',
  trimNote: 'Skip generic AI commentary; open directly with the editing tax insight.',
  includeCarousel: false,
};

export const STARTER_SAMPLE_BRIEF = {
  takeaway: STARTER_SAMPLE_BREAKDOWN.overview,
  angle: STARTER_SAMPLE_BREAKDOWN.suggestedAngles[0],
  focusNote: STARTER_EDITOR_ANSWERS.trimNote,
};

export const STARTER_SAMPLE_DRAFT = `Most creator tools fail before the first draft because they start with a 12-field form.

Nobody wants to fill out an abstract personality quiz just to write one LinkedIn post. Break the source into clear takeaways and real caveats first, let the author mark what matters, and ask three sharp editor questions before drafting.

The biggest trap is skipping the drawbacks—one honest limitation earns more peer trust than five polished bullet points.`;

export const VOICE_CONFIDENCE_THRESHOLD = 75;
export const VOICE_MAX_CHAT_TURNS = 4;

export const STARTER_VOICE_PROMPTS = [
  {
    id: 'primaryNiche',
    label: 'Primary niche or topic focus',
    placeholder: 'e.g. Distributed systems, B2B SaaS growth, developer tooling, fintech ops…',
  },
  {
    id: 'targetReader',
    label: 'Target reader & expertise level',
    placeholder: 'e.g. Senior staff engineers, seed-stage founders, technical product managers…',
  },
  {
    id: 'petPeeves',
    label: 'Phrases to avoid',
    placeholder: 'Optional — leave blank unless you want specific words excluded…',
  },
] as const;

export function buildDefaultAdaptiveVoiceJson(): import('@/shared/contracts').AdaptiveVoiceProfileJson {
  return {
    starterAnswers: {
      primaryNiche: '',
      targetReader: '',
      petPeeves: '',
    },
    pastPostsCount: 0,
    ingestionMode: 'none',
    dimensions: {
      hookStyle: '',
      stanceSkepticism: '',
      structureCadence: '',
      tabooBoundaries: '',
    },
    resolvedDimensions: [],
    styleSummary: '',
    sampleTopic: '',
    liveSamplePost: '',
    chatTurns: [],
    turnCount: 0,
  };
}

export function buildDefaultVoiceProfile(workspaceId: string): VoiceProfileRecord {
  return {
    id: `vp_starter_${workspaceId}`,
    name: 'Personal Voice',
    sliders: { ...DEFAULT_VOICE_SLIDERS },
    bannedTerms: [],
    calibrationAnswers: [],
    examples: [],
    voiceLocked: false,
    voiceConfidence: 0,
    voiceProfileJson: buildDefaultAdaptiveVoiceJson(),
    updatedAtIso: new Date().toISOString(),
  };
}

export function hasCalibratedVoiceProfile(profile?: VoiceProfileRecord | null): boolean {
  if (!profile) return false;
  if (profile.voiceLocked) return true;
  if (profile.bannedTerms.length > 0 || profile.examples.length > 0 || profile.calibrationAnswers.length > 0) {
    return true;
  }
  const v = profile.voiceProfileJson;
  if (!v) return false;
  return Boolean(
    v.starterAnswers.primaryNiche.trim() ||
      v.starterAnswers.targetReader.trim() ||
      v.starterAnswers.petPeeves.trim() ||
      v.dimensions.hookStyle.trim() ||
      v.dimensions.stanceSkepticism.trim() ||
      v.dimensions.structureCadence.trim() ||
      v.dimensions.tabooBoundaries.trim() ||
      v.styleSummary.trim() ||
      v.liveSamplePost.trim() ||
      v.pastPostsCount > 0
  );
}

export function deriveVoiceProfileName(primaryNiche: string, currentName: string): string {
  const cleanNiche = primaryNiche.trim();
  const trimmedCurrent = (currentName || '').trim();
  if (
    cleanNiche &&
    (!trimmedCurrent ||
      trimmedCurrent === 'Personal Voice' ||
      /Calibration$/i.test(trimmedCurrent))
  ) {
    return `${cleanNiche.split(/[,/]/)[0].trim().slice(0, 36)} Voice`;
  }
  return trimmedCurrent || 'Personal Voice';
}

export function buildStyleSummaryFallback(
  starterAnswers: import('@/shared/contracts').VoiceStarterAnswers,
  dimensions: import('@/shared/contracts').VoiceDimensions,
  bannedTerms: string[] = []
): string {
  const parts: string[] = [];
  if (starterAnswers.primaryNiche || starterAnswers.targetReader) {
    const nicheText = starterAnswers.primaryNiche || 'your core domain';
    const readerText = starterAnswers.targetReader || 'engaged readers';
    parts.push(`Focused on ${nicheText}, written for ${readerText}.`);
  }
  if (dimensions.stanceSkepticism || dimensions.structureCadence || dimensions.hookStyle) {
    const styleBits = [
      dimensions.stanceSkepticism ? `${dimensions.stanceSkepticism} tone` : '',
      dimensions.structureCadence ? `${dimensions.structureCadence} structure` : '',
      dimensions.hookStyle ? `${dimensions.hookStyle} openings` : '',
    ].filter(Boolean);
    if (styleBits.length > 0) {
      parts.push(`Uses a ${styleBits.join(', ')}.`);
    }
  }
  const avoidList =
    bannedTerms.length > 0
      ? bannedTerms.join(', ')
      : starterAnswers.petPeeves || dimensions.tabooBoundaries;
  if (avoidList) {
    parts.push(`Excludes: ${avoidList}.`);
  }
  return parts.join(' ');
}

export function formatStyleSummaryBullets(
  styleSummary: string,
  dimensions?: import('@/shared/contracts').VoiceDimensions,
  starterAnswers?: import('@/shared/contracts').VoiceStarterAnswers
): string[] {
  const cleaned = (styleSummary || '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((line) => line.replace(/^[-*•]\s*/, '').trim())
    .filter((line) => line.length >= 8);

  if (cleaned.length > 0) {
    return cleaned.slice(0, 3);
  }

  const fallback: string[] = [];
  if (dimensions?.hookStyle) fallback.push(`Opening & hook: ${dimensions.hookStyle}`);
  if (dimensions?.stanceSkepticism || dimensions?.structureCadence) {
    fallback.push(
      [dimensions.stanceSkepticism, dimensions.structureCadence].filter(Boolean).join(' ')
    );
  }
  if (dimensions?.tabooBoundaries || starterAnswers?.petPeeves) {
    fallback.push(`Avoid: ${dimensions?.tabooBoundaries || starterAnswers?.petPeeves}`);
  }
  return fallback.slice(0, 3);
}

export function extractBannedTermsFromPetPeeves(petPeeves: string): string[] {
  if (!petPeeves.trim()) return [];
  const quoted = Array.from(petPeeves.matchAll(/["“'`]([^"”'`]{2,48})["”'`]/g)).map((m) =>
    m[1].trim()
  );
  const splitParts = petPeeves
    .replace(/["“'`]/g, '')
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && s.length <= 45);
  return Array.from(new Set([...quoted, ...splitParts])).slice(0, 12);
}

function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i += 1) {
    const ch = csvText[i];
    const next = csvText[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i += 1;
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }
  return rows;
}

export function parseIngestedPosts(rawText: string, fileName?: string): string[] {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return [];

  const lowerName = (fileName || '').toLowerCase();

  // 1. Try JSON if filename ends in .json or payload starts with [ or {
  if (lowerName.endsWith('.json') || trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const items = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { posts?: unknown }).posts)
          ? ((parsed as { posts: unknown[] }).posts)
          : [parsed];
      const extracted = items
        .map((item) => {
          if (typeof item === 'string') return item.trim();
          if (item && typeof item === 'object') {
            const obj = item as Record<string, unknown>;
            const candidate =
              obj.text ?? obj.post ?? obj.body ?? obj.content ?? obj.full_text ?? obj.caption;
            if (typeof candidate === 'string') return candidate.trim();
          }
          return '';
        })
        .filter((s) => s.length >= 20);
      if (extracted.length > 0) {
        return extracted.slice(0, 12).map((s) => s.slice(0, 2000));
      }
    } catch {
      // Fall through to CSV / plain text splitting
    }
  }

  // 2. Try CSV if filename ends in .csv or looks like comma-separated rows with header
  if (lowerName.endsWith('.csv')) {
    const rows = parseCsvRows(trimmed);
    if (rows.length > 1) {
      const headers = rows[0].map((h) => h.toLowerCase());
      const preferredIdx = headers.findIndex((h) =>
        ['post', 'text', 'body', 'content', 'full_text', 'caption', 'copy'].includes(h)
      );
      const dataRows = rows.slice(1);
      const extracted = dataRows
        .map((cols) => {
          if (preferredIdx >= 0 && cols[preferredIdx]) return cols[preferredIdx];
          return cols.reduce((best, cur) => (cur.length > best.length ? cur : best), '');
        })
        .map((s) => s.trim())
        .filter((s) => s.length >= 20);
      if (extracted.length > 0) {
        return extracted.slice(0, 12).map((s) => s.slice(0, 2000));
      }
    }
  }

  // 3. Plain text / pasted posts: split by explicit divider lines first (`---`), else double newlines
  const explicitChunks = /\n\s*---+\s*\n/.test(trimmed)
    ? trimmed.split(/\n\s*---+\s*\n/)
    : /\n{2,}/.test(trimmed)
      ? trimmed.split(/\n{2,}/)
      : trimmed.split(/\n/);

  const cleaned = explicitChunks
    .map((chunk) => chunk.replace(/^\d+[\).\]]\s+/, '').trim())
    .filter((chunk) => chunk.length >= 20);

  if (cleaned.length > 0) {
    return cleaned.slice(0, 12).map((s) => s.slice(0, 2000));
  }

  return trimmed.length >= 20 ? [trimmed.slice(0, 2000)] : [];
}

export function formatPlatformTargetGuide(platform: PreviewPlatformId): string {
  switch (platform) {
    case 'linkedin':
      return 'Target LinkedIn: 3,000 char hard cap, put your strongest concrete insight inside the first 140 characters so mobile readers see it before "...see more". Avoid emojis and hashtags.';
    case 'x_free':
      return 'Target X (Free): stay cleanly inside 280 weighted characters (URLs count as 23, emojis as 2) unless intentionally drafting a short 2-3 post thread. Zero fluff.';
    case 'x_premium':
      return 'Target X (Premium): up to 25,000 weighted chars (prefer under 2,500 chars for clarity), hook strongly before weighted char 280 ("Show more" timeline fold), keep @mentions above char 280 if notifications matter.';
    case 'threads':
      return 'Target Threads: target under 500 characters (remember emojis count by UTF-8 byte weight). Conversational, sharp, single clear angle.';
    case 'instagram':
      return 'Target Instagram caption: 2,200 char max, hook inside the first 125 characters before "...more", scannable short paragraphs.';
  }
}

export function synthesizeVoiceInstructions(profile: VoiceProfileRecord): string {
  const s = profile.sliders;
  const v = profile.voiceProfileJson;
  const keeps = profile.examples.filter((e) => e.sentiment === 'KEEP').map((e) => e.excerpt);
  const avoids = profile.examples.filter((e) => e.sentiment === 'AVOID').map((e) => e.excerpt);
  const samples = profile.examples.filter((e) => e.sentiment === 'SAMPLE').map((e) => e.excerpt);
  const answers = profile.calibrationAnswers
    .filter((a) => a.answer.trim())
    .map((a) => `- ${a.prompt} ${a.answer.trim()}`)
    .join('\n');

  const structuredVoiceBlock = [
    v?.starterAnswers?.primaryNiche ? `NICHE FOCUS: ${v.starterAnswers.primaryNiche}` : '',
    v?.starterAnswers?.targetReader ? `TARGET READER: ${v.starterAnswers.targetReader}` : '',
    v?.styleSummary ? `STYLE & PROMPT SUMMARY: ${v.styleSummary}` : '',
    v?.dimensions?.hookStyle ? `HOOK STYLE: ${v.dimensions.hookStyle}` : '',
    v?.dimensions?.stanceSkepticism
      ? `TONE & ATTITUDE (STANCE): ${v.dimensions.stanceSkepticism}`
      : '',
    v?.dimensions?.structureCadence
      ? `STRUCTURE & PACING (CADENCE): ${v.dimensions.structureCadence}`
      : '',
    v?.dimensions?.tabooBoundaries ? `TABOO BOUNDARIES: ${v.dimensions.tabooBoundaries}` : '',
    v?.starterAnswers?.petPeeves ? `EXPLICIT PET PEEVES TO AVOID: ${v.starterAnswers.petPeeves}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const calibratedDirective = hasCalibratedVoiceProfile(profile)
    ? 'CALIBRATION ENFORCEMENT: Strictly follow the niche focus, target reader expertise level, tone & attitude, structure & pacing, and avoided terms above. Tailor vocabulary and examples to the creator’s niche and never inject unrelated domain jargon.'
    : '';

  return [
    `VOICE PROFILE: ${profile.name}${profile.voiceLocked ? ' (LOCKED)' : ''}`,
    structuredVoiceBlock,
    `TONE PROFILE: Directness=${s.directness}, TechnicalDepth=${s.technicalDepth}, Warmth=${s.warmth}, Punchiness=${s.punchiness}.`,
    answers ? `CALIBRATION CONTEXT:\n${answers}` : '',
    keeps.length > 0 ? `LINES/STYLE TO KEEP:\n${keeps.slice(0, 8).map((k) => `+ "${k}"`).join('\n')}` : '',
    avoids.length > 0 ? `LINES/STYLE TO AVOID:\n${avoids.slice(0, 8).map((a) => `- "${a}"`).join('\n')}` : '',
    samples.length > 0 ? `REFERENCE SAMPLE POSTS:\n${samples.slice(0, 4).map((x) => `> ${x}`).join('\n')}` : '',
    profile.bannedTerms.length > 0
      ? `STRICTLY BANNED WORDS/PHRASES: ${profile.bannedTerms.join(', ')}`
      : '',
    calibratedDirective,
  ]
    .filter(Boolean)
    .join('\n\n');
}
