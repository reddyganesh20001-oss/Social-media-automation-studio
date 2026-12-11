'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  BarChart2,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  FileAudio,
  FileText,
  Film,
  Globe,
  Heart,
  Image as ImageIcon,
  Layers,
  Link2,
  MessageCircle,
  MessageSquare,
  Monitor,
  Repeat2,
  Send,
  Share,
  Smartphone,
  ThumbsUp,
} from 'lucide-react';
import type {
  CarouselBlueprint,
  DeviceView,
  MediaAssetType,
  PreviewPlatformId,
} from '@/shared/contracts';
import { evaluatePlatformPost, PLATFORM_RULE_SPECS } from '@/shared/platformPreviewRules';

interface PlatformReadPreviewProps {
  text: string;
  platform: PreviewPlatformId;
  onChangePlatform: (platform: PreviewPlatformId) => void;
  allowedPlatforms?: PreviewPlatformId[];
  syncMode?: 'tab-locked' | 'switcher';
  authorName?: string;
  creatorHandle?: string;
  replyLink?: string | null;
  topicTag?: string;
  carouselPack?: CarouselBlueprint;
  mediaAttachment?: {
    mediaType: MediaAssetType;
    storageRef: string;
    contextNote: string;
  } | null;
}

const PLATFORM_ORDER: PreviewPlatformId[] = [
  'x_free',
  'x_premium',
  'threads',
  'linkedin',
  'instagram',
];

function isRenderableImageUrl(ref: string): boolean {
  const trimmed = ref.trim();
  return (
    /^\/api\/v1\/media\/asset\//i.test(trimmed) ||
    /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(trimmed) ||
    /^https?:\/\/.+\.(?:png|jpe?g|webp|gif)(?:\?.*)?$/i.test(trimmed)
  );
}

