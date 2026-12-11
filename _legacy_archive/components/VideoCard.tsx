import React, { useState } from 'react';
import { AIVideo } from '../types';
import { ArrowUpRight, Play, Video as VideoIcon } from 'lucide-react';
import { getDisplayImageUrl } from '../utils/imageUtils';

interface VideoCardProps {
  video: AIVideo;
  onAnalyze?: (video: AIVideo) => void;
}

const VideoCard: React.FC<VideoCardProps> = ({ video, onAnalyze }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const displayThumb = getDisplayImageUrl(video.thumbnail, video.title);

  return (
    <article className="group bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl overflow-hidden flex flex-col h-full hover:border-black/[0.18] dark:hover:border-white/[0.2] shadow-[0_1px_6px_rgba(0,0,0,0.025)] transition-all duration-200">
      <a
        href={video.url}
        target="_blank"
        rel="noopener noreferrer"
        className="relative aspect-[16/9] w-full overflow-hidden bg-[#EBEBF0] dark:bg-[#1F222A] block border-b border-black/[0.05] dark:border-white/[0.06]"
        aria-label={`Watch ${video.title} on YouTube`}
      >
        {!imgFailed ? (
          <img
            src={displayThumb}
            alt={video.title}
            referrerPolicy="no-referrer"
            loading="lazy"
            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-[#EFEFF4] to-[#E5E5EA] dark:from-[#1C1E26] dark:to-[#12141A]">
            <VideoIcon className="w-7 h-7 text-[#86868B] mb-2" />
            <span className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
              {video.channel}
            </span>
          </div>
        )}

        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors duration-200 flex items-center justify-center">
          <span className="w-11 h-11 rounded-full bg-white/95 text-[#1D1D1F] flex items-center justify-center shadow-lg opacity-0 group-hover:opacity-100 scale-95 group-hover:scale-100 transition-all duration-150">
            <Play className="w-4 h-4 fill-current ml-0.5" />
          </span>
        </div>
      </a>

      <div className="p-5 flex flex-col flex-grow">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6E6E73] dark:text-[#98989D] mb-2.5">
          <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate max-w-[160px]">
            {video.channel}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{video.publishedDate}</span>
          {video.views && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{video.views}</span>
            </>
          )}
        </div>

        <a
          href={video.url}
          target="_blank"
          rel="noopener noreferrer"
          className="font-display text-[16px] font-bold text-[#1D1D1F] dark:text-[#F5F5F7] hover:text-[#0071E3] dark:hover:text-[#0A84FF] transition-colors mb-2 line-clamp-2 leading-snug text-balance"
        >
          {video.title}
        </a>

        <p className="text-[13.5px] text-[#515154] dark:text-[#A1A1A6] leading-relaxed line-clamp-2 mb-5">
          {video.description}
        </p>

        <div className="mt-auto pt-3.5 border-t border-black/[0.05] dark:border-white/[0.06] flex items-center justify-between gap-3">
          {onAnalyze ? (
            <button
              type="button"
              onClick={() => onAnalyze(video)}
              className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#1D1D1F] hover:bg-black text-white dark:bg-[#F5F5F7] dark:hover:bg-white dark:text-[#1D1D1F] transition-colors cursor-pointer whitespace-nowrap"
            >
              Draft Social Posts
            </button>
          ) : (
            <span />
          )}

          <a
            href={video.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#0071E3] dark:text-[#0A84FF] hover:underline whitespace-nowrap shrink-0"
          >
            Watch
            <ArrowUpRight className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    </article>
  );
};

export default VideoCard;
