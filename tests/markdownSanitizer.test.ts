import { describe, expect, it } from 'vitest';
import { sanitizeTechnicalText } from '@/server/grounding/markdownSanitizer';

describe('markdownSanitizer link-bomb neutralization and cap', () => {
  it('strips a 65-URL GitHub README link bomb down to 0 body URLs while preserving technical copy', () => {
    const badges = Array.from(
      { length: 20 },
      (_, i) =>
        `[![Badge ${i}](https://img.shields.io/badge/build-${i}-green)](https://ci.example.com/run/${i})`
    ).join('\n');

    const inlineLinks = Array.from(
      { length: 25 },
      (_, i) => `- Benchmark [Kernel Module ${i}](https://github.com/org/repo/blob/main/k${i}.cu) cuts latency by ${10 + i}%.`
    ).join('\n');

    const bareUrls = Array.from(
      { length: 20 },
      (_, i) => `Reference doc ${i}: https://docs.example.com/spec/v${i}/details`
    ).join('\n');

    const linkBomb = `# High-Throughput Inference Engine\n\n${badges}\n\n${inlineLinks}\n\n${bareUrls}`;
    const result = sanitizeTechnicalText(linkBomb, false, 12000);

    // 20 badges (40 URLs) + 25 inline links + 20 bare URLs = 85 URLs stripped (>= 65)
    expect(result.urlsStrippedCount).toBeGreaterThanOrEqual(65);
    expect(result.cleanMarkdown).not.toMatch(/https?:\/\//i);
    expect(result.cleanMarkdown).toContain('Kernel Module 0');
    expect(result.cleanMarkdown).toContain('cuts latency by 10%');
  });

  it('removes script, style, nav, and footer blocks from HTML and strips embedded links', () => {
    const html = `
      <html>
        <head><style>.hidden{display:none}</style></head>
        <body>
          <nav><a href="https://example.com/pricing">Pricing navigation link item</a></nav>
          <script>window.__EXPLOIT__ = "https://evil.example.com";</script>
          <article>
            <h1>Zero-Copy Arrow IPC Pipeline</h1>
            <p>Switching serialization from JSON to Arrow IPC reduced p99 tail latency from 42ms to 6ms across 128 worker nodes. See https://bench.example.com/report for details.</p>
          </article>
          <footer>Cookie policy and copyright notice footer text here.</footer>
        </body>
      </html>
    `;

    const result = sanitizeTechnicalText(html, true, 12000);
    expect(result.cleanMarkdown).toContain('Zero-Copy Arrow IPC Pipeline');
    expect(result.cleanMarkdown).toContain('42ms to 6ms');
    expect(result.cleanMarkdown).not.toContain('__EXPLOIT__');
    expect(result.cleanMarkdown).not.toContain('Pricing navigation');
    expect(result.cleanMarkdown).not.toMatch(/https?:\/\//i);
  });

  it('enforces the 12,000 character upper bound cleanly', () => {
    const oversized = 'Distributed consensus benchmark metrics for Raft and Paxos.\n'.repeat(400);
    const result = sanitizeTechnicalText(oversized, false, 12000);
    expect(result.rawCharCount).toBeGreaterThan(12000);
    expect(result.cleanMarkdown.length).toBeLessThanOrEqual(12000);
  });
});
