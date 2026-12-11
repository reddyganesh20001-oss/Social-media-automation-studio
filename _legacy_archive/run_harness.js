/**
 * Automated Test Harness for AI Social Ghostwriter
 * Run: node run_harness.js
 */

import fs from 'node:fs';

const API_BASE = 'http://localhost:3000/api';

const TEST_SUITE = [
  { id: 'POS-01', url: 'https://arxiv.org/abs/2407.08608', type: 'positive', note: 'FlashAttention-3' },
  { id: 'POS-02', url: 'https://arxiv.org/abs/2312.14197', type: 'positive', note: 'Indirect Prompt Injection' },
  { id: 'POS-03', url: 'https://arxiv.org/abs/2412.19437', type: 'positive', note: 'DeepSeek-V3 Technical Report' },
  { id: 'POS-04', url: '[suspicious link removed]', type: 'positive', note: 'PostHog Engineering Guide (missing URL in spec)' },
  { id: 'NEG-01', url: 'https://arxiv.org/abs/1706.03762', type: 'negative', note: 'Attention Is All You Need' },
  { id: 'NEG-02', url: 'https://raw.githubusercontent.com/vllm-project/vllm/main/README.md', type: 'negative', note: 'vLLM Repository Readme (Link Bomb)' },
  { id: 'NEG-03', url: 'https://arxiv.org/abs/2302.01318', type: 'negative', note: 'Speculative Decoding' },
  { id: 'NEG-04', url: 'https://arxiv.org/abs/2005.14165', type: 'negative', note: 'GPT-3 Few-Shot Learners' },
];

const BANNED_PATTERNS = [
  /\bleverages\b/i,
  /\bleverage\b/i,
  /\bdelve\b/i,
  /\bgame-changer\b/i,
  /\brevolutionary\b/i,
  /\bparadigm shift\b/i,
  /\btapestry\b/i,
  /\bthoughts\?\b/i,
  /\bagree\?\b/i,
];

