import React from 'react';
import PublicLegalShell from '@/components/PublicLegalShell';

export default function TermsPage() {
  return (
    <PublicLegalShell
      title="Terms of Service"
      subtitle="Clear terms for using Editorial Studio during Early Access."
      updatedLabel="Effective Early Access"
    >
      <section className="space-y-2">
        <h2 className="font-display text-lg font-semibold text-[var(--ink-primary)]">
          1. Early Access Workspace
        </h2>
        <p>
          Editorial Studio is currently provided free during Early Access with no credit card
          required. Features may evolve as we refine voice calibration, Studio previews,
          and publishing integrations.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-lg font-semibold text-[var(--ink-primary)]">
          2. Your Content &amp; Responsibility
        </h2>
        <p>
          You retain full ownership of the source material you supply, your calibrated voice rules,
          and every draft or carousel generated in your workspace. Before scheduling or publishing
          to any social channel, you are responsible for reviewing claims, links, and formatting.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-lg font-semibold text-[var(--ink-primary)]">
          3. Acceptable Use
        </h2>
        <p>
          Do not use Editorial Studio to automate spam, impersonate third parties, bypass source
          access controls abusively, or distribute unlawful content through connected publishing
          bridges.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-lg font-semibold text-[var(--ink-primary)]">
          4. Connected Third-Party Services
        </h2>
        <p>
          Scheduling and publishing through Buffer or viewing social channel metadata remain subject
          to the terms of those respective platforms.
        </p>
      </section>
    </PublicLegalShell>
  );
}
