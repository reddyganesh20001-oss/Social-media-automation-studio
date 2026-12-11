import React, { useState, useEffect } from 'react';
import { RankedArticle } from '../types';
import { ingestExternalUrl, validateCustomRssFeed } from '../services/geminiService';
import { X, Link2, Rss, Loader2, CheckCircle2, AlertTriangle, ArrowRight } from 'lucide-react';

export interface UrlIngestTiming {
  extractMs: number;
  startedAt: number;
}

interface UrlIngestModalProps {
  isOpen: boolean;
  initialTab: 'url' | 'rss';
  activeTopicLabel: string;
  onClose: () => void;
  onArticleIngested: (article: RankedArticle, timing?: UrlIngestTiming) => void;
  onAttachRssFeed: (name: string, url: string) => void;
}

const UrlIngestModal: React.FC<UrlIngestModalProps> = ({
  isOpen,
  initialTab,
  activeTopicLabel,
  onClose,
  onArticleIngested,
  onAttachRssFeed,
}) => {
  const [tab, setTab] = useState<'url' | 'rss'>(initialTab);
  const [urlInput, setUrlInput] = useState('');
  const [rssUrlInput, setRssUrlInput] = useState('');
  const [rssNameInput, setRssNameInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [extractElapsedMs, setExtractElapsedMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [rssPreview, setRssPreview] = useState<{
    feedTitle: string;
    itemCount: number;
    sampleTitles: string[];
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setError(null);
      setRssPreview(null);
      setExtractElapsedMs(0);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const handleIngestUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    const startedAt = performance.now();
    setLoading(true);
    setExtractElapsedMs(0);
    setError(null);
    const timerId = window.setInterval(() => {
      setExtractElapsedMs(Math.round(performance.now() - startedAt));
    }, 100);
    try {
      const { article } = await ingestExternalUrl(trimmed);
      const extractMs = Math.round(performance.now() - startedAt);
      setUrlInput('');
      onArticleIngested(article, { extractMs, startedAt });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read that URL.');
    } finally {
      window.clearInterval(timerId);
      setLoading(false);
    }
  };

  const handleVerifyRss = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = rssUrlInput.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    setRssPreview(null);
    try {
      const result = await validateCustomRssFeed(trimmed);
      setRssPreview({
        feedTitle: result.feedTitle,
        itemCount: result.itemCount,
        sampleTitles: result.sampleTitles,
      });
      if (!rssNameInput.trim()) {
        setRssNameInput(result.feedTitle);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not validate RSS feed.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmAttachRss = () => {
    if (!rssUrlInput.trim() || !rssPreview) return;
    onAttachRssFeed(rssNameInput.trim() || rssPreview.feedTitle, rssUrlInput.trim());
    setRssUrlInput('');
    setRssNameInput('');
    setRssPreview(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-md flex items-center justify-center p-4 z-50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ingest-modal-title"
    >
      <div className="bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.1] rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden animate-fadeIn">
        {/* Header */}
        <div className="px-6 py-4 border-b border-black/[0.06] dark:border-white/[0.07] flex items-center justify-between gap-4">
          <h3
            id="ingest-modal-title"
            className="font-display text-base font-bold text-[#1D1D1F] dark:text-[#F5F5F7]"
          >
            Bring Your Own Sources
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white cursor-pointer"
            aria-label="Close source import sheet"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Segmented Tab Control */}
        <div className="px-6 pt-5">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.06] dark:border-white/[0.08]">
            <button
              type="button"
              onClick={() => {
                setTab('url');
                setError(null);
              }}
              className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                tab === 'url'
                  ? 'bg-white dark:bg-[#1C1F26] text-[#1D1D1F] dark:text-white shadow-sm'
                  : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              Analyze Article or YouTube Link
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('rss');
                setError(null);
              }}
              className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                tab === 'rss'
                  ? 'bg-white dark:bg-[#1C1F26] text-[#1D1D1F] dark:text-white shadow-sm'
                  : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
              }`}
            >
              <Rss className="w-3.5 h-3.5" />
              Attach Custom RSS Feed
            </button>
          </div>
        </div>

        <div className="p-6 space-y-4">
          {error && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {tab === 'url' ? (
            <form onSubmit={handleIngestUrl} className="space-y-4">
              <p className="text-xs text-[#6E6E73] dark:text-[#98989D] leading-relaxed">
                Paste any public blog post, news article, arXiv page, Substack essay, or YouTube URL. We will read the full source and load it straight into your workspace for drafting.
              </p>
              <div>
                <label className="block text-xs font-semibold text-[#424245] dark:text-[#D1D1D6] mb-1.5">
                  Article or YouTube URL
                </label>
                <input
                  type="url"
                  required
                  autoFocus
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://example.com/blog/launch or https://youtube.com/watch?v=..."
                  className="w-full bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.1] dark:border-white/[0.12] rounded-xl px-3.5 py-2.5 text-sm text-[#1D1D1F] dark:text-white placeholder-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0071E3]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading || !urlInput.trim()}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-semibold bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] text-white disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Extracting Source... {(extractElapsedMs / 1000).toFixed(1)}s
                    </>
                  ) : (
                    <>
                      Extract &amp; Draft
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <p className="text-xs text-[#6E6E73] dark:text-[#98989D] leading-relaxed">
                Attach any RSS or Atom feed directly to <strong className="text-[#1D1D1F] dark:text-white">{activeTopicLabel}</strong>. Its live posts will merge right into your feed and Content Agent scouting pool.
              </p>

              <form onSubmit={handleVerifyRss} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-[#424245] dark:text-[#D1D1D6] mb-1.5">
                    RSS or Atom Feed URL
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="url"
                      required
                      value={rssUrlInput}
                      onChange={(e) => {
                        setRssUrlInput(e.target.value);
                        setRssPreview(null);
                      }}
                      placeholder="https://simonwillison.net/atom/everything/"
                      className="flex-1 bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.1] dark:border-white/[0.12] rounded-xl px-3.5 py-2 text-sm text-[#1D1D1F] dark:text-white placeholder-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0071E3]"
                    />
                    <button
                      type="submit"
                      disabled={loading || !rssUrlInput.trim()}
                      className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#1D1D1F] dark:bg-white text-white dark:text-[#1D1D1F] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      {loading ? 'Checking...' : 'Verify Feed'}
                    </button>
                  </div>
                </div>
              </form>

              {rssPreview && (
                <div className="p-4 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] space-y-3 animate-fadeIn">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-4 h-4" />
                      Verified Feed ({rssPreview.itemCount} items)
                    </span>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] mb-1">
                      Display Name
                    </label>
                    <input
                      type="text"
                      value={rssNameInput}
                      onChange={(e) => setRssNameInput(e.target.value)}
                      className="w-full bg-white dark:bg-[#16181D] border border-black/[0.1] dark:border-white/[0.12] rounded-lg px-3 py-1.5 text-xs text-[#1D1D1F] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0071E3]"
                    />
                  </div>

                  {rssPreview.sampleTitles.length > 0 && (
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                        Latest headlines detected:
                      </span>
                      <ul className="text-xs text-[#424245] dark:text-[#D1D1D6] space-y-1 list-disc pl-4">
                        {rssPreview.sampleTitles.map((t, i) => (
                          <li key={i} className="truncate">
                            {t}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={handleConfirmAttachRss}
                      className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] text-white cursor-pointer"
                    >
                      Attach to {activeTopicLabel}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default UrlIngestModal;