async function runTestCase(test) {
  console.log(`\n======================================================`);
  console.log(`RUNNING [${test.id}] (${test.note}): ${test.url}`);
  console.log(`======================================================`);

  if (!/^https?:\/\//i.test(test.url)) {
    console.log(`  ⚠️  SKIPPED: Invalid or stripped URL ("${test.url}").`);
    return {
      id: test.id,
      url: test.url,
      type: test.type,
      note: test.note,
      status: 'SKIPPED',
      passed: false,
      reason: 'Missing valid HTTP/HTTPS URL (placeholder in spec)',
    };
  }

  const t0 = performance.now();

  try {
    // 1. Unified Extract
    const extStart = performance.now();
    const extRes = await fetch(`${API_BASE}/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: test.url }),
    });
    const extJson = await extRes.json();
    if (!extRes.ok) {
      throw new Error(`Extract failed (${extRes.status}): ${extJson?.error || 'Unknown error'}`);
    }
    const { content, title } = extJson;
    const extTime = ((performance.now() - extStart) / 1000).toFixed(2);

    // 2. Parallel Generation with Independent Timers
    let xTime = '0.00';
    let threadsTime = '0.00';
    let liTime = '0.00';

    const pX = (async () => {
      const s = performance.now();
      const r = await fetch(`${API_BASE}/generate/x`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, content, url: test.url }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(`X failed (${r.status}): ${data?.error || 'Unknown error'}`);
      xTime = ((performance.now() - s) / 1000).toFixed(2);
      return data;
    })();

    const pThreads = (async () => {
      const s = performance.now();
      const r = await fetch(`${API_BASE}/generate/threads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, content, url: test.url }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(`Threads failed (${r.status}): ${data?.error || 'Unknown error'}`);
      threadsTime = ((performance.now() - s) / 1000).toFixed(2);
      return data;
    })();

    const pLinkedIn = (async () => {
      const s = performance.now();
      const r = await fetch(`${API_BASE}/generate/linkedin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, content, url: test.url }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(`LinkedIn failed (${r.status}): ${data?.error || 'Unknown error'}`);
      liTime = ((performance.now() - s) / 1000).toFixed(2);
      return data;
    })();

    const [xData, threadsData, liData] = await Promise.all([pX, pThreads, pLinkedIn]);
    const totalTime = ((performance.now() - t0) / 1000).toFixed(2);

    // 3. Deterministic Assertions & Audits
    const assertions = [];

    // --- X Checks ---
    const xPost = String(xData.post || '');
    const xLen = xPost.length;
    assertions.push({
      rule: 'X Budget <= 270 chars',
      pass: xLen > 0 && xLen <= 270,
      actual: `${xLen} chars`,
    });
    assertions.push({
      rule: 'X Zero In-Body Links',
      pass: !/(https?:\/\/[^\s]+)/g.test(xPost),
      actual: xPost.includes('http') ? 'FAIL (Link detected)' : 'PASS',
    });
    assertions.push({
      rule: 'X Zero Hashtags',
      pass: !/#\w+/g.test(xPost),
      actual: /#\w+/g.test(xPost) ? 'FAIL (# detected)' : 'PASS',
    });

    // --- Threads Checks ---
    const tPost = String(threadsData.post || '');
    const tLen = tPost.length;
    assertions.push({
      rule: 'Threads Budget < 480 chars',
      pass: tLen > 0 && tLen < 480,
      actual: `${tLen} chars`,
    });
    assertions.push({
      rule: 'Threads Zero In-Body Links',
      pass: !/(https?:\/\/[^\s]+)/g.test(tPost),
      actual: tPost.includes('http') ? 'FAIL (Link detected)' : 'PASS',
    });
    assertions.push({
      rule: 'Threads Tag CamelCase (No #, No Spaces)',
      pass: /^[A-Z][a-zA-Z0-9]+$/.test(String(threadsData.topic_tag || '')),
      actual: threadsData.topic_tag || 'MISSING',
    });

    // --- LinkedIn Checks ---
    const liPost = String(liData.post || '');
    const liHook = liPost ? liPost.split('\n\n')[0] : '';
    assertions.push({
      rule: 'LinkedIn Hook < 210 chars',
      pass: liHook.length > 0 && liHook.length < 210,
      actual: `${liHook.length} chars`,
    });
    assertions.push({
      rule: 'LinkedIn Zero In-Body Links',
      pass: !/(https?:\/\/[^\s]+)/g.test(liPost),
      actual: liPost.includes('http') ? 'FAIL (Link detected)' : 'PASS',
    });
    assertions.push({
      rule: 'LinkedIn 7-Slide PDF Blueprint Present',
      pass: Boolean(liData.carousel_pack?.slides && liData.carousel_pack.slides.length === 7),
      actual: liData.carousel_pack?.slides ? `${liData.carousel_pack.slides.length} slides` : 'FAIL',
    });
    assertions.push({
      rule: 'LinkedIn Document Title Present',
      pass: Boolean(liData.carousel_pack?.document_title),
      actual: liData.carousel_pack?.document_title || 'MISSING',
    });

    // --- Banned Word Check Across All Posts & Carousel Slides ---
    const slideText = (liData.carousel_pack?.slides || [])
      .map((s) => `${s.title || ''} ${s.content || ''}`)
      .join(' ');
    const allText = `${xPost} ${tPost} ${liPost} ${liData.carousel_pack?.document_title || ''} ${slideText}`;
    const foundBanned = BANNED_PATTERNS.filter((regex) => regex.test(allText));
    assertions.push({
      rule: 'Zero AI Banned Words (leverages, delve, etc.)',
      pass: foundBanned.length === 0,
      actual: foundBanned.length === 0 ? 'PASS' : `Found: ${foundBanned.map((r) => r.source).join(', ')}`,
    });

    // 4. Part 4 LLM Judge Audit
    let judge = null;
    try {
      const jRes = await fetch(`${API_BASE}/harness/judge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: test.url,
          x: xData,
          threads: threadsData,
          linkedin: liData,
        }),
      });
      if (jRes.ok) {
        judge = await jRes.json();
      }
    } catch {
      judge = null;
    }

    // Print Telemetry & Results
    console.log(`⏱️ Telemetry: Extract: ${extTime}s | X: ${xTime}s | Threads: ${threadsTime}s | LinkedIn: ${liTime}s | Total: ${totalTime}s`);

    let allPassed = true;
    assertions.forEach((a) => {
      const symbol = a.pass ? '✅' : '❌';
      if (!a.pass) allPassed = false;
      console.log(`  ${symbol} ${a.rule.padEnd(46)} -> ${a.actual}`);
    });
    if (judge) {
      console.log(`  🧠 LLM Judge: ${judge.total_score}/100 (${judge.verdict}) | Violations: ${judge.violations?.length || 0}`);
    }

    return {
      id: test.id,
      url: test.url,
      type: test.type,
      note: test.note,
      status: allPassed ? 'PASSED' : 'FAILED',
      passed: allPassed,
      timings: { extTime, xTime, threadsTime, liTime, totalTime },
      assertions,
      judge,
      outputs: { x: xData, threads: threadsData, linkedin: liData },
    };
  } catch (err) {
    console.error(`❌ Test failed due to exception:`, err);
    return {
      id: test.id,
      url: test.url,
      type: test.type,
      note: test.note,
      status: 'ERROR',
      passed: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function main() {
  const results = [];
  for (const test of TEST_SUITE) {
    const res = await runTestCase(test);
    results.push(res);
  }

  fs.writeFileSync('harness_results.json', JSON.stringify(results, null, 2));
  console.log(`\n======================================================`);
  console.log(`HARNESS RUN COMPLETE. Summary written to harness_results.json`);
  const validTests = results.filter((r) => r.status !== 'SKIPPED');
  const passCount = validTests.filter((r) => r.passed).length;
  const skippedCount = results.filter((r) => r.status === 'SKIPPED').length;
  console.log(`Final Score: ${passCount} / ${validTests.length} valid tests passed (${skippedCount} skipped).`);
  console.log(`======================================================\n`);
}

main();
