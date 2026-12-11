'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { PlatformId, WorkspaceRole } from '@/shared/contracts';
import { buildAuthHeaders } from '@/lib/auth/clientAuth';
import {
  getCachedConnections,
  setCachedConnections,
  type ConnectionsBufferSnapshot as BufferStatusSnapshot,
  type ConnectionsHealthSnapshot as HealthSnapshot,
} from '@/lib/cache/studioClientCache';

interface WorkspaceConnectionsViewProps {
  workspaceName: string;
  workspaceId: string;
  activeRole: WorkspaceRole;
  authToken?: string | null;
  databaseConfigured?: boolean;
  userEmail?: string | null;
  onChangeRole: (role: WorkspaceRole) => void;
}

const ROLES: WorkspaceRole[] = ['ADMIN', 'CREATOR', 'REVIEWER'];

const CHANNEL_ROWS: Array<{
  id: PlatformId;
  label: string;
  emptyNote: string;
}> = [
  {
    id: 'x',
    label: 'X',
    emptyNote: 'Connect your X account to schedule posts and self-reply links directly.',
  },
  {
    id: 'threads',
    label: 'Threads',
    emptyNote: 'Connect your Threads profile to schedule posts and topic tags automatically.',
  },
  {
    id: 'linkedin',
    label: 'LinkedIn',
    emptyNote: 'Connect your personal profile or company page to schedule directly.',
  },
];

