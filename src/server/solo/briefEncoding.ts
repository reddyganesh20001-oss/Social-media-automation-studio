import type { SoloBreakdown, SoloEditorAnswers } from '@/shared/contracts';

const STRUCTURED_BRIEF_PREFIX = '__SOLO_V2__:';

export function encodeStructuredBriefColumns(params: {
  takeaway?: string;
  angle?: string;
  focusNote?: string;
  breakdown?: SoloBreakdown;
  editorAnswers?: SoloEditorAnswers;
}): { takeaway: string; angle: string; focusNote: string | null } {
  const takeaway = (params.breakdown?.overview || params.takeaway || '').trim();
  const angle = (
    params.editorAnswers?.customAngle ||
    params.editorAnswers?.selectedAngle ||
    params.angle ||
    params.breakdown?.suggestedAngles[0] ||
    ''
  ).trim();
  const trimNote = (params.editorAnswers?.trimNote ?? params.focusNote ?? '').trim();

  if (!params.breakdown && !params.editorAnswers) {
    return {
      takeaway,
      angle,
      focusNote: trimNote || null,
    };
  }

  const encoded = `${STRUCTURED_BRIEF_PREFIX}${JSON.stringify({
    trimNote,
    breakdown: params.breakdown,
    editorAnswers: params.editorAnswers,
  })}`;

  return {
    takeaway,
    angle,
    focusNote: encoded,
  };
}

export function decodeStructuredBriefColumns(row: {
  takeaway: string;
  angle: string;
  focusNote: string | null;
}): {
  takeaway: string;
  angle: string;
  focusNote: string;
  breakdown: SoloBreakdown;
  editorAnswers: SoloEditorAnswers;
} {
  const rawNote = row.focusNote ?? '';
  if (rawNote.startsWith(STRUCTURED_BRIEF_PREFIX)) {
    try {
      const parsed = JSON.parse(rawNote.slice(STRUCTURED_BRIEF_PREFIX.length)) as {
        trimNote?: string;
        breakdown?: SoloBreakdown;
        editorAnswers?: SoloEditorAnswers;
      };
      const breakdown: SoloBreakdown = {
        overview: parsed.breakdown?.overview || row.takeaway,
        takeaways: Array.isArray(parsed.breakdown?.takeaways) ? parsed.breakdown.takeaways : [],
        drawbacks: Array.isArray(parsed.breakdown?.drawbacks) ? parsed.breakdown.drawbacks : [],
        suggestedAngles: Array.isArray(parsed.breakdown?.suggestedAngles)
          ? parsed.breakdown.suggestedAngles
          : row.angle
            ? [row.angle]
            : [],
      };
      const editorAnswers: SoloEditorAnswers = {
        selectedAngle:
          parsed.editorAnswers?.selectedAngle || row.angle || breakdown.suggestedAngles[0] || '',
        customAngle: parsed.editorAnswers?.customAngle || '',
        targetAudience:
          parsed.editorAnswers?.targetAudience || 'Practicing engineers & technical founders',
        trimNote: parsed.editorAnswers?.trimNote ?? parsed.trimNote ?? '',
        includeCarousel: Boolean(parsed.editorAnswers?.includeCarousel),
      };
      return {
        takeaway: row.takeaway,
        angle: row.angle,
        focusNote: editorAnswers.trimNote,
        breakdown,
        editorAnswers,
      };
    } catch {
      // Fall through to legacy parser
    }
  }

  return {
    takeaway: row.takeaway,
    angle: row.angle,
    focusNote: rawNote,
    breakdown: {
      overview: row.takeaway,
      takeaways: row.takeaway
        ? [{ id: 'tk_legacy_1', text: row.takeaway, selected: true }]
        : [],
      drawbacks: [],
      suggestedAngles: row.angle ? [row.angle] : [],
    },
    editorAnswers: {
      selectedAngle: row.angle || '',
      customAngle: '',
      targetAudience: 'Practicing engineers & technical founders',
      trimNote: rawNote,
      includeCarousel: false,
    },
  };
}
