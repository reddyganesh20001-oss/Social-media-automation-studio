import { jsPDF } from 'jspdf';
import {
  CarouselDeckPlan,
  CarouselSlide,
  CarouselTemplateId,
  EditorialAspectRatio,
  EditorialCardSpec,
  EditorialCardTheme,
} from '../types';

export interface ThemePalette {
  bg: string;
  bgSecondary: string;
  surface: string;
  border: string;
  gridLine: string;
  ink: string;
  muted: string;
  accent: string;
  accentSoft: string;
  positive: string;
  positiveBg: string;
  caution: string;
  cautionBg: string;
  isLight?: boolean;
}

export const CAROUSEL_THEME_OPTIONS: {
  id: EditorialCardTheme;
  label: string;
  swatchBg: string;
  swatchAccent: string;
}[] = [
  { id: 'obsidian', label: 'Obsidian', swatchBg: '#0F172A', swatchAccent: '#06B6D4' },
  { id: 'paper', label: 'Paper', swatchBg: '#F8F8FA', swatchAccent: '#0071E3' },
  { id: 'warm_sand', label: 'Warm Sand', swatchBg: '#F6F1E7', swatchAccent: '#C84B31' },
  { id: 'cobalt', label: 'Cobalt', swatchBg: '#0C1428', swatchAccent: '#60A5FA' },
  { id: 'emerald_lab', label: 'Lab Green', swatchBg: '#071410', swatchAccent: '#10B981' },
  { id: 'crimson_noir', label: 'Noir Red', swatchBg: '#0A0A0D', swatchAccent: '#FF453A' },
];

export const CAROUSEL_TEMPLATE_OPTIONS: {
  id: CarouselTemplateId;
  label: string;
  shortDesc: string;
}[] = [
  { id: 'blueprint_diagram', label: 'Tech Blueprint', shortDesc: 'Dot-grid schematics & flow diagrams' },
  { id: 'swiss_grid', label: 'Swiss Magazine', shortDesc: 'Bold poster numerals & sharp rules' },
  { id: 'notebook_guide', label: 'Field Guide', shortDesc: 'Step timeline rail & mental models' },
  { id: 'keynote_bold', label: 'Keynote Stage', shortDesc: 'Centered spotlight & dramatic scale' },
  { id: 'editorial_cards', label: 'Editorial Cards', shortDesc: 'Clean framed Apple card layout' },
];

const PALETTES: Record<EditorialCardTheme, ThemePalette> = {
  obsidian: {
    bg: '#0F172A',
    bgSecondary: '#162033',
    surface: '#1E293B',
    border: 'rgba(248,250,252,0.12)',
    gridLine: 'rgba(248,250,252,0.045)',
    ink: '#F8FAFC',
    muted: '#94A3B8',
    accent: '#06B6D4',
    accentSoft: 'rgba(6,182,212,0.15)',
    positive: '#34D399',
    positiveBg: 'rgba(52,211,153,0.12)',
    caution: '#FBBF24',
    cautionBg: 'rgba(251,191,36,0.12)',
  },
  paper: {
    bg: '#F8F8FA',
    bgSecondary: '#FFFFFF',
    surface: '#FFFFFF',
    border: 'rgba(15,23,42,0.11)',
    gridLine: 'rgba(15,23,42,0.04)',
    ink: '#0F172A',
    muted: '#526072',
    accent: '#0071E3',
    accentSoft: 'rgba(0,113,227,0.10)',
    positive: '#059669',
    positiveBg: 'rgba(5,150,105,0.09)',
    caution: '#D97706',
    cautionBg: 'rgba(217,119,6,0.09)',
    isLight: true,
  },
  warm_sand: {
    bg: '#F6F1E7',
    bgSecondary: '#EFE8DA',
    surface: '#FCF9F2',
    border: 'rgba(41,37,36,0.13)',
    gridLine: 'rgba(41,37,36,0.045)',
    ink: '#1C1917',
    muted: '#57534E',
    accent: '#C84B31',
    accentSoft: 'rgba(200,75,49,0.12)',
    positive: '#15803D',
    positiveBg: 'rgba(21,128,61,0.09)',
    caution: '#B45309',
    cautionBg: 'rgba(180,83,9,0.09)',
    isLight: true,
  },
  cobalt: {
    bg: '#0C1428',
    bgSecondary: '#132042',
    surface: '#17274E',
    border: 'rgba(147,197,253,0.16)',
    gridLine: 'rgba(147,197,253,0.05)',
    ink: '#F8FAFC',
    muted: '#B6C5E2',
    accent: '#60A5FA',
    accentSoft: 'rgba(96,165,250,0.16)',
    positive: '#34D399',
    positiveBg: 'rgba(52,211,153,0.12)',
    caution: '#FBBF24',
    cautionBg: 'rgba(251,191,36,0.12)',
  },
  emerald_lab: {
    bg: '#071410',
    bgSecondary: '#0C1F1A',
    surface: '#112922',
    border: 'rgba(52,211,153,0.17)',
    gridLine: 'rgba(52,211,153,0.055)',
    ink: '#ECFDF5',
    muted: '#94B8AC',
    accent: '#10B981',
    accentSoft: 'rgba(16,185,129,0.16)',
    positive: '#34D399',
    positiveBg: 'rgba(52,211,153,0.12)',
    caution: '#FBBF24',
    cautionBg: 'rgba(251,191,36,0.12)',
  },
  crimson_noir: {
    bg: '#0A0A0D',
    bgSecondary: '#131318',
    surface: '#1A1A22',
    border: 'rgba(255,255,255,0.11)',
    gridLine: 'rgba(255,255,255,0.04)',
    ink: '#FAFAFA',
    muted: '#A1A1AA',
    accent: '#FF453A',
    accentSoft: 'rgba(255,69,58,0.15)',
    positive: '#34D399',
    positiveBg: 'rgba(52,211,153,0.11)',
    caution: '#FBBF24',
    cautionBg: 'rgba(251,191,36,0.11)',
  },
};

export const ASPECT_DIMENSIONS: Record<EditorialAspectRatio, { width: number; height: number; label: string }> = {
  '16:9': { width: 1600, height: 900, label: 'X Landscape (16:9)' },
  '1:1': { width: 1200, height: 1200, label: 'Threads Square (1:1)' },
  '4:5': { width: 1080, height: 1350, label: 'LinkedIn Portrait (4:5)' },
};

