import { QueuedPost } from '../types';

export const WARMUP_START_STORAGE_KEY = 'ai_news_analyst_warmup_start_v1';
export const DAILY_HABIT_STORAGE_KEY = 'ai_news_analyst_daily_habit_v1';

export interface WarmupStatus {
  dayNumber: number;
  phase: 1 | 2 | 3 | 4;
  phaseLabel: string;
  modeLabel: string;
  shortHeaderLabel: string;
  guidance: string;
  isNativeOnly: boolean;
  isAutoPublishLocked: boolean;
}

export function getWarmupStatus(startTs: number): WarmupStatus {
  const safeStart = Number.isFinite(startTs) && startTs > 0 ? startTs : Date.now();
  const elapsedMs = Math.max(0, Date.now() - safeStart);
  const dayNumber = Math.max(1, Math.floor(elapsedMs / 86_400_000) + 1);

  if (dayNumber <= 7) {
    return {
      dayNumber,
      phase: 1,
      phaseLabel: 'Phase 1',
      modeLabel: 'Manual Mode Active',
      shortHeaderLabel: `Warm-Up Phase 1 · Day ${dayNumber}/14 · Manual Mode`,
      guidance:
        'Days 1–7: Post natively by hand and spend 5 minutes leaving thoughtful replies. Auto-publishing stays locked OFF to protect new accounts.',
      isNativeOnly: true,
      isAutoPublishLocked: true,
    };
  }

  if (dayNumber <= 14) {
    return {
      dayNumber,
      phase: 2,
      phaseLabel: 'Phase 2',
      modeLabel: 'Manual Mode Active',
      shortHeaderLabel: `Warm-Up Phase 2 · Day ${dayNumber}/14 · Manual Mode`,
      guidance:
        'Days 8–14: Keep posting natively with 1 story/day while building reply momentum on X and Threads. Auto-publishing remains locked OFF.',
      isNativeOnly: true,
      isAutoPublishLocked: true,
    };
  }

  if (dayNumber <= 30) {
    return {
      dayNumber,
      phase: 3,
      phaseLabel: 'Phase 3',
      modeLabel: 'Human Review Mode',
      shortHeaderLabel: `Warm-Up Phase 3 · Day ${dayNumber}/30 · Draft Review`,
      guidance:
        'Days 15–30: Manual Buffer scheduling is unlocked after human review. Autonomous auto-publish stays locked OFF through Day 30.',
      isNativeOnly: false,
      isAutoPublishLocked: true,
    };
  }

  return {
    dayNumber,
    phase: 4,
    phaseLabel: 'Established',
    modeLabel: 'Queue Ready',
    shortHeaderLabel: `Account Established · Day ${dayNumber} · Full Queue Ready`,
    guidance:
      'Day 31+: Account warm-up complete. Human draft approval is still recommended, and optional Buffer scheduling controls are unlocked.',
    isNativeOnly: false,
    isAutoPublishLocked: false,
  };
}

export function getStartTimestampForWarmupDay(targetDay: number): number {
  const clamped = Math.max(1, Math.min(365, Math.round(targetDay)));
  return Date.now() - (clamped - 1) * 86_400_000;
}

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

function getIsoWeekStartMs(date: Date): number {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay(); // 0=Sun, 1=Mon, ...
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMonday);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export interface LinkedInScheduleGuardResult {
  blocked: boolean;
  reason: string | null;
  weeklyCount: number;
}

export function getLinkedInScheduleGuard(
  posts: QueuedPost[],
  targetDate: Date,
  ignorePostId?: string
): LinkedInScheduleGuardResult {
  const targetMs = targetDate.getTime();
  if (!Number.isFinite(targetMs)) {
    return { blocked: false, reason: null, weeklyCount: 0 };
  }

  const weekStartMs = getIsoWeekStartMs(targetDate);
  const weekEndMs = weekStartMs + 7 * TWENTY_FOUR_HOURS_MS;

  const activeLinkedInPosts = posts.filter((other) => {
    if (ignorePostId && other.id === ignorePostId) return false;
    if (other.platform !== 'linkedin') return false;
    return other.status === 'scheduled' || other.status === 'published';
  });

  let weeklyCount = 0;
  let spacingConflictMs: number | null = null;

  for (const other of activeLinkedInPosts) {
    const otherMs = other.scheduledFor
      ? new Date(other.scheduledFor).getTime()
      : other.publishedAt || other.createdAt;
    if (!Number.isFinite(otherMs)) continue;

    if (otherMs >= weekStartMs && otherMs < weekEndMs) {
      weeklyCount += 1;
    }

    if (Math.abs(targetMs - otherMs) < TWENTY_FOUR_HOURS_MS) {
      spacingConflictMs = otherMs;
    }
  }

  if (spacingConflictMs !== null) {
    const conflictDate = new Date(spacingConflictMs).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    return {
      blocked: true,
      reason: `LinkedIn Cadence Cap: Another LinkedIn post is scheduled/published within 24h (${conflictDate}). Space LinkedIn posts at least 24h apart.`,
      weeklyCount,
    };
  }

  if (weeklyCount >= 3) {
    return {
      blocked: true,
      reason: `LinkedIn Weekly Cap: ${weeklyCount}/3 LinkedIn posts are already scheduled or published this week (Mon–Sun). Move this to next week's Tue/Wed/Thu slot.`,
      weeklyCount,
    };
  }

  return {
    blocked: false,
    reason: null,
    weeklyCount,
  };
}

