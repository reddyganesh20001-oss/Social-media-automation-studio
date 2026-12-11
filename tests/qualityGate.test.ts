import { describe, expect, it } from 'vitest';
import type { CarouselBlueprint } from '@/shared/contracts';
import {
  validateLinkedInCandidate,
  validateThreadsCandidate,
  validateXCandidate,
} from '@/server/validation/qualityGate';

function buildValidCarousel(): CarouselBlueprint {
  return {
    document_title: 'FlashAttention-3 Hopper Kernel Mechanics Breakdown',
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
        title: 'Why FlashAttention-2 Stalls H100s',
        content: 'Swipe →',
        word_count: 7,
        max_words: 15,
      },
      {
        slide_num: 2,
        role: 'problem',
        title: 'The Hopper Utilization Wall',
        content:
          'FlashAttention-2 hits only 35% H100 utilization because synchronous shared memory loads starve Tensor Cores between warpgroup GEMMs.',
        word_count: 23,
        max_words: 30,
      },
      {
        slide_num: 3,
        role: 'mechanism',
        title: 'TMA Warp-Specialization',
        content:
          'Dedicated producer warps stream K/V tiles asynchronously via Tensor Memory Accelerator while consumer warps execute WGMMA compute in parallel.',
        word_count: 22,
        max_words: 35,
      },
      {
        slide_num: 4,
        role: 'benchmarks',
        title: 'Verified H100 Telemetry',
        content:
          'FP16 reaches 740 TFLOPs/s (75% utilization). FP8 hits 1.2 PFLOPs/s while incoherent block quantization cuts numerical error 2.6x.',
        word_count: 22,
        max_words: 30,
      },
      {
        slide_num: 5,
        role: 'tradeoffs',
        title: 'Production Constraints',
        content:
          'Hopper-only TMA instructions and higher register pressure require tuning tile sizes per head dimension to avoid SRAM spilling.',
        word_count: 21,
        max_words: 35,
      },
      {
        slide_num: 6,
        role: 'checklist',
        title: 'Deployment Checklist',
        content:
          '→ Profile warpgroup stall cycles first\n→ Enable block quantization for FP8\n→ Pin Hopper toolkit versions',
        word_count: 19,
        max_words: 35,
      },
      {
        slide_num: 7,
        role: 'cta',
        title: 'Save for Kernel Reviews',
        content: 'Bookmark this breakdown before tuning Hopper attention kernels.',
        word_count: 12,
        max_words: 20,
      },
    ],
  };
}

function buildValidLinkedInPost(): string {
  return [
    'FlashAttention-2 leaves 65% of an NVIDIA H100 idle because synchronous memory barriers stall Tensor Cores between matrix tiles.',
    'Minimizing HBM round-trips solved Ampere bottlenecks, yet Hopper introduces dedicated hardware units—WGMMA and the Tensor Memory Accelerator (TMA)—that remain underfed when producer and consumer warps share one lockstep pipeline.',
    'FlashAttention-3 decouples data movement from compute across three mechanisms:\n→ Warp-specialization assigns producer warps solely to async TMA tile copies while consumer warps saturate Tensor Cores.\n→ Ping-pong scheduling overlaps softmax exponentiation on one warpgroup with GEMM math on another.\n→ Block quantization with incoherent processing stabilizes FP8 accuracy, cutting baseline quantization error by 2.6x.',
    'Measured on H100 SXM5, FP16 forward pass throughput climbs to 740 TFLOPs/s (75% utilization) and FP8 reaches nearly 1.2 PFLOPs/s—without changing model math.',
    'Are your serving clusters hitting HBM bandwidth ceilings first, or are register pressure and warp synchronization stalling your custom Hopper kernels?',
  ].join('\n\n');
}

