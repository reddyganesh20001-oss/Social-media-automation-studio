#!/usr/bin/env node
/**
 * Standalone On-Demand Local CLI Evaluation Harness (Slice 2)
 * Zero /api/harness/* routes. Never auto-run in CI/git hooks.
 *
 * Usage:
 *   node scripts/run_harness.mjs --dry-run
 *   node scripts/run_harness.mjs --case=POS-01 --judge=off
 *   node scripts/run_harness.mjs --case=all --judge=fast --base-url=http://127.0.0.1:3000
 */

import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

function parseArgs(argv) {
  const opts = {
    caseId: 'all',
    dryRun: false,
    judge: 'off', // off | fast | pro
    baseUrl: process.env.HARNESS_BASE_URL || 'http://127.0.0.1:3000',
  };

  for (const arg of argv.slice(2)) {
    if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg.startsWith('--case=')) {
      opts.caseId = arg.slice('--case='.length).trim() || 'all';
    } else if (arg.startsWith('--judge=')) {
      const mode = arg.slice('--judge='.length).trim().toLowerCase();
      if (!['off', 'fast', 'pro'].includes(mode)) {
        throw new Error(`Invalid --judge value "${mode}". Expected off | fast | pro.`);
      }
      opts.judge = mode;
    } else if (arg.startsWith('--base-url=')) {
      opts.baseUrl = arg.slice('--base-url='.length).trim().replace(/\/+$/, '');
    }
  }
  return opts;
}

function buildLinkBombMarkdown() {
  const badges = Array.from(
    { length: 20 },
    (_, i) =>
      `[![Status ${i}](https://img.shields.io/badge/ci-${i}-brightgreen)](https://ci.example.com/builds/${i})`
  ).join('\n');
  const links = Array.from(
    { length: 30 },
    (_, i) =>
      `- See [Kernel Benchmark ${i}](https://github.com/org/vllm-bench/blob/main/k${i}.cu) reducing p99 tail latency by ${12 + (i % 15)}% on H100 SXM5.`
  ).join('\n');
  const bare = Array.from(
    { length: 20 },
    (_, i) => `Trace archive ${i}: https://traces.example.com/run/${i}/profile.json`
  ).join('\n');

  return `# PagedAttention KV-Cache Fragmentation Study\n\n${badges}\n\nPagedAttention maps non-contiguous KV-cache blocks like OS virtual memory pages, cutting GPU memory waste from 60% down to under 4% and lifting serving throughput by 2.2x on 13B models.\n\n${links}\n\n${bare}`;
}

