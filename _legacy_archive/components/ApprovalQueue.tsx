import React, { useState, useMemo } from 'react';
import {
  BufferChannel,
  BufferPublishMode,
  QueuedPost,
  QueueStatus,
  UserSettings,
} from '../types';
import ContentCalendar from './ContentCalendar';
import PlatformGateBar from './PlatformGateBar';
import InlineVisualStudio from './InlineVisualStudio';
import { CarouselStudioSeed } from './CarouselPdfStudioModal';
import {
  buildDefaultFirstComment,
  buildQueueMarkdown,
  downloadTextFile,
} from '../utils/platformGates';
import {
  getLinkedInScheduleGuard,
  suggestNextLinkedInSlot,
} from '../utils/accountWarmup';
import {
  CheckCircle2,
  Copy,
  Trash2,
  Download,
  ExternalLink,
  Send,
  Clock,
  RefreshCw,
  Calendar,
  List,
  Zap,
  AlertTriangle,
  Loader2,
  Image as ImageIcon,
  Check,
  Radio,
  Presentation,
  FileText,
} from 'lucide-react';

interface ApprovalQueueProps {
  posts: QueuedPost[];
  settings: UserSettings;
  bufferConfigured: boolean;
  bufferChannels: BufferChannel[];
  bufferAccountEmail?: string;
  bufferLoading: boolean;
  bufferError: string | null;
  onRefreshBuffer: () => void;
  onUpdateContent: (id: string, content: string) => void;
  onUpdateStatus: (id: string, status: QueueStatus) => void;
  onUpdatePost: (id: string, patch: Partial<QueuedPost>) => void;
  onDelete: (id: string) => void;
  onOpenCarouselStudio: (seed: CarouselStudioSeed) => void;
}

const PLATFORM_LABELS: Record<QueuedPost['platform'], string> = {
  x: 'X (Twitter)',
  threads: 'Threads',
  linkedin: 'LinkedIn',
};

const STATUS_LABELS: Record<QueueStatus, { label: string; color: string }> = {
  draft: { label: 'Draft', color: 'text-amber-700 dark:text-amber-400' },
  approved: { label: 'Approved', color: 'text-emerald-700 dark:text-emerald-400' },
  scheduled: { label: 'Scheduled in Buffer', color: 'text-[#0071E3] dark:text-[#0A84FF]' },
  published: { label: 'Published', color: 'text-[#6E6E73] dark:text-[#98989D]' },
};

function toLocalDateTimeValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getDefaultScheduleValue(): string {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
  return toLocalDateTimeValue(d);
}

function getPresetScheduleValue(preset: '1h' | 'tomorrow9' | 'tomorrow18'): string {
  const now = new Date();
  if (preset === '1h') {
    const d = new Date(now.getTime() + 60 * 60 * 1000);
    d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
    return toLocalDateTimeValue(d);
  }
  const d = new Date(now);
  d.setDate(d.getDate() + 1);
  d.setHours(preset === 'tomorrow9' ? 9 : 18, 0, 0, 0);
  return toLocalDateTimeValue(d);
}