function easeOutCubic(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return 1 - Math.pow(1 - c, 3);
}

function segmentProgress(t: number, start: number, duration: number): number {
  return easeOutCubic((t - start) / duration);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = (text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length >= maxLines) {
          lines[maxLines - 1] = truncateWithEllipsis(ctx, lines[maxLines - 1], maxWidth);
          return lines;
        }
      }
      current = word;
    }
  }
  if (current) {
    lines.push(
      lines.length + 1 >= maxLines && ctx.measureText(current).width > maxWidth
        ? truncateWithEllipsis(ctx, current, maxWidth)
        : current
    );
  }
  return lines.slice(0, maxLines);
}

function truncateWithEllipsis(ctx: CanvasRenderingContext2D, line: string, maxWidth: number): string {
  let out = line;
  while (out.length > 3 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1).trimEnd();
  }
  return `${out}…`;
}

function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  palette: ThemePalette
) {
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, palette.bg);
  grad.addColorStop(1, palette.bgSecondary);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle architectural grid
  const step = Math.round(Math.min(width, height) / 14);
  ctx.strokeStyle = palette.gridLine;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = step; x < width; x += step) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let y = step; y < height; y += step) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  // Soft ambient corner illumination
  const glow = ctx.createRadialGradient(
    width * 0.88,
    height * 0.1,
    10,
    width * 0.88,
    height * 0.1,
    Math.max(width, height) * 0.55
  );
  glow.addColorStop(0, palette.accentSoft);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
}

