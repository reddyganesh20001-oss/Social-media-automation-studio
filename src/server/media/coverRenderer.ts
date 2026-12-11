import { Resvg } from '@resvg/resvg-js';
import type { CarouselBlueprint } from '@/shared/contracts';
import { getBundledFontPaths } from '@/server/media/fontPaths';
import { SLIDE_HEIGHT, SLIDE_WIDTH } from '@/server/media/pdfCompiler';

export interface RenderCoverOptions {
  brandSlug?: string;
}

function escapeXml(input: string): string {
  return (input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeHexColor(value: string | undefined, fallback: string): string {
  const trimmed = (value || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

function wrapTextLines(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const normalized = (text || '').replace(/\s+/g, ' ').trim();
  if (!normalized) return [];

  const words = normalized.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length >= maxLines) break;
      }
      current = word.length > maxCharsPerLine ? `${word.slice(0, maxCharsPerLine - 1)}…` : word;
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  if (lines.length === maxLines) {
    const joinedWords = lines.join(' ').split(' ').length;
    if (joinedWords < words.length) {
      const last = lines[maxLines - 1];
      lines[maxLines - 1] =
        last.length > maxCharsPerLine - 1
          ? `${last.slice(0, maxCharsPerLine - 1)}…`
          : `${last}…`;
    }
  }

  return lines;
}

/**
 * Builds a deterministic 1080×1350 Obsidian dark-mode SVG for Slide 1.
 */
export function buildSlideOneCoverSvg(
  blueprint: CarouselBlueprint,
  options: RenderCoverOptions = {}
): string {
  const slides = Array.isArray(blueprint.slides) ? blueprint.slides : [];
  if (slides.length === 0) {
    throw new Error('Cannot render Slide 1 cover PNG with zero slides.');
  }

  const slideOne = slides[0];
  const totalSlides = slides.length;
  const bg = sanitizeHexColor(blueprint.theme?.background, '#0F172A');
  const text = sanitizeHexColor(blueprint.theme?.foreground, '#F8FAFC');
  const accent = sanitizeHexColor(blueprint.theme?.accent, '#06B6D4');
  const muted = '#94A3B8';
  const hairline = '#23314D';

  const documentTitle = (blueprint.document_title || 'Architecture Breakdown').trim();
  const brandSlugRaw =
    (options.brandSlug || 'social-engine')
      .trim()
      .replace(/[^a-zA-Z0-9._@-]/g, '')
      .slice(0, 40) || 'social-engine';
  const brandSlug = brandSlugRaw.startsWith('@') ? brandSlugRaw : `@${brandSlugRaw}`;

  const roleLabel = `01 · ${(slideOne.role || 'COVER').toUpperCase()}`;
  const counterLabel = `01 / ${String(totalSlides).padStart(2, '0')}`;

  const eyebrowLines = wrapTextLines(documentTitle.toUpperCase(), 42, 2);
  const headlineLines = wrapTextLines(slideOne.title || documentTitle, 20, 4);
  const bodyLines = wrapTextLines(slideOne.content || '', 42, 5);

  const eyebrowStartY = 250;
  const eyebrowSvg = eyebrowLines
    .map(
      (line, idx) =>
        `<text x="84" y="${eyebrowStartY + idx * 34}" fill="${muted}" font-family="JetBrains Mono" font-size="22" font-weight="700" letter-spacing="1.4">${escapeXml(line)}</text>`
    )
    .join('\n  ');

  const headlineStartY = eyebrowStartY + eyebrowLines.length * 34 + 68;
  const headlineSvg = headlineLines
    .map(
      (line, idx) =>
        `<text x="84" y="${headlineStartY + idx * 86}" fill="${text}" font-family="Inter" font-size="72" font-weight="700">${escapeXml(line)}</text>`
    )
    .join('\n  ');

  const ruleY = headlineStartY + Math.max(headlineLines.length - 1, 0) * 86 + 44;
  const bodyStartY = ruleY + 66;
  const bodySvg = bodyLines
    .map(
      (line, idx) =>
        `<text x="84" y="${bodyStartY + idx * 48}" fill="#CBD5E1" font-family="Inter" font-size="34" font-weight="400">${escapeXml(line)}</text>`
    )
    .join('\n  ');

  const footerTitle =
    documentTitle.length > 48 ? `${documentTitle.slice(0, 47)}…` : documentTitle;

  const progressWidth = Math.round((SLIDE_WIDTH - 168) * (1 / Math.max(totalSlides, 1)));

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" viewBox="0 0 ${SLIDE_WIDTH} ${SLIDE_HEIGHT}">
  <rect x="0" y="0" width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" fill="${bg}" />
  <rect x="0" y="0" width="${SLIDE_WIDTH}" height="10" fill="${accent}" />
  <line x1="84" y1="152" x2="${SLIDE_WIDTH - 84}" y2="152" stroke="${hairline}" stroke-width="1" />
  <line x1="84" y1="${SLIDE_HEIGHT - 128}" x2="${SLIDE_WIDTH - 84}" y2="${SLIDE_HEIGHT - 128}" stroke="${hairline}" stroke-width="1" />

  <text x="84" y="112" fill="${accent}" font-family="JetBrains Mono" font-size="22" font-weight="700">${escapeXml(roleLabel)}</text>
  <text x="${SLIDE_WIDTH - 84}" y="112" text-anchor="end" fill="${muted}" font-family="JetBrains Mono" font-size="22" font-weight="700">${escapeXml(counterLabel)}</text>

  ${eyebrowSvg}
  ${headlineSvg}

  <rect x="84" y="${ruleY}" width="140" height="6" fill="${accent}" />

  ${bodySvg}

  <text x="84" y="${SLIDE_HEIGHT - 172}" fill="${accent}" font-family="JetBrains Mono" font-size="22" font-weight="700">SWIPE FOR ARCHITECTURE BREAKDOWN →</text>

  <text x="84" y="${SLIDE_HEIGHT - 74}" fill="${muted}" font-family="Inter" font-size="20" font-weight="400">${escapeXml(footerTitle)}</text>
  <text x="${SLIDE_WIDTH - 84}" y="${SLIDE_HEIGHT - 74}" text-anchor="end" fill="${accent}" font-family="JetBrains Mono" font-size="20" font-weight="700">${escapeXml(brandSlug)}</text>

  <rect x="84" y="${SLIDE_HEIGHT - 44}" width="${SLIDE_WIDTH - 168}" height="4" fill="${hairline}" />
  <rect x="84" y="${SLIDE_HEIGHT - 44}" width="${progressWidth}" height="4" fill="${accent}" />
</svg>`;
}

/**
 * Renders Slide 1 to an exact 1080×1350 PNG Buffer strictly in RAM via `@resvg/resvg-js`,
 * using ONLY bundled `.ttf` files (`loadSystemFonts: false`).
 */
export async function renderSlideOneCoverPngBuffer(
  blueprint: CarouselBlueprint,
  options: RenderCoverOptions = {}
): Promise<Buffer> {
  const fonts = getBundledFontPaths();
  const svg = buildSlideOneCoverSvg(blueprint, options);

  const resvg = new Resvg(svg, {
    fitTo: {
      mode: 'width',
      value: SLIDE_WIDTH,
    },
    font: {
      loadSystemFonts: false,
      fontFiles: [fonts.interRegular, fonts.interBold, fonts.jetbrainsMonoBold],
      defaultFontFamily: 'Inter',
      sansSerifFamily: 'Inter',
      monospaceFamily: 'JetBrains Mono',
    },
  });

  const rendered = resvg.render();
  const pngBytes = rendered.asPng();
  return Buffer.from(pngBytes);
}
