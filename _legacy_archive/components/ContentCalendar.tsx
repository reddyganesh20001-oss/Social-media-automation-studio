import React, { useState, useMemo } from 'react';
import { BufferChannel, QueuedPost } from '../types';
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  Clock,
  CheckCircle2,
  Send,
  Loader2,
  Trash2,
  Copy,
  Check,
  AlertTriangle,
} from 'lucide-react';
import { getLinkedInScheduleGuard, suggestNextLinkedInSlot } from '../utils/accountWarmup';

interface ContentCalendarProps {
  posts: QueuedPost[];
  bufferConfigured: boolean;
  bufferChannels: BufferChannel[];
  onUpdatePost: (id: string, patch: Partial<QueuedPost>) => void;
  onDelete: (id: string) => void;
  onScheduleToBuffer: (post: QueuedPost, isoDateTime: string) => Promise<void>;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const PLATFORM_SHORT: Record<QueuedPost['platform'], string> = {
  x: 'X',
  threads: 'Threads',
  linkedin: 'LinkedIn',
};

function dateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getPostDate(post: QueuedPost): Date {
  if (post.scheduledFor) {
    const parsed = new Date(post.scheduledFor);
    if (!isNaN(parsed.getTime())) return parsed;
  }
  if (post.publishedAt) {
    return new Date(post.publishedAt);
  }
  return new Date(post.createdAt);
}

const ContentCalendar: React.FC<ContentCalendarProps> = ({
  posts,
  bufferConfigured,
  bufferChannels,
  onUpdatePost,
  onDelete,
  onScheduleToBuffer,
}) => {
  const today = new Date();
  const [viewMode, setViewMode] = useState<'month' | 'week'>('month');
  const [cursorDate, setCursorDate] = useState<Date>(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [selectedDayKey, setSelectedDayKey] = useState<string>(() => dateKey(today));
  const [scheduleTime, setScheduleTime] = useState<string>('09:30');
  const [pickPostId, setPickPostId] = useState<string>('');
  const [scheduling, setScheduling] = useState<boolean>(false);
  const [scheduleNotice, setScheduleNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const postsByDay = useMemo(() => {
    const map = new Map<string, QueuedPost[]>();
    for (const post of posts) {
      const k = dateKey(getPostDate(post));
      const existing = map.get(k) || [];
      existing.push(post);
      map.set(k, existing);
    }
    return map;
  }, [posts]);

  const unscheduledReadyPosts = useMemo(
    () => posts.filter((p) => p.status === 'approved' || p.status === 'draft'),
    [posts]
  );

  const calendarDays = useMemo(() => {
    if (viewMode === 'week') {
      const base = new Date(selectedDayKey + 'T12:00:00');
      const start = new Date(base);
      start.setDate(base.getDate() - base.getDay());
      return Array.from({ length: 7 }, (_, i) => {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        return { date: d, inCurrentMonth: d.getMonth() === base.getMonth() };
      });
    }

    const year = cursorDate.getFullYear();
    const month = cursorDate.getMonth();
    const firstDayOfMonth = new Date(year, month, 1);
    const startOffset = firstDayOfMonth.getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells: { date: Date; inCurrentMonth: boolean }[] = [];
    for (let i = startOffset - 1; i >= 0; i--) {
      cells.push({ date: new Date(year, month, -i), inCurrentMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ date: new Date(year, month, d), inCurrentMonth: true });
    }
    while (cells.length % 7 !== 0) {
      const nextIdx = cells.length - (startOffset + daysInMonth) + 1;
      cells.push({ date: new Date(year, month + 1, nextIdx), inCurrentMonth: false });
    }
    return cells;
  }, [cursorDate, viewMode, selectedDayKey]);

  const selectedDayPosts = postsByDay.get(selectedDayKey) || [];
  const selectedDayDate = new Date(selectedDayKey + 'T12:00:00');
  const todayKey = dateKey(today);

  const navigate = (delta: number) => {
    if (viewMode === 'week') {
      const d = new Date(selectedDayKey + 'T12:00:00');
      d.setDate(d.getDate() + delta * 7);
      setSelectedDayKey(dateKey(d));
      setCursorDate(new Date(d.getFullYear(), d.getMonth(), 1));
    } else {
      setCursorDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
    }
  };

  const jumpToToday = () => {
    const now = new Date();
    setCursorDate(new Date(now.getFullYear(), now.getMonth(), 1));
    setSelectedDayKey(dateKey(now));
  };

  const handleAssignToDay = async (sendToBufferNow: boolean) => {
    const targetId = pickPostId || unscheduledReadyPosts[0]?.id;
    const post = posts.find((p) => p.id === targetId);
    if (!post) return;

    const [hh, mm] = scheduleTime.split(':').map(Number);
    const scheduledDate = new Date(selectedDayKey + 'T00:00:00');
    scheduledDate.setHours(hh || 9, mm || 30, 0, 0);
    const iso = scheduledDate.toISOString();

    setScheduleNotice(null);

    if (post.platform === 'linkedin') {
      const guard = getLinkedInScheduleGuard(posts, scheduledDate, post.id);
      if (guard.blocked && guard.reason) {
        setScheduleNotice({
          type: 'err',
          text: guard.reason,
        });
        return;
      }
    }

    if (sendToBufferNow) {
      if (scheduledDate.getTime() < Date.now() - 30_000) {
        setScheduleNotice({
          type: 'err',
          text: 'Choose a future date and time to schedule directly in Buffer.',
        });
        return;
      }
      setScheduling(true);
      try {
        await onScheduleToBuffer(post, iso);
        setScheduleNotice({
          type: 'ok',
          text: `Scheduled in Buffer for ${scheduledDate.toLocaleString([], {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })}.`,
        });
        setPickPostId('');
      } catch (err) {
        setScheduleNotice({
          type: 'err',
          text: err instanceof Error ? err.message : 'Buffer scheduling failed.',
        });
      } finally {
        setScheduling(false);
      }
    } else {
      onUpdatePost(post.id, {
        scheduledFor: iso,
        status: post.status === 'draft' ? 'approved' : post.status,
        updatedAt: Date.now(),
      });
      setScheduleNotice({
        type: 'ok',
        text: `Planned on calendar for ${scheduledDate.toLocaleDateString([], {
          month: 'short',
          day: 'numeric',
        })} at ${scheduleTime}.`,
      });
      setPickPostId('');
    }
  };

  const handleCopy = async (post: QueuedPost) => {
    try {
      await navigator.clipboard.writeText(post.content);
      setCopiedId(post.id);
      setTimeout(() => setCopiedId((curr) => (curr === post.id ? null : curr)), 1500);
    } catch {
      // Ignore clipboard errors
    }
  };

  const monthHeading = cursorDate.toLocaleDateString([], { month: 'long', year: 'numeric' });

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      {/* Left/Main Calendar Grid */}
      <div className="xl:col-span-8 bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl overflow-hidden">
        {/* Calendar Top Toolbar */}
        <div className="px-5 py-4 border-b border-black/[0.06] dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h3 className="font-display text-base font-bold text-[#1D1D1F] dark:text-[#F5F5F7] tracking-tight">
              {monthHeading}
            </h3>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => navigate(-1)}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                aria-label="Previous period"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={jumpToToday}
                className="px-2.5 py-1 rounded-lg text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => navigate(1)}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                aria-label="Next period"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="inline-flex p-0.5 rounded-lg bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.06] dark:border-white/[0.06]">
            {(['month', 'week'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setViewMode(m)}
                className={`px-3 py-1 rounded-md text-xs font-semibold capitalize transition-all cursor-pointer ${
                  viewMode === m
                    ? 'bg-white dark:bg-[#22252E] text-[#1D1D1F] dark:text-[#F5F5F7] shadow-sm'
                    : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        {/* Weekday Headers */}
        <div className="grid grid-cols-7 border-b border-black/[0.06] dark:border-white/[0.06] bg-[#F5F5F7]/60 dark:bg-[#111318]">
          {WEEKDAYS.map((day) => (
            <div
              key={day}
              className="py-2 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73] dark:text-[#98989D]"
            >
              {day}
            </div>
          ))}
        </div>

        {/* Days Grid */}
        <div className="grid grid-cols-7 divide-x divide-y divide-black/[0.06] dark:divide-white/[0.06]">
          {calendarDays.map(({ date, inCurrentMonth }) => {
            const k = dateKey(date);
            const dayPosts = postsByDay.get(k) || [];
            const isSelected = k === selectedDayKey;
            const isToday = k === todayKey;

            return (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setSelectedDayKey(k);
                  setScheduleNotice(null);
                }}
                className={`text-left p-2 transition-colors cursor-pointer flex flex-col ${
                  viewMode === 'week' ? 'min-h-[220px]' : 'min-h-[96px]'
                } ${
                  isSelected
                    ? 'bg-[#0071E3]/[0.06] dark:bg-[#0A84FF]/[0.12] ring-1 ring-inset ring-[#0071E3]/40'
                    : inCurrentMonth
                      ? 'bg-white dark:bg-[#16181D] hover:bg-[#F5F5F7]/70 dark:hover:bg-white/[0.03]'
                      : 'bg-[#F5F5F7]/40 dark:bg-[#0B0C10]/50 text-[#86868B]'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span
                    className={`font-mono text-xs tabular-nums w-6 h-6 rounded-full flex items-center justify-center ${
                      isToday
                        ? 'bg-[#0071E3] dark:bg-[#0A84FF] text-white font-bold'
                        : inCurrentMonth
                          ? 'text-[#1D1D1F] dark:text-[#F5F5F7] font-medium'
                          : 'text-[#86868B]'
                    }`}
                  >
                    {date.getDate()}
                  </span>
                  {dayPosts.length > 0 && (
                    <span className="font-mono text-[10px] text-[#6E6E73] dark:text-[#98989D] tabular-nums">
                      {dayPosts.length}
                    </span>
                  )}
                </div>

                <div className="space-y-1 flex-1 overflow-hidden">
                  {dayPosts.slice(0, viewMode === 'week' ? 6 : 3).map((post) => (
                    <div
                      key={post.id}
                      className="px-1.5 py-0.5 rounded bg-[#F5F5F7] dark:bg-[#22252E] border border-black/[0.06] dark:border-white/[0.08] text-[10.5px] leading-tight truncate text-[#1D1D1F] dark:text-[#F5F5F7]"
                    >
                      <span className="font-semibold mr-1">{PLATFORM_SHORT[post.platform]}</span>
                      <span className="text-[#6E6E73] dark:text-[#98989D]">
                        {post.articleTitle}
                      </span>
                    </div>
                  ))}
                  {dayPosts.length > (viewMode === 'week' ? 6 : 3) && (
                    <div className="text-[10px] font-medium text-[#0071E3] dark:text-[#0A84FF] pl-1 tabular-nums">
                      +{dayPosts.length - (viewMode === 'week' ? 6 : 3)} more
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right Inspector: Selected Day Detail & Quick Scheduler */}
      <aside className="xl:col-span-4 bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl p-5 space-y-5">
        <div className="flex items-start justify-between gap-2 pb-3 border-b border-black/[0.06] dark:border-white/[0.06]">
          <div>
            <div className="flex items-center gap-1.5 text-xs text-[#6E6E73] dark:text-[#98989D] mb-0.5">
              <CalendarIcon className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" />
              <span>Selected Day</span>
            </div>
            <h4 className="font-display text-base font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
              {selectedDayDate.toLocaleDateString([], {
                weekday: 'long',
                month: 'short',
                day: 'numeric',
              })}
            </h4>
          </div>
          <span className="font-mono text-xs text-[#6E6E73] dark:text-[#98989D] tabular-nums">
            {selectedDayPosts.length} {selectedDayPosts.length === 1 ? 'post' : 'posts'}
          </span>
        </div>

        {/* Quick Schedule Post Onto Selected Day */}
        {unscheduledReadyPosts.length > 0 && (
          <div className="p-3.5 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.06] dark:border-white/[0.06] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73] dark:text-[#98989D]">
                Schedule Onto This Day
              </p>
              <button
                type="button"
                onClick={() => {
                  const slot = suggestNextLinkedInSlot(posts, pickPostId || undefined);
                  setSelectedDayKey(dateKey(slot.date));
                  setCursorDate(new Date(slot.date.getFullYear(), slot.date.getMonth(), 1));
                  setScheduleTime('09:00');
                  setScheduleNotice(null);
                }}
                className="text-[11px] font-semibold text-[#0071E3] dark:text-[#0A84FF] hover:underline cursor-pointer whitespace-nowrap"
              >
                Next Tue/Wed/Thu
              </button>
            </div>
            <select
              value={pickPostId || unscheduledReadyPosts[0]?.id || ''}
              onChange={(e) => setPickPostId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3]"
            >
              {unscheduledReadyPosts.map((p) => (
                <option key={p.id} value={p.id}>
                  [{PLATFORM_SHORT[p.platform]}] {p.articleTitle.slice(0, 56)}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1]">
                <Clock className="w-3.5 h-3.5 text-[#6E6E73]" />
                <input
                  type="time"
                  value={scheduleTime}
                  onChange={(e) => setScheduleTime(e.target.value)}
                  className="bg-transparent text-xs font-mono text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none"
                />
              </div>

              {bufferConfigured && bufferChannels.length > 0 ? (
                <button
                  type="button"
                  onClick={() => handleAssignToDay(true)}
                  disabled={scheduling}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  {scheduling ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  Schedule in Buffer
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleAssignToDay(false)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#1D1D1F] hover:bg-black dark:bg-[#F5F5F7] dark:text-[#1D1D1F] text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <CalendarIcon className="w-3.5 h-3.5" />
                  Plan on Calendar
                </button>
              )}
            </div>

            {scheduleNotice && (
              <div
                className={`text-xs flex items-start gap-1.5 ${
                  scheduleNotice.type === 'ok'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {scheduleNotice.type === 'ok' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                )}
                <span>{scheduleNotice.text}</span>
              </div>
            )}
          </div>
        )}

        {/* Selected Day Post List */}
        {selectedDayPosts.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm font-medium text-[#1D1D1F] dark:text-[#F5F5F7] mb-1">
              No posts scheduled for this date
            </p>
            <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
              Pick another day on the grid or assign an approved draft above.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {selectedDayPosts.map((post) => {
              const dt = getPostDate(post);
              return (
                <div
                  key={post.id}
                  className="p-3.5 rounded-xl bg-[#F5F5F7]/70 dark:bg-[#0B0C10]/80 border border-black/[0.06] dark:border-white/[0.06] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {PLATFORM_SHORT[post.platform]}
                      </span>
                      <span aria-hidden="true" className="text-[#86868B]">·</span>
                      <span className="capitalize text-[#6E6E73] dark:text-[#98989D]">
                        {post.status}
                      </span>
                      <span aria-hidden="true" className="text-[#86868B]">·</span>
                      <span className="font-mono text-[11px] text-[#6E6E73] dark:text-[#98989D] tabular-nums">
                        {dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopy(post)}
                        className="p-1 text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white cursor-pointer"
                        title="Copy text"
                      >
                        {copiedId === post.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(post.id)}
                        className="p-1 text-[#6E6E73] hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                        title="Delete post"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] line-clamp-1">
                    {post.articleTitle}
                  </p>
                  <p className="text-xs text-[#515154] dark:text-[#A1A1A6] leading-relaxed whitespace-pre-wrap line-clamp-4">
                    {post.content}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </aside>
    </div>
  );
};

export default ContentCalendar;