export function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function suggestNextLinkedInSlot(
  posts: QueuedPost[],
  ignorePostId?: string
): { date: Date; localDateTimeValue: string; label: string } {
  const now = new Date();
  const preferredDays = new Set([2, 3, 4]); // Tue, Wed, Thu

  for (let offset = 0; offset < 45; offset++) {
    const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 9, 0, 0, 0);
    if (candidate.getTime() <= now.getTime() + 15 * 60 * 1000) continue;
    if (!preferredDays.has(candidate.getDay())) continue;

    const guard = getLinkedInScheduleGuard(posts, candidate, ignorePostId);
    if (!guard.blocked) {
      return {
        date: candidate,
        localDateTimeValue: toLocalDateTimeInput(candidate),
        label: candidate.toLocaleDateString([], {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        }) + ' · 09:00',
      };
    }
  }

  const fallback = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0, 0, 0);
  return {
    date: fallback,
    localDateTimeValue: toLocalDateTimeInput(fallback),
    label: fallback.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) + ' · 09:00',
  };
}

export interface NicheOutreachShortcut {
  id: string;
  platform: 'X' | 'Threads';
  label: string;
  queryNote: string;
  url: string;
}

export function getNicheOutreachLinks(topicLabel: string): NicheOutreachShortcut[] {
  const cleanTopic = (topicLabel || 'AI Engineering').replace(/[^\w\s-]/g, '').trim() || 'AI';
  const xTopicQuery = encodeURIComponent(`${cleanTopic} benchmark OR latency OR eval`);
  const xBuilderQuery = encodeURIComponent('("LLM" OR "AI agent") ("built" OR "shipped" OR "open source")');
  const threadsQuery = encodeURIComponent(`${cleanTopic} builders`);

  return [
    {
      id: 'x-topic-live',
      platform: 'X',
      label: `Live ${cleanTopic} builder threads`,
      queryNote: 'Reply with a concrete observation or benchmark question',
      url: `https://x.com/search?q=${xTopicQuery}&f=live`,
    },
    {
      id: 'x-shipping-builders',
      platform: 'X',
      label: 'Open-source & LLM builders shipping today',
      queryNote: 'Leave 1 thoughtful technical comment under a real demo',
      url: `https://x.com/search?q=${xBuilderQuery}&f=live`,
    },
    {
      id: 'threads-ai-builders',
      platform: 'Threads',
      label: `Threads conversations on ${cleanTopic}`,
      queryNote: 'Ask a curious peer question (+42% reply signal lift)',
      url: `https://www.threads.net/search?q=${threadsQuery}`,
    },
  ];
}

export interface DailyHabitState {
  dateKey: string;
  learnDone: boolean;
  postDone: boolean;
  reply1Done: boolean;
  reply2Done: boolean;
  selectedStoryUrl?: string;
}

export function getTodayDateKey(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function loadDailyHabit(): DailyHabitState {
  const today = getTodayDateKey();
  try {
    const raw = localStorage.getItem(DAILY_HABIT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DailyHabitState>;
      if (parsed.dateKey === today) {
        return {
          dateKey: today,
          learnDone: Boolean(parsed.learnDone),
          postDone: Boolean(parsed.postDone),
          reply1Done: Boolean(parsed.reply1Done),
          reply2Done: Boolean(parsed.reply2Done),
          selectedStoryUrl: parsed.selectedStoryUrl,
        };
      }
    }
  } catch {
    // Ignore storage error
  }
  return {
    dateKey: today,
    learnDone: false,
    postDone: false,
    reply1Done: false,
    reply2Done: false,
  };
}

export function saveDailyHabit(state: DailyHabitState): void {
  try {
    localStorage.setItem(DAILY_HABIT_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage error
  }
}
