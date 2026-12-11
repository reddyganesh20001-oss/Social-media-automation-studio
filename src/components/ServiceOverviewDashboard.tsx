'use client';

import React from 'react';
import Link from 'next/link';
import { Moon, Sun } from 'lucide-react';

interface ServiceOverviewDashboardProps {
  authenticated: boolean;
  databaseConfigured: boolean;
  workspaceName?: string | null;
  userEmail?: string | null;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onSignIn: () => void;
  onCreateWorkspace: () => void;
  onEnterStudio: () => void;
  onSignOut?: () => void;
}

export default function ServiceOverviewDashboard({
  authenticated,
  databaseConfigured,
  workspaceName,
  userEmail,
  theme,
  onToggleTheme,
  onSignIn,
  onCreateWorkspace,
  onEnterStudio,
  onSignOut,
}: ServiceOverviewDashboardProps) {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      {/* Top Navigation Bar */}
      <header className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="max-w-7xl mx-auto px-4 md:px-8 h-14 md:h-16 flex items-center justify-between gap-4 md:gap-6">
          <a
            href="#top"
            className="font-display text-[18px] leading-[24px] md:text-[24px] md:leading-[30px] font-semibold tracking-[-0.015em] text-[var(--ink-primary)] whitespace-nowrap"
          >
            Editorial Studio
          </a>

          <nav aria-label="Primary navigation" className="flex items-center gap-2 md:gap-6">
            <a
              href="#how-it-works"
              className="hidden md:inline-block text-[14px] leading-[20px] font-bold tracking-[0.006em] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] studio-transition whitespace-nowrap"
            >
              How It Works
            </a>
            <a
              href="#preview"
              className="hidden md:inline-block text-[14px] leading-[20px] font-bold tracking-[0.006em] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] studio-transition whitespace-nowrap"
            >
              Channel Preview
            </a>

            <div
              className="hidden md:block h-4 w-px bg-[var(--border-hairline)]"
              aria-hidden="true"
            />

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle color theme"
              className="inline-flex items-center justify-center w-9 h-9 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-inset)] studio-transition cursor-pointer shrink-0"
            >
              {theme === 'dark' ? (
                <Sun className="w-[17px] h-[17px]" />
              ) : (
                <Moon className="w-[17px] h-[17px]" />
              )}
            </button>

            {authenticated ? (
              <>
                {databaseConfigured && onSignOut && (
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="inline-flex items-center justify-center px-2.5 md:px-4 py-1.5 md:py-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] text-[12px] md:text-[14px] font-bold hover:bg-[var(--bg-inset)] studio-transition whitespace-nowrap cursor-pointer"
                  >
                    Sign Out
                  </button>
                )}
                <button
                  type="button"
                  onClick={onEnterStudio}
                  className="inline-flex items-center justify-center px-3 md:px-4 py-1.5 md:py-2 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[12px] md:text-[14px] font-bold studio-transition whitespace-nowrap cursor-pointer"
                >
                  Enter Studio
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onSignIn}
                  className="inline-flex items-center justify-center px-2.5 md:px-4 py-1.5 md:py-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] text-[12px] md:text-[14px] font-bold hover:bg-[var(--bg-inset)] studio-transition whitespace-nowrap cursor-pointer"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={onCreateWorkspace}
                  className="hidden md:inline-flex items-center justify-center px-4 py-2 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[14px] leading-[20px] font-bold studio-transition whitespace-nowrap cursor-pointer"
                >
                  Create Workspace
                </button>
              </>
            )}
          </nav>
        </div>
      </header>

      <main id="top" className="flex-1 flex flex-col">
        {/* Hero Section */}
        <section className="max-w-7xl w-full mx-auto px-4 md:px-8 py-8 md:py-12">
          <div className="max-w-3xl flex flex-col gap-4 md:gap-6">
            <h1 className="font-display text-[32px] leading-[38px] tracking-[-0.5px] md:text-[52px] md:leading-[58px] md:tracking-[-1px] font-semibold text-[var(--ink-primary)] text-balance">
              Turn Raw Sources Into Posts That Sound Like You
            </h1>

            <p className="text-[14px] leading-[21px] md:text-[17px] md:leading-[26px] text-[var(--ink-secondary)] text-pretty">
              Extract structured arguments from articles, changelogs, and rough notes, then draft in
              your locked personal voice across X, Threads, and LinkedIn.
            </p>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 pt-1">
              {authenticated ? (
                <>
                  <button
                    type="button"
                    onClick={onEnterStudio}
                    className="w-full sm:w-auto inline-flex items-center justify-center px-6 py-2 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[14px] leading-[20px] font-bold studio-transition cursor-pointer"
                  >
                    Open {workspaceName || 'Studio'}
                  </button>
                  {userEmail && (
                    <span className="font-mono text-[12px] text-[var(--ink-muted)]">
                      {userEmail}
                    </span>
                  )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onCreateWorkspace}
                    className="w-full sm:w-auto inline-flex items-center justify-center px-6 py-2 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[14px] leading-[20px] font-bold studio-transition cursor-pointer"
                  >
                    Create Workspace
                  </button>
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="w-full sm:w-auto inline-flex items-center justify-center px-6 py-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] text-[14px] leading-[20px] font-bold hover:bg-[var(--bg-inset)] studio-transition cursor-pointer"
                  >
                    Sign In
                  </button>
                </>
              )}
            </div>
          </div>
        </section>

        {/* 3-Step Horizontal Workflow Strip */}
        <section
          id="how-it-works"
          className="border-y border-[var(--border-hairline)] bg-[var(--bg-surface)]"
        >
          <div className="max-w-7xl mx-auto px-4 md:px-8 grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[var(--border-hairline)]">
            <div className="py-4 md:py-6 md:pr-8 flex items-baseline gap-4">
              <span className="font-mono text-[13px] leading-[18px] font-medium tabular-nums text-[var(--accent-primary)]">
                01
              </span>
              <span className="text-[15px] leading-[22px] font-bold text-[var(--ink-primary)]">
                Source &amp; Breakdown
              </span>
            </div>
            <div className="py-4 md:py-6 md:px-8 flex items-baseline gap-4">
              <span className="font-mono text-[13px] leading-[18px] font-medium tabular-nums text-[var(--accent-primary)]">
                02
              </span>
              <span className="text-[15px] leading-[22px] font-bold text-[var(--ink-primary)]">
                Voice Calibration
              </span>
            </div>
            <div className="py-4 md:py-6 md:pl-8 flex items-baseline gap-4">
              <span className="font-mono text-[13px] leading-[18px] font-medium tabular-nums text-[var(--accent-primary)]">
                03
              </span>
              <span className="text-[15px] leading-[22px] font-bold text-[var(--ink-primary)]">
                Channel Preview &amp; Optional Carousel
              </span>
            </div>
          </div>
        </section>

        {/* Read-Only Studio Preview Card */}
        <section id="preview" className="max-w-7xl w-full mx-auto px-4 md:px-8 py-8 md:py-12">
          <article className="rounded-md bg-[var(--bg-elevated)] dark:bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-sm overflow-hidden grid grid-cols-1 lg:grid-cols-12">
            {/* Left: Source Breakdown */}
            <div className="lg:col-span-7 p-4 md:p-8 border-b lg:border-b-0 lg:border-r border-[var(--border-hairline)] flex flex-col gap-4 md:gap-6">
              <header className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-4">
                <div>
                  <h2 className="font-display text-[18px] leading-[24px] md:text-[24px] md:leading-[30px] font-semibold text-[var(--ink-primary)]">
                    Source Breakdown
                  </h2>
                  <p className="font-mono text-[12px] leading-[16px] font-medium text-[var(--ink-secondary)]">
                    linear.app/blog/onboarding-latency-notes
                  </p>
                </div>
                <span className="hidden sm:inline text-[12px] leading-[16px] font-bold text-[var(--ink-secondary)]">
                  Read-only preview
                </span>
              </header>

              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-1">
                  <span className="text-[12px] leading-[16px] font-bold text-[var(--accent-primary)]">
                    Core Thesis
                  </span>
                  <p className="text-[13px] leading-[18px] md:text-[14px] md:leading-[21px] text-[var(--ink-primary)] text-pretty">
                    Removing three mandatory workspace setup modals cut first-session drop-off by
                    31% without lowering week-four retention.
                  </p>
                </div>

                <div className="border-t border-[var(--border-hairline)] pt-4 flex flex-col gap-2">
                  <span className="text-[12px] leading-[16px] font-bold text-[var(--ink-secondary)]">
                    Extracted Claims
                  </span>
                  <ul className="flex flex-col gap-2 text-[13px] leading-[18px] md:text-[14px] md:leading-[21px] text-[var(--ink-primary)]">
                    <li className="flex items-baseline gap-2">
                      <span className="font-mono text-[12px] font-medium tabular-nums text-[var(--ink-secondary)]">
                        01
                      </span>
                      <span>
                        Users abandon configuration before they experience the core editor.
                      </span>
                    </li>
                    <li className="flex items-baseline gap-2">
                      <span className="font-mono text-[12px] font-medium tabular-nums text-[var(--ink-secondary)]">
                        02
                      </span>
                      <span>
                        Defaulting team permissions to standard member eliminated 420 support
                        tickets/month.
                      </span>
                    </li>
                    <li className="flex items-baseline gap-2">
                      <span className="font-mono text-[12px] font-medium tabular-nums text-[var(--ink-secondary)]">
                        03
                      </span>
                      <span>
                        Voice calibration works best inside the first draft, not an upfront
                        questionnaire.
                      </span>
                    </li>
                  </ul>
                </div>
              </div>
            </div>

            {/* Right: Mobile Feed Preview */}
            <div className="lg:col-span-5 bg-[var(--bg-container-low)] p-4 md:p-8 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between">
                <span className="text-[12px] leading-[16px] font-bold text-[var(--ink-secondary)]">
                  Mobile Feed Preview · LinkedIn
                </span>
                <span className="font-mono text-[12px] leading-[16px] font-medium tabular-nums text-[var(--ink-secondary)]">
                  927 / 3,000
                </span>
              </div>

              <div className="rounded-md bg-[var(--bg-elevated)] dark:bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 md:p-6 shadow-sm flex flex-col gap-4">
                <div className="flex items-center gap-2">
                  <div className="w-9 h-9 rounded-full bg-[var(--bg-container-high)] flex items-center justify-center text-[12px] font-bold text-[var(--ink-primary)]">
                    MR
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[15px] leading-[22px] font-bold text-[var(--ink-primary)]">
                      Maya Rao
                    </span>
                    <span className="text-[13px] leading-[18px] text-[var(--ink-secondary)]">
                      VP Product · 2h
                    </span>
                  </div>
                </div>

                <div className="text-[13px] leading-[18px] md:text-[14px] md:leading-[21px] text-[var(--ink-primary)] flex flex-col gap-2">
                  <p>
                    We deleted three onboarding screens last quarter and watched activation jump
                    31%.
                  </p>
                  <p>
                    Most founders treat setup wizards as insurance. In practice, every extra field
                    taxes intent before the product proves its value.
                    <span className="text-[var(--ink-secondary)] text-[12px] font-bold">
                      {' '}
                      ...see more
                    </span>
                  </p>
                </div>
              </div>
            </div>
          </article>
        </section>

        {/* 3-Column Hairline Feature Band */}
        <section className="border-y border-[var(--border-hairline)] bg-[var(--bg-surface)]">
          <div className="max-w-7xl mx-auto px-4 md:px-8 grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[var(--border-hairline)]">
            <div className="py-8 md:py-12 md:pr-8 flex flex-col gap-2">
              <h2 className="font-display text-[22px] md:text-[24px] leading-[30px] font-semibold text-[var(--ink-primary)]">
                Voice Calibration Without Forms
              </h2>
              <p className="text-[14px] leading-[21px] text-[var(--ink-secondary)] text-pretty">
                Describe who reads your work in a two-turn conversation or paste past posts, then
                lock your personal voice against a live sample draft.
              </p>
            </div>
            <div className="py-8 md:py-12 md:px-8 flex flex-col gap-2">
              <h2 className="font-display text-[22px] md:text-[24px] leading-[30px] font-semibold text-[var(--ink-primary)]">
                True Read-Mode Previews &amp; Opt-In Carousels
              </h2>
              <p className="text-[14px] leading-[21px] text-[var(--ink-secondary)] text-pretty">
                Edit X, Threads, and LinkedIn side-by-side with exact mobile fold indicators, tabular
                character gates, and optional 7-slide PDF carousels.
              </p>
            </div>
            <div className="py-8 md:py-12 md:pl-8 flex flex-col gap-2">
              <h2 className="font-display text-[22px] md:text-[24px] leading-[30px] font-semibold text-[var(--ink-primary)]">
                Direct Buffer Scheduling &amp; Review Queue
              </h2>
              <p className="text-[14px] leading-[21px] text-[var(--ink-secondary)] text-pretty">
                Move drafts from solo writing to editor review and scheduled Buffer delivery in one
                calm queue with zero nested clutter.
              </p>
            </div>
          </div>
        </section>

        {/* Quiet Early Access Closing CTA Band */}
        <section className="max-w-7xl w-full mx-auto px-4 md:px-8 py-8 md:py-12">
          <div className="border border-[var(--border-hairline)] rounded-md bg-[var(--bg-surface)] px-6 md:px-8 py-8 md:py-12 flex flex-col sm:flex-row sm:items-center justify-between gap-6 md:gap-8">
            <div className="flex flex-col gap-1">
              <h2 className="font-display text-[24px] leading-[30px] md:text-[32px] md:leading-[38px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
                Start your editorial workspace today
              </h2>
              <p className="text-[15px] md:text-[17px] leading-[26px] text-[var(--ink-secondary)]">
                Free during Early Access — no credit card required.
              </p>
            </div>

            {authenticated ? (
              <button
                type="button"
                onClick={onEnterStudio}
                className="w-full sm:w-auto inline-flex items-center justify-center px-6 py-2 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[14px] leading-[20px] font-bold studio-transition shrink-0 cursor-pointer"
              >
                Open Studio
              </button>
            ) : (
              <button
                type="button"
                onClick={onCreateWorkspace}
                className="w-full sm:w-auto inline-flex items-center justify-center px-6 py-2 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[14px] leading-[20px] font-bold studio-transition shrink-0 cursor-pointer"
              >
                Create Workspace
              </button>
            )}
          </div>
        </section>
      </main>

      {/* Minimal 1-Line Footer */}
      <footer className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="max-w-7xl mx-auto px-4 md:px-8 h-16 flex flex-wrap items-center justify-between gap-4">
          <span className="text-[13px] leading-[18px] text-[var(--ink-secondary)]">
            © 2026 Editorial Studio
          </span>
          <nav aria-label="Footer navigation" className="flex items-center gap-6">
            <Link
              href="/privacy"
              className="text-[13px] leading-[18px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] studio-transition"
            >
              Privacy Policy
            </Link>
            <Link
              href="/terms"
              className="text-[13px] leading-[18px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] studio-transition"
            >
              Terms of Service
            </Link>
            <Link
              href="/contact"
              className="text-[13px] leading-[18px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] studio-transition"
            >
              Contact
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
