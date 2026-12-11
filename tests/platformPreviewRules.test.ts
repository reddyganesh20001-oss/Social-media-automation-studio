import { describe, expect, it } from 'vitest';
import {
  countThreadsChars,
  countXWeightedChars,
  evaluatePlatformPost,
  splitXThreadChunks,
} from '@/shared/platformPreviewRules';

describe('BRD Section 4 Platform Read-Mode Preview Rules', () => {
  it('weights URLs as 23 and emojis as 2 on X (Free & Premium)', () => {
    const sample = 'Shipping fast 🚀 https://example.com/some/very/long/url/with/params?foo=bar';
    // "Shipping fast " (14) + "🚀" (2) + " " (1) + URL (23) = 40
    expect(countXWeightedChars(sample)).toBe(40);
  });

  it('splits X (Free) copy > 280 weighted chars into valid <=280 thread chunks', () => {
    const longPost = Array.from({ length: 18 }, (_, i) => `Sentence ${i + 1} explains concrete queue latency improvements cleanly.`).join(' ');
    const evaluation = evaluatePlatformPost(longPost, 'x_free', 'mobile');
    expect(evaluation.overLimit).toBe(true);
    expect(evaluation.threadChunks.length).toBeGreaterThan(1);
    for (const chunk of evaluation.threadChunks) {
      expect(countXWeightedChars(chunk)).toBeLessThanOrEqual(280);
    }

    const manualChunks = splitXThreadChunks(longPost, 280);
    expect(manualChunks.length).toBe(evaluation.threadChunks.length);
  });

  it('enforces X (Premium) 280-char Show more fold and flags @mentions past 280', () => {
    const opener = 'A'.repeat(285);
    const body = `${opener} and later @alice will not get notified here.`;
    const evaluation = evaluatePlatformPost(body, 'x_premium', 'desktop');
    expect(evaluation.overLimit).toBe(false);
    expect(evaluation.foldTriggered).toBe(true);
    expect(evaluation.spec.foldMarker).toBe('Show more');
    expect(evaluation.mentionsPastFoldCount).toBe(1);
    expect(evaluation.warnings.some((w) => w.includes('@mention'))).toBe(true);
  });

  it('applies LinkedIn ~140 mobile vs ~210 desktop fold and earlier line-break cutoff', () => {
    const mediumText = 'B'.repeat(180);
    const mobileEval = evaluatePlatformPost(mediumText, 'linkedin', 'mobile');
    const desktopEval = evaluatePlatformPost(mediumText, 'linkedin', 'desktop');

    expect(mobileEval.foldTriggered).toBe(true);
    expect(mobileEval.spec.foldMarker).toBe('...see more');
    expect(desktopEval.foldTriggered).toBe(false);

    const earlyLinesText = 'Line 1\nLine 2\nLine 3\nLine 4 should fold early even on desktop.';
    const earlyDesktopEval = evaluatePlatformPost(earlyLinesText, 'linkedin', 'desktop');
    expect(earlyDesktopEval.foldTriggered).toBe(true);
    expect(earlyDesktopEval.visiblePrefix).toBe('Line 1\nLine 2\nLine 3');
  });

  it('weights Threads emojis by UTF-8 byte length and allows 10k text attachment without polls', () => {
    // '🚀' is 4 UTF-8 bytes
    expect(countThreadsChars('Hi 🚀')).toBe(7);

    const attachmentBody = 'Word '.repeat(130); // ~650 chars
    const noPollEval = evaluatePlatformPost(attachmentBody, 'threads', 'mobile', { hasPoll: false });
    expect(noPollEval.usesTextAttachment).toBe(true);
    expect(noPollEval.overLimit).toBe(false);

    const pollEval = evaluatePlatformPost(attachmentBody, 'threads', 'mobile', { hasPoll: true });
    expect(pollEval.usesTextAttachment).toBe(false);
    expect(pollEval.overLimit).toBe(true);
  });

  it('applies Instagram ~125 mobile fold and 2,200 char cap', () => {
    const caption = 'Hook line before fold. '.repeat(8); // ~184 chars
    const evalOk = evaluatePlatformPost(caption, 'instagram', 'mobile');
    expect(evalOk.foldTriggered).toBe(true);
    expect(evalOk.foldIndex).toBe(125);
    expect(evalOk.spec.foldMarker).toBe('...more');
    expect(evalOk.overLimit).toBe(false);

    const tooLong = 'X'.repeat(2201);
    expect(evaluatePlatformPost(tooLong, 'instagram', 'mobile').overLimit).toBe(true);
  });
});