export default function WorkspaceConnectionsView({
  workspaceName,
  workspaceId,
  activeRole,
  authToken,
  databaseConfigured,
  userEmail,
  onChangeRole,
}: WorkspaceConnectionsViewProps) {
  const initialCached = getCachedConnections(workspaceId);
  const [health, setHealth] = useState<HealthSnapshot | null>(initialCached?.health ?? null);
  const [bufferStatus, setBufferStatus] = useState<BufferStatusSnapshot | null>(
    initialCached?.bufferStatus ?? null
  );
  const [connecting, setConnecting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const [hRes, bRes] = await Promise.all([
        fetch('/api/v1/health'),
        fetch('/api/v1/oauth/buffer/status', {
          headers: buildAuthHeaders(authToken),
        }),
      ]);
      const hData = (await hRes.json()) as HealthSnapshot;
      setHealth(hData);
      let nextBuffer: BufferStatusSnapshot | null = null;
      if (bRes.ok) {
        nextBuffer = (await bRes.json()) as BufferStatusSnapshot;
        setBufferStatus(nextBuffer);
      }
      setCachedConnections(workspaceId, hData, nextBuffer);
    } catch {
      setHealth({ ok: false, slice: 3, error: 'Unable to reach /api/v1/health.' });
    }
  }, [authToken, workspaceId]);

  useEffect(() => {
    const cached = getCachedConnections(workspaceId);
    if (cached) {
      setHealth(cached.health);
      setBufferStatus(cached.bufferStatus);
      return;
    }
    void loadStatus();
  }, [loadStatus, workspaceId]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const origin = event.origin || '';
      if (
        !origin.endsWith('.run.app') &&
        !origin.includes('localhost') &&
        !origin.includes('127.0.0.1') &&
        origin !== window.location.origin
      ) {
        return;
      }
      const data = event.data as { type?: string; message?: string; channelsCount?: number } | null;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'BUFFER_OAUTH_SUCCESS') {
        setErrorMessage(null);
        setStatusMessage(
          data.message || `Connected ${data.channelsCount ?? 0} Buffer channel(s) via OAuth PKCE.`
        );
        void loadStatus();
      } else if (data.type === 'BUFFER_OAUTH_ERROR') {
        setErrorMessage(data.message || 'Buffer OAuth connection failed.');
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [loadStatus]);

  const handleConnectBuffer = async () => {
    setConnecting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/v1/oauth/buffer/start', {
        headers: buildAuthHeaders(authToken),
      });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Could not initialize Buffer OAuth PKCE.');
      }

      const popup = window.open(data.url, 'buffer_oauth_pkce', 'width=600,height=720');
      if (!popup) {
        setErrorMessage('Popup was blocked by your browser. Allow popups for this site and retry.');
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to start Buffer OAuth.');
    } finally {
      setConnecting(false);
    }
  };

  const handleRefreshConnection = async () => {
    setRefreshing(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await loadStatus();
      setStatusMessage('Refreshed connection status and connected publishing channels.');
    } catch {
      setErrorMessage('Unable to refresh publishing bridge status.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleSyncPublishStatus = async () => {
    setSyncing(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/v1/publish/sync', {
        method: 'POST',
        headers: buildAuthHeaders(authToken, {
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({ limit: 20 }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        syncedCount?: number;
        publishedCount?: number;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `Sync failed (HTTP ${res.status}).`);
      }
      setStatusMessage(
        `Buffer sync checked ${data.syncedCount ?? 0} dispatched job(s); ${
          data.publishedCount ?? 0
        } confirmed published.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Buffer status sync failed.');
    } finally {
      setSyncing(false);
    }
  };

  const bufferConnected = Boolean(
    (bufferStatus?.channels && bufferStatus.channels.length > 0) ||
      bufferStatus?.oauthConfigured ||
      bufferStatus?.envFallbackConfigured
  );

  return (
    <div className="flex-1 bg-[var(--bg-surface)] px-4 py-6 lg:px-8 lg:py-12">
      <div className="max-w-4xl flex flex-col gap-10 lg:gap-12">
        {/* Section 1: Publishing Bridge */}
        <section className="flex flex-col gap-4">
          <header className="border-b border-[var(--border-hairline)] pb-2 lg:pb-3">
            <h2 className="font-display text-[24px] leading-[30px] font-semibold text-[var(--ink-primary)]">
              Publishing Bridge
            </h2>
            <p className="hidden sm:block text-[14px] leading-[21px] text-[var(--ink-secondary)] mt-1">
              Scheduled posts are delivered to your channels through your connected Buffer account.
            </p>
          </header>

          <div className="py-3 lg:py-4 border-b border-[var(--border-hairline)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 lg:gap-6">
            <div className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between sm:justify-start gap-4">
                <span className="font-sans text-[15px] leading-[22px] font-bold text-[var(--ink-primary)]">
                  Buffer Account
                </span>
                <span
                  className={`text-[12px] leading-[16px] font-bold ${
                    bufferConnected
                      ? 'text-[#1F6E4A] dark:text-[#4ADE80]'
                      : 'text-[var(--ink-secondary)]'
                  }`}
                >
                  {bufferConnected ? 'Connected' : 'Not connected'}
                </span>
              </div>
              <p className="font-mono text-[12px] leading-[16px] font-medium text-[var(--ink-secondary)]">
                {workspaceName} ·{' '}
                {bufferStatus?.oauthConfigured
                  ? 'OAuth 2.0 PKCE Ready'
                  : bufferStatus?.envFallbackConfigured
                    ? 'Synced'
                    : 'Not linked'}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={refreshing}
                onClick={() => void handleRefreshConnection()}
                className="w-full sm:w-auto min-h-11 sm:min-h-[36px] inline-flex items-center justify-center px-4 py-2 rounded border border-[var(--border-control)] bg-[var(--bg-surface)] hover:bg-[var(--bg-inset)] text-[12px] font-bold text-[var(--ink-primary)] studio-transition disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {refreshing ? 'Refreshing…' : 'Refresh Connection'}
              </button>
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleSyncPublishStatus()}
                className="w-full sm:w-auto min-h-11 sm:min-h-[36px] inline-flex items-center justify-center px-4 py-2 rounded border border-[var(--border-control)] bg-[var(--bg-surface)] hover:bg-[var(--bg-inset)] text-[12px] font-bold text-[var(--ink-primary)] studio-transition disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {syncing ? 'Syncing…' : 'Sync Status'}
              </button>
              {!bufferConnected && (
                <button
                  type="button"
                  disabled={connecting || activeRole !== 'ADMIN'}
                  onClick={() => void handleConnectBuffer()}
                  className="w-full sm:w-auto min-h-11 sm:min-h-[36px] inline-flex items-center justify-center px-6 py-2 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[12px] font-bold studio-transition disabled:opacity-45 whitespace-nowrap cursor-pointer"
                >
                  {connecting ? 'Connecting…' : 'Connect'}
                </button>
              )}
            </div>
          </div>

          {statusMessage && (
            <div className="rounded border border-[#1F6E4A]/40 bg-[#1F6E4A]/10 px-3 py-2 text-[12px] text-[#1F6E4A] dark:text-[#4ADE80]">
              {statusMessage}
            </div>
          )}
          {errorMessage && (
            <div className="rounded border border-[#BA1A1A]/40 bg-[#BA1A1A]/10 px-3 py-2 text-[12px] text-[#BA1A1A] dark:text-[#F87171]">
              {errorMessage}
            </div>
          )}
          {bufferStatus?.warning && (
            <div className="rounded border border-[#9A5B13]/40 bg-[#9A5B13]/10 px-3 py-2 text-[12px] text-[#9A5B13] dark:text-[#FBBF24]">
              {bufferStatus.warning}
            </div>
          )}
          {health && health.appUrlPublicConfigured === false && (
            <div className="rounded border border-[#9A5B13]/40 bg-[#9A5B13]/10 px-3 py-2 text-[12px] text-[#9A5B13] dark:text-[#FBBF24] flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                Set the server <code className="font-mono">APP_URL</code> secret to your public HTTPS
                origin before dispatching LinkedIn PDF carousels so Buffer can fetch signed media.
              </span>
            </div>
          )}
        </section>

        {/* Section 2: Social Channels */}
        <section className="flex flex-col gap-4">
          <header className="border-b border-[var(--border-hairline)] pb-2 lg:pb-3">
            <h2 className="font-display text-[24px] leading-[30px] font-semibold text-[var(--ink-primary)]">
              Social Channels
            </h2>
            <p className="hidden sm:block text-[14px] leading-[21px] text-[var(--ink-secondary)] mt-1">
              Manage the profiles synced with your Studio and Review Queue.
            </p>
          </header>

          <div className="divide-y divide-[var(--border-hairline)] border-b border-[var(--border-hairline)]">
            {CHANNEL_ROWS.map((target) => {
              const matched = (bufferStatus?.channels ?? []).filter(
                (ch) => ch.platform === target.id
              );
              const connected = matched.length > 0;

              return (
                <div
                  key={target.id}
                  className="py-4 lg:py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 lg:gap-6"
                >
                  <div className="flex flex-col gap-1 min-w-0">
                    <div className="flex items-baseline justify-between sm:justify-start gap-4">
                      <span className="font-sans text-[15px] leading-[22px] font-bold text-[var(--ink-primary)]">
                        {target.label}
                      </span>
                      <span
                        className={`text-[12px] leading-[16px] font-bold ${
                          connected
                            ? 'text-[#1F6E4A] dark:text-[#4ADE80]'
                            : 'text-[var(--ink-secondary)]'
                        }`}
                      >
                        {connected ? 'Connected' : 'Not connected'}
                      </span>
                    </div>

                    {connected ? (
                      <span className="font-mono text-[12px] leading-[16px] font-medium text-[var(--ink-secondary)] truncate">
                        {matched.map((m) => m.displayHandle).join(', ')}
                      </span>
                    ) : (
                      <p className="text-[13px] leading-[18px] text-[var(--ink-secondary)]">
                        {target.emptyNote}
                      </p>
                    )}
                  </div>

                  {connected ? (
                    <button
                      type="button"
                      disabled={refreshing}
                      onClick={() => void handleRefreshConnection()}
                      className="w-full sm:w-auto min-h-11 sm:min-h-[36px] inline-flex items-center justify-center px-4 py-2 rounded border border-[var(--border-control)] bg-[var(--bg-surface)] hover:bg-[var(--bg-inset)] text-[12px] font-bold text-[var(--ink-primary)] studio-transition disabled:opacity-50 shrink-0 whitespace-nowrap cursor-pointer"
                    >
                      Refresh Connection
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={connecting || activeRole !== 'ADMIN'}
                      onClick={() => void handleConnectBuffer()}
                      title={
                        activeRole === 'ADMIN'
                          ? 'Authorize Buffer via OAuth 2.0 PKCE'
                          : 'Switch to ADMIN role to connect channels'
                      }
                      className="w-full sm:w-auto min-h-11 sm:min-h-[36px] inline-flex items-center justify-center px-6 py-2 rounded bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-[12px] font-bold studio-transition disabled:opacity-45 shrink-0 whitespace-nowrap cursor-pointer"
                    >
                      {connecting ? 'Connecting…' : 'Connect'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Quiet Workspace & Role Scope Footer */}
        <footer className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[12px] text-[var(--ink-secondary)]">
          <div className="font-mono truncate">
            {workspaceName}
            {userEmail ? ` · ${userEmail}` : ''}
          </div>

          {databaseConfigured ? (
            <span className="font-mono font-bold text-[var(--ink-primary)]">
              Role: {activeRole}
            </span>
          ) : (
            <div className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-container-low)] dark:bg-[var(--bg-inset)] p-0.5 self-start sm:self-auto">
              {ROLES.map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => onChangeRole(role)}
                  className={`px-2.5 py-1 rounded-sm text-[11px] font-mono font-bold studio-transition cursor-pointer ${
                    activeRole === role
                      ? 'bg-[var(--bg-elevated)] dark:bg-[var(--bg-surface)] text-[var(--accent-primary)]'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {role}
                </button>
              ))}
            </div>
          )}
        </footer>
      </div>
    </div>
  );
}
