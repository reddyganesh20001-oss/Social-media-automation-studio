import { describe, expect, it } from 'vitest';
import type { CarouselBlueprint } from '@/shared/contracts';
import { compileCarouselPdfBuffer, SLIDE_HEIGHT, SLIDE_WIDTH } from '@/server/media/pdfCompiler';
import { renderSlideOneCoverPngBuffer } from '@/server/media/coverRenderer';

const SAMPLE_BLUEPRINT: CarouselBlueprint = {
  document_title: 'FlashAttention-3 FP8 Asynchronous Warp Kernel',
  aspect_ratio: '4:5 (1080x1350)',
  theme: {
    background: '#0F172A',
    foreground: '#F8FAFC',
    accent: '#06B6D4',
  },
  slides: [
    {
      slide_num: 1,
      role: 'cover',
      title: 'FlashAttention-3 Hits 740 TFLOPS on H100',
      content: 'How warp specialization and FP8 block quantization double attention throughput.',
      word_count: 14,
      max_words: 15,
    },
    {
      slide_num: 2,
      role: 'problem',
      title: 'Why FlashAttention-2 Stalled at 35% H100 Utilization',
      content: 'Synchronous GEMM and softmax stages leave Tensor Cores idle while waiting on TMA.',
      word_count: 18,
      max_words: 30,
    },
    {
      slide_num: 3,
      role: 'mechanism',
      title: 'Producer-Consumer Warp Specialization',
      content: 'TMA warps prefetch K/V tiles asynchronously while Tensor Core warps overlap WGMMA.',
      word_count: 17,
      max_words: 35,
    },
    {
      slide_num: 4,
      role: 'benchmarks',
      title: 'Measured H100 Throughput Gains',
      content: 'FP16 reaches 740 TFLOPS (1.5-2.0x faster). FP8 reaches 1.2 PFLOPS with 2.6x lower error.',
      word_count: 19,
      max_words: 30,
    },
    {
      slide_num: 5,
      role: 'tradeoffs',
      title: 'Hardware Constraints to Watch',
      content: 'Requires Hopper SM90 TMA and WGMMA instructions. Older Ampere GPUs see no speedup.',
      word_count: 18,
      max_words: 35,
    },
    {
      slide_num: 6,
      role: 'checklist',
      title: 'Production Rollout Checklist',
      content:
        '→ Pin Hopper SM90 kernels in inference containers\n→ Validate FP8 incoherent processing error bounds\n→ Benchmark long-context p99 latency',
      word_count: 23,
      max_words: 35,
    },
    {
      slide_num: 7,
      role: 'cta',
      title: 'Are You Running FP8 Attention Yet?',
      content: 'Drop your H100 utilization numbers and serving stack tradeoffs below.',
      word_count: 15,
      max_words: 20,
    },
  ],
};

describe('Slice 3 RAM Media Compilers (PDFKit + @resvg/resvg-js)', () => {
  it('compiles a 7-slide 4:5 Obsidian PDF in RAM starting with %PDF- using bundled TTF fonts and Unicode -> bullets', async () => {
    const pdfBuffer = await compileCarouselPdfBuffer(SAMPLE_BLUEPRINT, {
      brandSlug: 'architect-lab',
    });

    expect(Buffer.isBuffer(pdfBuffer)).toBe(true);
    expect(pdfBuffer.byteLength).toBeGreaterThan(5_000);
    // Exact PDF magic bytes
    expect(pdfBuffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const asciiText = pdfBuffer.toString('latin1');
    // Embedded bundled TrueType fonts (Inter & JetBrainsMono) — zero Helvetica/Courier built-in AFM fonts
    expect(asciiText).toMatch(/Inter|JetBrainsMono/);
    expect(asciiText).not.toContain('/BaseFont /Helvetica');
    expect(asciiText).not.toContain('/BaseFont /Courier');
    // Verify 7 slide pages with exact 1080x1350 MediaBox
    expect(asciiText).toContain('/MediaBox [0 0 1080 1350]');
    const pageMatches = asciiText.match(/\/Type \/Page\b/g) ?? [];
    expect(pageMatches.length).toBe(7);
  });

  it('rasterizes Slide 1 to an exact 1080x1350 PNG Buffer in RAM via @resvg/resvg-js with bundled TTF fonts', async () => {
    const pngBuffer = await renderSlideOneCoverPngBuffer(SAMPLE_BLUEPRINT, {
      brandSlug: 'architect-lab',
    });

    expect(Buffer.isBuffer(pngBuffer)).toBe(true);
    expect(pngBuffer.byteLength).toBeGreaterThan(5_000);

    // Exact PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(pngBuffer.subarray(0, 8).equals(pngMagic)).toBe(true);

    // Read width & height directly from PNG IHDR chunk (bytes 16..23, big-endian uint32)
    const width = pngBuffer.readUInt32BE(16);
    const height = pngBuffer.readUInt32BE(20);
    expect(width).toBe(SLIDE_WIDTH);
    expect(height).toBe(SLIDE_HEIGHT);
  });
});