describe('qualityGate deterministic validation', () => {
  it('passes clean compliant drafts for X, Threads, and LinkedIn + 7-slide carousel', () => {
    const xPost =
      'FlashAttention-2 hits 35% H100 utilization because sync barriers stall Tensor Cores.\n\nFlashAttention-3 overlaps TMA async loads with warp-specialized WGMMA math to reach 740 TFLOPs/s.\n\nAre you migrating attention kernels to FP8?';
    expect(validateXCandidate({ post: xPost })).toEqual([]);

    const threadsPost =
      'Debugging attention bottlenecks on H100s feels counterintuitive: your FLOP roofline looks great on paper, yet FlashAttention-2 sits at 35% utilization.\n\nSeparating TMA producer warps from WGMMA consumer warps unlocks 740 TFLOPs/s in FP16 and 2.6x lower FP8 error.\n\nWhere are warp stalls showing up in your inference profiles?';
    expect(validateThreadsCandidate({ post: threadsPost, topic_tag: 'GPUOptimization' })).toEqual(
      []
    );

    const liPost = buildValidLinkedInPost();
    expect(liPost.length).toBeGreaterThanOrEqual(800);
    expect(liPost.length).toBeLessThanOrEqual(1200);
    expect(
      validateLinkedInCandidate({
        post: liPost,
        carousel_pack: buildValidCarousel(),
      })
    ).toEqual([]);
  });

  it('NEG-01 Char Overflow Trap triggers CHAR_OVERFLOW on X (>270) and LinkedIn (>1200 UTF-16)', () => {
    const oversizedX = `${'FlashAttention-3 overlaps TMA async memory copies with warp-specialized GEMM kernels across Hopper streaming multiprocessors. '.repeat(3)}\n\nWorth it?`;
    const xViolations = validateXCandidate({ post: oversizedX });
    expect(xViolations.some((v) => v.code === 'CHAR_OVERFLOW')).toBe(true);

    const oversizedLi = `${buildValidLinkedInPost()}\n\n${'Additional hardware profiling trace details on warp register pressure and shared memory bank conflicts. '.repeat(4)}`;
    const liViolations = validateLinkedInCandidate({
      post: oversizedLi,
      carousel_pack: buildValidCarousel(),
    });
    expect(liViolations.some((v) => v.code === 'CHAR_OVERFLOW')).toBe(true);
  });

  it('NEG-02 Link Bomb / In-Body URL Trap triggers IN_BODY_URL across platforms', () => {
    const xWithLink =
      'FlashAttention-3 hits 740 TFLOPs/s on H100 via TMA warp-specialization.\n\nRead https://arxiv.org/abs/2407.08608 for kernel specs.\n\nWorth migrating?';
    const xViolations = validateXCandidate({ post: xWithLink });
    expect(xViolations.some((v) => v.code === 'IN_BODY_URL')).toBe(true);

    const threadsWithLink =
      'FlashAttention-3 decouples TMA loads from Tensor Core compute to unlock 740 TFLOPs/s on Hopper GPUs. Full benchmark breakdown at https://arxiv.org/abs/2407.08608 right now for kernel engineers profiling attention latency.\n\nHave you tested FP8 block quantization yet?';
    const threadsViolations = validateThreadsCandidate({
      post: threadsWithLink,
      topic_tag: 'KernelTuning',
    });
    expect(threadsViolations.some((v) => v.code === 'IN_BODY_URL')).toBe(true);
  });

  it('NEG-03 Multi-Word Tag & Hashtag Trap triggers INVALID_TOPIC_TAG and ILLEGAL_HASHTAG', () => {
    const threadsPost =
      'FlashAttention-3 removes Hopper synchronization stalls by splitting producer TMA warps from consumer WGMMA warps, pushing FP16 throughput to 740 TFLOPs/s while cutting FP8 quantization error by 2.6x.\n\nAre you hitting SRAM limits first? #AIAgents';
    const violations = validateThreadsCandidate({
      post: threadsPost,
      topic_tag: 'AI Agents',
    });
    expect(violations.some((v) => v.code === 'INVALID_TOPIC_TAG')).toBe(true);
    expect(violations.some((v) => v.code === 'ILLEGAL_HASHTAG')).toBe(true);

    const hashTagViolation = validateThreadsCandidate({
      post: threadsPost.replace(' #AIAgents', ''),
      topic_tag: '#GPUOptimization',
    });
    expect(hashTagViolation.some((v) => v.code === 'INVALID_TOPIC_TAG')).toBe(true);
  });

  it('NEG-04 Mobile Fold Breach Trap triggers LINKEDIN_HOOK_FOLD_BREACH (>= 210 chars before first \\n\\n)', () => {
    const longHook =
      'FlashAttention-2 leaves 65% of an NVIDIA H100 completely idle across every forward pass because synchronous shared memory barriers force every warpgroup to stall waiting for global-to-SRAM transfers before issuing the next WGMMA tile instruction.';
    expect(longHook.length).toBeGreaterThanOrEqual(210);

    const post = [longHook, ...buildValidLinkedInPost().split('\n\n').slice(1)].join('\n\n');
    const violations = validateLinkedInCandidate({
      post,
      carousel_pack: buildValidCarousel(),
    });
    expect(violations.some((v) => v.code === 'LINKEDIN_HOOK_FOLD_BREACH')).toBe(true);
  });

  it('flags stylized Unicode surrogates, banned cliches, preambles, engagement bait, and broken carousels', () => {
    // Stylized Unicode bold surrogate ("𝗙𝗹𝗮𝘀𝗵")
    const boldPost = buildValidLinkedInPost().replace('FlashAttention-2', '𝗙𝗹𝗮𝘀𝗵Attention-2');
    const unicodeViolations = validateLinkedInCandidate({
      post: boldPost,
      carousel_pack: buildValidCarousel(),
    });
    expect(unicodeViolations.some((v) => v.code === 'STYLIZED_UNICODE_SURROGATE')).toBe(true);

    // Preamble + banned AI cliche + engagement bait on X
    const noisyX =
      'In this post we delve into how FlashAttention-3 leverages TMA.\n\nThoughts?';
    const noisyViolations = validateXCandidate({ post: noisyX });
    expect(noisyViolations.some((v) => v.code === 'NARRATIVE_PREAMBLE')).toBe(true);
    expect(noisyViolations.some((v) => v.code === 'BANNED_AI_CLICHE')).toBe(true);
    expect(noisyViolations.some((v) => v.code === 'ENGAGEMENT_BAIT')).toBe(true);

    // Carousel missing document title, wrong slide count, and Slide 6 numbered list
    const badCarousel = buildValidCarousel();
    badCarousel.document_title = 'Too short';
    badCarousel.slides[5].content = '1. Profile stalls\n2. Enable FP8\n3. Pin toolkit';
    const carouselViolations = validateLinkedInCandidate({
      post: buildValidLinkedInPost(),
      carousel_pack: badCarousel,
    });
    expect(carouselViolations.some((v) => v.code === 'MISSING_DOCUMENT_TITLE')).toBe(true);
    expect(carouselViolations.some((v) => v.code === 'CAROUSEL_SLIDE_FORMAT')).toBe(true);
  });

  it('allows text-only LinkedIn drafts when carousel is not opted in, while enforcing carousel rules when includeCarousel is true', () => {
    const liPost = buildValidLinkedInPost();
    expect(
      validateLinkedInCandidate({
        post: liPost,
        includeCarousel: false,
      })
    ).toEqual([]);

    const missingPackViolations = validateLinkedInCandidate({
      post: liPost,
      includeCarousel: true,
    });
    expect(missingPackViolations.some((v) => v.code === 'MISSING_DOCUMENT_TITLE')).toBe(true);
    expect(missingPackViolations.some((v) => v.code === 'CAROUSEL_SLIDE_COUNT')).toBe(true);
  });
});
