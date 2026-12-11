import React, { useMemo, useState } from 'react';
import { AgentPlatform, VoiceRegister } from '../types';
import { evaluateClientPlatformGates, copyTextToClipboard } from '../utils/platformGates';
import {
  CheckCircle2,
  AlertTriangle,
  Wand2,
  Loader2,
  Copy,
  Check,
  MessageSquarePlus,
  Eye,
  EyeOff,
} from 'lucide-react';

interface PlatformGateBarProps {
  platform: AgentPlatform;
  content: string;
  customBannedPhrases?: string;
  voiceRegister?: VoiceRegister;
  firstComment: string;
  onChangeFirstComment: (val: string) => void;
  threadsTopicTag?: string;
  onChangeThreadsTopicTag?: (val: string) => void;
  onAutoFix?: (instruction: string) => Promise<void> | void;
  isFixing?: boolean;
  compact?: boolean;
}

const PlatformGateBar: React.FC<PlatformGateBarProps> = ({
  platform,
  content,
  customBannedPhrases,
  voiceRegister = 'plain_global' as VoiceRegister,
  firstComment,
  onChangeFirstComment,
  threadsTopicTag = '',
  onChangeThreadsTopicTag,
  onAutoFix,
  isFixing = false,
  compact = false,
}) => {
  const [showFoldPreview, setShowFoldPreview] = useState(false);
  const [copiedReply, setCopiedReply] = useState(false);

  const report = useMemo(
    () => evaluateClientPlatformGates(platform, content, customBannedPhrases, voiceRegister),
    [platform, content, customBannedPhrases, voiceRegister]
  );

  const handleCopyReply = async () => {
    if (!firstComment.trim()) return;
    const ok = await copyTextToClipboard(firstComment);
    if (ok) {
      setCopiedReply(true);
      setTimeout(() => setCopiedReply(false), 1800);
    }
  };

  const handleTriggerFix = () => {
    if (!onAutoFix || report.fixInstructions.length === 0) return;
    onAutoFix(
      `Fix every platform quality-gate violation strictly while preserving verified facts and tone: ${report.fixInstructions.join(' ')}`
    );
  };

  const aboveFold = content.slice(0, 210);
  const belowFold = content.slice(210);

  return (
    <div className="space-y-3 pt-3 border-t border-black/[0.06] dark:border-white/[0.07]">
      {/* Live Deterministic Algorithm Gates Strip (Zero-pill clean inline text) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px]">
          {report.items.map((item) => (
            <span
              key={item.id}
              title={item.detail}
              className={`inline-flex items-center gap-1 font-medium ${
                item.status === 'pass'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : item.status === 'warn'
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-red-600 dark:text-red-400'
              }`}
            >
              {item.status === 'pass' ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="tabular-nums">{item.label}</span>
            </span>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {platform === 'linkedin' && content.trim().length > 0 && (
            <button
              type="button"
              onClick={() => setShowFoldPreview((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-black/[0.08] dark:border-white/[0.1] text-[11px] font-semibold text-[#424245] dark:text-[#D1D1D6] hover:text-[#1D1D1F] dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {showFoldPreview ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
              {showFoldPreview ? 'Hide Fold' : '210c Fold Preview'}
            </button>
          )}

          {onAutoFix && (report.failCount > 0 || report.warnCount > 0) && (
            <button
              type="button"
              onClick={handleTriggerFix}
              disabled={isFixing}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isFixing ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Wand2 className="w-3 h-3" />
              )}
              Auto-Fix {report.failCount > 0 ? `${report.failCount} Gate${report.failCount > 1 ? 's' : ''}` : 'Length'}
            </button>
          )}
        </div>
      </div>

      {/* Actionable violation explanations if any */}
      {report.failCount > 0 && (
        <div className="text-[11.5px] text-red-700 dark:text-red-300 space-y-0.5 pl-1">
          {report.items
            .filter((i) => i.status === 'fail')
            .map((i) => (
              <p key={i.id}>• {i.detail}</p>
            ))}
        </div>
      )}

      {/* LinkedIn 210-char "...see more" Fold Simulator */}
      {platform === 'linkedin' && showFoldPreview && (
        <div className="p-3.5 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.09] text-[13px] leading-relaxed">
          <div className="flex items-center justify-between mb-2 text-[11px] font-mono text-[#6E6E73] dark:text-[#98989D] tabular-nums">
            <span>LinkedIn Feed Cutoff Simulator</span>
            <span>First line: {report.firstLineLength} / 210 chars</span>
          </div>
          <p className="whitespace-pre-wrap text-[#1D1D1F] dark:text-[#F5F5F7]">
            {aboveFold}
            {belowFold && (
              <span className="font-semibold text-[#0071E3] dark:text-[#0A84FF] mx-1">
                ...see more
              </span>
            )}
          </p>
          {belowFold && (
            <p className="whitespace-pre-wrap text-[#86868B] dark:text-[#6E6E73] mt-1.5 pt-1.5 border-t border-dashed border-black/[0.12] dark:border-white/[0.12]">
              {belowFold}
            </p>
          )}
        </div>
      )}

      {/* Threads Plain-Text Topic Tag */}
      {platform === 'threads' && onChangeThreadsTopicTag && !compact && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D] whitespace-nowrap">
            Threads Topic Tag (no #, no spaces):
          </label>
          <input
            type="text"
            value={threadsTopicTag}
            onChange={(e) =>
              onChangeThreadsTopicTag(e.target.value.replace(/^#+/, '').replace(/\s+/g, '').slice(0, 50))
            }
            placeholder="e.g., OpenSourceAI"
            className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3]"
          />
        </div>
      )}

      {/* First-Comment / Self-Reply Companion (Solves the #1 Reach Killer across X, Threads & LinkedIn) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#6E6E73] dark:text-[#98989D]">
            <MessageSquarePlus className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" />
            {platform === 'linkedin'
              ? 'First Comment (Source Link — Keeps Body Penalty-Free)'
              : platform === 'x'
                ? 'Manual Self-Reply (Post by hand on X — avoids $0.20/link API fee & reply bot risk)'
                : 'Self-Reply Companion (Source Link — Keeps Main Post Penalty-Free)'}
          </span>
          <button
            type="button"
            onClick={handleCopyReply}
            disabled={!firstComment.trim()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-black/[0.08] dark:border-white/[0.1] text-[11px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-[#0071E3] transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            {copiedReply ? (
              <Check className="w-3 h-3 text-emerald-600" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
            {copiedReply ? 'Copied' : platform === 'linkedin' ? 'Copy Comment' : 'Copy Reply'}
          </button>
        </div>
        <textarea
          value={firstComment}
          onChange={(e) => onChangeFirstComment(e.target.value)}
          rows={compact ? 1 : 2}
          placeholder="Source attribution and verified link for your first comment / reply..."
          className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.07] dark:border-white/[0.09] text-xs font-mono text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3] resize-y"
        />
      </div>
    </div>
  );
};

export default PlatformGateBar;
