import React, { useState } from 'react';
import { RankedArticle } from '../types';
import { ArrowUpRight, Newspaper, Bookmark, Check } from 'lucide-react';
import { getDisplayImageUrl } from '../utils/imageUtils';

interface NewsCardProps {
  article: RankedArticle;
  variant?: 'lead' | 'grid' | 'list';
  isBookmarked?: boolean;
  isSelected?: boolean;
  onToggleBookmark?: () => void;
  onToggleSelect?: () => void;
  onClick: () => void;
}

const NewsCard: React.FC<NewsCardProps> = ({
  article,
  variant = 'grid',
  isBookmarked = false,
  isSelected = false,
  onToggleBookmark,
  onToggleSelect,
  onClick,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const displayImage = getDisplayImageUrl(article.heroImage, article.title);
  const rankStr = String(article.rank).padStart(2, '0');

  const handleActionClick = (e: React.MouseEvent, fn?: () => void) => {
    e.stopPropagation();
    fn?.();
  };

  if (variant === 'lead') {
    return (
      <article
        onClick={onClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick();
          }
        }}
        role="button"
        tabIndex={0}
        className={`group bg-white dark:bg-[#16181D] border rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3] ${
          isSelected
            ? 'border-[#0071E3] dark:border-[#0A84FF] ring-1 ring-[#0071E3]/30'
            : 'border-black/[0.07] dark:border-white/[0.08] hover:border-black/[0.18] dark:hover:border-white/[0.2] shadow-[0_2px_12px_rgba(0,0,0,0.03)]'
        }`}
      >
        {/* Editorial Left Copy (7 cols) */}
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-5">
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6E6E73] dark:text-[#98989D]">
                <span className="font-semibold text-[#0071E3] dark:text-[#0A84FF]">Lead Story</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                  {article.source}
                </span>
                {article.coverageCount && article.coverageCount > 1 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {article.coverageCount} outlets
                    </span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{article.publishedDate}</span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {onToggleSelect && (
                  <button
                    type="button"
                    onClick={(e) => handleActionClick(e, onToggleSelect)}
                    aria-label={isSelected ? 'Deselect story for synthesis' : 'Select story for synthesis'}
                    title="Select for multi-story synthesis"
                    className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#0071E3] dark:bg-[#0A84FF] border-transparent text-white'
                        : 'bg-[#F5F5F7] dark:bg-[#23262F] border-black/[0.08] dark:border-white/[0.1] text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white'
                    }`}
                  >
                    <Check className={`w-3.5 h-3.5 ${isSelected ? 'opacity-100' : 'opacity-40'}`} />
                  </button>
                )}
                {onToggleBookmark && (
                  <button
                    type="button"
                    onClick={(e) => handleActionClick(e, onToggleBookmark)}
                    aria-label={isBookmarked ? 'Remove bookmark' : 'Save story'}
                    title={isBookmarked ? 'Saved' : 'Save story'}
                    className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                      isBookmarked
                        ? 'bg-[#1D1D1F] dark:bg-white border-transparent text-white dark:text-[#1D1D1F]'
                        : 'bg-[#F5F5F7] dark:bg-[#23262F] border-black/[0.08] dark:border-white/[0.1] text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white'
                    }`}
                  >
                    <Bookmark className={`w-3.5 h-3.5 ${isBookmarked ? 'fill-current' : ''}`} />
                  </button>
                )}
              </div>
            </div>

            <h2 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] group-hover:text-[#0071E3] dark:group-hover:text-[#0A84FF] transition-colors leading-[1.22] text-balance">
              {article.title}
            </h2>

            <p className="text-[15px] text-[#515154] dark:text-[#A1A1A6] leading-relaxed line-clamp-3 max-w-2xl">
              {article.analysis.summary}
            </p>
          </div>

          <div className="pt-4 border-t border-black/[0.06] dark:border-white/[0.07] flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-3 font-mono text-[#6E6E73] dark:text-[#98989D] tabular-nums">
              <span>
                Impact <strong className="text-[#1D1D1F] dark:text-white font-semibold">{article.analysis.growthPotential}/10</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Reach <strong className="text-[#1D1D1F] dark:text-white font-semibold">{article.analysis.reachSpeed}/10</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>{article.readingTime}</span>
            </div>

            <span className="inline-flex items-center gap-1.5 font-semibold text-[#0071E3] dark:text-[#0A84FF] whitespace-nowrap">
              Read &amp; Draft Posts
              <ArrowUpRight className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </span>
          </div>
        </div>

        {/* Media Right Column (5 cols) */}
        <div className="lg:col-span-5 relative min-h-[220px] lg:min-h-full bg-[#EBEBF0] dark:bg-[#1F222A] overflow-hidden border-t lg:border-t-0 lg:border-l border-black/[0.06] dark:border-white/[0.07]">
          {!imgFailed ? (
            <img
              src={displayImage}
              alt={article.title}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
              onError={() => setImgFailed(true)}
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-gradient-to-br from-[#EFEFF4] to-[#E5E5EA] dark:from-[#1C1E26] dark:to-[#12141A]">
              <Newspaper className="w-8 h-8 text-[#86868B] mb-2" />
              <span className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
                {article.source}
              </span>
            </div>
          )}
        </div>
      </article>
    );
  }

  if (variant === 'list') {
    return (
      <article
        onClick={onClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick();
          }
        }}
        role="button"
        tabIndex={0}
        className={`group bg-white dark:bg-[#16181D] border rounded-xl px-4 py-3.5 flex items-center gap-4 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3] ${
          isSelected
            ? 'border-[#0071E3] dark:border-[#0A84FF] bg-[#0071E3]/[0.03] dark:bg-[#0A84FF]/[0.06]'
            : 'border-black/[0.06] dark:border-white/[0.07] hover:border-black/[0.18] dark:hover:border-white/[0.18]'
        }`}
      >
        {onToggleSelect && (
          <button
            type="button"
            onClick={(e) => handleActionClick(e, onToggleSelect)}
            aria-label={isSelected ? 'Deselect story' : 'Select story'}
            className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
              isSelected
                ? 'bg-[#0071E3] dark:bg-[#0A84FF] border-transparent text-white'
                : 'border-black/[0.18] dark:border-white/[0.2] text-transparent hover:border-[#0071E3]'
            }`}
          >
            <Check className="w-3.5 h-3.5" />
          </button>
        )}

        <span className="hidden sm:inline-block font-mono text-xs text-[#86868B] tabular-nums w-6 shrink-0">
          {rankStr}
        </span>

        <div className="hidden sm:block w-16 h-11 rounded-lg overflow-hidden bg-[#EBEBF0] dark:bg-[#1F222A] shrink-0">
          {!imgFailed ? (
            <img
              src={displayImage}
              alt={article.title}
              referrerPolicy="no-referrer"
              loading="lazy"
              className="w-full h-full object-cover"
              onError={() => setImgFailed(true)}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <Newspaper className="w-4 h-4 text-[#86868B]" />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[#6E6E73] dark:text-[#98989D]">
            <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate max-w-[160px]">
              {article.source}
            </span>
            {article.coverageCount && article.coverageCount > 1 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {article.coverageCount} outlets
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{article.publishedDate}</span>
          </div>
          <h3 className="font-display text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] group-hover:text-[#0071E3] dark:group-hover:text-[#0A84FF] transition-colors truncate">
            {article.title}
          </h3>
        </div>

        <div className="hidden md:flex items-center gap-2 font-mono text-xs text-[#6E6E73] dark:text-[#98989D] tabular-nums shrink-0">
          <span>I {article.analysis.growthPotential}</span>
          <span aria-hidden="true">·</span>
          <span>R {article.analysis.reachSpeed}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onToggleBookmark && (
            <button
              type="button"
              onClick={(e) => handleActionClick(e, onToggleBookmark)}
              aria-label={isBookmarked ? 'Remove bookmark' : 'Save story'}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                isBookmarked
                  ? 'text-[#1D1D1F] dark:text-white'
                  : 'text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white'
              }`}
            >
              <Bookmark className={`w-4 h-4 ${isBookmarked ? 'fill-current' : ''}`} />
            </button>
          )}
          <ArrowUpRight className="w-4 h-4 text-[#0071E3] dark:text-[#0A84FF] opacity-70 group-hover:opacity-100" />
        </div>
      </article>
    );
  }

  return (
    <article
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      role="button"
      tabIndex={0}
      className={`group bg-white dark:bg-[#16181D] border rounded-2xl overflow-hidden flex flex-col h-full transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3] ${
        isSelected
          ? 'border-[#0071E3] dark:border-[#0A84FF] ring-1 ring-[#0071E3]/30'
          : 'border-black/[0.07] dark:border-white/[0.08] hover:border-black/[0.18] dark:hover:border-white/[0.2] shadow-[0_1px_6px_rgba(0,0,0,0.025)]'
      }`}
    >
      {/* Clean 16:9 Media Frame */}
      <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#EBEBF0] dark:bg-[#1F222A] border-b border-black/[0.05] dark:border-white/[0.06]">
        {!imgFailed ? (
          <img
            src={displayImage}
            alt={article.title}
            referrerPolicy="no-referrer"
            loading="lazy"
            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-[#EFEFF4] to-[#E5E5EA] dark:from-[#1C1E26] dark:to-[#12141A]">
            <Newspaper className="w-7 h-7 text-[#86868B] mb-2" />
            <span className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D] line-clamp-2 max-w-[200px]">
              {article.source}
            </span>
          </div>
        )}

        {/* Quiet Floating Utility Actions on Hover / Active */}
        <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
          {onToggleSelect && (
            <button
              type="button"
              onClick={(e) => handleActionClick(e, onToggleSelect)}
              aria-label={isSelected ? 'Deselect story for synthesis' : 'Select story for synthesis'}
              title="Select for multi-story synthesis"
              className={`w-7 h-7 rounded-lg backdrop-blur-md flex items-center justify-center transition-all cursor-pointer ${
                isSelected
                  ? 'bg-[#0071E3] text-white opacity-100 shadow-sm'
                  : 'bg-black/50 text-white opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-black/75'
              }`}
            >
              <Check className="w-3.5 h-3.5" />
            </button>
          )}
          {onToggleBookmark && (
            <button
              type="button"
              onClick={(e) => handleActionClick(e, onToggleBookmark)}
              aria-label={isBookmarked ? 'Remove bookmark' : 'Save story'}
              title={isBookmarked ? 'Saved' : 'Save story'}
              className={`w-7 h-7 rounded-lg backdrop-blur-md flex items-center justify-center transition-all cursor-pointer ${
                isBookmarked
                  ? 'bg-[#1D1D1F] text-white opacity-100 shadow-sm'
                  : 'bg-black/50 text-white opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-black/75'
              }`}
            >
              <Bookmark className={`w-3.5 h-3.5 ${isBookmarked ? 'fill-current' : ''}`} />
            </button>
          )}
        </div>
      </div>

      {/* Editorial Body */}
      <div className="p-5 flex flex-col flex-grow">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6E6E73] dark:text-[#98989D] mb-2.5">
          <span className="font-mono text-[11px] font-medium text-[#86868B] tabular-nums">
            {rankStr}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate max-w-[155px]">
            {article.source}
          </span>
          {article.coverageCount && article.coverageCount > 1 && (
            <>
              <span aria-hidden="true">·</span>
              <span
                title={
                  article.relatedSources?.length
                    ? `Also covered by: ${article.relatedSources.join(', ')}`
                    : undefined
                }
                className="font-medium text-emerald-700 dark:text-emerald-400 tabular-nums"
              >
                {article.coverageCount} outlets
              </span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{article.publishedDate}</span>
        </div>

        <h3 className="font-display text-[16px] font-bold text-[#1D1D1F] dark:text-[#F5F5F7] group-hover:text-[#0071E3] dark:group-hover:text-[#0A84FF] transition-colors duration-150 mb-2 line-clamp-2 leading-snug text-balance">
          {article.title}
        </h3>

        <p className="text-[13.5px] text-[#515154] dark:text-[#A1A1A6] leading-relaxed line-clamp-3 mb-5">
          {article.analysis.summary}
        </p>

        <div className="mt-auto pt-3.5 border-t border-black/[0.05] dark:border-white/[0.06] flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-[#6E6E73] dark:text-[#98989D] font-mono tabular-nums">
            <span>
              Impact{' '}
              <strong className="text-[#1D1D1F] dark:text-white font-semibold">
                {article.analysis.growthPotential}/10
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Reach{' '}
              <strong className="text-[#1D1D1F] dark:text-white font-semibold">
                {article.analysis.reachSpeed}/10
              </strong>
            </span>
          </div>

          <span className="inline-flex items-center gap-1 font-semibold text-[#0071E3] dark:text-[#0A84FF] whitespace-nowrap shrink-0">
            Analyze
            <ArrowUpRight className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </span>
        </div>
      </div>
    </article>
  );
};

export default NewsCard;