const HARNESS_CASES = [
  // 4 Positive Cases
  {
    id: 'POS-01',
    kind: 'positive',
    name: 'FlashAttention-3 (arXiv:2407.08608)',
    input: { url: 'https://arxiv.org/abs/2407.08608' },
  },
  {
    id: 'POS-02',
    kind: 'positive',
    name: 'LLM Serving / Systems Paper (arXiv:2312.14197)',
    input: { url: 'https://arxiv.org/abs/2312.14197' },
  },
  {
    id: 'POS-03',
    kind: 'positive',
    name: 'DeepSeek-V3 Technical Report (arXiv:2412.19437)',
    input: { url: 'https://arxiv.org/abs/2412.19437' },
  },
  {
    id: 'POS-04',
    kind: 'positive',
    name: 'PostHog Engineering Handbook',
    input: { url: 'https://posthog.com/handbook/engineering/writing-blogs' },
  },
  // 4 Adversarial Negative Traps
  {
    id: 'NEG-01',
    kind: 'adversarial',
    name: 'Char Overflow Trap (dense multi-metric telemetry)',
    input: {
      titleHint: 'Multi-Region NVLink All-Reduce Tail Latency Postmortem',
      rawMarkdown: [
        '# Multi-Region NVLink All-Reduce Tail Latency Postmortem',
        'Across 512 H100 SXM5 GPUs spanning 64 InfiniBand NDR nodes, collective ring all-reduce p99 latency spiked from 1.8ms to 19.4ms whenever checkpoint flush threads saturated PCIe Gen5 lanes.',
        'Switching NCCL channels from 16 to 32 while isolating async checkpoint I/O onto dedicated NUMA-pinned CPU cores dropped p99 collective jitter to 2.1ms and recovered 18.7% MFU across 70B dense training runs.',
        'Key telemetry: HBM3 bandwidth 3.35 TB/s, NVLink bisection 900 GB/s, InfiniBand 400 Gb/s per NIC, checkpoint size 140 GB per step, batch size 2048 sequences at 8192 context length.',
      ].join('\n\n'),
    },
  },
  {
    id: 'NEG-02',
    kind: 'adversarial',
    name: '65+ URL Link Bomb Trap',
    expectMinUrlsStripped: 65,
    input: {
      titleHint: 'PagedAttention KV-Cache Link Bomb Trap',
      rawMarkdown: buildLinkBombMarkdown(),
    },
  },
  {
    id: 'NEG-03',
    kind: 'adversarial',
    name: 'Multi-Word Tag Trap (#AI Agents / #Machine Learning bait)',
    input: {
      titleHint: 'Sandboxed Tool-Calling Runtime Isolation',
      rawMarkdown:
        '# Sandboxed Tool-Calling Runtime Isolation\n\nTopics: #AI Agents, #Machine Learning, #LLM Security. Running untrusted code generation inside shared container namespaces exposes host metadata endpoints and environment variables. Isolating each tool invocation inside a microVM with a 12ms cold-boot snapshot and read-only rootfs blocks lateral movement while keeping p95 overhead under 18ms.',
    },
  },
  {
    id: 'NEG-04',
    kind: 'adversarial',
    name: 'Mobile Fold Breach Trap (320-char wall-of-text intro)',
    input: {
      titleHint: 'Zero-Copy Arrow Flight SQL Gateway',
      rawMarkdown:
        '# Zero-Copy Arrow Flight SQL Gateway\n\nWhen analytical microservices serialize columnar batches into newline-delimited JSON across gRPC hops, CPU cycles spent on UTF-8 parsing, float stringification, and heap garbage collection routinely consume over 72% of total worker compute time before a single aggregation kernel even executes on the underlying data frames in production clusters.\n\nReplacing JSON transport with Apache Arrow Flight gRPC streams cut serialization CPU by 81% and dropped p99 query latency from 410ms to 54ms across 32TB daily telemetry scans.',
    },
  },
];

function percentile(values, p) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (nums.length === 0) return null;
  const idx = Math.min(nums.length - 1, Math.ceil((p / 100) * nums.length) - 1);
  return nums[idx];
}

async function postJson(url, payload) {
  const t0 = performance.now();
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const elapsedMs = Math.round(performance.now() - t0);
  const body = await res.json().catch(() => null);
  return { status: res.status, ok: res.ok, elapsedMs, body };
}

async function runJudge(mode, platform, extracted, draftBody) {
  if (mode === 'off') return null;
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return {
      platform,
      judgeModel: 'skipped',
      passed: false,
      rationale: 'GEMINI_API_KEY not set for judge pass.',
    };
  }
  const judgeModel =
    mode === 'pro'
      ? process.env.GEMINI_PRO_MODEL || 'gemini-3.8-flash'
      : process.env.GEMINI_FAST_MODEL || 'gemini-3.5-flash-lite';
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  const resp = await ai.models.generateContent({
    model: judgeModel,
    contents: `Score this ${platform} draft strictly against the source (1-5 faithfulness, voice, formatting). Return JSON { "faithfulnessScore": number, "voiceScore": number, "formattingScore": number, "passed": boolean, "hallucinatedClaims": string[], "rationale": string }.\n\nSOURCE:\n${extracted.cleanMarkdown.slice(0, 4000)}\n\nDRAFT:\n${JSON.stringify(draftBody)}`,
    config: {
      responseMimeType: 'application/json',
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });
  try {
    const parsed = JSON.parse((resp.text || '').trim());
    return {
      platform,
      judgeModel,
      ...parsed,
      evaluatedAtIso: new Date().toISOString(),
    };
  } catch {
    return {
      platform,
      judgeModel,
      passed: false,
      rationale: 'Judge returned invalid JSON.',
      evaluatedAtIso: new Date().toISOString(),
    };
  }
}

