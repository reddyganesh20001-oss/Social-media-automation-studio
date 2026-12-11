'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import type {
  HealthSubsystemCheck,
  VoiceProfileRecord,
  WorkspaceRole,
  WorkspaceSettingsRecord,
} from '@/shared/contracts';
import { buildAuthHeaders } from '@/lib/auth/clientAuth';
import { getCachedHealthCheck, setCachedHealthCheck } from '@/lib/cache/studioClientCache';

interface SettingsViewProps {
  workspaceId: string;
  workspaceName: string;
  creatorHandle: string;
  activeRole: WorkspaceRole;
  voiceProfile: VoiceProfileRecord;
  authToken?: string | null;
  databaseConfigured: boolean;
  onOpenVoiceModal: () => void;
  onSettingsSaved: (next: WorkspaceSettingsRecord) => void;
  onNotify: (message: string) => void;
}

const DEFAULT_ADMIN_CHECK_ROWS: Array<{ id: string; name: string }> = [
  { id: 'slice1', name: 'Slice 1 Core Pipeline' },
  { id: 'postgres', name: 'PostgreSQL & Tenant RLS' },
  { id: 'gemini', name: 'Gemini API & Search Grounding' },
  { id: 'buffer', name: 'Buffer Publishing Bridge' },
];

export default function SettingsView({
  workspaceId,
  workspaceName,
  creatorHandle,
  activeRole,
  voiceProfile,
  authToken,
  databaseConfigured,
  onOpenVoiceModal,
  onSettingsSaved,
  onNotify,
}: SettingsViewProps) {
  const initialHealth = getCachedHealthCheck(workspaceId);
  const [nameInput, setNameInput] = useState(workspaceName);
  const [handleInput, setHandleInput] = useState(creatorHandle || '@studio');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  const [checkingHealth, setCheckingHealth] = useState(false);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [healthChecks, setHealthChecks] = useState<HealthSubsystemCheck[] | null>(
    initialHealth?.checks ?? null
  );
  const [lastCheckedIso, setLastCheckedIso] = useState<string | null>(
    initialHealth?.checkedAtIso ?? null
  );

  useEffect(() => {
    setNameInput(workspaceName);
  }, [workspaceName]);

  useEffect(() => {
    setHandleInput(creatorHandle || '@studio');
  }, [creatorHandle]);

  useEffect(() => {
    const cached = getCachedHealthCheck(workspaceId);
    setHealthChecks(cached?.checks ?? null);
    setLastCheckedIso(cached?.checkedAtIso ?? null);
    setHealthError(null);
  }, [workspaceId]);

  const isAdmin = activeRole === 'ADMIN';
  const isReviewer = activeRole === 'REVIEWER';

  const runLiveHealthCheck = useCallback(async () => {
    if (!isAdmin) return;
    setCheckingHealth(true);
    setHealthError(null);
    try {
      const fetchHealthOnce = async () => {
        const res = await fetch('/api/v1/health?live=1', {
          cache: 'no-store',
          headers: buildAuthHeaders(authToken, { Accept: 'application/json' }),
        });
        const rawText = await res.text();
        let data: {
          ok?: boolean;
          checks?: HealthSubsystemCheck[];
          error?: string;
        } | null = null;
        try {
          data = JSON.parse(rawText) as {
            ok?: boolean;
            checks?: HealthSubsystemCheck[];
            error?: string;
          };
        } catch {
          data = null;
        }
        return { res, rawText, data };
      };

      let attempt = await fetchHealthOnce();
      if (!attempt.data && attempt.rawText.trim().startsWith('<')) {
        await new Promise((r) => setTimeout(r, 1200));
        attempt = await fetchHealthOnce();
      }

      const data = attempt.data as
        | {
            ok?: boolean;
            checks?: HealthSubsystemCheck[];
            timestampIso?: string;
            error?: string;
          }
        | null;
      const { res, rawText } = attempt;
      if (!data) {
        const snippet = rawText.trim().startsWith('<')
          ? 'Preview server returned an HTML warmup/proxy page instead of JSON. Retry in a moment.'
          : `Health endpoint returned a non-JSON response (HTTP ${res.status}).`;
        throw new Error(snippet);
      }

      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Health check failed (HTTP ${res.status}).`);
      }
      if (!Array.isArray(data.checks)) {
        throw new Error('Health endpoint responded OK without live subsystem checks.');
      }
      const checkedAt = data.timestampIso || new Date().toISOString();
      setHealthChecks(data.checks);
      setLastCheckedIso(checkedAt);
      setCachedHealthCheck(workspaceId, data.checks, checkedAt);
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : 'Unable to run live subsystem health check.');
    } finally {
      setCheckingHealth(false);
    }
  }, [authToken, isAdmin, workspaceId]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReviewer || saving) return;

    const cleanName = nameInput.trim();
    const rawHandle = handleInput.trim();
    if (!cleanName) {
      setSaveError('Workspace Name cannot be empty.');
      return;
    }

    setSaving(true);
    setSaveError(null);
    setSaveSuccess(null);

    if (!databaseConfigured) {
      const normalized = rawHandle
        ? `@${rawHandle.replace(/^@+/, '').replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 32) || 'studio'}`
        : '@studio';
      const localRecord: WorkspaceSettingsRecord = {
        workspaceId: 'ws_default_local',
        workspaceName: cleanName,
        creatorHandle: normalized,
        voiceLocked: voiceProfile.voiceLocked,
        voiceConfidence: voiceProfile.voiceConfidence,
        voiceProfileName: voiceProfile.name,
      };
      onSettingsSaved(localRecord);
      setHandleInput(normalized);
      setSaveSuccess('Workspace profile updated for this session.');
      onNotify('Workspace profile saved.');
      setSaving(false);
      return;
    }

    try {
      const res = await fetch('/api/v1/workspace/settings', {
        method: 'PATCH',
        headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          workspaceName: cleanName,
          creatorHandle: rawHandle || '@studio',
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        settings?: WorkspaceSettingsRecord;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok || !data.settings) {
        throw new Error(data?.error || `Could not save settings (HTTP ${res.status}).`);
      }

      onSettingsSaved(data.settings);
      setNameInput(data.settings.workspaceName);
      setHandleInput(data.settings.creatorHandle);
      setSaveSuccess('Workspace profile saved.');
      onNotify('Workspace profile saved.');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to save workspace settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex-1 bg-[var(--bg-canvas)] px-4 py-6 lg:px-8 lg:py-8">
      <div className="max-w-[880px] flex flex-col gap-6 lg:gap-12">
        {/* Section 1: Workspace Profile */}
        <section className="rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 lg:p-8 flex flex-col gap-4 lg:gap-6">
          <div className="border-b border-[var(--border-hairline)] pb-3 lg:pb-4">
            <h2 className="font-display text-[22px] lg:text-[24px] leading-[28px] lg:leading-[30px] font-semibold tracking-tight text-[var(--ink-primary)]">
              Workspace Profile
            </h2>
          </div>

          {saveError && (
            <div className="flex items-start gap-2 rounded border border-[#BA1A1A]/40 bg-[#BA1A1A]/10 px-3.5 py-2.5 text-[13px] text-[#BA1A1A] dark:text-[#F87171]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{saveError}</span>
            </div>
          )}

          {saveSuccess && !saveError && (
            <div className="rounded border border-[#1F6E4A]/40 bg-[#1F6E4A]/10 px-3.5 py-2.5 text-[13px] text-[#1F6E4A] dark:text-[#4ADE80]">
              {saveSuccess}
            </div>
          )}

          <form onSubmit={(e) => void handleSaveProfile(e)} className="flex flex-col gap-4 lg:gap-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 lg:gap-6">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="settings-workspace-name"
                  className="text-[12px] leading-[16px] font-bold text-[var(--ink-primary)]"
                >
                  Workspace Name
                </label>
                <input
                  id="settings-workspace-name"
                  type="text"
                  disabled={isReviewer}
                  value={nameInput}
                  onChange={(e) => {
                    setNameInput(e.target.value);
                    setSaveSuccess(null);
                  }}
                  className="w-full h-11 rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 lg:px-4 text-[14px] leading-[21px] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-primary)] disabled:opacity-60"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="settings-creator-handle"
                  className="text-[12px] leading-[16px] font-bold text-[var(--ink-primary)]"
                >
                  Default Creator Handle
                </label>
                <input
                  id="settings-creator-handle"
                  type="text"
                  disabled={isReviewer}
                  value={handleInput}
                  onChange={(e) => {
                    setHandleInput(e.target.value);
                    setSaveSuccess(null);
                  }}
                  placeholder="@handle"
                  className="w-full h-11 rounded border border-[var(--border-control)] bg-[var(--bg-elevated)] px-3 lg:px-4 font-mono text-[12px] leading-[16px] font-medium text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-primary)] disabled:opacity-60"
                />
              </div>
            </div>

            {/* Compact Row: Personal Voice */}
            <div className="pt-3 lg:pt-4 border-t border-[var(--border-hairline)] flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[12px] lg:text-[14px] font-bold text-[var(--ink-primary)] whitespace-nowrap">
                  Personal Voice
                </span>
                <span className="font-mono text-[12px] text-[var(--ink-secondary)] whitespace-nowrap">
                  · {voiceProfile.voiceLocked ? 'Locked' : 'Unlocked'}
                </span>
              </div>

              <button
                type="button"
                onClick={onOpenVoiceModal}
                className="min-h-10 lg:min-h-[36px] inline-flex items-center justify-center px-4 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] text-[12px] font-bold hover:bg-[var(--bg-container)] studio-transition cursor-pointer whitespace-nowrap"
              >
                Adjust Tone
              </button>
            </div>

            {/* Primary Save CTA */}
            <div className="pt-3 lg:pt-4 border-t border-[var(--border-hairline)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              {isReviewer ? (
                <span className="text-[12px] text-[var(--ink-secondary)]">
                  Reviewer accounts have read-only workspace profile access.
                </span>
              ) : (
                <span className="hidden sm:inline text-[12px] text-[var(--ink-secondary)]">
                  Used across previews and queue metadata
                </span>
              )}

              <button
                type="submit"
                disabled={isReviewer || saving}
                className="w-full sm:w-auto min-h-11 lg:min-h-[38px] inline-flex items-center justify-center gap-2 px-6 py-2 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[12px] font-bold disabled:opacity-45 studio-transition cursor-pointer whitespace-nowrap sm:ml-auto"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{saving ? 'Saving…' : 'Save Changes'}</span>
              </button>
            </div>
          </form>
        </section>

        {/* Section 2: System & Slice Status (ADMIN ONLY) */}
        {isAdmin && (
          <section className="rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 lg:p-8 flex flex-col gap-4 lg:gap-6">
            <div className="border-b border-[var(--border-hairline)] pb-3 lg:pb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-center justify-between sm:justify-start gap-2.5">
                <h2 className="font-display text-[22px] lg:text-[24px] leading-[28px] lg:leading-[30px] font-semibold tracking-tight text-[var(--ink-primary)]">
                  System &amp; Slice Status
                </h2>
                <span className="px-2 py-0.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-container-low)] font-mono text-[11px] font-medium text-[var(--ink-secondary)] tracking-wide whitespace-nowrap">
                  ADMIN ONLY
                </span>
              </div>

              <button
                type="button"
                disabled={checkingHealth}
                onClick={() => void runLiveHealthCheck()}
                className="w-full sm:w-auto min-h-10 lg:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] text-[12px] font-bold hover:bg-[var(--bg-container)] disabled:opacity-50 studio-transition cursor-pointer whitespace-nowrap"
              >
                {checkingHealth && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{checkingHealth ? 'Checking…' : 'Run Health Check'}</span>
              </button>
            </div>

            {healthError && (
              <div className="flex items-start gap-2 rounded border border-[#BA1A1A]/40 bg-[#BA1A1A]/10 px-3.5 py-2.5 text-[13px] text-[#BA1A1A] dark:text-[#F87171]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{healthError}</span>
              </div>
            )}

            <div className="divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]">
              {(healthChecks ||
                DEFAULT_ADMIN_CHECK_ROWS.map((row) => ({
                  id: row.id,
                  name: row.name,
                  status: 'Active' as const,
                  latencyMs: 0,
                  timestampUtc: checkingHealth ? 'Checking…' : 'Not run yet',
                  detail: checkingHealth
                    ? 'Running diagnostic…'
                    : 'Click Run Health Check to probe this subsystem.',
                }))
              ).map((check) => {
                const pending = !healthChecks;
                const active = check.status === 'Active';
                return (
                  <div
                    key={check.id}
                    className="py-3 lg:py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-4"
                  >
                    <div className="min-w-0">
                      <span className="text-[14px] leading-[21px] text-[var(--ink-primary)]">
                        {check.name}
                      </span>
                      {!pending && check.detail && !active && (
                        <p className="text-[12px] text-[var(--ink-secondary)] mt-0.5">
                          {check.detail}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                      <span className="font-mono text-[12px] tabular-nums text-[var(--ink-secondary)]">
                        {pending
                          ? checkingHealth
                            ? 'Checking…'
                            : 'Click Run Health Check'
                          : `${check.latencyMs}ms · ${check.timestampUtc}`}
                      </span>
                      {!pending && (
                        <span
                          className={`inline-flex items-center gap-1.5 font-mono text-[12px] tabular-nums shrink-0 ${
                            active
                              ? 'text-[#1F6E4A] dark:text-[#4ADE80]'
                              : 'text-[#BA1A1A] dark:text-[#F87171]'
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full inline-block ${
                              active ? 'bg-[#1F6E4A] dark:bg-[#4ADE80]' : 'bg-[#BA1A1A] dark:bg-[#F87171]'
                            }`}
                            aria-hidden="true"
                          />
                          {check.status}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <p className="text-[13px] leading-[18px] text-[var(--ink-secondary)]">
              {lastCheckedIso
                ? `Last live verification: ${new Date(lastCheckedIso).toLocaleString()} (cached across tabs).`
                : 'Visible only to workspace admins. Live Gemini & DB probes run on demand when you click Run Health Check.'}
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
