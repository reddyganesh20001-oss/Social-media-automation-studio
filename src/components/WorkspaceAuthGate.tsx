'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Moon, Sun } from 'lucide-react';
import type { WorkspaceMode, WorkspaceRole } from '@/shared/contracts';

export interface AuthSuccessPayload {
  token: string;
  user: {
    id: string;
    email: string;
    displayName: string | null;
  };
  workspace: {
    id: string;
    name: string;
    slug: string;
    mode?: WorkspaceMode;
  };
  role: WorkspaceRole;
}

interface WorkspaceAuthGateProps {
  needsBootstrap: boolean;
  initialMode?: 'login' | 'bootstrap';
  externalError?: string | null;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onBackToOverview?: () => void;
  onAuthenticated: (payload: AuthSuccessPayload) => void;
}

export default function WorkspaceAuthGate({
  needsBootstrap,
  initialMode,
  externalError,
  theme = 'light',
  onToggleTheme,
  onBackToOverview,
  onAuthenticated,
}: WorkspaceAuthGateProps) {
  const [mode, setMode] = useState<'login' | 'bootstrap'>(
    initialMode ?? (needsBootstrap ? 'bootstrap' : 'login')
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [workspaceName, setWorkspaceName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(externalError || null);

  useEffect(() => {
    if (initialMode) {
      setMode(initialMode);
    }
  }, [initialMode]);

  useEffect(() => {
    if (externalError) {
      setError(externalError);
    }
  }, [externalError]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const endpoint =
        mode === 'bootstrap' ? '/api/v1/auth/bootstrap' : '/api/v1/auth/login';
      const payload =
        mode === 'bootstrap'
          ? {
              email,
              password,
              workspaceName: workspaceName.trim() || 'Editorial Studio',
            }
          : { email, password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => null)) as
        | (Partial<AuthSuccessPayload> & { ok?: boolean; error?: string })
        | null;

      if (!res.ok || !data?.ok || !data.token || !data.user || !data.workspace || !data.role) {
        throw new Error(data?.error || `Authentication failed (HTTP ${res.status}).`);
      }

      onAuthenticated({
        token: data.token,
        user: data.user,
        workspace: data.workspace,
        role: data.role,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleContinue = () => {
    window.location.assign(`/api/v1/auth/google?mode=${mode}`);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      {/* Minimal Top Bar */}
      <header className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="max-w-7xl mx-auto px-4 md:px-8 h-14 md:h-16 flex items-center justify-between gap-4">
          <span className="font-display text-[18px] leading-[24px] md:text-[24px] md:leading-[30px] font-semibold tracking-tight text-[var(--ink-primary)] whitespace-nowrap">
            Editorial Studio
          </span>

          <div className="flex items-center gap-2 md:gap-6">
            {onBackToOverview && (
              <button
                type="button"
                onClick={onBackToOverview}
                className="text-[13px] md:text-[14px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] studio-transition whitespace-nowrap cursor-pointer"
              >
                <span className="hidden sm:inline">← Back to Service Overview</span>
                <span className="sm:hidden">← Overview</span>
              </button>
            )}

            {onToggleTheme && (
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
            )}
          </div>
        </div>
      </header>

      {/* Centered Single-Elevation Card */}
      <main className="flex-1 flex items-start md:items-center justify-center px-4 md:px-6 py-8 md:py-12">
        <section
          aria-label="Workspace access"
          className="w-full max-w-md rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-6 md:p-8 flex flex-col gap-6 studio-settle-200"
        >
          {/* Clean 2-Tab Switcher FIRST */}
          <div
            role="tablist"
            aria-label="Account mode"
            className="grid grid-cols-2 border-b border-[var(--border-hairline)]"
          >
            <button
              role="tab"
              type="button"
              aria-selected={mode === 'bootstrap'}
              onClick={() => {
                setMode('bootstrap');
                setError(null);
              }}
              className={`pb-2 border-b-2 -mb-px text-[14px] leading-[20px] font-bold text-center studio-transition cursor-pointer ${
                mode === 'bootstrap'
                  ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]'
                  : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              Create Workspace
            </button>
            <button
              role="tab"
              type="button"
              aria-selected={mode === 'login'}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`pb-2 border-b-2 -mb-px text-[14px] leading-[20px] font-bold text-center studio-transition cursor-pointer ${
                mode === 'login'
                  ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]'
                  : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              Sign In
            </button>
          </div>

          {/* Welcoming Copy SECOND */}
          <div className="flex flex-col gap-1">
            <h1 className="font-display text-[24px] leading-[30px] font-semibold text-[var(--ink-primary)]">
              {mode === 'bootstrap' ? 'Start your editorial workspace' : 'Welcome back'}
            </h1>
            <p className="text-[14px] leading-[21px] text-[var(--ink-secondary)] text-pretty">
              {mode === 'bootstrap'
                ? 'Set up a quiet place for your sources, voice notes, and drafts.'
                : 'Sign in to open your workspace and active drafts.'}
            </p>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4">
            {mode === 'bootstrap' && (
              <label className="flex flex-col gap-1">
                <span className="text-[12px] leading-[16px] font-bold text-[var(--ink-primary)]">
                  Workspace Name
                </span>
                <input
                  id="auth-workspace-name"
                  type="text"
                  required
                  value={workspaceName}
                  onChange={(e) => setWorkspaceName(e.target.value)}
                  placeholder="Northstar Studio"
                  className="w-full rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] px-4 py-2 text-[14px] leading-[21px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-primary)] focus:ring-1 focus:ring-[var(--accent-primary)] focus:outline-none"
                />
              </label>
            )}

            <label className="flex flex-col gap-1">
              <span className="text-[12px] leading-[16px] font-bold text-[var(--ink-primary)]">
                Work Email
              </span>
              <input
                id="auth-email"
                type="email"
                inputMode="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="maya@northstar.co"
                className="w-full rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] px-4 py-2 text-[14px] leading-[21px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-primary)] focus:ring-1 focus:ring-[var(--accent-primary)] focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] leading-[16px] font-bold text-[var(--ink-primary)]">
                Password
              </span>
              <input
                id="auth-password"
                type="password"
                required
                minLength={8}
                autoComplete={mode === 'bootstrap' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="w-full rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] px-4 py-2 text-[14px] leading-[21px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-primary)] focus:ring-1 focus:ring-[var(--accent-primary)] focus:outline-none"
              />
            </label>

            {error && (
              <div className="flex items-start gap-2 rounded border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3 py-2 text-[12px] text-[var(--status-error)]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex flex-col gap-2 pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[44px] md:min-h-[38px] inline-flex items-center justify-center gap-2 px-6 py-2 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[14px] leading-[20px] font-bold disabled:opacity-60 studio-transition cursor-pointer"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {submitting
                    ? 'Continuing…'
                    : mode === 'bootstrap'
                      ? 'Create Workspace'
                      : 'Sign In'}
                </span>
              </button>

              <div className="hidden md:flex items-center gap-2 py-1">
                <div className="flex-1 h-px bg-[var(--border-hairline)]" aria-hidden="true" />
                <span className="text-[13px] leading-[18px] text-[var(--ink-secondary)]">or</span>
                <div className="flex-1 h-px bg-[var(--border-hairline)]" aria-hidden="true" />
              </div>

              <button
                type="button"
                onClick={handleGoogleContinue}
                className="w-full min-h-[44px] md:min-h-[38px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] dark:bg-[var(--bg-inset)] text-[var(--ink-primary)] text-[14px] leading-[20px] font-bold hover:bg-[var(--bg-inset)] dark:hover:bg-[var(--bg-container-high)] studio-transition cursor-pointer"
              >
                <span>Continue with Google</span>
              </button>
            </div>
          </form>
        </section>
      </main>
    </div>
  );
}