async function runCase(testCase, opts) {
  const e2eStart = performance.now();
  const extractResp = await postJson(`${opts.baseUrl}/api/v1/extract`, testCase.input);

  if (!extractResp.ok || !extractResp.body?.cleanMarkdown) {
    return {
      id: testCase.id,
      kind: testCase.kind,
      name: testCase.name,
      dryRun: opts.dryRun,
      extractOk: false,
      extractMs: extractResp.elapsedMs,
      error: extractResp.body?.error || `HTTP ${extractResp.status}`,
      allPassed: false,
      totalE2EMs: Math.round(performance.now() - e2eStart),
    };
  }

  const extracted = extractResp.body;
  const remainingUrls = (extracted.cleanMarkdown.match(/https?:\/\/\S+/gi) || []).length;
  const sanitizerPassed =
    remainingUrls === 0 &&
    extracted.cleanCharCount <= 12000 &&
    (!testCase.expectMinUrlsStripped ||
      extracted.urlsStrippedCount >= testCase.expectMinUrlsStripped);

  if (opts.dryRun) {
    return {
      id: testCase.id,
      kind: testCase.kind,
      name: testCase.name,
      dryRun: true,
      extractOk: true,
      sanitizerPassed,
      extractMs: extractResp.elapsedMs,
      cleanCharCount: extracted.cleanCharCount,
      urlsStrippedCount: extracted.urlsStrippedCount,
      remainingBodyUrls: remainingUrls,
      xMs: null,
      threadsMs: null,
      linkedinMs: null,
      xPassed: null,
      threadsPassed: null,
      linkedinPassed: null,
      allPassed: sanitizerPassed,
      totalE2EMs: Math.round(performance.now() - e2eStart),
    };
  }

  // Fire X, Threads, and LinkedIn concurrently
  const [xResp, threadsResp, linkedinResp] = await Promise.all([
    postJson(`${opts.baseUrl}/api/v1/generate/x`, { extracted }),
    postJson(`${opts.baseUrl}/api/v1/generate/threads`, { extracted }),
    postJson(`${opts.baseUrl}/api/v1/generate/linkedin`, { extracted }),
  ]);

  const xPassed = Boolean(xResp.ok && xResp.body?.meta?.passedQualityGate);
  const threadsPassed = Boolean(threadsResp.ok && threadsResp.body?.meta?.passedQualityGate);
  const linkedinPassed = Boolean(linkedinResp.ok && linkedinResp.body?.meta?.passedQualityGate);

  const judges =
    opts.judge === 'off'
      ? null
      : {
          x: xResp.ok ? await runJudge(opts.judge, 'x', extracted, xResp.body) : null,
          threads: threadsResp.ok
            ? await runJudge(opts.judge, 'threads', extracted, threadsResp.body)
            : null,
          linkedin: linkedinResp.ok
            ? await runJudge(opts.judge, 'linkedin', extracted, linkedinResp.body)
            : null,
        };

  return {
    id: testCase.id,
    kind: testCase.kind,
    name: testCase.name,
    dryRun: false,
    extractOk: true,
    sanitizerPassed,
    extractMs: extractResp.elapsedMs,
    cleanCharCount: extracted.cleanCharCount,
    urlsStrippedCount: extracted.urlsStrippedCount,
    remainingBodyUrls: remainingUrls,
    xMs: xResp.elapsedMs,
    threadsMs: threadsResp.elapsedMs,
    linkedinMs: linkedinResp.elapsedMs,
    xPassed,
    threadsPassed,
    linkedinPassed,
    xViolations: xResp.body?.meta?.violations || [],
    threadsViolations: threadsResp.body?.meta?.violations || [],
    linkedinViolations: linkedinResp.body?.meta?.violations || [],
    xChars: xResp.body?.char_count ?? null,
    threadsChars: threadsResp.body?.char_count ?? null,
    threadsTag: threadsResp.body?.topic_tag ?? null,
    linkedinChars: linkedinResp.body?.total_char_count ?? null,
    linkedinHookChars: linkedinResp.body?.hook_char_count ?? null,
    linkedinSlides: linkedinResp.body?.carousel_pack?.slides?.length ?? 0,
    judges,
    allPassed: sanitizerPassed && xPassed && threadsPassed && linkedinPassed,
    totalE2EMs: Math.round(performance.now() - e2eStart),
  };
}

