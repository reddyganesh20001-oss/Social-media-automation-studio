import PDFDocument from 'pdfkit';
import type { CarouselBlueprint, CarouselSlideBlueprint } from '@/shared/contracts';
import { getBundledFontPaths } from '@/server/media/fontPaths';

export const SLIDE_WIDTH = 1080;
export const SLIDE_HEIGHT = 1350;

export interface CompilePdfOptions {
  brandSlug?: string;
}

const DEFAULT_THEME = {
  background: '#0F172A',
  cardBg: '#162036',
  foreground: '#F8FAFC',
  muted: '#94A3B8',
  accent: '#06B6D4',
  hairline: '#23314D',
};

function sanitizeHexColor(value: string | undefined, fallback: string): string {
  const trimmed = (value || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

function normalizeSlideText(value: string): string {
  return (value || '')
    .replace(/\r\n/g, '\n')
    .replace(/\t/g, '  ')
    .trim();
}

function formatSlideCounter(index: number, total: number): string {
  const curr = String(index + 1).padStart(2, '0');
  const max = String(total).padStart(2, '0');
  return `${curr} / ${max}`;
}

function drawBackgroundChrome(
  doc: PDFKit.PDFDocument,
  theme: typeof DEFAULT_THEME,
  slide: CarouselSlideBlueprint,
  index: number,
  total: number,
  documentTitle: string,
  brandSlug: string
): void {
  // Obsidian canvas background
  doc.rect(0, 0, SLIDE_WIDTH, SLIDE_HEIGHT).fill(theme.background);

  // Subtle architectural hairlines
  doc.save();
  doc.lineWidth(1).strokeColor(theme.hairline);
  doc.moveTo(84, 152).lineTo(SLIDE_WIDTH - 84, 152).stroke();
  doc.moveTo(84, SLIDE_HEIGHT - 128).lineTo(SLIDE_WIDTH - 84, SLIDE_HEIGHT - 128).stroke();
  doc.restore();

  // Top cyan brand bar
  doc.rect(0, 0, SLIDE_WIDTH, 10).fill(theme.accent);

  // Top header row: Slide Role (left) & Slide Counter 01 / 07 (right)
  const roleLabel = `${String(index + 1).padStart(2, '0')} · ${(slide.role || 'SLIDE').toUpperCase()}`;
  doc
    .font('JetBrainsMonoBold')
    .fontSize(22)
    .fillColor(theme.accent)
    .text(roleLabel, 84, 92, { width: 620, lineBreak: false });

  doc
    .font('JetBrainsMonoBold')
    .fontSize(22)
    .fillColor(theme.muted)
    .text(formatSlideCounter(index, total), SLIDE_WIDTH - 284, 92, {
      width: 200,
      align: 'right',
      lineBreak: false,
    });

  // Footer row: document_title (left) & workspace brand slug (right)
  const cleanBrand = brandSlug.startsWith('@') ? brandSlug : `@${brandSlug}`;
  doc
    .font('InterRegular')
    .fontSize(20)
    .fillColor(theme.muted)
    .text(documentTitle, 84, SLIDE_HEIGHT - 92, {
      width: 650,
      ellipsis: true,
      lineBreak: false,
    });

  doc
    .font('JetBrainsMonoBold')
    .fontSize(20)
    .fillColor(theme.accent)
    .text(cleanBrand, SLIDE_WIDTH - 324, SLIDE_HEIGHT - 92, {
      width: 240,
      align: 'right',
      ellipsis: true,
      lineBreak: false,
    });

  // Slide progress bar along bottom edge
  const progressRatio = total > 0 ? (index + 1) / total : 1;
  doc.rect(84, SLIDE_HEIGHT - 44, SLIDE_WIDTH - 168, 4).fill(theme.hairline);
  doc
    .rect(84, SLIDE_HEIGHT - 44, Math.round((SLIDE_WIDTH - 168) * progressRatio), 4)
    .fill(theme.accent);
}

function drawSlideBody(
  doc: PDFKit.PDFDocument,
  theme: typeof DEFAULT_THEME,
  slide: CarouselSlideBlueprint,
  index: number,
  documentTitle: string
): void {
  const marginX = 84;
  const contentWidth = SLIDE_WIDTH - marginX * 2;
  const headline = normalizeSlideText(slide.title);
  const body = normalizeSlideText(slide.content);

  if (index === 0) {
    // Slide 1: Cover hero treatment
    doc
      .font('JetBrainsMonoBold')
      .fontSize(22)
      .fillColor(theme.muted)
      .text(documentTitle.toUpperCase(), marginX, 240, {
        width: contentWidth,
        characterSpacing: 1.4,
      });

    const titleY = Math.max(doc.y + 34, 310);
    doc
      .font('InterBold')
      .fontSize(72)
      .fillColor(theme.foreground)
      .text(headline, marginX, titleY, {
        width: contentWidth,
        lineGap: 14,
      });

    const ruleY = Math.min(doc.y + 44, 860);
    doc.rect(marginX, ruleY, 140, 6).fill(theme.accent);

    if (body) {
      doc
        .font('InterRegular')
        .fontSize(34)
        .fillColor('#CBD5E1')
        .text(body, marginX, ruleY + 42, {
          width: contentWidth,
          lineGap: 14,
          height: SLIDE_HEIGHT - (ruleY + 42) - 210,
          ellipsis: true,
        });
    }

    doc
      .font('JetBrainsMonoBold')
      .fontSize(22)
      .fillColor(theme.accent)
      .text('SWIPE FOR ARCHITECTURE BREAKDOWN →', marginX, SLIDE_HEIGHT - 190, {
        width: contentWidth,
        lineBreak: false,
      });
    return;
  }

  // Slides 2–7: Structured technical card layout
  let cursorY = 224;
  doc.rect(marginX, cursorY + 8, 6, 48).fill(theme.accent);

  doc
    .font('InterBold')
    .fontSize(52)
    .fillColor(theme.foreground)
    .text(headline, marginX + 28, cursorY, {
      width: contentWidth - 28,
      lineGap: 10,
    });

  cursorY = Math.max(doc.y + 46, 380);

  const cardTop = cursorY;
  const cardBottom = SLIDE_HEIGHT - 178;
  const cardHeight = Math.max(cardBottom - cardTop, 260);
  doc
    .roundedRect(marginX, cardTop, contentWidth, cardHeight, 18)
    .fillAndStroke(theme.cardBg, theme.hairline);

  let bodyY = cardTop + 50;
  const bodyX = marginX + 48;
  const bodyWidth = contentWidth - 96;
  const maxBodyY = cardBottom - 40;

  const lines = body
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  for (const line of lines) {
    if (bodyY >= maxBodyY) break;

    if (line.startsWith('→') || /^[-•]\s+/.test(line)) {
      const textAfterArrow = line.startsWith('→')
        ? line.slice(1).trim()
        : line.replace(/^[-•]\s+/, '').trim();
      doc
        .font('JetBrainsMonoBold')
        .fontSize(32)
        .fillColor(theme.accent)
        .text('→', bodyX, bodyY, { width: 42, lineBreak: false });

      doc
        .font('InterRegular')
        .fontSize(31)
        .fillColor(theme.foreground)
        .text(textAfterArrow, bodyX + 46, bodyY, {
          width: bodyWidth - 46,
          lineGap: 12,
          height: Math.max(maxBodyY - bodyY, 44),
          ellipsis: true,
        });
      bodyY = doc.y + 28;
    } else {
      doc
        .font('InterRegular')
        .fontSize(33)
        .fillColor(theme.foreground)
        .text(line, bodyX, bodyY, {
          width: bodyWidth,
          lineGap: 14,
          height: Math.max(maxBodyY - bodyY, 48),
          ellipsis: true,
        });
      bodyY = doc.y + 30;
    }
  }
}

/**
 * Compiles a 4:5 (1080×1350) Obsidian dark-mode PDF entirely in RAM using PDFKit
 * and bundled `.ttf` fonts (zero built-in Helvetica/Courier `.afm` calls, zero disk writes).
 */
export async function compileCarouselPdfBuffer(
  blueprint: CarouselBlueprint,
  options: CompilePdfOptions = {}
): Promise<Buffer> {
  const fonts = getBundledFontPaths();
  const slides = Array.isArray(blueprint.slides) ? blueprint.slides : [];
  if (slides.length === 0) {
    throw new Error('Cannot compile carousel PDF with zero slides.');
  }

  const documentTitle = normalizeSlideText(blueprint.document_title) || 'Architecture Breakdown';
  const brandSlug =
    normalizeSlideText(options.brandSlug || 'social-engine')
      .replace(/[^a-zA-Z0-9._@-]/g, '')
      .slice(0, 40) || 'social-engine';

  const theme = {
    ...DEFAULT_THEME,
    background: sanitizeHexColor(blueprint.theme?.background, DEFAULT_THEME.background),
    foreground: sanitizeHexColor(blueprint.theme?.foreground, DEFAULT_THEME.foreground),
    accent: sanitizeHexColor(blueprint.theme?.accent, DEFAULT_THEME.accent),
  };

  return new Promise<Buffer>((resolve, reject) => {
    // Passing bundled TTF path in `font` prevents PDFKit from ever touching Helvetica.afm.
    const doc = new PDFDocument({
      size: [SLIDE_WIDTH, SLIDE_HEIGHT],
      margin: 0,
      autoFirstPage: false,
      compress: true,
      font: fonts.interRegular,
      info: {
        Title: documentTitle,
        Author: brandSlug,
        Creator: 'Multi-Tenant Social Engine (PDFKit RAM Compiler)',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer | Uint8Array) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err: Error) => reject(err));

    try {
      doc.registerFont('InterRegular', fonts.interRegular);
      doc.registerFont('InterBold', fonts.interBold);
      doc.registerFont('JetBrainsMonoBold', fonts.jetbrainsMonoBold);

      slides.forEach((slide, idx) => {
        doc.addPage({ size: [SLIDE_WIDTH, SLIDE_HEIGHT], margin: 0 });
        drawBackgroundChrome(doc, theme, slide, idx, slides.length, documentTitle, brandSlug);
        drawSlideBody(doc, theme, slide, idx, documentTitle);
      });

      doc.end();
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}
