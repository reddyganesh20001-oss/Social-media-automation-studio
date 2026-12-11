'use client';

import React from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import type { GateViolation, GenerationMeta, PlatformId } from '@/shared/contracts';

interface SafetyMeterBarProps {
  platform: PlatformId;
  post: string;
  topicTag?: string;
  violations: GateViolation[];
  meta?: GenerationMeta;
}

export default function SafetyMeterBar({
  platform,
  post,
  topicTag,
  violations,
  meta,
}: SafetyMeterBarProps) {
  const safePost = typeof post === 'string' ? post : '';
  const safeViolations = Array.isArray(violations) ? violations : [];
  const charCount = safePost.trim().length;

  const limitCap = platform === 'x' ? 270 : platform === 'threads' ? 480 : 1200;
  const passed = safeViolations.length === 0 && !meta?.degraded;

  return (
    <div className="space-y-2 py-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 font-mono text-[12px] leading-[16px] font-medium tabular-nums">
          {passed ? (
            <span className="inline-flex items-center gap-1.5 text-[#1F6E4A] dark:text-[#4ADE80]">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                Gate Pass · {charCount}/{limitCap} chars
              </span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[#BA1A1A] dark:text-[#F87171]">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>
                {safeViolations.length} Violation{safeViolations.length === 1 ? '' : 's'} ·{' '}
                {charCount}/{limitCap} chars
              </span>
            </span>
          )}
        </div>

        <span className="text-[13px] leading-[18px] text-[var(--ink-secondary)]">
          {platform === 'threads' && topicTag
            ? `Tag ${topicTag} · Voice match verified`
            : passed
              ? 'Voice match verified'
              : meta?.repairAttempted
                ? meta.repairedSuccessfully
                  ? 'Self-repaired'
                  : 'Needs edit'
                : 'Review limits'}
        </span>
      </div>

      {safeViolations.length > 0 && (
        <ul className="space-y-1 text-[12px] text-[#BA1A1A] dark:text-[#F87171] bg-red-500/10 border border-red-500/35 rounded px-3 py-2">
          {safeViolations.map((v, idx) => (
            <li key={`${v.code}-${idx}`} className="flex items-start gap-2 leading-relaxed">
              <span className="font-mono text-[11px] shrink-0 mt-0.5">{v.code}</span>
              <span className="text-[var(--ink-primary)]">{v.message}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
