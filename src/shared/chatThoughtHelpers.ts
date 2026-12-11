import type { ThoughtStep } from './contracts';

const CALIBRATION_DUMP_LINE_RE =
  /^\s*(?:===\s*(?:LOCKED CREATOR VOICE PROFILE|ROLLING SESSION CONTEXT)\s*===|(?:VOICE PROFILE|NICHE FOCUS|TARGET READER|STYLE\s*&\s*PROMPT SUMMARY|HOOK STYLE|STANCE\s*&\s*SKEPTICISM|TONE\s*&\s*ATTITUDE(?:\s*\(STANCE\))?|STRUCTURE\s*&\s*CADENCE|STRUCTURE\s*&\s*PACING(?:\s*\(CADENCE\))?|TABOO BOUNDARIES|EXPLICIT PET PEEVES TO AVOID|STRICTLY BANNED WORDS\/PHRASES|CALIBRATION ENFORCEMENT|CALIBRATION CONTEXT|TONE PROFILE)\s*:.*)$/gim;

export function extractPromptUrls(prompt: string): string[] {
  const matches = prompt.match(/https?:\/\/[^\s<>()"'\]]+/gi) || [];
  return Array.from(new Set(matches.map((u) => u.replace(/[.,;:!?]+$/, '')))).slice(0, 2);
}

export function safeHostLabel(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '') || 'source link';
  } catch {
    return 'source link';
  }
}

