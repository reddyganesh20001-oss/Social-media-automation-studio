'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  Link2,
  Loader2,
  Send,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_SYNTHETIC_MEDIA_DISCLOSURE,
  type CarouselBlueprint,
  type DraftStatus,
  type PlatformId,
  type WorkspaceDraftRecord,
  type WorkspaceRole,
} from '@/shared/contracts';
import {
  formatDisplayDateTimeWithTz,
  formatPublishedTimestamp,
  formatScheduledTimestamp,
  getDefaultScheduleDate,
  getLocalTimezoneLabel,
  splitDateAndTimeInputs,
  validateScheduledDateTimeParts,
} from '@/shared/scheduleUtils';
import { validateHttpUrlFormat } from '@/shared/linkValidation';
import { copyToClipboard } from '@/lib/clipboard';
import { buildAuthHeaders } from '@/lib/auth/clientAuth';
import CarouselPreviewer from './CarouselPreviewer';

interface ReviewQueueViewProps {
  drafts: WorkspaceDraftRecord[];
  activeRole: WorkspaceRole;
  brandSlug?: string;
  authToken?: string | null;
  onUpdateStatus: (
    id: string,
    status: DraftStatus,
    scheduledAtIso?: string,
    options?: { skipServerSync?: boolean }
  ) => void;
  onUpdatePost: (id: string, post: string) => void;
  onUpdateReplyLink?: (id: string, replyLink: string) => void;
  onUpdateDisclosure?: (id: string, enabled: boolean, disclosureLabel?: string) => void;
  onAddComment: (id: string, body: string) => void;
  onDeleteDraft: (id: string) => void;
  onGoToStudio: () => void;
}

const STATUS_TABS: Array<{ id: 'ALL' | DraftStatus; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'DRAFT', label: 'Draft' },
  { id: 'IN_REVIEW', label: 'In Review' },
  { id: 'APPROVED', label: 'Approved' },
  { id: 'SCHEDULED', label: 'Scheduled' },
  { id: 'PUBLISHED', label: 'Published' },
];

const PLATFORM_TABS: Array<{ id: 'all' | PlatformId; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'x', label: 'X' },
  { id: 'threads', label: 'Threads' },
  { id: 'linkedin', label: 'LinkedIn' },
];

function formatPlatformTitle(platform: PlatformId): string {
  if (platform === 'linkedin') return 'LinkedIn';
  if (platform === 'threads') return 'Threads';
  return 'X';
}

function formatStatusLabel(status: DraftStatus): string {
  if (status === 'IN_REVIEW') return 'In Review';
  if (status === 'APPROVED') return 'Approved';
  if (status === 'SCHEDULED') return 'Scheduled';
  if (status === 'PUBLISHED') return 'Published';
  return 'Draft';
}

function getPlatformCharCap(platform: PlatformId): number {
  if (platform === 'x') return 280;
  if (platform === 'threads') return 500;
  return 3000;
}