export function renderEditorialCardToCanvas(
  canvas: HTMLCanvasElement,
  spec: EditorialCardSpec,
  options: {
    theme: EditorialCardTheme;
    aspectRatio: EditorialAspectRatio;
    creatorName?: string;
    creatorHandle?: string;
    animProgress?: number; // 0..1 for motion video, defaults to 1 (static crisp PNG)
  }
) {
  const dims = ASPECT_DIMENSIONS[options.aspectRatio];
  if (canvas.width !== dims.width || canvas.height !== dims.height) {
    canvas.width = dims.width;
    canvas.height = dims.height;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const palette = PALETTES[options.theme];
  const t = options.animProgress ?? 1;
  const W = dims.width;
  const H = dims.height;
  const pad = Math.round(Math.min(W, H) * 0.075);
  const contentW = W - pad * 2;
  const isWide = options.aspectRatio === '16:9';

  ctx.save();
  drawBackdrop(ctx, W, H, palette);

  // Top Accent Progress Bar
  const barP = segmentProgress(t, 0, 0.25);
  ctx.fillStyle = palette.accent;
  ctx.fillRect(pad, pad - 18, contentW * 0.22 * barP, 5);

  // Header Kicker
  const headP = segmentProgress(t, 0.05, 0.28);
  ctx.globalAlpha = headP;
  ctx.fillStyle = palette.accent;
  ctx.font = `700 ${isWide ? 22 : 24}px "JetBrains Mono", monospace`;
  ctx.fillText((spec.kicker || 'AI BRIEFING').toUpperCase(), pad, pad + 26 + (1 - headP) * 16);

  // Main Headline
  const titleFontSize = isWide ? 54 : options.aspectRatio === '1:1' ? 58 : 62;
  ctx.fillStyle = palette.ink;
  ctx.font = `800 ${titleFontSize}px "Plus Jakarta Sans", -apple-system, sans-serif`;
  const titleLines = wrapTextLines(ctx, spec.headline, contentW, isWide ? 2 : 3);
  let y = pad + (isWide ? 96 : 106) + (1 - headP) * 24;
  for (const line of titleLines) {
    ctx.fillText(line, pad, y);
    y += Math.round(titleFontSize * 1.18);
  }

  // Subheadline
  const subP = segmentProgress(t, 0.16, 0.28);
  ctx.globalAlpha = subP;
  if (spec.subheadline) {
    const subSize = isWide ? 26 : 28;
    ctx.fillStyle = palette.muted;
    ctx.font = `500 ${subSize}px "DM Sans", -apple-system, sans-serif`;
    const subLines = wrapTextLines(ctx, spec.subheadline, contentW, 2);
    y += 8;
    for (const line of subLines) {
      ctx.fillText(line, pad, y + (1 - subP) * 16);
      y += Math.round(subSize * 1.38);
    }
  }

  const bodyTop = y + (isWide ? 26 : 40);
  const footerY = H - pad;
  const availH = Math.max(200, footerY - 76 - bodyTop);

  // Layout Body
  if (spec.layout === 'benchmark' && spec.metrics.length > 0) {
    const cols = isWide ? Math.min(3, spec.metrics.length) : 1;
    const gap = 22;
    const cardW = cols === 1 ? contentW : (contentW - gap * (cols - 1)) / cols;
    const cardH = cols === 1 ? Math.min(185, (availH - gap * (spec.metrics.length - 1)) / spec.metrics.length) : Math.min(260, availH);

    spec.metrics.slice(0, 3).forEach((m, idx) => {
      const mp = segmentProgress(t, 0.28 + idx * 0.12, 0.3);
      ctx.globalAlpha = mp;
      const cx = cols === 1 ? pad : pad + idx * (cardW + gap);
      const cy = (cols === 1 ? bodyTop + idx * (cardH + gap) : bodyTop) + (1 - mp) * 24;

      drawRoundedRect(ctx, cx, cy, cardW, cardH, 20);
      ctx.fillStyle = palette.surface;
      ctx.fill();
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = palette.accent;
      ctx.font = `700 ${isWide ? 38 : 42}px "JetBrains Mono", monospace`;
      const valLines = wrapTextLines(ctx, m.value, cardW - 56, 2);
      let vy = cy + (cols === 1 ? 66 : 82);
      for (const vl of valLines) {
        ctx.fillText(vl, cx + 28, vy);
        vy += 46;
      }

      ctx.fillStyle = palette.muted;
      ctx.font = `500 ${isWide ? 22 : 25}px "DM Sans", sans-serif`;
      const lblLines = wrapTextLines(ctx, m.label, cardW - 56, 2);
      let ly = cy + cardH - (lblLines.length > 1 ? 54 : 32);
      for (const ll of lblLines) {
        ctx.fillText(ll, cx + 28, ly);
        ly += 30;
      }
    });
  } else if (spec.layout === 'tradeoff') {
    const gap = 24;
    const colW = (contentW - gap) / 2;
    const boxH = Math.min(isWide ? 340 : 540, availH);

    const drawCol = (
      x: number,
      title: string,
      items: string[],
      accentColor: string,
      tintBg: string,
      delay: number
    ) => {
      const cp = segmentProgress(t, delay, 0.32);
      ctx.globalAlpha = cp;
      const cy = bodyTop + (1 - cp) * 24;
      drawRoundedRect(ctx, x, cy, colW, boxH, 22);
      ctx.fillStyle = palette.surface;
      ctx.fill();
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 2;
      ctx.stroke();

      drawRoundedRect(ctx, x + 26, cy + 26, colW - 52, 52, 12);
      ctx.fillStyle = tintBg;
      ctx.fill();

      ctx.fillStyle = accentColor;
      ctx.font = `700 ${isWide ? 22 : 24}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(title, x + 44, cy + 60);

      let iy = cy + 124;
      ctx.fillStyle = palette.ink;
      ctx.font = `500 ${isWide ? 23 : 26}px "DM Sans", sans-serif`;
      for (const item of (items || []).slice(0, 3)) {
        const lines = wrapTextLines(ctx, `→  ${item}`, colW - 56, 3);
        for (const l of lines) {
          ctx.fillText(l, x + 28, iy);
          iy += isWide ? 34 : 38;
        }
        iy += 16;
      }
    };

    drawCol(pad, spec.leftTitle || 'Where It Wins', spec.leftItems, palette.positive, palette.positiveBg, 0.26);
    drawCol(pad + colW + gap, spec.rightTitle || 'Watch-Outs', spec.rightItems, palette.caution, palette.cautionBg, 0.4);
  } else {
    // Takeaway / Digest numbered editorial list
    const items = spec.bullets.length > 0 ? spec.bullets : [spec.subheadline || spec.headline];
    const gap = 20;
    const itemCount = Math.min(4, items.length);
    const rowH = Math.min(isWide ? 112 : 168, (availH - gap * (itemCount - 1)) / itemCount);

    items.slice(0, 4).forEach((item, idx) => {
      const bp = segmentProgress(t, 0.25 + idx * 0.12, 0.3);
      ctx.globalAlpha = bp;
      const ry = bodyTop + idx * (rowH + gap) + (1 - bp) * 20;

      drawRoundedRect(ctx, pad, ry, contentW, rowH, 18);
      ctx.fillStyle = palette.surface;
      ctx.fill();
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = palette.accent;
      ctx.font = `700 ${isWide ? 24 : 28}px "JetBrains Mono", monospace`;
      ctx.fillText(`0${idx + 1}`, pad + 28, ry + Math.min(54, rowH * 0.56));

      ctx.fillStyle = palette.ink;
      ctx.font = `600 ${isWide ? 25 : 29}px "DM Sans", sans-serif`;
      const lines = wrapTextLines(ctx, item, contentW - 120, 2);
      const lineStep = isWide ? 34 : 38;
      const startY = ry + (rowH - (lines.length - 1) * lineStep) / 2 + 8;
      lines.forEach((l, li) => {
        ctx.fillText(l, pad + 92, startY + li * lineStep);
      });
    });
  }

  // Footer Hairline + Attribution + Creator Branding
  ctx.globalAlpha = 1;
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad, footerY - 46);
  ctx.lineTo(W - pad, footerY - 46);
  ctx.stroke();

  ctx.fillStyle = palette.muted;
  ctx.font = `500 ${isWide ? 20 : 22}px "JetBrains Mono", monospace`;
  ctx.fillText(spec.sourceCitation || 'Verified Technical Briefing', pad, footerY - 8);

  const brandLabel = [options.creatorName, options.creatorHandle]
    .filter((v) => v && v.trim())
    .join(' · ') || 'AI News Analyst';
  ctx.fillStyle = palette.ink;
  ctx.font = `700 ${isWide ? 22 : 24}px "Plus Jakarta Sans", sans-serif`;
  const bw = ctx.measureText(brandLabel).width;
  ctx.fillText(brandLabel, W - pad - bw, footerY - 8);

  ctx.restore();
}

function drawTemplateBackdrop(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  palette: ThemePalette,
  template: CarouselTemplateId
) {
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, palette.bg);
  grad.addColorStop(1, palette.bgSecondary);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  if (template === 'blueprint_diagram') {
    // Crisp engineering dot-matrix blueprint backdrop + corner calibration brackets
    ctx.fillStyle = palette.border;
    const step = 36;
    for (let x = 36; x < W; x += step) {
      for (let y = 36; y < H; y += step) {
        ctx.fillRect(x, y, 2, 2);
      }
    }
    // Corner technical brackets
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 3;
    const m = 34;
    const b = 26;
    ctx.beginPath();
    ctx.moveTo(m, m + b); ctx.lineTo(m, m); ctx.lineTo(m + b, m);
    ctx.moveTo(W - m - b, m); ctx.lineTo(W - m, m); ctx.lineTo(W - m, m + b);
    ctx.moveTo(m, H - m - b); ctx.lineTo(m, H - m); ctx.lineTo(m + b, H - m);
    ctx.moveTo(W - m - b, H - m); ctx.lineTo(W - m, H - m); ctx.lineTo(W - m, H - m - b);
    ctx.stroke();
  } else if (template === 'swiss_grid') {
    // Stark Swiss architectural rules (vertical & horizontal poster grid)
    ctx.strokeStyle = palette.gridLine;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(76, 0); ctx.lineTo(76, H);
    ctx.moveTo(W - 76, 0); ctx.lineTo(W - 76, H);
    ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H);
    ctx.moveTo(0, 178); ctx.lineTo(W, 178);
    ctx.stroke();
    // Bold Swiss top accent ribbon
    ctx.fillStyle = palette.accent;
    ctx.fillRect(0, 0, W, 14);
  } else if (template === 'keynote_bold') {
    // Dramatic centered radial stage spotlight
    const glow = ctx.createRadialGradient(W * 0.5, H * 0.34, 40, W * 0.5, H * 0.34, W * 0.72);
    glow.addColorStop(0, palette.accentSoft);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
  } else if (template === 'notebook_guide') {
    // Clean Field-Guide margin band & subtle notebook header divider
    ctx.fillStyle = palette.surface;
    ctx.fillRect(0, 0, W, 148);
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 148);
    ctx.lineTo(W, 148);
    ctx.stroke();
  } else {
    drawBackdrop(ctx, W, H, palette);
  }
}

function drawPipelineDiagram(
  ctx: CanvasRenderingContext2D,
  nodes: string[],
  x: number,
  y: number,
  w: number,
  palette: ThemePalette,
  template: CarouselTemplateId,
  t: number
): number {
  const count = Math.min(4, nodes.length);
  if (count < 2) return y;

  const isSharp = template === 'swiss_grid' || template === 'blueprint_diagram';
  const radius = isSharp ? 8 : 18;
  const arrowW = 36;
  const boxW = (w - arrowW * (count - 1)) / count;
  const boxH = 148;

  for (let i = 0; i < count; i++) {
    const np = segmentProgress(t, 0.2 + i * 0.1, 0.28);
    ctx.save();
    ctx.globalAlpha = np;
    const bx = x + i * (boxW + arrowW);
    const by = y + (1 - np) * 18;

    drawRoundedRect(ctx, bx, by, boxW, boxH, radius);
    ctx.fillStyle = i === count - 1 ? palette.accentSoft : palette.surface;
    ctx.fill();
    ctx.strokeStyle = i === count - 1 ? palette.accent : palette.border;
    ctx.lineWidth = i === count - 1 ? 2.5 : 2;
    ctx.stroke();

    // Step index badge top-left
    ctx.fillStyle = palette.accent;
    ctx.font = '700 20px "JetBrains Mono", monospace';
    ctx.fillText(`0${i + 1}`, bx + 18, by + 34);

    // Node label wrapped neatly
    ctx.fillStyle = palette.ink;
    ctx.font = '700 23px "Plus Jakarta Sans", sans-serif';
    const lines = wrapTextLines(ctx, nodes[i], boxW - 32, 3);
    let ly = by + 74;
    for (const l of lines) {
      ctx.fillText(l, bx + 18, ly);
      ly += 29;
    }

    // Animated connector arrow to next node
    if (i < count - 1) {
      const ax1 = bx + boxW + 6;
      const ax2 = bx + boxW + arrowW - 8;
      const ay = by + boxH / 2;
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(ax1, ay);
      ctx.lineTo(ax2, ay);
      ctx.stroke();

      ctx.fillStyle = palette.accent;
      ctx.beginPath();
      ctx.moveTo(ax2 + 4, ay);
      ctx.lineTo(ax2 - 8, ay - 7);
      ctx.lineTo(ax2 - 8, ay + 7);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  return y + boxH + 30;
}

function drawCalloutBanner(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  w: number,
  palette: ThemePalette,
  template: CarouselTemplateId,
  t: number
) {
  const cp = segmentProgress(t, 0.52, 0.28);
  ctx.save();
  ctx.globalAlpha = cp;
  const cy = y + (1 - cp) * 16;
  const h = 114;
  const rad = template === 'swiss_grid' ? 4 : 18;

  drawRoundedRect(ctx, x, cy, w, h, rad);
  ctx.fillStyle = palette.accentSoft;
  ctx.fill();

  // Left vertical bar
  ctx.fillStyle = palette.accent;
  ctx.fillRect(x, cy, 8, h);

  ctx.fillStyle = palette.accent;
  ctx.font = '700 19px "JetBrains Mono", monospace';
  ctx.fillText('MENTAL MODEL', x + 28, cy + 36);

  ctx.fillStyle = palette.ink;
  ctx.font = '600 25px "DM Sans", sans-serif';
  const lines = wrapTextLines(ctx, text, w - 54, 2);
  let ly = cy + 72;
  for (const l of lines) {
    ctx.fillText(l, x + 28, ly);
    ly += 31;
  }
  ctx.restore();
}

export function renderCarouselSlideToCanvas(
  canvas: HTMLCanvasElement,
  slide: CarouselSlide,
  options: {
    totalSlides: number;
    theme: EditorialCardTheme;
    template?: CarouselTemplateId;
    sourceCitation: string;
    creatorName?: string;
    creatorHandle?: string;
    animProgress?: number; // 0..1
  }
) {
  if (!slide) return;
  const W = 1080;
  const H = 1350;
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const palette = PALETTES[options.theme] || PALETTES.obsidian;
  const template: CarouselTemplateId = options.template || 'editorial_cards';
  const t = options.animProgress ?? 1;
  const pad = template === 'swiss_grid' ? 76 : 82;
  const contentW = W - pad * 2;
  const cardRadius =
    template === 'swiss_grid' ? 4 : template === 'blueprint_diagram' ? 10 : 22;

  ctx.save();
  drawTemplateBackdrop(ctx, W, H, palette, template);

  // Top Header Chrome (distinct per template)
  if (template === 'notebook_guide') {
    const topP = segmentProgress(t, 0.04, 0.25);
    ctx.globalAlpha = topP;
    ctx.fillStyle = palette.accent;
    ctx.font = '700 22px "JetBrains Mono", monospace';
    ctx.fillText((slide.kicker || `LESSON 0${slide.slideNumber}`).toUpperCase(), pad, 86);

    // Dot progress rail right side
    const dotGap = 18;
    const totalDotsW = (options.totalSlides - 1) * dotGap;
    const startX = W - pad - totalDotsW;
    for (let i = 0; i < options.totalSlides; i++) {
      ctx.beginPath();
      ctx.arc(startX + i * dotGap, 78, i + 1 === slide.slideNumber ? 6 : 4, 0, Math.PI * 2);
      ctx.fillStyle = i + 1 <= slide.slideNumber ? palette.accent : palette.border;
      ctx.fill();
    }
  } else if (template === 'swiss_grid') {
    const topP = segmentProgress(t, 0.04, 0.25);
    ctx.globalAlpha = topP;
    ctx.fillStyle = palette.ink;
    ctx.font = '700 22px "JetBrains Mono", monospace';
    ctx.fillText((slide.kicker || `SECTION 0${slide.slideNumber}`).toUpperCase(), pad, 114);

    // Giant Swiss editorial slide numeral top-right
    ctx.fillStyle = palette.accent;
    ctx.font = '800 92px "Plus Jakarta Sans", sans-serif';
    const bigNum = String(slide.slideNumber).padStart(2, '0');
    const nw = ctx.measureText(bigNum).width;
    ctx.fillText(bigNum, W - pad - nw, 134);
  } else if (template === 'keynote_bold') {
    // Minimal centered top dots + subtle kicker
    const topP = segmentProgress(t, 0.04, 0.25);
    ctx.globalAlpha = topP;
    const dotGap = 20;
    const startX = W / 2 - ((options.totalSlides - 1) * dotGap) / 2;
    for (let i = 0; i < options.totalSlides; i++) {
      ctx.beginPath();
      ctx.arc(startX + i * dotGap, 76, i + 1 === slide.slideNumber ? 6 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = i + 1 === slide.slideNumber ? palette.accent : palette.border;
      ctx.fill();
    }
    ctx.fillStyle = palette.accent;
    ctx.font = '700 23px "JetBrains Mono", monospace';
    const kText = (slide.kicker || `SLIDE 0${slide.slideNumber}`).toUpperCase();
    const kw = ctx.measureText(kText).width;
    ctx.fillText(kText, (W - kw) / 2, 138);
  } else {
    // Editorial Cards & Tech Blueprint top progress track
    const trackY = 58;
    ctx.fillStyle = palette.border;
    drawRoundedRect(ctx, pad, trackY, contentW, 6, 3);
    ctx.fill();

    const deckRatio = (slide.slideNumber - 1 + segmentProgress(t, 0, 0.35)) / Math.max(1, options.totalSlides);
    ctx.fillStyle = palette.accent;
    drawRoundedRect(ctx, pad, trackY, Math.max(24, contentW * deckRatio), 6, 3);
    ctx.fill();

    const topP = segmentProgress(t, 0.04, 0.25);
    ctx.globalAlpha = topP;
    ctx.fillStyle = palette.accent;
    ctx.font = '700 23px "JetBrains Mono", monospace';
    const prefix = template === 'blueprint_diagram' ? '// ' : '';
    ctx.fillText(`${prefix}${(slide.kicker || `SLIDE 0${slide.slideNumber}`).toUpperCase()}`, pad, 134);

    const counterText = `${String(slide.slideNumber).padStart(2, '0')} / ${String(options.totalSlides).padStart(2, '0')}`;
    ctx.fillStyle = palette.muted;
    const cw = ctx.measureText(counterText).width;
    ctx.fillText(counterText, W - pad - cw, 134);
  }

  // =========================================================================
  // SLIDE COMPOSITIONS
  // =========================================================================
  if (slide.role === 'cover') {
    const titleP = segmentProgress(t, 0.08, 0.32);
    ctx.globalAlpha = titleP;

    if (template === 'keynote_bold') {
      // Dramatic centered Apple Keynote cover
      ctx.fillStyle = palette.ink;
      ctx.font = '800 84px "Plus Jakarta Sans", -apple-system, sans-serif';
      const lines = wrapTextLines(ctx, slide.headline, contentW - 40, 4);
      let y = 370 + (1 - titleP) * 32;
      for (const l of lines) {
        const lw = ctx.measureText(l).width;
        ctx.fillText(l, (W - lw) / 2, y);
        y += 98;
      }

      if (slide.body) {
        const subP = segmentProgress(t, 0.22, 0.3);
        ctx.globalAlpha = subP;
        ctx.fillStyle = palette.muted;
        ctx.font = '500 34px "DM Sans", sans-serif';
        const subLines = wrapTextLines(ctx, slide.body, contentW - 80, 3);
        y += 28;
        for (const sl of subLines) {
          const sw = ctx.measureText(sl).width;
          ctx.fillText(sl, (W - sw) / 2, y + (1 - subP) * 18);
          y += 48;
        }
      }

      if (slide.statValue) {
        const statP = segmentProgress(t, 0.36, 0.3);
        ctx.globalAlpha = statP;
        const boxW = Math.min(contentW - 120, 680);
        const bx = (W - boxW) / 2;
        const by = Math.max(y + 52, 820) + (1 - statP) * 20;
        drawRoundedRect(ctx, bx, by, boxW, 134, 24);
        ctx.fillStyle = palette.surface;
        ctx.fill();
        ctx.strokeStyle = palette.accent;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = palette.accent;
        ctx.font = '800 38px "JetBrains Mono", monospace';
        const sv = truncateWithEllipsis(ctx, slide.statValue, boxW - 56);
        ctx.fillText(sv, (W - ctx.measureText(sv).width) / 2, by + 62);

        ctx.fillStyle = palette.muted;
        ctx.font = '500 24px "DM Sans", sans-serif';
        const slbl = truncateWithEllipsis(ctx, slide.statLabel || options.sourceCitation, boxW - 56);
        ctx.fillText(slbl, (W - ctx.measureText(slbl).width) / 2, by + 104);
      }

      const swipeP = segmentProgress(t, 0.5, 0.28);
      ctx.globalAlpha = swipeP;
      ctx.fillStyle = palette.accent;
      ctx.font = '700 26px "Plus Jakarta Sans", sans-serif';
      const swipeTxt = 'Swipe for the visual guide  →';
      ctx.fillText(swipeTxt, (W - ctx.measureText(swipeTxt).width) / 2, H - 178);
    } else {
      // Left-aligned Cover (Editorial, Swiss, Blueprint, Field Guide)
      if (template === 'swiss_grid') {
        // Bold left vertical bar on cover headline
        ctx.fillStyle = palette.accent;
        ctx.fillRect(pad, 252, 12, 320);
      }
      const xShift = template === 'swiss_grid' ? 38 : 0;
      ctx.fillStyle = palette.ink;
      ctx.font =
        template === 'swiss_grid'
          ? '800 80px "Plus Jakarta Sans", -apple-system, sans-serif'
          : '800 74px "Plus Jakarta Sans", -apple-system, sans-serif';
      const lines = wrapTextLines(ctx, slide.headline, contentW - xShift, 4);
      let y = 310 + (1 - titleP) * 32;
      for (const l of lines) {
        ctx.fillText(l, pad + xShift, y);
        y += 92;
      }

      const subP = segmentProgress(t, 0.22, 0.3);
      ctx.globalAlpha = subP;
      if (slide.body) {
        ctx.fillStyle = palette.muted;
        ctx.font = '500 34px "DM Sans", sans-serif';
        const subLines = wrapTextLines(ctx, slide.body, contentW - xShift, 3);
        y += 26;
        for (const sl of subLines) {
          ctx.fillText(sl, pad + xShift, y + (1 - subP) * 20);
          y += 48;
        }
      }

      if (slide.statValue) {
        const statP = segmentProgress(t, 0.36, 0.32);
        ctx.globalAlpha = statP;
        const boxY = Math.max(y + 44, 780) + (1 - statP) * 24;
        drawRoundedRect(ctx, pad, boxY, contentW, 174, cardRadius);
        ctx.fillStyle = palette.surface;
        ctx.fill();
        ctx.strokeStyle = template === 'blueprint_diagram' ? palette.accent : palette.border;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = palette.accent;
        ctx.font = '800 48px "JetBrains Mono", monospace';
        ctx.fillText(truncateWithEllipsis(ctx, slide.statValue, contentW - 72), pad + 38, boxY + 80);

        ctx.fillStyle = palette.muted;
        ctx.font = '500 26px "DM Sans", sans-serif';
        ctx.fillText(truncateWithEllipsis(ctx, slide.statLabel || options.sourceCitation, contentW - 72), pad + 38, boxY + 132);
      }

      const swipeP = segmentProgress(t, 0.5, 0.28);
      ctx.globalAlpha = swipeP;
      ctx.fillStyle = palette.accent;
      ctx.font = '700 28px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('Swipe for the breakdown  →', pad + (1 - swipeP) * -20, H - 180);
    }
  } else if (slide.role === 'tradeoffs') {
    const titleP = segmentProgress(t, 0.08, 0.28);
    ctx.globalAlpha = titleP;
    ctx.fillStyle = palette.ink;
    ctx.font = '800 58px "Plus Jakarta Sans", sans-serif';
    const lines = wrapTextLines(ctx, slide.headline, contentW, 3);
    let y = 236 + (1 - titleP) * 24;
    for (const l of lines) {
      ctx.fillText(l, pad, y);
      y += 72;
    }

    const colTop = y + 36;
    const colH = H - 200 - colTop;
    const gap = 24;
    const colW = (contentW - gap) / 2;

    const renderHalf = (
      x: number,
      heading: string,
      items: string[],
      color: string,
      tint: string,
      delay: number
    ) => {
      const p = segmentProgress(t, delay, 0.3);
      ctx.globalAlpha = p;
      const cy = colTop + (1 - p) * 26;
      drawRoundedRect(ctx, x, cy, colW, colH, cardRadius);
      ctx.fillStyle = palette.surface;
      ctx.fill();
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 2;
      ctx.stroke();

      drawRoundedRect(ctx, x + 26, cy + 26, colW - 52, 58, Math.min(14, cardRadius));
      ctx.fillStyle = tint;
      ctx.fill();
      ctx.fillStyle = color;
      ctx.font = '700 26px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(heading, x + 44, cy + 64);

      let iy = cy + 136;
      ctx.fillStyle = palette.ink;
      ctx.font = '500 28px "DM Sans", sans-serif';
      for (const item of (items || []).slice(0, 4)) {
        const wLines = wrapTextLines(ctx, `•  ${item}`, colW - 56, 3);
        for (const wl of wLines) {
          ctx.fillText(wl, x + 28, iy);
          iy += 40;
        }
        iy += 24;
      }
    };

    renderHalf(
      pad,
      slide.leftColumnTitle || 'Where It Wins',
      slide.leftColumnItems || slide.bullets.slice(0, 2),
      palette.positive,
      palette.positiveBg,
      0.24
    );
    renderHalf(
      pad + colW + gap,
      slide.rightColumnTitle || 'Watch-Outs',
      slide.rightColumnItems || slide.bullets.slice(2, 4),
      palette.caution,
      palette.cautionBg,
      0.38
    );
  } else if (slide.role === 'cta') {
    const titleP = segmentProgress(t, 0.1, 0.32);
    ctx.globalAlpha = titleP;

    drawRoundedRect(ctx, pad, 286 + (1 - titleP) * 28, contentW, 690, cardRadius);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = palette.accent;
    ctx.font = '700 26px "JetBrains Mono", monospace';
    ctx.fillText('KEY TAKEAWAY', pad + 56, 380 + (1 - titleP) * 28);

    ctx.fillStyle = palette.ink;
    ctx.font = '800 62px "Plus Jakarta Sans", sans-serif';
    const lines = wrapTextLines(ctx, slide.headline, contentW - 112, 4);
    let y = 466 + (1 - titleP) * 28;
    for (const l of lines) {
      ctx.fillText(l, pad + 56, y);
      y += 78;
    }

    const bodyP = segmentProgress(t, 0.3, 0.3);
    ctx.globalAlpha = bodyP;
    ctx.fillStyle = palette.muted;
    ctx.font = '500 32px "DM Sans", sans-serif';
    const bLines = wrapTextLines(ctx, slide.body, contentW - 112, 4);
    y += 28;
    for (const bl of bLines) {
      ctx.fillText(bl, pad + 56, y);
      y += 46;
    }
  } else {
    // Breakdown / Concept Teaching Slide — tailored per visual template!
    const titleP = segmentProgress(t, 0.08, 0.28);
    ctx.globalAlpha = titleP;
    ctx.fillStyle = palette.ink;
    ctx.font =
      template === 'keynote_bold'
        ? '800 64px "Plus Jakarta Sans", sans-serif'
        : '800 58px "Plus Jakarta Sans", sans-serif';
    const lines = wrapTextLines(ctx, slide.headline, contentW, 3);
    let y = (template === 'swiss_grid' ? 254 : 236) + (1 - titleP) * 26;
    for (const l of lines) {
      const tx = template === 'keynote_bold' ? (W - ctx.measureText(l).width) / 2 : pad;
      ctx.fillText(l, tx, y);
      y += 72;
    }

    if (slide.body) {
      const bodyP = segmentProgress(t, 0.16, 0.28);
      ctx.globalAlpha = bodyP;
      ctx.fillStyle = palette.muted;
      ctx.font = '500 31px "DM Sans", sans-serif';
      const bLines = wrapTextLines(ctx, slide.body, contentW, 3);
      y += 16;
      for (const bl of bLines) {
        const bx = template === 'keynote_bold' ? (W - ctx.measureText(bl).width) / 2 : pad;
        ctx.fillText(bl, bx, y + (1 - bodyP) * 14);
        y += 44;
      }
    }

    // Native animated Canvas Flow Diagram when slide includes diagramNodes!
    if (slide.diagramNodes && slide.diagramNodes.length >= 2) {
      y += 22;
      y = drawPipelineDiagram(ctx, slide.diagramNodes, pad, y, contentW, palette, template, t);
    }

    if (slide.statValue) {
      const statP = segmentProgress(t, 0.24, 0.28);
      ctx.globalAlpha = statP;
      y += 18;
      drawRoundedRect(ctx, pad, y + (1 - statP) * 18, contentW, 138, cardRadius);
      ctx.fillStyle = palette.accentSoft;
      ctx.fill();
      if (template === 'blueprint_diagram') {
        ctx.strokeStyle = palette.accent;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.fillStyle = palette.accent;
      ctx.font = '800 44px "JetBrains Mono", monospace';
      ctx.fillText(truncateWithEllipsis(ctx, slide.statValue, contentW - 64), pad + 32, y + 68);
      ctx.fillStyle = palette.ink;
      ctx.font = '500 24px "DM Sans", sans-serif';
      ctx.fillText(truncateWithEllipsis(ctx, slide.statLabel || '', contentW - 64), pad + 32, y + 108);
      y += 164;
    } else {
      y += 22;
    }

    const hasCallout = Boolean(slide.calloutNote && slide.calloutNote.trim());
    const bottomReserve = hasCallout ? 290 : 172;
    const bullets = slide.bullets.slice(0, hasCallout ? 3 : 4);
    const gap = 18;
    const availH = Math.max(150, H - bottomReserve - y);
    const cardH = Math.min(
      152,
      (availH - gap * Math.max(0, bullets.length - 1)) / Math.max(1, bullets.length)
    );

    if (template === 'notebook_guide' && bullets.length > 0) {
      // Vertical connected timeline step-rail for Field Guide template!
      const railX = pad + 26;
      const firstCy = y + cardH / 2;
      const lastCy = y + (bullets.length - 1) * (cardH + gap) + cardH / 2;
      if (bullets.length > 1) {
        const lineP = segmentProgress(t, 0.25, 0.45);
        ctx.save();
        ctx.strokeStyle = palette.accent;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(railX, firstCy);
        ctx.lineTo(railX, firstCy + (lastCy - firstCy) * lineP);
        ctx.stroke();
        ctx.restore();
      }

      bullets.forEach((b, idx) => {
        const bp = segmentProgress(t, 0.26 + idx * 0.12, 0.28);
        ctx.globalAlpha = bp;
        const cy = y + idx * (cardH + gap) + (1 - bp) * 18;

        // Circular step node on the rail
        ctx.beginPath();
        ctx.arc(railX, cy + cardH / 2, 22, 0, Math.PI * 2);
        ctx.fillStyle = palette.accent;
        ctx.fill();
        ctx.fillStyle = palette.isLight ? '#FFFFFF' : '#0B0D12';
        ctx.font = '800 20px "JetBrains Mono", monospace';
        const num = `${idx + 1}`;
        ctx.fillText(num, railX - ctx.measureText(num).width / 2, cy + cardH / 2 + 7);

        // Card to right of timeline rail
        drawRoundedRect(ctx, pad + 68, cy, contentW - 68, cardH, 16);
        ctx.fillStyle = palette.surface;
        ctx.fill();
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = palette.ink;
        ctx.font = '600 29px "DM Sans", sans-serif';
        const blines = wrapTextLines(ctx, b, contentW - 122, 3);
        const lStep = 38;
        const startY = cy + (cardH - (blines.length - 1) * lStep) / 2 + 10;
        blines.forEach((bl, li) => {
          ctx.fillText(bl, pad + 96, startY + li * lStep);
        });
      });
    } else if (template === 'swiss_grid' && bullets.length > 0) {
      // Stark Swiss horizontal bands with thick left accent bar
      bullets.forEach((b, idx) => {
        const bp = segmentProgress(t, 0.26 + idx * 0.12, 0.28);
        ctx.globalAlpha = bp;
        const cy = y + idx * (cardH + gap) + (1 - bp) * 18;

        ctx.fillStyle = palette.surface;
        ctx.fillRect(pad, cy, contentW, cardH);
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(pad, cy, contentW, cardH);
        ctx.fillStyle = palette.accent;
        ctx.fillRect(pad, cy, 10, cardH);

        ctx.fillStyle = palette.accent;
        ctx.font = '800 26px "JetBrains Mono", monospace';
        ctx.fillText(`0${idx + 1}`, pad + 32, cy + Math.min(54, cardH * 0.56));

        ctx.fillStyle = palette.ink;
        ctx.font = '600 29px "DM Sans", sans-serif';
        const blines = wrapTextLines(ctx, b, contentW - 130, 3);
        const lStep = 38;
        const startY = cy + (cardH - (blines.length - 1) * lStep) / 2 + 10;
        blines.forEach((bl, li) => {
          ctx.fillText(bl, pad + 98, startY + li * lStep);
        });
      });
    } else {
      // Editorial Cards / Blueprint / Keynote sleek cards
      bullets.forEach((b, idx) => {
        const bp = segmentProgress(t, 0.26 + idx * 0.12, 0.28);
        ctx.globalAlpha = bp;
        const cy = y + idx * (cardH + gap) + (1 - bp) * 20;

        drawRoundedRect(ctx, pad, cy, contentW, cardH, cardRadius);
        ctx.fillStyle = palette.surface;
        ctx.fill();
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 2;
        ctx.stroke();

        const marker =
          template === 'blueprint_diagram'
            ? `[0${idx + 1}]`
            : slide.role === 'checklist'
              ? `0${idx + 1}`
              : '→';
        ctx.fillStyle = palette.accent;
        ctx.font = '700 26px "JetBrains Mono", monospace';
        ctx.fillText(marker, pad + 28, cy + Math.min(56, cardH * 0.56));

        ctx.fillStyle = palette.ink;
        ctx.font = '600 29px "DM Sans", sans-serif';
        const leftTextX = template === 'blueprint_diagram' ? pad + 114 : pad + 92;
        const blines = wrapTextLines(ctx, b, contentW - (leftTextX - pad) - 28, 3);
        const lStep = 38;
        const startY = cy + (cardH - (blines.length - 1) * lStep) / 2 + 10;
        blines.forEach((bl, li) => {
          ctx.fillText(bl, leftTextX, startY + li * lStep);
        });
      });
    }

    if (hasCallout && slide.calloutNote) {
      drawCalloutBanner(ctx, slide.calloutNote, pad, H - 256, contentW, palette, template, t);
    }
  }

  // Footer
  ctx.globalAlpha = 1;
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad, H - 114);
  ctx.lineTo(W - pad, H - 114);
  ctx.stroke();

  ctx.fillStyle = palette.muted;
  ctx.font = '500 22px "JetBrains Mono", monospace';
  ctx.fillText(truncateWithEllipsis(ctx, options.sourceCitation, contentW * 0.55), pad, H - 68);

  const brand =
    [options.creatorName, options.creatorHandle]
      .filter((v) => v && v.trim())
      .join(' · ') || 'AI News Analyst';
  ctx.fillStyle = palette.ink;
  ctx.font = '700 24px "Plus Jakarta Sans", sans-serif';
  const bw = ctx.measureText(brand).width;
  ctx.fillText(brand, W - pad - bw, H - 68);

  ctx.restore();
}

export function exportCarouselToPdf(
  deck: CarouselDeckPlan,
  options: {
    theme: EditorialCardTheme;
    template?: CarouselTemplateId;
    creatorName?: string;
    creatorHandle?: string;
  }
) {
  const offscreen = document.createElement('canvas');
  offscreen.width = 1080;
  offscreen.height = 1350;

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'px',
    format: [1080, 1350],
    hotfixes: ['px_scaling'],
  });

  if (!deck?.slides?.length) return;

  deck.slides.forEach((slide, idx) => {
    if (!slide) return;
    if (idx > 0) pdf.addPage([1080, 1350], 'portrait');
    renderCarouselSlideToCanvas(offscreen, slide, {
      totalSlides: deck.slides.length,
      theme: options.theme,
      template: options.template,
      sourceCitation: deck.sourceCitation,
      creatorName: options.creatorName,
      creatorHandle: options.creatorHandle,
      animProgress: 1,
    });
    const dataUrl = offscreen.toDataURL('image/png', 1.0);
    pdf.addImage(dataUrl, 'PNG', 0, 0, 1080, 1350, undefined, 'FAST');
  });

  const slug = (deck.documentTitle || 'linkedin-carousel')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  pdf.save(`${slug || 'linkedin-carousel'}.pdf`);
}

function pickSupportedVideoMime(): string {
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  if (typeof MediaRecorder === 'undefined') return '';
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

export async function exportCarouselToMotionVideo(
  deck: CarouselDeckPlan,
  options: {
    theme: EditorialCardTheme;
    template?: CarouselTemplateId;
    creatorName?: string;
    creatorHandle?: string;
    secondsPerSlide?: number;
    onProgress?: (pct: number) => void;
  }
): Promise<void> {
  const mimeType = pickSupportedVideoMime();
  if (!mimeType) {
    throw new Error('This browser does not support MediaRecorder WebM video export.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;

  const fps = 30;
  const secPerSlide = options.secondsPerSlide ?? 2.6;
  const framesPerSlide = Math.round(fps * secPerSlide);
  const totalFrames = framesPerSlide * deck.slides.length;

  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: 4_500_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const done = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
    recorder.onerror = () => reject(new Error('Motion video recording encountered an error.'));
  });

  recorder.start();

  if (!deck?.slides?.length) {
    throw new Error('No carousel slides available to export.');
  }

  for (let sIdx = 0; sIdx < deck.slides.length; sIdx++) {
    const slide = deck.slides[sIdx];
    if (!slide) continue;
    for (let f = 0; f < framesPerSlide; f++) {
      // Animate entrance over the first 45% of each slide, hold crisp rest of slide
      const rawProgress = Math.min(1, f / (framesPerSlide * 0.45));
      renderCarouselSlideToCanvas(canvas, slide, {
        totalSlides: deck.slides.length,
        theme: options.theme,
        template: options.template,
        sourceCitation: deck.sourceCitation,
        creatorName: options.creatorName,
        creatorHandle: options.creatorHandle,
        animProgress: rawProgress,
      });

      const globalFrame = sIdx * framesPerSlide + f + 1;
      if (options.onProgress && (f % 4 === 0 || f === framesPerSlide - 1)) {
        options.onProgress(Math.round((globalFrame / totalFrames) * 100));
      }

      await new Promise((r) => setTimeout(r, Math.round(1000 / fps)));
    }
  }

  recorder.stop();
  const blob = await done;
  const url = URL.createObjectURL(blob);
  const slug = (deck.documentTitle || 'motion-carousel')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug || 'motion-carousel'}-video.webm`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}

export async function exportEditorialCardToMotionVideo(
  spec: EditorialCardSpec,
  options: {
    theme: EditorialCardTheme;
    aspectRatio: EditorialAspectRatio;
    creatorName?: string;
    creatorHandle?: string;
    onProgress?: (pct: number) => void;
  }
): Promise<void> {
  const mimeType = pickSupportedVideoMime();
  if (!mimeType) {
    throw new Error('This browser does not support MediaRecorder WebM video export.');
  }

  const dims = ASPECT_DIMENSIONS[options.aspectRatio];
  const canvas = document.createElement('canvas');
  canvas.width = dims.width;
  canvas.height = dims.height;

  const fps = 30;
  const totalFrames = Math.round(fps * 4.2); // 4.2s loop-friendly kinetic card
  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: 4_000_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const done = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
    recorder.onerror = () => reject(new Error('Motion card recording failed.'));
  });

  recorder.start();

  for (let f = 0; f < totalFrames; f++) {
    const progress = Math.min(1, f / (totalFrames * 0.45));
    renderEditorialCardToCanvas(canvas, spec, {
      ...options,
      animProgress: progress,
    });
    if (options.onProgress && (f % 4 === 0 || f === totalFrames - 1)) {
      options.onProgress(Math.round(((f + 1) / totalFrames) * 100));
    }
    await new Promise((r) => setTimeout(r, Math.round(1000 / fps)));
  }

  recorder.stop();
  const blob = await done;
  const url = URL.createObjectURL(blob);
  const slug = (spec.headline || 'visual-card')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 44);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug || 'visual-card'}-motion.webm`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}
