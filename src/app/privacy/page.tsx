import React from 'react';
import PublicLegalShell from '@/components/PublicLegalShell';

export default function PrivacyPage() {
  return (
    <PublicLegalShell
      title="Privacy Policy"
      subtitle="How Editorial Studio handles your workspace credentials, source notes, voice calibration data, and connected publishing channels."
      updatedLabel="Effective Early Access"
    >
      <section className="space-y-2">
        <h2 className="font-display text-lg font-semibold text-[var(--ink-primary)]">
          1. Information You Provide
        </h2>
        <p>
          When you create a workspace or sign in, we store your account email, optional display
          name, and workspace title to keep your drafts, source breakdowns, and voice calibration
          isolated to your workspace. If you choose Google Sign-In, we only request your verified
          email address and display name.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-lg font-semibold text-[var(--ink-primary)]">
          2. Sources, Voice Samples &amp; Drafts
        </h2>
        <p>
          Articles, notes, past posts you choose to paste or upload, and calibrated voice settings
          are used strictly to generate breakdowns, style summaries, and social drafts inside your
          workspace. New workspaces start without pre-filled tone rules or sample posts.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-lg font-semibold text-[var(--ink-primary)]">
          3. Connected Channels &amp; Publishing
        </h2>
        <p>
          When you connect Buffer to schedule or publish posts to X, Threads, or LinkedIn, OAuth
          access tokens are stored encrypted server-side and used only when you explicitly refresh
          channels or schedule an approved draft.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-lg font-semibold text-[var(--ink-primary)]">
          4. Session Cookies &amp; Data Control
        </h2>
        <p>
          We use an HttpOnly session cookie solely to keep you signed in securely. You can sign out
          at any time from the top studio bar or request workspace deletion via our Contact page.
        </p>
      </section>
    </PublicLegalShell>
  );
}