export function derivePromptIntent(prompt: string): {
  actionVerb: string;
  topic: string;
} {
  const withoutUrls = (prompt || '').replace(/https?:\/\/[^\s<>()"'\]]+/gi, ' ').trim();
  const normalized = withoutUrls
    .replace(/^(?:please|can you|could you|would you|help me(?: to)?)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  let actionVerb = 'Analyzing';
  if (/\b(tighten|rewrite|re-?write|shorten|cut|trim|edit|refine|polish|revise)\b/i.test(normalized)) {
    actionVerb = 'Refining';
  } else if (/\b(draft|write|post|linkedin|threads|tweet|thread|hook|carousel)\b/i.test(normalized)) {
    actionVerb = 'Drafting';
  } else if (/\b(suggest|brainstorm|angles?|ideas?|compare|critique|review|audit)\b/i.test(normalized)) {
    actionVerb = 'Exploring';
  }

  let topic = normalized;
  if (topic.length > 44) {
    const sliced = topic.slice(0, 44);
    const lastSpace = sliced.lastIndexOf(' ');
    topic = `${(lastSpace > 18 ? sliced.slice(0, lastSpace) : sliced).trim()}…`;
  }

  return { actionVerb, topic };
}

export function sanitizeThoughtSummary(rawThought: string, fallback = ''): string {
  const withoutDumps = (rawThought || '').replace(CALIBRATION_DUMP_LINE_RE, '');
  const cleaned = withoutDumps
    .replace(/\*\*|__|\*|`/g, '')
    .replace(/^#+\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return fallback;
  if (cleaned.length <= 220) return cleaned;
  return `${cleaned.slice(0, 217).trim()}...`;
}

export function buildDynamicInitialSteps(
  prompt: string,
  options?: { olderTurnCount?: number; thinkingLabel?: string }
): ThoughtStep[] {
  const urls = extractPromptUrls(prompt);
  const { topic } = derivePromptIntent(prompt);
  const depthLabel = options?.thinkingLabel || 'Low';

  if (urls.length > 0) {
    const host = safeHostLabel(urls[0]);
    return [
      {
        id: 'source_fetch',
        label: `Reading ${host}...`,
        status: 'active',
        summary: `Fetching public text and checking access boundaries on ${host}${
          urls.length > 1 ? ` (+${urls.length - 1} more)` : ''
        }.`,
      },
    ];
  }

  if ((options?.olderTurnCount ?? 0) >= 3) {
    return [
      {
        id: 'thread_memory',
        label: `Reviewing ${options!.olderTurnCount} earlier turns...`,
        status: 'active',
        summary: 'Condensing earlier thread turns into session context.',
      },
    ];
  }

  return [
    {
      id: 'reasoning',
      label: `Reasoning (${depthLabel})...`,
      status: 'active',
      summary: topic ? `Analyzing "${topic}" (${depthLabel} thinking depth).` : `Analyzing prompt (${depthLabel} thinking depth).`,
    },
  ];
}

function deriveParagraphLabel(text: string): string {
  const words = text
    .replace(/[^\w\s'-]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 5);
  if (words.length === 0) return 'Reasoning step';
  const joined = words.join(' ');
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}

export function parseGeminiThoughtPhases(
  rawThoughts: string
): Array<{ label: string; summary: string }> {
  const trimmed = (rawThoughts || '').trim();
  if (!trimmed) return [];

  // Prefer explicit bold section headings emitted in Gemini thought parts
  const headingRe = /(?:^|\n)\s*\*\*([^*\n]{3,70})\*\*\s*(?:\n|:|$)/g;
  const matches = Array.from(trimmed.matchAll(headingRe));

  if (matches.length > 0) {
    const phases: Array<{ label: string; summary: string }> = [];
    for (let i = 0; i < matches.length; i += 1) {
      const m = matches[i];
      const heading = sanitizeThoughtSummary(m[1], '').replace(/[:.]+$/, '').trim();
      const bodyStart = (m.index ?? 0) + m[0].length;
      const bodyEnd = i + 1 < matches.length ? (matches[i + 1].index ?? trimmed.length) : trimmed.length;
      const bodyRaw = trimmed.slice(bodyStart, bodyEnd);
      const summary = sanitizeThoughtSummary(bodyRaw, '');
      if (heading && summary) {
        phases.push({ label: heading, summary });
      }
    }
    if (phases.length > 0) {
      return phases.slice(0, 8);
    }
  }

  // Fallback: split real thought stream into distinct paragraphs
  const paragraphs = trimmed
    .split(/\n\s*\n/)
    .map((p) => sanitizeThoughtSummary(p, ''))
    .filter((p) => p.length > 0);

  if (paragraphs.length === 0) return [];

  return paragraphs.slice(0, 6).map((para) => ({
    label: deriveParagraphLabel(para),
    summary: para,
  }));
}

export function buildDynamicProgressSteps(params: {
  toolSteps: ThoughtStep[];
  rawThoughts: string;
  prompt: string;
  answerStarted: boolean;
  completed?: boolean;
  thinkingLabel?: string;
  finalSummary?: string;
}): ThoughtStep[] {
  const { topic } = derivePromptIntent(params.prompt);
  const depthLabel = params.thinkingLabel || 'Low';
  const phases = parseGeminiThoughtPhases(params.rawThoughts);

  const completedTools: ThoughtStep[] = params.toolSteps.map((step) => ({
    ...step,
    status: 'completed',
  }));

  const reasoningSteps: ThoughtStep[] = [];
  if (phases.length > 0) {
    for (let idx = 0; idx < phases.length; idx += 1) {
      const phase = phases[idx];
      const isLastPhase = idx === phases.length - 1;
      const isDone = Boolean(params.answerStarted || params.completed || !isLastPhase);
      const cleanLabel = phase.label.replace(/\.+$/, '');
      reasoningSteps.push({
        id: `thought_${idx + 1}`,
        label: isDone ? cleanLabel : `${cleanLabel}...`,
        status: isDone ? 'completed' : 'active',
        summary: phase.summary,
      });
    }
  } else if (params.rawThoughts.trim()) {
    const cleanThought = sanitizeThoughtSummary(params.rawThoughts, '');
    if (cleanThought) {
      reasoningSteps.push({
        id: 'thought_stream',
        label: params.answerStarted || params.completed ? `Reasoning (${depthLabel})` : `Reasoning (${depthLabel})...`,
        status: params.answerStarted || params.completed ? 'completed' : 'active',
        summary: cleanThought,
      });
    }
  } else if (!params.answerStarted && !params.completed) {
    reasoningSteps.push({
      id: 'reasoning',
      label: `Reasoning (${depthLabel})...`,
      status: 'active',
      summary: topic
        ? `Processing "${topic}" at ${depthLabel} thinking depth.`
        : `Processing request at ${depthLabel} thinking depth.`,
    });
  }

  const steps: ThoughtStep[] = [...completedTools, ...reasoningSteps];

  if (params.completed) {
    steps.push({
      id: 'response',
      label: 'Response complete',
      status: 'completed',
      summary: params.finalSummary || 'Completed streamed response.',
    });
  } else if (params.answerStarted) {
    steps.push({
      id: 'response',
      label: 'Streaming response...',
      status: 'active',
      summary: topic ? `Streaming draft for "${topic}".` : 'Streaming response tokens.',
    });
  }

  return steps;
}