function PlatformBrandIcon({ platform }: { platform: PreviewPlatformId }) {
  if (platform === 'x_free' || platform === 'x_premium') {
    return (
      <svg
        viewBox="0 0 24 24"
        className="w-4 h-4 text-[var(--ink-primary)] shrink-0"
        fill="currentColor"
        aria-hidden="true"
      >
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
      </svg>
    );
  }

  if (platform === 'threads') {
    return (
      <svg
        viewBox="0 0 24 24"
        className="w-4 h-4 text-[var(--ink-primary)] shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M19 12c0-4.4-3-7.5-7-7.5-4.3 0-7.5 3.2-7.5 7.5 0 4.4 3.2 7.5 7.6 7.5 2.4 0 4.3-.7 5.6-2" />
        <path d="M15.3 11.5c0-2-1.3-3.3-3.2-3.3-1.8 0-3.1 1.2-3.1 2.9 0 1.6 1.2 2.7 2.9 2.7 1.9 0 3.4-1.3 3.4-3.7v3.3c0 1.5.9 2.4 2.1 2.4 1.1 0 1.6-.9 1.6-2.8" />
      </svg>
    );
  }

  if (platform === 'linkedin') {
    return (
      <span
        aria-hidden="true"
        className="inline-flex items-center justify-center w-4 h-4 rounded-[3px] bg-[var(--accent-button)] text-white text-[10px] font-bold leading-none shrink-0"
      >
        in
      </span>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      className="w-4 h-4 text-[var(--ink-primary)] shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export default function PlatformReadPreview({
  text,
  platform,
  onChangePlatform,
  allowedPlatforms,
  syncMode = 'switcher',
  authorName = 'Editorial Studio',
  creatorHandle,
  replyLink,
  topicTag,
  carouselPack,
  mediaAttachment,
}: PlatformReadPreviewProps) {
  const [device, setDevice] = useState<DeviceView>('mobile');
  const [expanded, setExpanded] = useState(false);
  const [deckSlideIndex, setDeckSlideIndex] = useState(0);

  const visiblePlatforms = useMemo(() => {
    if (allowedPlatforms && allowedPlatforms.length > 0) {
      return PLATFORM_ORDER.filter((id) => allowedPlatforms.includes(id));
    }
    return PLATFORM_ORDER;
  }, [allowedPlatforms]);

  useEffect(() => {
    setExpanded(false);
  }, [platform, device]);

  useEffect(() => {
    setDeckSlideIndex(0);
  }, [carouselPack?.document_title, carouselPack?.slides?.length]);

  const evaluation = useMemo(
    () => evaluatePlatformPost(text, platform, device),
    [text, platform, device]
  );

  const initials =
    authorName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || 'ES';

  const normalizedHandle = creatorHandle?.trim().replace(/^@+/, '');
  const handleSlug =
    normalizedHandle ||
    authorName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '')
      .slice(0, 18) ||
    'editorialstudio';

  const cleanReplyLink = (replyLink || '').trim();
  const cleanTopicTag = (topicTag || '').trim().replace(/^#+/, '');
  const isXActive = platform === 'x_free' || platform === 'x_premium';
  const isMobile = device === 'mobile';
  const hasMedia = Boolean(mediaAttachment && mediaAttachment.storageRef.trim());
  const carouselSlides = Array.isArray(carouselPack?.slides) ? carouselPack.slides : [];
  const hasCarouselDeck = platform === 'linkedin' && carouselSlides.length > 0;
  const activeDeckSlide =
    hasCarouselDeck ? carouselSlides[Math.min(deckSlideIndex, carouselSlides.length - 1)] : null;

  const renderAvatar = (compact = false) => (
    <div
      className={`rounded-full bg-[var(--bg-container-high)] border border-[var(--border-hairline)] flex items-center justify-center text-[12px] font-bold text-[var(--ink-primary)] shrink-0 ${
        compact || isMobile ? 'w-9 h-9' : 'w-10 h-10'
      }`}
    >
      {initials}
    </div>
  );

  const renderMediaFrame = () => {
    if (!hasMedia || !mediaAttachment) return null;
    const ref = mediaAttachment.storageRef.trim();

    if (mediaAttachment.mediaType === 'IMAGE') {
      return (
        <div className="rounded-md border border-[var(--border-hairline)] overflow-hidden bg-[var(--bg-surface)]">
          {isRenderableImageUrl(ref) ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={ref}
              alt={mediaAttachment.contextNote || 'Attached draft visual'}
              className={`w-full object-cover block ${
                platform === 'instagram' ? 'aspect-square' : 'aspect-video'
              }`}
            />
          ) : (
            <div className="px-4 py-6 flex flex-col items-center justify-center text-center gap-1 text-[var(--ink-secondary)]">
              <ImageIcon className="w-5 h-5" />
              <span className="text-[12px] font-bold text-[var(--ink-primary)] break-words">
                {mediaAttachment.contextNote || 'Attached draft visual'}
              </span>
              <span className="text-[11px]">Attached image</span>
            </div>
          )}
        </div>
      );
    }

    const Icon = mediaAttachment.mediaType === 'AUDIO' ? FileAudio : Film;
    return (
      <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 flex items-start gap-2.5">
        <Icon className="w-4 h-4 text-[var(--accent-primary)] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <div className="text-[12px] font-bold text-[var(--ink-primary)] truncate">
            {mediaAttachment.mediaType === 'AUDIO' ? 'Audio Note' : 'Video Clip'}
          </div>
          {mediaAttachment.contextNote && (
            <p className="text-[11px] text-[var(--ink-secondary)]">{mediaAttachment.contextNote}</p>
          )}
        </div>
      </div>
    );
  };

  const renderLinkedInCarouselDeck = () => {
    if (!hasCarouselDeck || !activeDeckSlide || !carouselPack) return null;
    const safeIdx = Math.min(deckSlideIndex, carouselSlides.length - 1);

    return (
      <div className="rounded-md border border-[var(--border-hairline)] bg-[#0F172A] text-[#F8FAFC] overflow-hidden select-none">
        {/* Document Deck Top Bar */}
        <div className="px-3 py-2 bg-[#162033] border-b border-slate-700/70 flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1.5 min-w-0">
            <Layers className="w-3.5 h-3.5 text-[var(--accent-cobalt-highlight)] shrink-0" />
            <span className="font-bold text-slate-100 truncate">
              {carouselPack.document_title || '7-Slide PDF Carousel'}
            </span>
          </div>
          <span className="font-mono text-[10px] tabular-nums text-slate-400 shrink-0">
            {carouselSlides.length} pages · PDF
          </span>
        </div>

        {/* Slide Body */}
        <div className={`relative flex flex-col justify-between ${isMobile ? 'p-4 min-h-[220px]' : 'p-6 min-h-[250px]'}`}>
          <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[var(--accent-cobalt-highlight)]">
            <span>
              SLIDE 0{safeIdx + 1} / 0{carouselSlides.length}
            </span>
            <span className="uppercase text-slate-400">{activeDeckSlide.role}</span>
          </div>

          <div className="my-auto py-3 space-y-2">
            <div className="w-8 h-0.5 bg-[var(--accent-cobalt-highlight)]" />
            <h4 className={`font-display font-semibold text-[#F8FAFC] leading-snug ${isMobile ? 'text-[17px]' : 'text-[20px]'}`}>
              {activeDeckSlide.title || 'Slide Title'}
            </h4>
            <p className={`text-slate-300 whitespace-pre-line leading-relaxed ${isMobile ? 'text-[12px]' : 'text-[13px]'}`}>
              {activeDeckSlide.content}
            </p>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800">
            <div className="flex items-center gap-1">
              {carouselSlides.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Preview slide ${idx + 1}`}
                  onClick={() => setDeckSlideIndex(idx)}
                  className={`h-1.5 rounded-full transition-all cursor-pointer ${
                    idx === safeIdx
                      ? 'w-4 bg-[var(--accent-cobalt-highlight)]'
                      : 'w-1.5 bg-slate-600 hover:bg-slate-400'
                  }`}
                />
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Previous carousel slide"
                disabled={safeIdx === 0}
                onClick={() => setDeckSlideIndex((i) => Math.max(0, i - 1))}
                className="p-1 rounded bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-35 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Next carousel slide"
                disabled={safeIdx >= carouselSlides.length - 1}
                onClick={() => setDeckSlideIndex((i) => Math.min(carouselSlides.length - 1, i + 1))}
                className="p-1 rounded bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-35 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderBodyCopy = (overrideText?: string) => {
    const content = overrideText !== undefined ? overrideText : text;

    if (overrideText === undefined && evaluation.foldTriggered && !expanded) {
      return (
        <div className="text-[14px] leading-[21px] text-[var(--ink-primary)] whitespace-pre-wrap break-words">
          <span>{evaluation.visiblePrefix}</span>
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="ml-1 text-[12px] font-bold text-[var(--accent-primary)] hover:underline cursor-pointer"
          >
            {evaluation.spec.foldMarker}
          </button>
        </div>
      );
    }

    if (!content.trim()) {
      return (
        <p className="text-[14px] leading-[21px] text-[var(--ink-secondary)]">
          Your {evaluation.spec.label} post renders here live as you draft or extract a source.
        </p>
      );
    }

    if (overrideText === undefined && evaluation.foldTriggered) {
      return (
        <div className="space-y-2">
          <div className="text-[14px] leading-[21px] text-[var(--ink-primary)] whitespace-pre-wrap break-words">
            <span>{evaluation.visiblePrefix}</span>
            <span
              className="mx-1 inline-block px-1.5 py-0.5 text-[10px] font-mono bg-[var(--status-warning)]/15 text-[var(--status-warning)] rounded-sm"
              title="Feed fold line location"
            >
              fold
            </span>
            <span>{evaluation.hiddenSuffix}</span>
          </div>
          <button
            type="button"
            onClick={() => setExpanded(false)}
            className="text-[12px] font-bold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            Collapse to fold preview
          </button>
        </div>
      );
    }

    return (
      <div className="text-[14px] leading-[21px] text-[var(--ink-primary)] whitespace-pre-wrap break-words">
        {content}
      </div>
    );
  };

  const renderReplyLinkAttachment = (label: string) => {
    if (!cleanReplyLink) return null;
    return (
      <div className="flex items-start gap-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-container-low)] px-3 py-2 text-[12px]">
        <Link2 className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <div className="text-[11px] font-bold text-[var(--ink-secondary)]">{label}</div>
          <div className="font-mono text-[11px] text-[var(--accent-primary)] truncate">
            {cleanReplyLink}
          </div>
        </div>
      </div>
    );
  };

  const renderEngagementBar = () => {
    if (platform === 'linkedin') {
      return (
        <footer
          className={`pt-2.5 border-t border-[var(--border-hairline)] grid grid-cols-4 gap-1 text-[var(--ink-secondary)] font-bold ${
            isMobile ? 'text-[11px]' : 'text-[12px]'
          }`}
        >
          <span className="inline-flex items-center justify-center gap-1.5 py-1 rounded hover:bg-[var(--bg-inset)]">
            <ThumbsUp className="w-[18px] h-[18px] shrink-0" />
            <span>Like</span>
          </span>
          <span className="inline-flex items-center justify-center gap-1.5 py-1 rounded hover:bg-[var(--bg-inset)]">
            <MessageSquare className="w-[18px] h-[18px] shrink-0" />
            <span>Comment</span>
          </span>
          <span className="inline-flex items-center justify-center gap-1.5 py-1 rounded hover:bg-[var(--bg-inset)]">
            <Repeat2 className="w-[18px] h-[18px] shrink-0" />
            <span>Repost</span>
          </span>
          <span className="inline-flex items-center justify-center gap-1.5 py-1 rounded hover:bg-[var(--bg-inset)]">
            <Send className="w-[18px] h-[18px] shrink-0" />
            <span>Send</span>
          </span>
        </footer>
      );
    }

    if (platform === 'threads') {
      return (
        <footer className="pt-2 flex items-center gap-5 text-[var(--ink-secondary)]">
          <span className="inline-flex items-center gap-1 text-[12px]" aria-label="Like">
            <Heart className="w-[18px] h-[18px]" />
          </span>
          <span className="inline-flex items-center gap-1 text-[12px]" aria-label="Reply">
            <MessageCircle className="w-[18px] h-[18px]" />
          </span>
          <span className="inline-flex items-center gap-1 text-[12px]" aria-label="Repost">
            <Repeat2 className="w-[18px] h-[18px]" />
          </span>
          <span className="inline-flex items-center gap-1 text-[12px]" aria-label="Share">
            <Send className="w-[18px] h-[18px]" />
          </span>
        </footer>
      );
    }

    if (platform === 'instagram') {
      return (
        <footer className="pt-2 flex items-center justify-between text-[var(--ink-secondary)]">
          <div className="flex items-center gap-4">
            <Heart className="w-[18px] h-[18px]" />
            <MessageCircle className="w-[18px] h-[18px]" />
            <Send className="w-[18px] h-[18px]" />
          </div>
          <Bookmark className="w-[18px] h-[18px]" />
        </footer>
      );
    }

    // X (Free & Premium)
    return (
      <footer className="pt-2.5 border-t border-[var(--border-hairline)] flex items-center justify-between text-[var(--ink-secondary)] text-[11px] font-mono tabular-nums">
        <span className="inline-flex items-center gap-1" aria-label="Reply">
          <MessageCircle className="w-[18px] h-[18px]" />
        </span>
        <span className="inline-flex items-center gap-1" aria-label="Repost">
          <Repeat2 className="w-[18px] h-[18px]" />
        </span>
        <span className="inline-flex items-center gap-1" aria-label="Like">
          <Heart className="w-[18px] h-[18px]" />
        </span>
        <span className="inline-flex items-center gap-1" aria-label="Views">
          <BarChart2 className="w-[18px] h-[18px]" />
        </span>
        <span className="inline-flex items-center gap-2" aria-label="Bookmark and Share">
          <Bookmark className="w-[18px] h-[18px]" />
          <Share className="w-[18px] h-[18px]" />
        </span>
      </footer>
    );
  };

  const frameWrapperClass = isMobile
    ? 'w-full max-w-[380px] mx-auto rounded-lg bg-[var(--bg-elevated)] dark:bg-[var(--bg-surface)] border-2 border-[var(--border-control)] p-3.5 shadow-sm flex flex-col gap-3'
    : 'w-full max-w-none rounded-md bg-[var(--bg-elevated)] dark:bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 lg:p-6 shadow-sm flex flex-col gap-3.5';

  return (
    <div className="flex flex-col gap-4 lg:gap-5">
      {/* Header + Character Counter + X Tier + Device Toggle */}
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="shrink-0">
          <h2 className="font-display text-[15px] leading-[22px] font-semibold text-[var(--ink-primary)] whitespace-nowrap">
            Platform Read-Mode Preview
          </h2>
          <p className="hidden sm:block text-[13px] leading-[18px] text-[var(--ink-secondary)]">
            {syncMode === 'tab-locked'
              ? `Synced to ${evaluation.spec.label} · ${
                  isMobile ? 'Mobile frame (380px)' : 'Desktop / Laptop (Full width)'
                }`
              : `Read-only ${isMobile ? 'Mobile (380px)' : 'Desktop (Full width)'} feed preview`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span
            className={`font-mono text-[12px] leading-[16px] font-medium tabular-nums whitespace-nowrap ${
              evaluation.overLimit
                ? 'text-[#BA1A1A] dark:text-[#F87171]'
                : 'text-[var(--ink-secondary)]'
            }`}
          >
            {evaluation.weightedCount.toLocaleString()} / {evaluation.spec.charCap.toLocaleString()}{' '}
            chars
          </span>

          {syncMode === 'tab-locked' && isXActive && (
            <div
              className="inline-flex items-center rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] dark:bg-[var(--bg-inset)] p-0.5"
              role="group"
              aria-label="X character tier"
            >
              <button
                type="button"
                onClick={() => onChangePlatform('x_free')}
                className={`px-2 py-1 rounded-sm text-[11px] font-bold studio-transition cursor-pointer whitespace-nowrap ${
                  platform === 'x_free'
                    ? 'bg-[var(--accent-button)] text-white'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                X (Free)
              </button>
              <button
                type="button"
                onClick={() => onChangePlatform('x_premium')}
                className={`px-2 py-1 rounded-sm text-[11px] font-bold studio-transition cursor-pointer whitespace-nowrap ${
                  platform === 'x_premium'
                    ? 'bg-[var(--accent-button)] text-white'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                X (Premium)
              </button>
            </div>
          )}

          <div
            role="tablist"
            aria-label="Viewport modes"
            className="inline-flex items-center rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] dark:bg-[var(--bg-inset)] p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={device === 'mobile'}
              onClick={() => setDevice('mobile')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-sm text-[12px] leading-[16px] font-bold studio-transition cursor-pointer whitespace-nowrap ${
                device === 'mobile'
                  ? 'bg-[var(--accent-button)] text-white'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <Smartphone className="w-[14px] h-[14px]" />
              <span>Mobile</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={device === 'desktop'}
              onClick={() => setDevice('desktop')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-sm text-[12px] leading-[16px] font-bold studio-transition cursor-pointer whitespace-nowrap ${
                device === 'desktop'
                  ? 'bg-[var(--accent-button)] text-white'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <Monitor className="w-[14px] h-[14px]" />
              <span>Desktop</span>
            </button>
          </div>
        </div>
      </header>

      {/* Standalone switcher only when explicitly in switcher mode */}
      {syncMode === 'switcher' && (
        <div className="flex flex-wrap gap-1 p-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
          {visiblePlatforms.map((id) => {
            const spec = PLATFORM_RULE_SPECS[id];
            const active = platform === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onChangePlatform(id)}
                className={`flex-1 min-w-[80px] px-2.5 py-1.5 rounded-sm text-[12px] font-bold studio-transition whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[var(--accent-button)] text-white'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {spec.label}
              </button>
            );
          })}
        </div>
      )}

      {evaluation.warnings.length > 0 && (
        <div className="space-y-1.5">
          {evaluation.warnings.map((warn, i) => (
            <div
              key={i}
              className="flex items-start gap-2 rounded border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-3 py-2 text-[12px] text-[var(--status-warning)]"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{warn}</span>
            </div>
          ))}
        </div>
      )}

      {/* Elevated Platform Feed Preview Card */}
      <div
        key={`${platform}-${device}`}
        data-device-preview={device}
        className={`pt-1 studio-fade-180 w-full ${
          isMobile ? 'flex justify-center' : 'block'
        }`}
      >
        {platform === 'x_free' && evaluation.threadChunks.length > 1 ? (
          <div className={frameWrapperClass}>
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2 text-[11px] font-mono text-[var(--ink-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <PlatformBrandIcon platform={platform} />
                <span>{isMobile ? 'MOBILE · 380PX' : 'DESKTOP · FULL WIDTH'}</span>
              </span>
              <span>X Free Thread · {evaluation.threadChunks.length} posts</span>
            </div>

            <div className="flex flex-col">
              {evaluation.threadChunks.map((chunk, idx) => {
                const isLast = idx === evaluation.threadChunks.length - 1 && !cleanReplyLink;
                return (
                  <div key={idx} className="flex gap-3">
                    <div className="flex flex-col items-center shrink-0">
                      {renderAvatar(true)}
                      {!isLast && (
                        <div className="w-0.5 flex-1 my-1 bg-[var(--border-hairline-strong)]" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0 pb-4 flex flex-col gap-2">
                      <header className="flex items-center justify-between gap-2">
                        <div
                          className={
                            isMobile
                              ? 'flex flex-col min-w-0'
                              : 'flex flex-wrap items-baseline gap-x-2 min-w-0'
                          }
                        >
                          <span className="text-[14px] font-bold text-[var(--ink-primary)] truncate">
                            {authorName}
                          </span>
                          <span className="text-[12px] text-[var(--ink-secondary)] truncate">
                            @{handleSlug} · Just now
                          </span>
                        </div>
                        <span className="font-mono text-[11px] tabular-nums text-[var(--ink-muted)] shrink-0">
                          {idx + 1}/{evaluation.threadChunks.length}
                        </span>
                      </header>
                      {renderBodyCopy(chunk)}
                      {idx === 0 && renderMediaFrame()}
                      {renderEngagementBar()}
                    </div>
                  </div>
                );
              })}

              {cleanReplyLink && (
                <div className="flex gap-3">
                  <div className="flex flex-col items-center shrink-0">
                    {renderAvatar(true)}
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                    <div className="text-[12px] text-[var(--ink-secondary)]">
                      <strong className="text-[var(--ink-primary)]">{authorName}</strong> · Self-reply
                    </div>
                    {renderReplyLinkAttachment('Source link in reply')}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <article className={frameWrapperClass}>
            {/* Frame Chrome Bar */}
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2 text-[11px] font-mono text-[var(--ink-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <PlatformBrandIcon platform={platform} />
                <span>{isMobile ? 'MOBILE · 380PX' : 'DESKTOP · FULL WIDTH'}</span>
              </span>
              <span>
                {platform === 'linkedin'
                  ? isMobile
                    ? '140-char mobile fold'
                    : '210-char desktop fold'
                  : evaluation.spec.label}
              </span>
            </div>

            {/* Platform-Specific Author Header */}
            <header className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                {renderAvatar()}
                <div className="flex flex-col min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[15px] leading-[20px] font-bold text-[var(--ink-primary)] truncate">
                      {authorName}
                    </span>
                    {platform === 'x_premium' && (
                      <BadgeCheck
                        className="w-4 h-4 text-[var(--accent-primary)] shrink-0"
                        aria-label="Verified X Premium account"
                      />
                    )}
                    {platform === 'linkedin' && (
                      <span className="text-[11px] font-mono text-[var(--ink-muted)] shrink-0">
                        · 1st
                      </span>
                    )}
                  </div>

                  {platform === 'linkedin' ? (
                    <div className="flex flex-col">
                      <span className="text-[12px] leading-[16px] text-[var(--ink-secondary)] truncate">
                        @{handleSlug} · Creator Profile
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-muted)] mt-0.5">
                        <span>Now</span>
                        <span>·</span>
                        <Globe className="w-3 h-3 shrink-0" />
                        <span>Anyone</span>
                      </span>
                    </div>
                  ) : platform === 'threads' ? (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-[13px] leading-[18px] text-[var(--ink-secondary)] truncate">
                        @{handleSlug} · now
                      </span>
                      {cleanTopicTag && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded border border-[var(--accent-primary)]/35 bg-[var(--accent-tint)] text-[11px] font-bold text-[var(--accent-tint-ink)]">
                          @{cleanTopicTag}
                        </span>
                      )}
                    </div>
                  ) : (
                    <span className="text-[13px] leading-[18px] text-[var(--ink-secondary)] truncate">
                      @{handleSlug} · {evaluation.spec.label}
                    </span>
                  )}
                </div>
              </div>

              {platform === 'linkedin' && (
                <span className="text-[12px] font-bold text-[var(--accent-primary)] shrink-0">
                  + Follow
                </span>
              )}
            </header>

            {/* Post Body (with fold line support) */}
            {platform === 'threads' ? (
              <div className="flex gap-3">
                <div className="w-9 shrink-0 flex flex-col items-center">
                  {cleanReplyLink && (
                    <div className="w-0.5 flex-1 bg-[var(--border-hairline-strong)] my-1" />
                  )}
                </div>
                <div className="flex-1 min-w-0 flex flex-col gap-3">
                  {renderBodyCopy()}
                  {evaluation.usesTextAttachment && (
                    <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-container-low)] p-3 flex items-start gap-2.5">
                      <FileText className="w-4 h-4 text-[var(--accent-primary)] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="text-[12px] font-bold text-[var(--ink-primary)]">
                          Threads Text Attachment
                        </div>
                        <div className="text-[11px] font-mono text-[var(--ink-secondary)]">
                          Expanded text-only sheet · Fits 10,000-char limit
                        </div>
                      </div>
                    </div>
                  )}
                  {renderMediaFrame()}
                  {renderEngagementBar()}
                </div>
              </div>
            ) : (
              <>
                {renderBodyCopy()}
                {renderMediaFrame()}
                {renderLinkedInCarouselDeck()}
                {renderEngagementBar()}
              </>
            )}

            {/* Self-Reply / First Comment Node */}
            {platform === 'threads' && cleanReplyLink && (
              <div className="flex items-start gap-3 pt-1">
                {renderAvatar(true)}
                <div className="flex-1 min-w-0">
                  {renderReplyLinkAttachment('Threads reply link')}
                </div>
              </div>
            )}

            {isXActive && cleanReplyLink && (
              <div className="pt-2 border-t border-[var(--border-hairline)]">
                {renderReplyLinkAttachment('X self-reply source link')}
              </div>
            )}

            {platform === 'linkedin' && cleanReplyLink && (
              <div className="pt-2 border-t border-[var(--border-hairline)]">
                {renderReplyLinkAttachment('First Comment (outside post body)')}
              </div>
            )}
          </article>
        )}
      </div>
    </div>
  );
}