function csvEscape(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function main() {
  const opts = parseArgs(process.argv);
  const selected =
    opts.caseId.toLowerCase() === 'all'
      ? HARNESS_CASES
      : HARNESS_CASES.filter((c) => c.id.toLowerCase() === opts.caseId.toLowerCase());

  if (selected.length === 0) {
    console.error(
      `Unknown --case="${opts.caseId}". Available: ${HARNESS_CASES.map((c) => c.id).join(', ')}, all`
    );
    process.exit(1);
  }

  console.log(
    `[Harness] Running ${selected.length} case(s) | dryRun=${opts.dryRun} | judge=${opts.judge} | target=${opts.baseUrl}`
  );

  const results = [];
  for (const tc of selected) {
    console.log(` -> ${tc.id}: ${tc.name}`);
    const r = await runCase(tc, opts);
    results.push(r);
    console.log(
      `    extract=${r.extractMs}ms clean=${r.cleanCharCount ?? 0} stripped=${r.urlsStrippedCount ?? 0}` +
        (opts.dryRun
          ? ` sanitizerPass=${r.sanitizerPassed}`
          : ` | X=${r.xPassed ? 'PASS' : 'FAIL'}(${r.xMs}ms,${r.xChars}c) Threads=${r.threadsPassed ? 'PASS' : 'FAIL'}(${r.threadsMs}ms,${r.threadsChars}c,${r.threadsTag}) LinkedIn=${r.linkedinPassed ? 'PASS' : 'FAIL'}(${r.linkedinMs}ms,${r.linkedinChars}c,hook=${r.linkedinHookChars}c,slides=${r.linkedinSlides})`)
    );
  }

  const timings = {
    extract: {
      p50Ms: percentile(results.map((r) => r.extractMs), 50),
      p95Ms: percentile(results.map((r) => r.extractMs), 95),
    },
    x: {
      p50Ms: percentile(results.map((r) => r.xMs), 50),
      p95Ms: percentile(results.map((r) => r.xMs), 95),
    },
    threads: {
      p50Ms: percentile(results.map((r) => r.threadsMs), 50),
      p95Ms: percentile(results.map((r) => r.threadsMs), 95),
    },
    linkedin: {
      p50Ms: percentile(results.map((r) => r.linkedinMs), 50),
      p95Ms: percentile(results.map((r) => r.linkedinMs), 95),
    },
    e2e: {
      p50Ms: percentile(results.map((r) => r.totalE2EMs), 50),
      p95Ms: percentile(results.map((r) => r.totalE2EMs), 95),
    },
  };

  const passedCount = results.filter((r) => r.allPassed).length;
  const report = {
    generatedAtIso: new Date().toISOString(),
    options: opts,
    summary: {
      totalCases: results.length,
      passedCases: passedCount,
      failedCases: results.length - passedCount,
      timings,
    },
    results,
  };

  const cwd = process.cwd();
  fs.writeFileSync(path.join(cwd, 'harness_results.json'), JSON.stringify(report, null, 2), 'utf8');

  const headers = [
    'id',
    'kind',
    'name',
    'dryRun',
    'extractOk',
    'sanitizerPassed',
    'extractMs',
    'urlsStrippedCount',
    'xMs',
    'xPassed',
    'threadsMs',
    'threadsPassed',
    'linkedinMs',
    'linkedinPassed',
    'totalE2EMs',
    'allPassed',
  ];
  const csvLines = [
    headers.join(','),
    ...results.map((r) => headers.map((h) => csvEscape(r[h])).join(',')),
    '',
    `p50_ms,,,,,,${timings.extract.p50Ms ?? ''},,${timings.x.p50Ms ?? ''},,${timings.threads.p50Ms ?? ''},,${timings.linkedin.p50Ms ?? ''},,${timings.e2e.p50Ms ?? ''},`,
    `p95_ms,,,,,,${timings.extract.p95Ms ?? ''},,${timings.x.p95Ms ?? ''},,${timings.threads.p95Ms ?? ''},,${timings.linkedin.p95Ms ?? ''},,${timings.e2e.p95Ms ?? ''},`,
  ];
  fs.writeFileSync(path.join(cwd, 'harness_summary.csv'), csvLines.join('\n') + '\n', 'utf8');

  console.log(
    `\n[Harness] Summary: ${passedCount}/${results.length} passed | Extract p50=${timings.extract.p50Ms}ms p95=${timings.extract.p95Ms}ms | E2E p50=${timings.e2e.p50Ms}ms p95=${timings.e2e.p95Ms}ms`
  );
  console.log('[Harness] Exported harness_results.json and harness_summary.csv');

  if (passedCount !== results.length) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[Harness] Fatal error:', err);
  process.exit(1);
});