function formatReadableSchedule(iso?: string): string {
  if (!iso) return 'Next open Buffer slot';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'Scheduled';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const ApprovalQueue: React.FC<ApprovalQueueProps> = ({
  posts,
  settings,
  bufferConfigured,
  bufferChannels,
  bufferAccountEmail,
  bufferLoading,
  bufferError,
  onRefreshBuffer,
  onUpdateContent,
  onUpdateStatus,
  onUpdatePost,
  onDelete,
  onOpenCarouselStudio,
}) => {
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
  const [statusFilter, setStatusFilter] = useState<'all' | QueueStatus>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [openVisualPostId, setOpenVisualPostId] = useState<string | null>(null);

  const [modeByPost, setModeByPost] = useState<Record<string, BufferPublishMode>>({});
  const [scheduleByPost, setScheduleByPost] = useState<Record<string, string>>({});
  const [channelByPost, setChannelByPost] = useState<Record<string, string>>({});
  const [attachImageByPost, setAttachImageByPost] = useState<Record<string, boolean>>({});
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [errorByPost, setErrorByPost] = useState<Record<string, string>>({});
  const [successByPost, setSuccessByPost] = useState<Record<string, string>>({});

  const [isBatchPublishing, setIsBatchPublishing] = useState<boolean>(false);
  const [batchFeedback, setBatchFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showSetupGuide, setShowSetupGuide] = useState<boolean>(false);

  const counts = useMemo(
    () => ({
      all: posts.length,
      draft: posts.filter((p) => p.status === 'draft').length,
      approved: posts.filter((p) => p.status === 'approved').length,
      scheduled: posts.filter((p) => p.status === 'scheduled').length,
      published: posts.filter((p) => p.status === 'published').length,
    }),
    [posts]
  );

  const filteredPosts = useMemo(() => {
    if (statusFilter === 'all') return posts;
    return posts.filter((p) => p.status === statusFilter);
  }, [posts, statusFilter]);

  const approvedPosts = useMemo(
    () => posts.filter((p) => p.status === 'approved'),
    [posts]
  );

  const getDefaultChannelForPost = (post: QueuedPost): BufferChannel | undefined => {
    if (channelByPost[post.id]) {
      const explicit = bufferChannels.find((c) => c.id === channelByPost[post.id]);
      if (explicit) return explicit;
    }
    if (post.bufferChannelId) {
      const existing = bufferChannels.find((c) => c.id === post.bufferChannelId);
      if (existing) return existing;
    }
    return bufferChannels.find((c) => c.normalizedPlatform === post.platform);
  };

  const handleCopy = async (post: QueuedPost) => {
    try {
      await navigator.clipboard.writeText(post.content);
      setCopiedId(post.id);
      setTimeout(() => setCopiedId((curr) => (curr === post.id ? null : curr)), 1500);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const getLinkedInCadenceStatus = (post: QueuedPost, mode: BufferPublishMode) => {
    if (post.platform !== 'linkedin') return { blocked: false, reason: null, weeklyCount: 0 };
    const targetMs =
      mode === 'shareNow'
        ? Date.now()
        : mode === 'customScheduled'
          ? new Date(scheduleByPost[post.id] || getDefaultScheduleValue()).getTime()
          : post.scheduledFor
            ? new Date(post.scheduledFor).getTime()
            : Date.now();
    if (!Number.isFinite(targetMs)) return { blocked: false, reason: null, weeklyCount: 0 };
    return getLinkedInScheduleGuard(posts, new Date(targetMs), post.id);
  };

  const scheduleSingleToBuffer = async (
    post: QueuedPost,
    overrideMode?: BufferPublishMode,
    overrideDueAtIso?: string
  ) => {
    const mode: BufferPublishMode = overrideMode || modeByPost[post.id] || 'addToQueue';
    const selectedChannel = getDefaultChannelForPost(post);

    if (!bufferConfigured) {
      throw new Error('Add BUFFER_API_KEY in Settings → Secrets, then click Refresh Channels.');
    }
    if (!selectedChannel) {
      throw new Error(`No connected Buffer channel matches ${PLATFORM_LABELS[post.platform]}.`);
    }

    let dueAtIso = overrideDueAtIso;
    if (mode === 'customScheduled' && !dueAtIso) {
      const localVal = scheduleByPost[post.id] || getDefaultScheduleValue();
      const parsed = new Date(localVal);
      if (isNaN(parsed.getTime()) || parsed.getTime() < Date.now() - 30_000) {
        throw new Error('Pick a future date and time to schedule this post.');
      }
      dueAtIso = parsed.toISOString();
    }

    if (post.platform === 'linkedin') {
      const targetDate = dueAtIso ? new Date(dueAtIso) : new Date();
      const guard = getLinkedInScheduleGuard(posts, targetDate, post.id);
      if (guard.blocked && guard.reason) {
        throw new Error(guard.reason);
      }
    }

    const includeImage = Boolean(attachImageByPost[post.id] && post.heroImage);
    const res = await fetch('/api/buffer/publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channelId: selectedChannel.id,
        platform: post.platform,
        text: post.content,
        mode,
        dueAt: dueAtIso,
        imageUrl: includeImage ? post.heroImage : undefined,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || `Buffer publish failed (HTTP ${res.status})`);
    }

    const nextStatus: QueueStatus = mode === 'shareNow' ? 'published' : 'scheduled';
    onUpdatePost(post.id, {
      status: nextStatus,
      bufferPostId: data.postId,
      bufferChannelId: data.channelId || selectedChannel.id,
      bufferChannelName: data.channelName || selectedChannel.name,
      scheduledFor: data.dueAt || dueAtIso,
      publishedAt: mode === 'shareNow' ? Date.now() : undefined,
      updatedAt: Date.now(),
    });

    return {
      mode,
      channelName: selectedChannel.name,
      dueAt: data.dueAt || dueAtIso,
    };
  };

  const handlePublishSingle = async (post: QueuedPost) => {
    setErrorByPost((prev) => ({ ...prev, [post.id]: '' }));
    setSuccessByPost((prev) => ({ ...prev, [post.id]: '' }));
    setPublishingId(post.id);
    try {
      const result = await scheduleSingleToBuffer(post);
      setSuccessByPost((prev) => ({
        ...prev,
        [post.id]:
          result.mode === 'shareNow'
            ? `Published now to ${result.channelName}`
            : result.mode === 'customScheduled'
              ? `Scheduled on ${result.channelName} for ${formatReadableSchedule(result.dueAt)}`
              : `Added to Buffer Queue on ${result.channelName}`,
      }));
    } catch (err) {
      setErrorByPost((prev) => ({
        ...prev,
        [post.id]: err instanceof Error ? err.message : 'Failed to send to Buffer.',
      }));
    } finally {
      setPublishingId(null);
    }
  };

  const handleBatchQueueApproved = async () => {
    if (approvedPosts.length === 0 || isBatchPublishing) return;
    setIsBatchPublishing(true);
    setBatchFeedback(null);

    try {
      const simulatedPosts = [...posts];
      const payloadPosts: {
        id: string;
        platform: QueuedPost['platform'];
        channelId?: string;
        content: string;
        mode: BufferPublishMode;
        dueAt?: string;
        includeImage: boolean;
        heroImage?: string;
      }[] = [];
      let blockedLinkedInCount = 0;

      for (const p of approvedPosts.slice(0, 30)) {
        const mode: BufferPublishMode = modeByPost[p.id] || 'addToQueue';
        const ch = getDefaultChannelForPost(p);
        let dueAtIso: string | undefined;
        if (mode === 'customScheduled' && scheduleByPost[p.id]) {
          const parsed = new Date(scheduleByPost[p.id]);
          if (!isNaN(parsed.getTime())) dueAtIso = parsed.toISOString();
        } else if (p.scheduledFor && mode === 'addToQueue') {
          dueAtIso = p.scheduledFor;
        }

        if (p.platform === 'linkedin') {
          const guard = getLinkedInScheduleGuard(
            simulatedPosts,
            dueAtIso ? new Date(dueAtIso) : new Date(),
            p.id
          );
          if (guard.blocked && guard.reason) {
            blockedLinkedInCount += 1;
            setErrorByPost((prev) => ({ ...prev, [p.id]: guard.reason as string }));
            continue;
          }
          simulatedPosts.push({
            ...p,
            status: 'scheduled',
            scheduledFor: dueAtIso || new Date().toISOString(),
          });
        }

        payloadPosts.push({
          id: p.id,
          platform: p.platform,
          channelId: ch?.id,
          content: p.content,
          mode,
          dueAt: dueAtIso,
          includeImage: Boolean(attachImageByPost[p.id] && p.heroImage),
          heroImage: p.heroImage,
        });
      }

      if (payloadPosts.length === 0) {
        setBatchFeedback({
          type: 'error',
          text:
            blockedLinkedInCount > 0
              ? 'LinkedIn posts were blocked by the 24h / 3-per-week Cadence Cap. Use "Next Tue/Wed/Thu Slot" to space them out.'
              : 'No eligible approved posts to queue.',
        });
        return;
      }

      const res = await fetch('/api/buffer/publish-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ posts: payloadPosts }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Batch publish failed (HTTP ${res.status})`);
      }

      const results = Array.isArray(data.results) ? data.results : [];
      let succeeded = 0;
      let failed = 0;

      for (const item of results) {
        if (item.success) {
          succeeded += 1;
          const origMode = modeByPost[item.id] || 'addToQueue';
          onUpdatePost(item.id, {
            status: origMode === 'shareNow' ? 'published' : 'scheduled',
            bufferPostId: item.postId,
            bufferChannelId: item.channelId,
            bufferChannelName: item.channelName,
            scheduledFor: item.dueAt,
            publishedAt: origMode === 'shareNow' ? Date.now() : undefined,
            updatedAt: Date.now(),
          });
        } else {
          failed += 1;
          setErrorByPost((prev) => ({
            ...prev,
            [item.id]: item.error || 'Failed to queue in Buffer.',
          }));
        }
      }

      setBatchFeedback({
        type: failed === 0 ? 'success' : 'error',
        text:
          failed === 0
            ? `Sent ${succeeded} approved post${succeeded === 1 ? '' : 's'} to Buffer.`
            : `Sent ${succeeded} post${succeeded === 1 ? '' : 's'} to Buffer; ${failed} failed (check individual cards).`,
      });
    } catch (err) {
      setBatchFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Batch publish failed.',
      });
    } finally {
      setIsBatchPublishing(false);
    }
  };

  const handleExportApprovedCSV = () => {
    const exportList = counts.approved > 0 ? posts.filter((p) => p.status === 'approved') : filteredPosts;
    if (exportList.length === 0) return;

    const headers = ['Topic', 'Platform', 'Status', 'Tone', 'Scheduled For', 'Source Title', 'Source URL', 'Post Content'];
    const rows = [headers.join(',')];
    exportList.forEach((p) => {
      rows.push(
        [
          `"${(p.topic || 'General').replace(/"/g, '""')}"`,
          PLATFORM_LABELS[p.platform],
          p.status,
          p.version,
          `"${(p.scheduledFor || '').replace(/"/g, '""')}"`,
          `"${p.articleTitle.replace(/"/g, '""')}"`,
          `"${p.articleUrl.replace(/"/g, '""')}"`,
          `"${p.content.replace(/"/g, '""')}"`,
        ].join(',')
      );
    });

    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `publishing-queue-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header + View Switcher */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D] mb-1 tabular-nums">
            {counts.all} total · {counts.approved} approved · {counts.scheduled} scheduled
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1D1D1F] dark:text-[#F5F5F7] tracking-tight">
            Publishing Queue & Calendar
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Segmented List / Calendar Toggle */}
          <div className="inline-flex p-1 rounded-xl bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.09]">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F]'
                  : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              Queue List
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'calendar'
                  ? 'bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F]'
                  : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              Calendar
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportApprovedCSV}
            disabled={posts.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-black/[0.09] dark:border-white/[0.12] bg-white dark:bg-[#16181D] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-black/[0.2] dark:hover:border-white/[0.22] transition-colors cursor-pointer disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>

          <button
            type="button"
            onClick={() =>
              downloadTextFile(
                `publishing-queue-${new Date().toISOString().slice(0, 10)}.md`,
                buildQueueMarkdown(filteredPosts.length > 0 ? filteredPosts : posts)
              )
            }
            disabled={posts.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-black/[0.09] dark:border-white/[0.12] bg-white dark:bg-[#16181D] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-black/[0.2] dark:hover:border-white/[0.22] transition-colors cursor-pointer disabled:opacity-40"
          >
            <FileText className="w-3.5 h-3.5" />
            Export .md
          </button>

          {bufferConfigured && approvedPosts.length > 0 && (
            <button
              type="button"
              onClick={handleBatchQueueApproved}
              disabled={isBatchPublishing}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {isBatchPublishing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              Send {Math.min(approvedPosts.length, 30)} Approved to Buffer
            </button>
          )}
        </div>
      </div>

      {/* Compact Buffer Connection Strip */}
      <div className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <Radio
            className={`w-4 h-4 shrink-0 mt-0.5 sm:mt-0 ${
              bufferConfigured ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#6E6E73]'
            }`}
          />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              {bufferConfigured
                ? `Buffer Connected${bufferAccountEmail ? ` · ${bufferAccountEmail}` : ''}`
                : 'Buffer Publishing Ready to Connect'}
            </p>
            <p className="text-xs text-[#6E6E73] dark:text-[#98989D] truncate">
              {bufferConfigured
                ? bufferChannels.length > 0
                  ? `${bufferChannels.length} connected channels: ${bufferChannels.map((c) => c.name).join(' · ')}`
                  : 'Connected, but no channels found in Buffer yet.'
                : 'Add BUFFER_API_KEY in Settings → Secrets to push posts directly to X, Threads, and LinkedIn.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!bufferConfigured && (
            <button
              type="button"
              onClick={() => setShowSetupGuide((v) => !v)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-[#0071E3] dark:text-[#0A84FF] hover:bg-[#0071E3]/10 transition-colors cursor-pointer"
            >
              {showSetupGuide ? 'Hide Guide' : 'Setup Steps'}
            </button>
          )}
          <button
            type="button"
            onClick={onRefreshBuffer}
            disabled={bufferLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/[0.09] dark:border-white/[0.12] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-black/[0.03] dark:hover:bg-white/[0.05] transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${bufferLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {showSetupGuide && !bufferConfigured && (
        <div className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl p-5 text-xs text-[#515154] dark:text-[#A1A1A6] space-y-2">
          <p className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
            Connect Buffer in 60 seconds:
          </p>
          <ol className="list-decimal list-inside space-y-1">
            <li>Create a free account at buffer.com and connect your X, Threads, or LinkedIn profile.</li>
            <li>Generate a personal API token from Buffer Publish API settings.</li>
            <li>Add <code className="font-mono text-[#1D1D1F] dark:text-[#F5F5F7]">BUFFER_API_KEY</code> in Settings → Secrets (never pasted into the browser), then click Refresh above.</li>
          </ol>
        </div>
      )}

      {bufferError && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{bufferError}</span>
        </div>
      )}

      {batchFeedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center gap-2 ${
            batchFeedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50 text-emerald-700 dark:text-emerald-300'
              : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-300'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{batchFeedback.text}</span>
        </div>
      )}

      {/* CALENDAR VIEW */}
      {viewMode === 'calendar' ? (
        <ContentCalendar
          posts={posts}
          bufferConfigured={bufferConfigured}
          bufferChannels={bufferChannels}
          onUpdatePost={onUpdatePost}
          onDelete={onDelete}
          onScheduleToBuffer={async (post, iso) => {
            await scheduleSingleToBuffer(post, 'customScheduled', iso);
          }}
        />
      ) : (
        /* QUEUE LIST VIEW */
        <div className="space-y-4">
          {/* Clean Filter Tabs */}
          <div className="flex flex-wrap items-center gap-4 border-b border-black/[0.07] dark:border-white/[0.08]">
            {(['all', 'draft', 'approved', 'scheduled', 'published'] as const).map((st) => {
              const active = statusFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`pb-2.5 text-xs font-semibold capitalize border-b-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-[#0071E3] dark:border-[#0A84FF] text-[#1D1D1F] dark:text-[#F5F5F7]'
                      : 'border-transparent text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
                  }`}
                >
                  {st}{' '}
                  <span className="font-mono text-[11px] opacity-70 tabular-nums">
                    ({counts[st]})
                  </span>
                </button>
              );
            })}
          </div>

          {filteredPosts.length === 0 ? (
            <div className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl p-12 text-center">
              <p className="font-display text-base font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] mb-1">
                No posts in this view yet
              </p>
              <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
                Draft a post from any story, run Multi-Select Synthesis, or dispatch your 5-role Editorial Crew.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredPosts.map((post) => {
                const mode = modeByPost[post.id] || 'addToQueue';
                const selectedChannel = getDefaultChannelForPost(post);
                const isPublishing = publishingId === post.id;
                const statusInfo = STATUS_LABELS[post.status];

                return (
                  <article
                    key={post.id}
                    className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl p-5 space-y-4 shadow-[0_1px_4px_rgba(0,0,0,0.02)]"
                  >
                    {/* Top Typographic Metadata Row (Zero Pills) */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                          {PLATFORM_LABELS[post.platform]}
                        </span>
                        <span aria-hidden="true" className="text-[#86868B]">·</span>
                        <span className={`font-semibold ${statusInfo.color}`}>
                          {statusInfo.label}
                        </span>
                        {post.topic && (
                          <>
                            <span aria-hidden="true" className="text-[#86868B]">·</span>
                            <span className="text-[#6E6E73] dark:text-[#98989D]">{post.topic}</span>
                          </>
                        )}
                        {post.agentScore !== undefined && (
                          <>
                            <span aria-hidden="true" className="text-[#86868B]">·</span>
                            <span className="font-mono text-[#6E6E73] dark:text-[#98989D] tabular-nums">
                              Audit {post.agentScore}/100
                            </span>
                          </>
                        )}
                        {post.scheduledFor && (
                          <>
                            <span aria-hidden="true" className="text-[#86868B]">·</span>
                            <span className="font-mono text-[#0071E3] dark:text-[#0A84FF] tabular-nums">
                              {formatReadableSchedule(post.scheduledFor)}
                            </span>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {post.status === 'draft' && (
                          <button
                            type="button"
                            onClick={() => onUpdateStatus(post.id, 'approved')}
                            className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                          >
                            Approve
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopy(post)}
                          className="p-1.5 rounded-lg text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                          title="Copy content"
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
                          className="p-1.5 rounded-lg text-[#6E6E73] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                          title="Remove from queue"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Source Reference */}
                    <div className="flex items-center justify-between gap-2 text-xs text-[#6E6E73] dark:text-[#98989D]">
                      <span className="truncate">
                        {post.source} — <strong className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{post.articleTitle}</strong>
                      </span>
                      {post.articleUrl && (
                        <a
                          href={post.articleUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#0071E3] dark:text-[#0A84FF] hover:underline shrink-0"
                        >
                          Source
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>

                    {/* Editable Post Body */}
                    <textarea
                      value={post.content}
                      onChange={(e) => onUpdateContent(post.id, e.target.value)}
                      rows={Math.max(4, Math.min(10, post.content.split('\n').length + 1))}
                      className="w-full p-3.5 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.07] dark:border-white/[0.08] text-[14px] leading-relaxed text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3] dark:focus:border-[#0A84FF] resize-y"
                    />

                    {/* Inline Platform Gate Check & First-Comment / Self-Reply Kit */}
                    <PlatformGateBar
                      platform={post.platform}
                      content={post.content}
                      customBannedPhrases={settings.brandVoice?.bannedPhrases}
                      voiceRegister={settings.brandVoice?.voiceRegister}
                      firstComment={
                        post.firstComment ??
                        buildDefaultFirstComment(
                          post.platform,
                          post.source,
                          post.articleUrl,
                          post.synthesisSources
                        )
                      }
                      onChangeFirstComment={(val) => onUpdatePost(post.id, { firstComment: val })}
                      threadsTopicTag={post.threadsTopicTag}
                      onChangeThreadsTopicTag={(val) => onUpdatePost(post.id, { threadsTopicTag: val })}
                      compact
                    />

                    {/* Inline Creative Studio Actions (Visual Card, Motion Video, LinkedIn PDF Carousel) */}
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenVisualPostId((curr) => (curr === post.id ? null : post.id))
                        }
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          openVisualPostId === post.id
                            ? 'bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F] border-transparent'
                            : 'bg-[#F5F5F7] dark:bg-[#0B0C10] border-black/[0.08] dark:border-white/[0.1] text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3]'
                        }`}
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        {openVisualPostId === post.id ? 'Hide Visual Studio' : 'Visual Card & Motion Video'}
                      </button>

                      {post.platform === 'linkedin' &&
                        (Boolean(post.carouselDocumentTitle) || post.version === 'Carousel Companion') && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenCarouselStudio({
                                title: post.articleTitle,
                                source: post.source,
                                url: post.articleUrl,
                                draftContent: post.content,
                                topic: post.topic,
                                heroImage: post.heroImage,
                                mode: post.topic === 'Weekend AI Deep Dive' ? 'concept' : 'news',
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#0071E3]/40 dark:border-[#0A84FF]/40 bg-[#0071E3]/[0.06] dark:bg-[#0A84FF]/10 text-[#0071E3] dark:text-[#5AC8FA] hover:bg-[#0071E3]/15 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Presentation className="w-3.5 h-3.5" />
                            Reopen Carousel Studio
                          </button>
                        )}
                    </div>

                    {openVisualPostId === post.id && (
                      <InlineVisualStudio
                        title={post.articleTitle}
                        source={post.source}
                        draftContent={post.content}
                        platform={post.platform}
                        settings={settings}
                      />
                    )}

                    {/* Buffer Scheduling Controls */}
                    <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {bufferChannels.length > 0 && (
                          <select
                            value={selectedChannel?.id || ''}
                            onChange={(e) =>
                              setChannelByPost((prev) => ({ ...prev, [post.id]: e.target.value }))
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7]"
                          >
                            {bufferChannels.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name} ({c.service})
                              </option>
                            ))}
                          </select>
                        )}

                        <div className="inline-flex p-0.5 rounded-lg bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.06] dark:border-white/[0.06]">
                          {(
                            [
                              { id: 'addToQueue', label: 'Queue', icon: Clock },
                              { id: 'shareNow', label: 'Now', icon: Zap },
                              { id: 'customScheduled', label: 'Schedule', icon: Calendar },
                            ] as const
                          ).map((opt) => {
                            const Icon = opt.icon;
                            const active = mode === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  setModeByPost((prev) => ({ ...prev, [post.id]: opt.id }))
                                }
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                                  active
                                    ? 'bg-white dark:bg-[#22252E] text-[#1D1D1F] dark:text-[#F5F5F7] shadow-sm'
                                    : 'text-[#6E6E73] dark:text-[#98989D]'
                                }`}
                              >
                                <Icon className="w-3 h-3" />
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>

                        {mode === 'customScheduled' && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              type="datetime-local"
                              value={scheduleByPost[post.id] || getDefaultScheduleValue()}
                              onChange={(e) =>
                                setScheduleByPost((prev) => ({ ...prev, [post.id]: e.target.value }))
                              }
                              className="px-2.5 py-1 rounded-lg bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] font-mono text-[11px] text-[#1D1D1F] dark:text-[#F5F5F7]"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setScheduleByPost((prev) => ({
                                  ...prev,
                                  [post.id]: getPresetScheduleValue('1h'),
                                }))
                              }
                              className="px-2 py-1 rounded-md text-[11px] text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer"
                            >
                              +1h
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setScheduleByPost((prev) => ({
                                  ...prev,
                                  [post.id]: getPresetScheduleValue('tomorrow9'),
                                }))
                              }
                              className="px-2 py-1 rounded-md text-[11px] text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer"
                            >
                              Tmrw 9am
                            </button>
                          </div>
                        )}

                        {post.platform === 'linkedin' && (
                          <button
                            type="button"
                            onClick={() => {
                              const slot = suggestNextLinkedInSlot(posts, post.id);
                              setModeByPost((prev) => ({ ...prev, [post.id]: 'customScheduled' }));
                              setScheduleByPost((prev) => ({
                                ...prev,
                                [post.id]: slot.localDateTimeValue,
                              }));
                              setErrorByPost((prev) => ({ ...prev, [post.id]: '' }));
                            }}
                            className="px-2.5 py-1 rounded-lg border border-[#0071E3]/30 dark:border-[#0A84FF]/35 text-[11px] font-semibold text-[#0071E3] dark:text-[#5AC8FA] hover:bg-[#0071E3]/10 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            Next Tue/Wed/Thu Slot
                          </button>
                        )}

                        {post.heroImage && (
                          <label className="inline-flex items-center gap-1.5 text-xs text-[#6E6E73] dark:text-[#98989D] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(attachImageByPost[post.id])}
                              onChange={(e) =>
                                setAttachImageByPost((prev) => ({
                                  ...prev,
                                  [post.id]: e.target.checked,
                                }))
                              }
                              className="rounded accent-[#0071E3]"
                            />
                            <ImageIcon className="w-3.5 h-3.5" />
                            <span>Image</span>
                          </label>
                        )}
                      </div>

                      {(() => {
                        const cadence = !post.bufferPostId
                          ? getLinkedInCadenceStatus(post, mode)
                          : { blocked: false, reason: null, weeklyCount: 0 };
                        return (
                          <button
                            type="button"
                            onClick={() => handlePublishSingle(post)}
                            disabled={isPublishing || cadence.blocked}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45"
                          >
                            {isPublishing ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Send className="w-3.5 h-3.5" />
                            )}
                            {mode === 'shareNow'
                              ? 'Publish Now'
                              : mode === 'customScheduled'
                                ? 'Schedule in Buffer'
                                : 'Add to Buffer Queue'}
                          </button>
                        );
                      })()}
                    </div>

                    {(() => {
                      const cadence = !post.bufferPostId ? getLinkedInCadenceStatus(post, mode) : null;
                      if (!cadence?.blocked || !cadence.reason) return null;
                      return (
                        <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-1.5 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          {cadence.reason}
                        </p>
                      );
                    })()}

                    {errorByPost[post.id] && (
                      <p className="text-xs text-red-600 dark:text-red-400 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        {errorByPost[post.id]}
                      </p>
                    )}
                    {successByPost[post.id] && (
                      <p className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        {successByPost[post.id]}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default ApprovalQueue;