export default function ReviewQueueView({
  drafts,
  activeRole,
  brandSlug,
  authToken,
  onUpdateStatus,
  onUpdatePost,
  onUpdateReplyLink,
  onUpdateDisclosure,
  onAddComment,
  onDeleteDraft,
  onGoToStudio,
}: ReviewQueueViewProps) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | DraftStatus>('ALL');
  const [platformFilter, setPlatformFilter] = useState<'all' | PlatformId>('all');
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});
  const [activeSchedulerId, setActiveSchedulerId] = useState<string | null>(null);
  const [scheduleDateInputs, setScheduleDateInputs] = useState<Record<string, string>>({});
  const [scheduleTimeInputs, setScheduleTimeInputs] = useState<Record<string, string>>({});
  const [scheduleErrors, setScheduleErrors] = useState<Record<string, string | null>>({});
  const [editingIds, setEditingIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [publishingMode, setPublishingMode] = useState<'publish_now' | 'schedule' | null>(null);
  const [publishFeedback, setPublishFeedback] = useState<
    Record<string, { ok: boolean; text: string }>
  >({});
  const [linkChecks, setLinkChecks] = useState<
    Record<string, { checking: boolean; ok?: boolean; paywallDetected?: boolean; message?: string }>
  >({});
  const [gatedLinkPrompts, setGatedLinkPrompts] = useState<
    Record<string, { mode: 'publish_now' | 'schedule'; reason: string }>
  >({});
  const [collapsedStrips, setCollapsedStrips] = useState<Record<string, boolean>>({});
  const [expandedDeckEditors, setExpandedDeckEditors] = useState<Record<string, boolean>>({});
  const [carouselOverrides, setCarouselOverrides] = useState<Record<string, CarouselBlueprint>>(
    {}
  );

  const canApprove = activeRole === 'ADMIN' || activeRole === 'REVIEWER';
  const canSchedule = activeRole === 'ADMIN';
  const localTzLabel = useMemo(() => getLocalTimezoneLabel(), []);

  const openSchedulePicker = (draft: WorkspaceDraftRecord) => {
    const existing =
      draft.scheduledAtIso && !Number.isNaN(new Date(draft.scheduledAtIso).getTime())
        ? new Date(draft.scheduledAtIso)
        : null;
    const initialDate =
      existing && existing.getTime() > Date.now() ? existing : getDefaultScheduleDate();
    const { dateValue, timeValue } = splitDateAndTimeInputs(initialDate);

    setScheduleDateInputs((prev) => ({ ...prev, [draft.id]: dateValue }));
    setScheduleTimeInputs((prev) => ({ ...prev, [draft.id]: timeValue }));
    setScheduleErrors((prev) => ({ ...prev, [draft.id]: null }));
    setActiveSchedulerId(draft.id);
  };

  const handleCheckDraftLink = async (draftId: string, rawUrl: string) => {
    const trimmed = rawUrl.trim();
    if (!trimmed) {
      setLinkChecks((prev) => {
        const next = { ...prev };
        delete next[draftId];
        return next;
      });
      return;
    }

    const fmt = validateHttpUrlFormat(trimmed);
    if (!fmt.ok) {
      setLinkChecks((prev) => ({
        ...prev,
        [draftId]: { checking: false, ok: false, message: fmt.error },
      }));
      return;
    }

    setLinkChecks((prev) => ({
      ...prev,
      [draftId]: { checking: true },
    }));

    try {
      const res = await fetch('/api/v1/links/validate', {
        method: 'POST',
        headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ url: fmt.normalizedUrl }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        paywallDetected?: boolean;
        statusCode?: number;
        reason?: string;
        error?: string;
      } | null;

      if (!res.ok || !data) {
        throw new Error(data?.error || `Link check failed (HTTP ${res.status}).`);
      }

      setLinkChecks((prev) => ({
        ...prev,
        [draftId]: data.ok
          ? {
              checking: false,
              ok: true,
              message: `Accessible (HTTP ${data.statusCode || 200}).`,
            }
          : {
              checking: false,
              ok: false,
              paywallDetected: Boolean(data.paywallDetected),
              message: data.reason || data.error || 'Link appears gated or unreachable.',
            },
      }));
    } catch (err) {
      setLinkChecks((prev) => ({
        ...prev,
        [draftId]: {
          checking: false,
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to check link.',
        },
      }));
    }
  };

  const handleConfirmSchedule = async (
    draft: WorkspaceDraftRecord,
    confirmGatedFirstCommentLink = false
  ) => {
    const linkFmt = validateHttpUrlFormat(draft.replyLink);
    if (!linkFmt.ok) {
      setPublishFeedback((prev) => ({
        ...prev,
        [draft.id]: {
          ok: false,
          text: linkFmt.error || 'First comment link must be a valid URL.',
        },
      }));
      return;
    }

    const validation = validateScheduledDateTimeParts(
      scheduleDateInputs[draft.id],
      scheduleTimeInputs[draft.id]
    );
    if (!validation.ok) {
      setScheduleErrors((prev) => ({ ...prev, [draft.id]: validation.error }));
      return;
    }

    setScheduleErrors((prev) => ({ ...prev, [draft.id]: null }));
    setPublishingId(draft.id);
    setPublishingMode('schedule');
    setGatedLinkPrompts((prev) => {
      const next = { ...prev };
      delete next[draft.id];
      return next;
    });
    setPublishFeedback((prev) => {
      const next = { ...prev };
      delete next[draft.id];
      return next;
    });

    try {
      const res = await fetch('/api/v1/publish', {
        method: 'POST',
        headers: buildAuthHeaders(authToken, {
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          draftId: draft.id,
          carouselId: draft.carouselId,
          platform: draft.platform,
          text: draft.post,
          mode: 'schedule',
          scheduledAtIso: validation.iso,
          replyLink: linkFmt.normalizedUrl || null,
          topicTag: draft.topicTag || null,
          firstComment: draft.platform === 'linkedin' ? linkFmt.normalizedUrl || null : null,
          imageUrl: draft.imageAsset?.url || null,
          syntheticMediaDisclosure: Boolean(draft.syntheticMediaDisclosure),
          disclosureLabel: draft.disclosureLabel || DEFAULT_SYNTHETIC_MEDIA_DISCLOSURE,
          confirmGatedFirstCommentLink,
          documentTitle:
            carouselOverrides[draft.id]?.document_title || draft.carouselPack?.document_title,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        code?: string;
        error?: string;
        result?: {
          externalPostId?: string;
          status?: 'PUBLISHED' | 'SCHEDULED';
          scheduledAtIso?: string;
        };
      } | null;

      if (res.status === 422 && data?.code === 'FIRST_COMMENT_LINK_BLOCKED') {
        setGatedLinkPrompts((prev) => ({
          ...prev,
          [draft.id]: {
            mode: 'schedule',
            reason:
              data.error ||
              'First comment link appears gated or unreachable. Confirm before scheduling.',
          },
        }));
        return;
      }

      if (!res.ok || !data?.ok) {
        const message = data?.error || `Buffer schedule failed (HTTP ${res.status}).`;
        const isBufferNotConfigured =
          res.status === 400 && /buffer|credentials|channel found|missing/i.test(message);

        if (isBufferNotConfigured) {
          onUpdateStatus(draft.id, 'SCHEDULED', validation.iso);
          setActiveSchedulerId((curr) => (curr === draft.id ? null : curr));
          setPublishFeedback((prev) => ({
            ...prev,
            [draft.id]: {
              ok: true,
              text: `${formatScheduledTimestamp(validation.iso)} in workspace queue (connect Buffer in Connections for external delivery).`,
            },
          }));
          return;
        }

        throw new Error(message);
      }

      const finalScheduledIso = data.result?.scheduledAtIso || validation.iso;
      onUpdateStatus(draft.id, 'SCHEDULED', finalScheduledIso, { skipServerSync: true });
      setActiveSchedulerId((curr) => (curr === draft.id ? null : curr));
      setPublishFeedback((prev) => ({
        ...prev,
        [draft.id]: {
          ok: true,
          text: `${formatScheduledTimestamp(finalScheduledIso)} via Buffer.`,
        },
      }));
    } catch (err) {
      setPublishFeedback((prev) => ({
        ...prev,
        [draft.id]: {
          ok: false,
          text: err instanceof Error ? err.message : 'Schedule failed.',
        },
      }));
    } finally {
      setPublishingId(null);
      setPublishingMode(null);
    }
  };

  const handlePublishNow = async (
    draft: WorkspaceDraftRecord,
    confirmGatedFirstCommentLink = false
  ) => {
    const linkFmt = validateHttpUrlFormat(draft.replyLink);
    if (!linkFmt.ok) {
      setPublishFeedback((prev) => ({
        ...prev,
        [draft.id]: {
          ok: false,
          text: linkFmt.error || 'First comment link must be a valid URL.',
        },
      }));
      return;
    }

    setPublishingId(draft.id);
    setPublishingMode('publish_now');
    setGatedLinkPrompts((prev) => {
      const next = { ...prev };
      delete next[draft.id];
      return next;
    });
    setPublishFeedback((prev) => {
      const next = { ...prev };
      delete next[draft.id];
      return next;
    });

    try {
      const res = await fetch('/api/v1/publish', {
        method: 'POST',
        headers: buildAuthHeaders(authToken, {
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          draftId: draft.id,
          carouselId: draft.carouselId,
          platform: draft.platform,
          text: draft.post,
          mode: 'publish_now',
          replyLink: linkFmt.normalizedUrl || null,
          topicTag: draft.topicTag || null,
          firstComment: draft.platform === 'linkedin' ? linkFmt.normalizedUrl || null : null,
          imageUrl: draft.imageAsset?.url || null,
          syntheticMediaDisclosure: Boolean(draft.syntheticMediaDisclosure),
          disclosureLabel: draft.disclosureLabel || DEFAULT_SYNTHETIC_MEDIA_DISCLOSURE,
          confirmGatedFirstCommentLink,
          documentTitle:
            carouselOverrides[draft.id]?.document_title || draft.carouselPack?.document_title,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        code?: string;
        error?: string;
        result?: {
          externalPostId?: string;
          status?: 'PUBLISHED' | 'SCHEDULED' | 'QUEUED';
        };
      } | null;

      if (res.status === 422 && data?.code === 'FIRST_COMMENT_LINK_BLOCKED') {
        setGatedLinkPrompts((prev) => ({
          ...prev,
          [draft.id]: {
            mode: 'publish_now',
            reason:
              data.error ||
              'First comment link appears gated or unreachable. Confirm before publishing.',
          },
        }));
        return;
      }

      if (!res.ok || !data?.ok) {
        const rawErr = data?.error || `Immediate publish failed (HTTP ${res.status}).`;
        const friendly =
          res.status === 400 && /buffer|credentials|channel found|missing/i.test(rawErr)
            ? `${rawErr} Use "Mark Manually Published" if you posted outside the app.`
            : rawErr;
        throw new Error(friendly);
      }

      onUpdateStatus(draft.id, 'PUBLISHED', undefined, { skipServerSync: true });
      setActiveSchedulerId((curr) => (curr === draft.id ? null : curr));
      setPublishFeedback((prev) => ({
        ...prev,
        [draft.id]: {
          ok: true,
          text: 'Published immediately via Buffer.',
        },
      }));
    } catch (err) {
      setPublishFeedback((prev) => ({
        ...prev,
        [draft.id]: {
          ok: false,
          text: err instanceof Error ? err.message : 'Publish Now failed.',
        },
      }));
    } finally {
      setPublishingId(null);
      setPublishingMode(null);
    }
  };

  const filteredDrafts = useMemo(() => {
    return drafts.filter((d) => {
      if (statusFilter !== 'ALL' && d.status !== statusFilter) return false;
      if (platformFilter !== 'all' && d.platform !== platformFilter) return false;
      return true;
    });
  }, [drafts, statusFilter, platformFilter]);

  const handleCopy = async (id: string, text: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedId(id);
      setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1600);
    }
  };

  return (
    <div className="flex-1 bg-[var(--bg-surface)] px-4 py-4 lg:px-8 lg:py-8">
      <div className="max-w-5xl flex flex-col gap-6">
        {/* 1px-Underlined Status Filter Tabs + Quiet Channel Filter */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 shadow-[inset_0_-1px_0_0_var(--border-hairline)]">
          <div
            role="tablist"
            aria-label="Queue status filters"
            className="flex items-center gap-6 lg:gap-8 overflow-x-auto overflow-y-hidden pt-1"
          >
            {STATUS_TABS.map((tab) => {
              const count =
                tab.id === 'ALL'
                  ? drafts.length
                  : drafts.filter((d) => d.status === tab.id).length;
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatusFilter(tab.id)}
                  className={`pb-2.5 border-b-2 flex items-baseline gap-1.5 text-[12px] lg:text-[14px] font-bold studio-transition whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]'
                      : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="font-mono text-[12px] font-medium tabular-nums">{count}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-4 pb-2.5">
            {PLATFORM_TABS.map((tab) => {
              const active = platformFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPlatformFilter(tab.id)}
                  className={`text-[12px] font-bold studio-transition whitespace-nowrap cursor-pointer ${
                    active
                      ? 'text-[var(--accent-primary)] underline underline-offset-4'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Empty State */}
        {filteredDrafts.length === 0 ? (
          <section className="py-12 text-center flex flex-col items-center gap-3">
            <h3 className="font-display text-[22px] font-semibold text-[var(--ink-primary)]">
              No drafts in this stage yet
            </h3>
            <p className="text-[14px] leading-[21px] text-[var(--ink-secondary)] max-w-md">
              Stage drafts from Studio to review copy, track approvals, or publish directly.
            </p>
            <button
              type="button"
              onClick={onGoToStudio}
              className="mt-1 px-6 py-2.5 min-h-[40px] rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[14px] font-bold studio-transition cursor-pointer"
            >
              Open Studio
            </button>
          </section>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {filteredDrafts.map((draft) => {
              const statusColor =
                draft.status === 'IN_REVIEW'
                  ? 'text-[var(--accent-primary)]'
                  : draft.status === 'APPROVED' || draft.status === 'PUBLISHED'
                    ? 'text-[#1F6E4A] dark:text-[#4ADE80]'
                    : 'text-[var(--ink-secondary)]';

              const activeCarouselPack =
                draft.platform === 'linkedin' && draft.carouselPack
                  ? carouselOverrides[draft.id] || draft.carouselPack
                  : null;
              const stripOpen = !collapsedStrips[draft.id];
              const deckEditorOpen = Boolean(expandedDeckEditors[draft.id]);
              const isEditing = Boolean(editingIds[draft.id]);

              const rightMetaText =
                draft.status === 'APPROVED'
                  ? `${draft.post.length} / ${getPlatformCharCap(draft.platform)} chars`
                  : draft.status === 'SCHEDULED' && draft.scheduledAtIso
                    ? formatDisplayDateTimeWithTz(draft.scheduledAtIso)
                    : draft.status === 'PUBLISHED'
                      ? formatDisplayDateTimeWithTz(draft.publishedAtIso || draft.updatedAtIso)
                      : new Date(draft.updatedAtIso).toLocaleDateString('en-CA');

              const schedulerOpen = activeSchedulerId === draft.id;
              const livePickerPreview =
                schedulerOpen &&
                validateScheduledDateTimeParts(
                  scheduleDateInputs[draft.id],
                  scheduleTimeInputs[draft.id]
                );

              return (
                <article
                  key={draft.id}
                  className="py-6 lg:py-8 flex flex-col gap-4 studio-settle-200"
                >
                  {/* Header Metadata */}
                  <header className="flex flex-wrap items-baseline justify-between gap-3">
                    <div className="flex items-baseline gap-3 lg:gap-4 min-w-0">
                      <span className="font-sans text-[15px] leading-[22px] font-bold text-[var(--ink-primary)]">
                        {formatPlatformTitle(draft.platform)}
                      </span>
                      <span className={`text-[12px] leading-[16px] font-bold ${statusColor}`}>
                        {formatStatusLabel(draft.status)}
                      </span>
                      {draft.sourceTitle && (
                        <span className="hidden sm:inline text-[13px] text-[var(--ink-secondary)] truncate max-w-[300px]">
                          · {draft.sourceTitle}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <time className="font-mono text-[12px] leading-[16px] font-medium tabular-nums text-[var(--ink-secondary)]">
                        {rightMetaText}
                      </time>
                      <button
                        type="button"
                        onClick={() =>
                          setEditingIds((prev) => ({ ...prev, [draft.id]: !prev[draft.id] }))
                        }
                        aria-label={isEditing ? 'Finish editing' : 'Edit draft copy'}
                        title={isEditing ? 'Done editing' : 'Edit copy'}
                        className="inline-flex items-center gap-1 text-[12px] font-bold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">{isEditing ? 'Done' : 'Edit'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopy(draft.id, draft.post)}
                        aria-label="Copy draft"
                        title="Copy"
                        className="inline-flex items-center gap-1 text-[12px] font-bold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
                      >
                        {copiedId === draft.id ? (
                          <Check className="w-3.5 h-3.5 text-[#1F6E4A] dark:text-[#4ADE80]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span className="hidden sm:inline">
                          {copiedId === draft.id ? 'Copied' : 'Copy'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteDraft(draft.id)}
                        aria-label="Delete draft"
                        title="Delete"
                        className="text-[var(--ink-secondary)] hover:text-[#BA1A1A] dark:hover:text-[#F87171] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </header>

                  {/* Visible Scheduled / Published Timestamp Callout */}
                  {draft.status === 'SCHEDULED' && (
                    <div className="inline-flex items-center gap-2 self-start rounded border border-[var(--accent-primary)]/35 bg-[var(--accent-tint)] px-3 py-1.5 text-[12px] font-bold text-[var(--accent-tint-ink)]">
                      <CalendarClock className="w-4 h-4 shrink-0" />
                      <span>
                        {draft.scheduledAtIso
                          ? formatScheduledTimestamp(draft.scheduledAtIso)
                          : 'Scheduled · No timestamp set — click Reschedule'}
                      </span>
                    </div>
                  )}

                  {draft.status === 'PUBLISHED' && (
                    <div className="inline-flex items-center gap-2 self-start rounded border border-[#1F6E4A]/35 bg-[#1F6E4A]/10 px-3 py-1.5 text-[12px] font-bold text-[#1F6E4A] dark:text-[#4ADE80]">
                      <Check className="w-4 h-4 shrink-0" />
                      <span>
                        {formatPublishedTimestamp(draft.publishedAtIso || draft.updatedAtIso)}
                      </span>
                    </div>
                  )}

                  {/* Body Copy or Inline Editor */}
                  {isEditing ? (
                    <textarea
                      rows={draft.platform === 'linkedin' ? 6 : 4}
                      value={draft.post}
                      onChange={(e) => onUpdatePost(draft.id, e.target.value)}
                      aria-label="Review draft body"
                      className="w-full max-w-prose rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] p-3 text-[14px] leading-[21px] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-primary)] resize-y"
                    />
                  ) : (
                    <p className="text-[14px] leading-[21px] text-[var(--ink-primary)] max-w-prose whitespace-pre-wrap text-pretty">
                      {draft.post}
                    </p>
                  )}

                  {/* First Comment Link Inspection & Validation */}
                  {(isEditing || Boolean(draft.replyLink?.trim())) && (() => {
                    const fmt = validateHttpUrlFormat(draft.replyLink);
                    const checkState = linkChecks[draft.id];
                    return (
                      <div className="flex flex-col gap-1.5 max-w-prose rounded border border-[var(--border-hairline)] bg-[var(--bg-container-low)] px-3 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[var(--ink-secondary)]">
                            <Link2 className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                            <span>First Comment Link</span>
                          </span>
                          {draft.replyLink?.trim() && (
                            <button
                              type="button"
                              disabled={Boolean(checkState?.checking)}
                              onClick={() => void handleCheckDraftLink(draft.id, draft.replyLink)}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--accent-primary)] hover:underline disabled:opacity-50 cursor-pointer"
                            >
                              {checkState?.checking && <Loader2 className="w-3 h-3 animate-spin" />}
                              <span>{checkState?.checking ? 'Checking…' : 'Check Link'}</span>
                            </button>
                          )}
                        </div>

                        {isEditing && onUpdateReplyLink ? (
                          <input
                            type="text"
                            inputMode="url"
                            aria-label="First Comment Link"
                            aria-invalid={!fmt.ok}
                            value={draft.replyLink || ''}
                            onChange={(e) => {
                              setLinkChecks((prev) => {
                                const next = { ...prev };
                                delete next[draft.id];
                                return next;
                              });
                              setGatedLinkPrompts((prev) => {
                                const next = { ...prev };
                                delete next[draft.id];
                                return next;
                              });
                              onUpdateReplyLink(draft.id, e.target.value);
                            }}
                            placeholder="https://..."
                            className={`w-full rounded border bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[12px] font-mono text-[var(--ink-primary)] focus:outline-none ${
                              !fmt.ok
                                ? 'border-[#BA1A1A] focus:border-[#BA1A1A]'
                                : 'border-[var(--border-control)] focus:border-[var(--accent-primary)]'
                            }`}
                          />
                        ) : (
                          <span className="font-mono text-[12px] text-[var(--ink-primary)] break-all">
                            {draft.replyLink}
                          </span>
                        )}

                        {!fmt.ok && fmt.error && (
                          <p className="text-[11px] font-medium text-[#BA1A1A] dark:text-[#F87171]">
                            {fmt.error}
                          </p>
                        )}
                        {fmt.ok && checkState?.message && (
                          <p
                            className={`text-[11px] font-medium ${
                              checkState.ok
                                ? 'text-[#1F6E4A] dark:text-[#4ADE80]'
                                : 'text-[var(--status-warning)]'
                            }`}
                          >
                            {checkState.paywallDetected
                              ? `Paywall/Gate Warning: ${checkState.message}`
                              : checkState.message}
                          </p>
                        )}
                      </div>
                    );
                  })()}

                  {draft.imageAsset?.url && (
                    <div className="flex items-center gap-3 rounded border border-[var(--border-hairline)] bg-[var(--bg-container-low)] p-2 max-w-prose">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={draft.imageAsset.url}
                        alt={draft.imageAsset.fileName || 'Attached visual'}
                        className="w-20 h-12 object-cover rounded-sm border border-[var(--border-hairline)] shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-[12px] font-bold text-[var(--ink-primary)] truncate">
                          {draft.imageAsset.fileName}
                        </div>
                        <div className="font-mono text-[11px] text-[var(--ink-secondary)]">
                          Attached visual · Included when publishing
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Per-draft India IT Rules synthetic media disclosure */}
                  <div className="flex flex-col gap-1.5 max-w-prose rounded border border-[var(--border-hairline)] bg-[var(--bg-inset)] px-3 py-2.5">
                    <label className="flex items-start gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={Boolean(draft.syntheticMediaDisclosure)}
                        onChange={(e) =>
                          onUpdateDisclosure?.(
                            draft.id,
                            e.target.checked,
                            draft.disclosureLabel || DEFAULT_SYNTHETIC_MEDIA_DISCLOSURE
                          )
                        }
                        className="mt-0.5 rounded-sm border-[var(--border-control)] bg-[var(--bg-elevated)] accent-[var(--accent-button)]"
                      />
                      <span className="text-[12px] font-bold text-[var(--ink-primary)]">
                        Include AI-assisted disclosure (India IT Rules)
                      </span>
                    </label>
                    {draft.syntheticMediaDisclosure && (
                      <p className="pl-6 font-mono text-[11px] text-[var(--ink-secondary)]">
                        Auto-appended tag: {draft.disclosureLabel || DEFAULT_SYNTHETIC_MEDIA_DISCLOSURE}
                      </p>
                    )}
                  </div>

                  {/* Subtle Inline Reviewer Comments */}
                  {draft.comments.length > 0 && (
                    <div className="space-y-2">
                      {draft.comments.map((c) => (
                        <div
                          key={c.id}
                          className="border-l-2 border-[var(--border-hairline)] pl-3 lg:pl-4 py-1"
                        >
                          <p className="text-[13px] leading-[18px] text-[var(--ink-secondary)] text-pretty">
                            <span className="font-bold text-[var(--ink-primary)]">
                              {c.authorName}:
                            </span>{' '}
                            {c.body}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Discreet Add Comment Row */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const text = (commentInputs[draft.id] || '').trim();
                      if (!text) return;
                      onAddComment(draft.id, text);
                      setCommentInputs((prev) => ({ ...prev, [draft.id]: '' }));
                    }}
                    className="flex items-center gap-2 max-w-prose"
                  >
                    <input
                      type="text"
                      value={commentInputs[draft.id] || ''}
                      onChange={(e) =>
                        setCommentInputs((prev) => ({ ...prev, [draft.id]: e.target.value }))
                      }
                      placeholder="Add reviewer note..."
                      className="flex-1 min-w-0 rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[13px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded border border-[var(--border-control)] bg-[var(--bg-surface)] text-[12px] font-bold text-[var(--ink-primary)] hover:bg-[var(--bg-inset)] studio-transition whitespace-nowrap cursor-pointer"
                    >
                      Comment
                    </button>
                  </form>

                  {/* Collapsible Horizontal Strip: 7 Mini 4:5 PDF Carousel Slides */}
                  {activeCarouselPack && (
                    <div className="flex flex-col gap-2 pt-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          aria-expanded={stripOpen}
                          onClick={() =>
                            setCollapsedStrips((prev) => ({
                              ...prev,
                              [draft.id]: !prev[draft.id],
                            }))
                          }
                          className="inline-flex items-center gap-1 self-start text-[12px] font-bold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] studio-transition cursor-pointer"
                        >
                          {stripOpen ? (
                            <ChevronDown className="w-4 h-4" />
                          ) : (
                            <ChevronUp className="w-4 h-4" />
                          )}
                          <span>7-slide PDF carousel (4:5)</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedDeckEditors((prev) => ({
                              ...prev,
                              [draft.id]: !prev[draft.id],
                            }))
                          }
                          className="text-[12px] font-bold text-[var(--accent-primary)] hover:underline cursor-pointer"
                        >
                          {deckEditorOpen ? 'Hide Deck Editor' : 'Open Deck Editor / PDF'}
                        </button>
                      </div>

                      {stripOpen && (
                        <div className="flex overflow-x-auto lg:grid lg:grid-cols-7 gap-2 pb-1">
                          {activeCarouselPack.slides.slice(0, 7).map((slide, sIdx) => (
                            <div
                              key={sIdx}
                              className="w-24 shrink-0 lg:w-auto aspect-[4/5] rounded-sm border border-[var(--border-hairline)] bg-[var(--bg-container-low)] dark:bg-[var(--bg-inset)] p-2 flex flex-col justify-between"
                            >
                              <span
                                className={`font-mono text-[12px] tabular-nums ${
                                  sIdx === 0
                                    ? 'text-[var(--accent-primary)]'
                                    : 'text-[var(--ink-secondary)]'
                                }`}
                              >
                                0{sIdx + 1}
                              </span>
                              <span className="text-[12px] lg:text-[13px] leading-[17px] text-[var(--ink-primary)] line-clamp-3">
                                {slide.title || slide.role}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {deckEditorOpen && (
                        <div className="studio-drawer-enter">
                          <CarouselPreviewer
                            carousel={activeCarouselPack}
                            brandSlug={brandSlug}
                            authToken={authToken}
                            onChange={(updated) =>
                              setCarouselOverrides((prev) => ({ ...prev, [draft.id]: updated }))
                            }
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {publishFeedback[draft.id] && (
                    <div
                      className={`rounded px-3 py-2 text-[12px] border ${
                        publishFeedback[draft.id].ok
                          ? 'border-[#1F6E4A]/40 bg-[#1F6E4A]/10 text-[#1F6E4A] dark:text-[#4ADE80]'
                          : 'border-[#BA1A1A]/40 bg-[#BA1A1A]/10 text-[#BA1A1A] dark:text-[#F87171]'
                      }`}
                    >
                      {publishFeedback[draft.id].text}
                    </div>
                  )}

                  {gatedLinkPrompts[draft.id] && (
                    <div className="rounded border border-[var(--status-warning)]/45 bg-[var(--status-warning)]/10 px-3.5 py-2.5 flex flex-col gap-2 text-[12px] text-[var(--status-warning)]">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{gatedLinkPrompts[draft.id].reason}</span>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setGatedLinkPrompts((prev) => {
                              const next = { ...prev };
                              delete next[draft.id];
                              return next;
                            })
                          }
                          className="px-3 py-1 rounded border border-[var(--border-control)] bg-[var(--bg-surface)] text-[var(--ink-primary)] text-[11px] font-bold cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={publishingId === draft.id}
                          onClick={() => {
                            const promptMode = gatedLinkPrompts[draft.id]?.mode;
                            if (promptMode === 'schedule') {
                              void handleConfirmSchedule(draft, true);
                            } else {
                              void handlePublishNow(draft, true);
                            }
                          }}
                          className="px-3 py-1 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[11px] font-bold cursor-pointer"
                        >
                          {gatedLinkPrompts[draft.id].mode === 'schedule'
                            ? 'Schedule Anyway'
                            : 'Publish Anyway'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline Date & Time Schedule Selector */}
                  {schedulerOpen && (
                    <div
                      role="region"
                      aria-label="Schedule date and time selector"
                      className="rounded-md border border-[var(--accent-primary)]/45 bg-[var(--bg-container-low)] p-3.5 lg:p-4 flex flex-col gap-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-[13px] font-bold text-[var(--ink-primary)]">
                          <CalendarClock className="w-4 h-4 text-[var(--accent-primary)]" />
                          <span>
                            {draft.status === 'SCHEDULED'
                              ? 'Reschedule Post'
                              : 'Select Schedule Date & Time'}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] font-medium text-[var(--ink-secondary)]">
                          Timezone: {localTzLabel}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                          <span className="text-[12px] font-bold text-[var(--ink-secondary)]">
                            Date
                          </span>
                          <input
                            type="date"
                            aria-label="Schedule date"
                            value={scheduleDateInputs[draft.id] || ''}
                            onChange={(e) => {
                              setScheduleDateInputs((prev) => ({
                                ...prev,
                                [draft.id]: e.target.value,
                              }));
                              setScheduleErrors((prev) => ({ ...prev, [draft.id]: null }));
                            }}
                            className="w-full min-h-[38px] px-3 py-1.5 rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] text-[13px] font-mono text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                          />
                        </label>

                        <label className="flex flex-col gap-1">
                          <span className="text-[12px] font-bold text-[var(--ink-secondary)]">
                            Time ({localTzLabel})
                          </span>
                          <input
                            type="time"
                            aria-label="Schedule time"
                            value={scheduleTimeInputs[draft.id] || ''}
                            onChange={(e) => {
                              setScheduleTimeInputs((prev) => ({
                                ...prev,
                                [draft.id]: e.target.value,
                              }));
                              setScheduleErrors((prev) => ({ ...prev, [draft.id]: null }));
                            }}
                            className="w-full min-h-[38px] px-3 py-1.5 rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] text-[13px] font-mono text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                          />
                        </label>
                      </div>

                      {livePickerPreview && livePickerPreview.ok && (
                        <p className="text-[12px] font-medium text-[var(--accent-primary)]">
                          {formatScheduledTimestamp(livePickerPreview.iso)}
                        </p>
                      )}

                      {scheduleErrors[draft.id] && (
                        <p className="text-[12px] font-medium text-[#BA1A1A] dark:text-[#F87171]">
                          {scheduleErrors[draft.id]}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setActiveSchedulerId(null)}
                          className="min-h-[36px] px-3.5 py-1.5 rounded border border-[var(--border-control)] bg-[var(--bg-surface)] text-[12px] font-bold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={publishingId === draft.id}
                          onClick={() => void handleConfirmSchedule(draft)}
                          className="min-h-[36px] px-5 py-1.5 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[12px] font-bold disabled:opacity-45 cursor-pointer"
                        >
                          {publishingId === draft.id && publishingMode === 'schedule'
                            ? 'Scheduling…'
                            : 'Confirm Schedule'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Row Actions Footer (Right-aligned desktop, full-width stacked on mobile) */}
                  {(draft.status === 'DRAFT' ||
                    draft.status === 'IN_REVIEW' ||
                    draft.status === 'APPROVED' ||
                    (draft.status === 'SCHEDULED' && canSchedule)) && (
                    <footer className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-end gap-2 lg:gap-3 pt-1">
                      {draft.status === 'DRAFT' && (
                        <button
                          type="button"
                          onClick={() => onUpdateStatus(draft.id, 'IN_REVIEW')}
                          className="w-full sm:w-auto min-h-11 sm:min-h-[36px] inline-flex items-center justify-center px-4 py-2 rounded border border-[var(--border-control)] bg-[var(--bg-surface)] hover:bg-[var(--bg-inset)] text-[12px] font-bold text-[var(--ink-primary)] studio-transition cursor-pointer"
                        >
                          Submit for Review
                        </button>
                      )}

                      {draft.status === 'IN_REVIEW' && (
                        <button
                          type="button"
                          onClick={() => onUpdateStatus(draft.id, 'DRAFT')}
                          className="w-full sm:w-auto min-h-11 sm:min-h-[36px] inline-flex items-center justify-center px-4 py-2 rounded border border-[var(--border-control)] bg-[var(--bg-surface)] hover:bg-[var(--bg-inset)] text-[12px] font-bold text-[var(--ink-primary)] studio-transition cursor-pointer"
                        >
                          Return to Draft
                        </button>
                      )}

                      {(draft.status === 'DRAFT' || draft.status === 'IN_REVIEW') && canApprove && (
                        <button
                          type="button"
                          onClick={() => onUpdateStatus(draft.id, 'APPROVED')}
                          title="Approve draft without scheduling yet"
                          className="w-full sm:w-auto min-h-11 sm:min-h-[36px] inline-flex items-center justify-center px-4 py-2 rounded border border-[var(--border-control)] bg-[var(--bg-surface)] hover:bg-[var(--bg-inset)] text-[12px] font-bold text-[var(--ink-primary)] studio-transition cursor-pointer whitespace-nowrap"
                        >
                          Approve
                        </button>
                      )}

                      {canSchedule && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveSchedulerId((curr) => (curr === draft.id ? null : curr));
                              onUpdateStatus(draft.id, 'PUBLISHED');
                            }}
                            className="w-full sm:w-auto min-h-11 sm:min-h-[36px] inline-flex items-center justify-center px-4 py-2 rounded border border-[var(--border-control)] bg-[var(--bg-surface)] hover:bg-[var(--bg-inset)] text-[12px] font-bold text-[var(--ink-primary)] studio-transition cursor-pointer whitespace-nowrap"
                          >
                            Mark Manually Published
                          </button>

                          <button
                            type="button"
                            disabled={publishingId === draft.id}
                            onClick={() => void handlePublishNow(draft)}
                            className="w-full sm:w-auto min-h-11 sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded border border-[var(--accent-primary)] bg-[var(--bg-surface)] hover:bg-[var(--accent-tint)] text-[12px] font-bold text-[var(--accent-primary)] studio-transition disabled:opacity-45 cursor-pointer whitespace-nowrap"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>
                              {publishingId === draft.id && publishingMode === 'publish_now'
                                ? 'Publishing…'
                                : 'Publish Now'}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={
                              publishingId === draft.id ||
                              (draft.status === 'IN_REVIEW' && !canApprove)
                            }
                            onClick={() =>
                              schedulerOpen
                                ? setActiveSchedulerId(null)
                                : openSchedulePicker(draft)
                            }
                            className="w-full sm:w-auto min-h-11 sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[12px] font-bold studio-transition disabled:opacity-45 cursor-pointer whitespace-nowrap"
                          >
                            <CalendarClock className="w-3.5 h-3.5" />
                            <span>
                              {draft.status === 'SCHEDULED' ? 'Reschedule…' : 'Schedule…'}
                            </span>
                          </button>
                        </>
                      )}
                    </footer>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
