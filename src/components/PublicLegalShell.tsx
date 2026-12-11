import React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

interface PublicLegalShellProps {
  title: string;
  subtitle: string;
  updatedLabel: string;
  children: React.ReactNode;
}

export default function PublicLegalShell({
  title,
  subtitle,
  updatedLabel,
  children,
}: PublicLegalShellProps) {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      <header className="border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)]">
        <div className="max-w-[920px] mx-auto h-16 px-4 sm:px-6 flex items-center justify-between gap-4">
          <Link
            href="/"
            className="font-display text-lg font-bold tracking-tight text-[var(--ink-primary)] hover:opacity-85 studio-transition"
          >
            Editorial Studio
          </Link>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg studio-control text-xs font-medium hover:opacity-90 studio-transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-[760px] w-full mx-auto px-4 sm:px-6 py-12 space-y-8">
        <div className="space-y-2 border-b border-[var(--border-hairline)] pb-6">
          <div className="font-mono text-xs text-[var(--ink-muted)] tabular-nums">
            {updatedLabel}
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[var(--ink-primary)]">
            {title}
          </h1>
          <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">{subtitle}</p>
        </div>

        <div className="space-y-6 text-sm leading-relaxed text-[var(--ink-secondary)]">
          {children}
        </div>
      </main>

      <footer className="border-t border-[var(--border-hairline)] bg-[var(--bg-sidebar)]">
        <div className="max-w-[920px] mx-auto px-4 sm:px-6 py-5 flex flex-wrap items-center justify-between gap-4 text-xs text-[var(--ink-muted)]">
          <span className="font-display font-semibold text-[var(--ink-primary)]">
            Editorial Studio
          </span>
          <nav aria-label="Legal and contact links" className="flex items-center gap-5">
            <Link href="/privacy" className="hover:text-[var(--ink-primary)] studio-transition">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-[var(--ink-primary)] studio-transition">
              Terms
            </Link>
            <Link href="/contact" className="hover:text-[var(--ink-primary)] studio-transition">
              Contact
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
