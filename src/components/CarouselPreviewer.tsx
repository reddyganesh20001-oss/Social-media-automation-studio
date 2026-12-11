'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  AlertCircle,
  Download,
  Loader2,
} from 'lucide-react';
import {
  SLIDE_WORD_LIMITS,
  type CarouselBlueprint,
  type CarouselSlideBlueprint,
} from '@/shared/contracts';
import { countWords } from '@/server/validation/qualityGate';
import { copyToClipboard } from '@/lib/clipboard';
import { buildAuthHeaders } from '@/lib/auth/clientAuth';

interface CarouselPreviewerProps {
  carousel: CarouselBlueprint;
  onChange: (updated: CarouselBlueprint) => void;
  brandSlug?: string;
  authToken?: string | null;
}

export default function CarouselPreviewer({
  carousel,
  onChange,
  brandSlug,
  authToken,
}: CarouselPreviewerProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [copiedJson, setCopiedJson] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [readyPdfDownload, setReadyPdfDownload] = useState<{
    url: string;
    filename: string;
    bytes: number;
  } | null>(null);
  const activeBlobUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (activeBlobUrlRef.current) {
        URL.revokeObjectURL(activeBlobUrlRef.current);
        activeBlobUrlRef.current = null;
      }
    };
  }, []);

  const slides = Array.isArray(carousel?.slides) ? carousel.slides : [];
  const safeIndex = Math.min(activeIndex, Math.max(0, slides.length - 1));
  const activeSlide = slides[safeIndex];

  const handleUpdateDocumentTitle = (title: string) => {
    onChange({
      ...carousel,
      document_title: title,
    });
  };

  const handleUpdateSlide = (index: number, patch: Partial<CarouselSlideBlueprint>) => {
    const nextSlides = slides.map((s, idx) => {
      if (idx !== index) return s;
      const nextTitle = patch.title !== undefined ? patch.title : s.title;
      const nextContent = patch.content !== undefined ? patch.content : s.content;
      const maxWords = SLIDE_WORD_LIMITS[idx + 1] ?? s.max_words ?? 35;
      return {
        ...s,
        ...patch,
        word_count: countWords(`${nextTitle} ${nextContent}`),
        max_words: maxWords,
      };
    });
    onChange({
      ...carousel,
      slides: nextSlides,
    });
  };

  const handleCopyBlueprint = async () => {
    const ok = await copyToClipboard(JSON.stringify(carousel, null, 2));
    if (ok) {
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1600);
    }
  };

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    setPdfError(null);
    try {
      const res = await fetch('/api/v1/carousel/pdf', {
        method: 'POST',
        headers: buildAuthHeaders(authToken, {
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          carousel,
          brandSlug: brandSlug || 'editorial-studio',
        }),
      });

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok) {
        const data = contentType.includes('application/json')
          ? ((await res.json().catch(() => null)) as { error?: string } | null)
          : null;
        throw new Error(data?.error || `PDF export failed (HTTP ${res.status}).`);
      }

      const arrayBuffer = await res.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      const isPdfMagic =
        bytes.byteLength > 100 &&
        bytes[0] === 0x25 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x44 &&
        bytes[3] === 0x46 &&
        bytes[4] === 0x2d;

      if (!isPdfMagic) {
        const snippet = new TextDecoder().decode(bytes.slice(0, 200));
        throw new Error(
          snippet.includes('{')
            ? `Server did not return a valid PDF (${snippet}).`
            : 'Server returned an unexpected non-PDF response. Please retry.'
        );
      }

      if (activeBlobUrlRef.current) {
        URL.revokeObjectURL(activeBlobUrlRef.current);
      }

      const pdfBlob = new Blob([bytes], { type: 'application/pdf' });
      const objectUrl = URL.createObjectURL(pdfBlob);
      activeBlobUrlRef.current = objectUrl;

      const slug =
        (carousel.document_title || 'carousel')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 64) || 'carousel';
      const filename = `${slug}.pdf`;

      setReadyPdfDownload({
        url: objectUrl,
        filename,
        bytes: bytes.byteLength,
      });

      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = filename;
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'PDF download failed.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  if (!activeSlide) {
    return (
      <div className="border border-[var(--border-hairline)] rounded p-4 text-[12px] text-[var(--ink-secondary)]">
        No 7-slide carousel blueprint returned yet. Generate the carousel to populate all 7 slides.
      </div>
    );
  }

  const activeWordCount = countWords(`${activeSlide.title} ${activeSlide.content}`);
  const activeMaxWords = SLIDE_WORD_LIMITS[safeIndex + 1] ?? activeSlide.max_words ?? 35;
  const overBudget = activeWordCount > activeMaxWords;

  return (
    <div className="space-y-4 border-t border-[var(--border-hairline)] pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="font-sans text-[15px] font-bold text-[var(--ink-primary)]">
            7-Slide 4:5 Obsidian PDF Carousel
          </h4>
          <p className="text-[12px] text-[var(--ink-secondary)] font-mono tabular-nums">
            1080×1350 · {slides.length}/7 slides · Standalone PDF slide deck
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={downloadingPdf}
            onClick={() => void handleDownloadPdf()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[12px] font-bold studio-transition whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
          >
            {downloadingPdf ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            {downloadingPdf ? 'Compiling PDF…' : 'Download PDF'}
          </button>
          <button
            type="button"
            onClick={handleCopyBlueprint}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[var(--border-control)] bg-[var(--bg-surface)] text-[12px] font-bold text-[var(--ink-primary)] hover:bg-[var(--bg-inset)] studio-transition whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedJson ? (
              <Check className="w-3.5 h-3.5 text-[#1F6E4A] dark:text-[#4ADE80]" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            {copiedJson ? 'Blueprint Copied' : 'Copy JSON'}
          </button>
        </div>
      </div>

      {readyPdfDownload && !pdfError && (
        <div className="rounded border border-[#1F6E4A]/40 bg-[#1F6E4A]/10 px-3 py-2 text-[12px] flex flex-wrap items-center justify-between gap-2 text-[#1F6E4A] dark:text-[#4ADE80]">
          <span className="font-mono">
            Compiled {readyPdfDownload.filename} ({Math.round(readyPdfDownload.bytes / 1024)} KB)
          </span>
          <a
            href={readyPdfDownload.url}
            download={readyPdfDownload.filename}
            className="underline font-bold hover:opacity-80"
          >
            Save PDF file
          </a>
        </div>
      )}

      {pdfError && (
        <div className="rounded border border-[#BA1A1A]/40 bg-[#BA1A1A]/10 px-3 py-2 text-[12px] text-[#BA1A1A] dark:text-[#F87171]">
          {pdfError}
        </div>
      )}

      {/* Document Title Field */}
      <label className="flex flex-col gap-1.5">
        <span className="text-[12px] font-bold text-[var(--ink-primary)]">
          PDF Document Title
        </span>
        <input
          type="text"
          value={carousel.document_title}
          onChange={(e) => handleUpdateDocumentTitle(e.target.value)}
          placeholder="Concise carousel title (15-90 chars)"
          className="w-full rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3.5 py-2 text-[14px] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
        />
      </label>

      {/* Compact 7-Slide Selector Strip */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex-1 min-w-0 grid grid-cols-7 gap-1 border border-[var(--border-hairline)] bg-[var(--bg-container-low)] dark:bg-[var(--bg-inset)] p-1 rounded">
          {slides.map((s, idx) => {
            const wc = countWords(`${s.title} ${s.content}`);
            const limit = SLIDE_WORD_LIMITS[idx + 1] ?? 35;
            const isOver = wc > limit;
            const isActive = idx === safeIndex;
            return (
              <button
                key={idx}
                type="button"
                title={`0${idx + 1} · ${s.role}`}
                onClick={() => setActiveIndex(idx)}
                className={`h-7 rounded-sm text-[11px] font-mono tabular-nums studio-transition inline-flex items-center justify-center cursor-pointer ${
                  isActive
                    ? 'bg-[var(--accent-button)] text-white font-semibold'
                    : isOver
                      ? 'text-[#BA1A1A] dark:text-[#F87171] hover:bg-[var(--bg-surface)]'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-surface)]'
                }`}
              >
                0{idx + 1}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
            disabled={safeIndex === 0}
            aria-label="Previous slide"
            className="p-1.5 rounded border border-[var(--border-control)] bg-[var(--bg-surface)] disabled:opacity-35 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setActiveIndex((i) => Math.min(slides.length - 1, i + 1))}
            disabled={safeIndex >= slides.length - 1}
            aria-label="Next slide"
            className="p-1.5 rounded border border-[var(--border-control)] bg-[var(--bg-surface)] disabled:opacity-35 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 4:5 Obsidian Live Visual Preview + Inline Editor */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-5">
          <div className="aspect-[4/5] w-full max-w-[280px] mx-auto rounded-md bg-[#0F172A] text-[#F8FAFC] p-5 flex flex-col justify-between border border-[#334155] select-none">
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[var(--accent-cobalt-highlight)]">
              <span>
                SLIDE 0{safeIndex + 1} / 0{slides.length}
              </span>
              <span className="text-slate-400 uppercase">{activeSlide.role}</span>
            </div>

            <div className="space-y-3 my-auto py-4">
              <div className="w-8 h-0.5 bg-[var(--accent-cobalt-highlight)]" />
              <h5 className="font-display text-lg font-semibold leading-snug text-[#F8FAFC] text-balance">
                {activeSlide.title || 'Untitled Slide'}
              </h5>
              <p className="text-xs leading-relaxed text-slate-300 whitespace-pre-line">
                {activeSlide.content || 'Add concise slide content...'}
              </p>
            </div>

            <div className="flex items-end justify-between gap-3 pt-3 border-t border-slate-800 text-[10px] font-mono text-slate-400">
              <span className="min-w-0 leading-tight">{carousel.document_title || 'Brief Deck'}</span>
              <span className="text-[var(--accent-cobalt-highlight)] shrink-0 whitespace-nowrap">
                {safeIndex === slides.length - 1 ? 'Save & Share' : 'Swipe →'}
              </span>
            </div>
          </div>
        </div>

        <div className="xl:col-span-7 space-y-3">
          <div className="flex items-center justify-between text-[12px] font-mono tabular-nums">
            <span className="text-[var(--ink-secondary)]">
              Slide {safeIndex + 1} ({activeSlide.role})
            </span>
            <span
              className={
                overBudget
                  ? 'inline-flex items-center gap-1 text-[#BA1A1A] dark:text-[#F87171] font-medium'
                  : 'text-[#1F6E4A] dark:text-[#4ADE80] font-medium'
              }
            >
              {overBudget && <AlertCircle className="w-3.5 h-3.5 shrink-0" />}
              {activeWordCount}/{activeMaxWords} words
            </span>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] font-bold text-[var(--ink-primary)]">Slide Headline</span>
            <input
              type="text"
              value={activeSlide.title}
              onChange={(e) => handleUpdateSlide(safeIndex, { title: e.target.value })}
              className="w-full rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 py-2 text-[14px] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] font-bold text-[var(--ink-primary)]">
              Slide Body (supports → arrows)
            </span>
            <textarea
              rows={5}
              value={activeSlide.content}
              onChange={(e) => handleUpdateSlide(safeIndex, { content: e.target.value })}
              className="w-full rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 py-2 text-[14px] leading-[21px] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-primary)] resize-y"
            />
          </label>
        </div>
      </div>
    </div>
  );
}
