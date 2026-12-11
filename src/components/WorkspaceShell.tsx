'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Coins,
  Home,
  Info,
  Loader2,
  Lock,
  Menu,
  MessageSquareText,
  Moon,
  PenLine,
  Settings,
  SlidersHorizontal,
  Sun,
  Waypoints,
  X,
} from 'lucide-react';
import type {
  CycleTelemetry,
  DraftComment,
  DraftStatus,
  SoloToMultiHandoff,
  UsageLogSummary,
  VoiceProfileRecord,
  WorkspaceDraftRecord,
  WorkspaceMode,
  WorkspaceRole,
  WorkspaceSettingsRecord,
} from '@/shared/contracts';
import {
  combineCumulativeUsageTotals,
  formatDurationMs,
  formatInr,
  formatUsd,
} from '@/shared/telemetryFormat';
import { validateHttpUrlFormat } from '@/shared/linkValidation';
import { buildAuthHeaders } from '@/lib/auth/clientAuth';
import {
  appendSessionCycle,
  clearSessionCycles,
  clearStudioClientCache,
  getCachedSessionCycles,
  invalidateHomeFeedCache,
} from '@/lib/cache/studioClientCache';
import {
  buildDefaultVoiceProfile,
  hasCalibratedVoiceProfile,
} from '@/server/solo/voiceDefaults';
import HomeFeedView from './HomeFeedView';
import StudioView from './StudioView';
import ReviewQueueView from './ReviewQueueView';
import WorkspaceConnectionsView from './WorkspaceConnectionsView';
import SettingsView from './SettingsView';
import ServiceOverviewDashboard from './ServiceOverviewDashboard';
import WorkspaceAuthGate, { type AuthSuccessPayload } from './WorkspaceAuthGate';
import VoiceCalibrationModal from './VoiceCalibrationModal';
import ChatView from './ChatView';

type ActiveSection = 'home' | 'chat' | 'studio' | 'queue' | 'workspace' | 'settings';

const DRAFT_STORAGE_KEY = 'social_engine_slice1_drafts_v1';
const LOCAL_VOICE_STORAGE_KEY_PREFIX = 'social_engine_voice_profile_v1_';
const LOCAL_USAGE_STORAGE_KEY_PREFIX = 'editorial_studio_usage_v1_';
const THEME_STORAGE_KEY = 'social_engine_theme_v1';
const LEGACY_THEME_STORAGE_KEY = 'ai_news_analyst_theme_v1';

interface SessionState {
  loading: boolean;
  databaseConfigured: boolean;
  authenticated: boolean;
  needsBootstrap: boolean;
  user: { id: string; email: string; displayName: string | null } | null;
  workspace: { id: string; name: string; slug: string; mode?: WorkspaceMode } | null;
}

export default function WorkspaceShell() {
  const [section, setSection] = useState<ActiveSection>('home');
  const [authScreenMode, setAuthScreenMode] = useState<'none' | 'login' | 'bootstrap'>('none');
  const [authQueryError, setAuthQueryError] = useState<string | null>(null);
  const [viewingOverview, setViewingOverview] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [activeRole, setActiveRole] = useState<WorkspaceRole>('ADMIN');
  const [drafts, setDrafts] = useState<WorkspaceDraftRecord[]>([]);
  const [handoffToStudio, setHandoffToStudio] = useState<SoloToMultiHandoff | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Shared workspace profile & Voice calibration state
  const [schemaReady, setSchemaReady] = useState(true);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [chatUnlockedForTuning, setChatUnlockedForTuning] = useState(false);
  const [creatorHandle, setCreatorHandle] = useState('@studio');
  const [voiceProfile, setVoiceProfile] = useState<VoiceProfileRecord>(() =>
    buildDefaultVoiceProfile('ws_default_local')
  );
  const [voiceHydrated, setVoiceHydrated] = useState(false);
  const autoOpenedVoiceRef = useRef(false);

  // In-memory only Bearer session token (never persisted in localStorage/sessionStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [sessionState, setSessionState] = useState<SessionState>({
    loading: true,
    databaseConfigured: false,
    authenticated: true,
    needsBootstrap: false,
    user: null,
    workspace: null,
  });

  const postUpdateTimersRef = useRef<Record<string, number>>({});
  const spendPopoverRef = useRef<HTMLDivElement | null>(null);

  const workspaceId = sessionState.workspace?.id || 'ws_default_local';
  const workspaceName = sessionState.workspace?.name || 'Editorial Studio';

  const [dbUsageBaseline, setDbUsageBaseline] = useState<UsageLogSummary | null>(null);
  const [sessionCycles, setSessionCycles] = useState<CycleTelemetry[]>(() =>
    getCachedSessionCycles('ws_default_local')
  );
  const [spendPopoverOpen, setSpendPopoverOpen] = useState(false);

  useEffect(() => {
    setSessionCycles(getCachedSessionCycles(workspaceId));
  }, [workspaceId]);

  useEffect(() => {
    if (!spendPopoverOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (spendPopoverRef.current && !spendPopoverRef.current.contains(e.target as Node)) {
        setSpendPopoverOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSpendPopoverOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [spendPopoverOpen]);

  const handleRecordCycle = useCallback(
    (cycle?: CycleTelemetry | null) => {
      if (!cycle || !cycle.id) return;
      const next = appendSessionCycle(workspaceId, cycle);
      setSessionCycles(next);
      if (!sessionState.databaseConfigured) {
        try {
          const existingRaw = localStorage.getItem(`${LOCAL_USAGE_STORAGE_KEY_PREFIX}${workspaceId}`);
          const existingCycles = existingRaw ? (JSON.parse(existingRaw) as CycleTelemetry[]) : [];
          const deduped = [
            cycle,
            ...(Array.isArray(existingCycles) ? existingCycles.filter((c) => c.id !== cycle.id) : []),
          ].slice(0, 120);
          localStorage.setItem(`${LOCAL_USAGE_STORAGE_KEY_PREFIX}${workspaceId}`, JSON.stringify(deduped));
        } catch {
          // Ignore local storage quota errors
        }
      }
    },
    [workspaceId, sessionState.databaseConfigured]
  );

  const sessionTotals = combineCumulativeUsageTotals(dbUsageBaseline, sessionCycles);
  const popoverCycles: CycleTelemetry[] = [
    ...sessionCycles,
    ...((dbUsageBaseline?.recent || []).map((r) => ({
      id: r.id,
      actionType: r.actionType,
      label: r.label || r.actionType.replace(/_/g, ' '),
      model: r.model,
      durationMs: r.durationMs ?? 0,
      tokensIn: r.tokensIn,
      tokensOut: r.tokensOut,
      thoughtTokens: r.thoughtTokens ?? 0,
      groundingQueries: r.groundingQueries ?? 0,
      costUsd: r.estimatedCost,
      costInr:
        typeof r.costInr === 'number'
          ? r.costInr
          : Number((r.estimatedCost * 85.5).toFixed(4)),
      createdAtIso: r.createdAtIso,
    })) as CycleTelemetry[]),
  ].slice(0, 20);

  const showNotice = useCallback((msg: string) => {
    setNoticeMessage(msg);
    window.setTimeout(() => {
      setNoticeMessage((curr) => (curr === msg ? null : curr));
    }, 3000);
  }, []);

  const handleAdjustTone = useCallback(async () => {
    setVoiceModalOpen(false);
    setChatUnlockedForTuning(true);
    setSection('chat');
    setMobileMenuOpen(false);

    if (voiceProfile.voiceLocked) {
      setVoiceProfile((prev) => ({ ...prev, voiceLocked: false }));
      try {
        const res = await fetch('/api/v1/solo/voice', {
          method: 'POST',
          headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            action: 'unlock',
            voiceProfile: !sessionState.databaseConfigured || !schemaReady ? voiceProfile : undefined,
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          voiceProfile?: VoiceProfileRecord;
        } | null;
        if (res.ok && data?.ok && data.voiceProfile) {
          setVoiceProfile(data.voiceProfile);
        }
      } catch {
        // Optimistic unlock already active
      }
    }
  }, [authToken, schemaReady, sessionState.databaseConfigured, voiceProfile]);

  const handleApproveAndLockFromChat = useCallback(async () => {
    const optimisticLocked: VoiceProfileRecord = {
      ...voiceProfile,
      voiceLocked: true,
    };
    setVoiceProfile(optimisticLocked);
    let lockedName = optimisticLocked.name;
    try {
      const res = await fetch('/api/v1/solo/voice', {
        method: 'POST',
        headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'lock',
          starterAnswers: optimisticLocked.voiceProfileJson.starterAnswers,
          dimensions: optimisticLocked.voiceProfileJson.dimensions,
          bannedTerms: optimisticLocked.bannedTerms,
          voiceProfile: !sessionState.databaseConfigured || !schemaReady ? optimisticLocked : undefined,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        voiceProfile?: VoiceProfileRecord;
      } | null;
      if (res.ok && data?.ok && data.voiceProfile) {
        setVoiceProfile(data.voiceProfile);
        lockedName = data.voiceProfile.name;
      }
    } catch {
      // Optimistic lock preserved
    }
    setChatUnlockedForTuning(false);
    setSection('studio');
    setMobileMenuOpen(false);
    showNotice(`Voice locked: ${lockedName}`);
  }, [authToken, schemaReady, sessionState.databaseConfigured, showNotice, voiceProfile]);

  const loadDatabaseDrafts = useCallback(async (token: string | null) => {
    try {
      const res = await fetch('/api/v1/drafts', {
        headers: buildAuthHeaders(token),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        drafts?: WorkspaceDraftRecord[];
        error?: string;
      } | null;
      if (!res.ok || !data?.ok || !Array.isArray(data.drafts)) {
        setErrorBanner(data?.error || `Failed to load Review Queue drafts (HTTP ${res.status}).`);
        return;
      }
      setDrafts(data.drafts);
    } catch {
      setErrorBanner('Network error while loading Review Queue drafts.');
    }
  }, []);

  const readLocalVoiceBackup = useCallback((wsId: string): VoiceProfileRecord | null => {
    try {
      const savedVoice = localStorage.getItem(`${LOCAL_VOICE_STORAGE_KEY_PREFIX}${wsId}`);
      if (!savedVoice) return null;
      const parsed = JSON.parse(savedVoice) as VoiceProfileRecord;
      if (parsed?.voiceProfileJson) return parsed;
    } catch {
      // Ignore storage read errors
    }
    return null;
  }, []);

  const loadWorkspaceProfileAndVoice = useCallback(
    async (token: string | null, wsId: string, dbActive: boolean) => {
      const localBackup = readLocalVoiceBackup(wsId);
      if (!dbActive) {
        setVoiceProfile(localBackup ?? buildDefaultVoiceProfile(wsId));
        try {
          const savedUsage = localStorage.getItem(`${LOCAL_USAGE_STORAGE_KEY_PREFIX}${wsId}`);
          const parsedCycles = savedUsage ? (JSON.parse(savedUsage) as CycleTelemetry[]) : [];
          if (Array.isArray(parsedCycles) && parsedCycles.length > 0) {
            clearSessionCycles(wsId);
            setSessionCycles([]);
            let totalDurationMs = 0;
            let totalTokensIn = 0;
            let totalTokensOut = 0;
            let totalThoughtTokens = 0;
            let totalGroundingQueries = 0;
            let totalUsd = 0;
            let totalInr = 0;
            for (const c of parsedCycles) {
              totalDurationMs += Math.max(0, Math.round(c.durationMs || 0));
              totalTokensIn += Math.max(0, Math.round(c.tokensIn || 0));
              totalTokensOut += Math.max(0, Math.round(c.tokensOut || 0));
              totalThoughtTokens += Math.max(0, Math.round(c.thoughtTokens || 0));
              totalGroundingQueries += Math.max(0, Math.round(c.groundingQueries || 0));
              totalUsd += Number.isFinite(c.costUsd) ? c.costUsd : 0;
              totalInr += Number.isFinite(c.costInr) ? c.costInr : 0;
            }
            setDbUsageBaseline({
              totalRuns: parsedCycles.length,
              totalTokensIn,
              totalTokensOut,
              totalThoughtTokens,
              totalGroundingQueries,
              totalDurationMs,
              totalEstimatedCostUsd: Number(totalUsd.toFixed(6)),
              totalEstimatedCostInr: Number(totalInr.toFixed(4)),
              recent: parsedCycles.slice(0, 15).map((c) => ({
                id: c.id,
                actionType: c.actionType,
                label: c.label,
                model: c.model,
                tokensIn: c.tokensIn,
                tokensOut: c.tokensOut,
                thoughtTokens: c.thoughtTokens ?? 0,
                groundingQueries: c.groundingQueries ?? 0,
                durationMs: c.durationMs,
                estimatedCost: c.costUsd,
                costInr: c.costInr,
                createdAtIso: c.createdAtIso,
              })),
            });
          }
        } catch {
          // Ignore storage read errors
        }
        return;
      }

      try {
        const [soloRes, settingsRes] = await Promise.all([
          fetch('/api/v1/solo/state', { headers: buildAuthHeaders(token) }),
          fetch('/api/v1/workspace/settings', { headers: buildAuthHeaders(token) }),
        ]);

        const soloData = (await soloRes.json().catch(() => null)) as {
          ok?: boolean;
          schemaReady?: boolean;
          voiceProfile?: VoiceProfileRecord;
          usage?: UsageLogSummary;
        } | null;

        if (soloRes.ok && soloData?.ok) {
          const isSchemaReady = soloData.schemaReady !== false;
          setSchemaReady(isSchemaReady);
          if (soloData.usage) {
            clearSessionCycles(wsId);
            setSessionCycles([]);
            setDbUsageBaseline(soloData.usage);
          }
          if (isSchemaReady && soloData.voiceProfile) {
            setVoiceProfile(
              !hasCalibratedVoiceProfile(soloData.voiceProfile) &&
                localBackup &&
                hasCalibratedVoiceProfile(localBackup)
                ? localBackup
                : soloData.voiceProfile
            );
          } else if (localBackup) {
            setVoiceProfile(localBackup);
          } else if (soloData.voiceProfile) {
            setVoiceProfile(soloData.voiceProfile);
          }
        } else if (localBackup) {
          setVoiceProfile(localBackup);
        }

        const settingsData = (await settingsRes.json().catch(() => null)) as {
          ok?: boolean;
          settings?: WorkspaceSettingsRecord;
        } | null;

        if (settingsRes.ok && settingsData?.ok && settingsData.settings) {
          setCreatorHandle(settingsData.settings.creatorHandle || '@studio');
          setSessionState((prev) =>
            prev.workspace
              ? {
                  ...prev,
                  workspace: {
                    ...prev.workspace,
                    name: settingsData.settings?.workspaceName || prev.workspace.name,
                  },
                }
              : prev
          );
        }
      } catch {
        if (localBackup) {
          setVoiceProfile(localBackup);
        }
      }
    },
    [readLocalVoiceBackup]
  );

  // Inspect OAuth/auth query parameters cleanly on mount
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const authParam = params.get('auth');
      const errParam = params.get('auth_error');
      if (authParam === 'login' || authParam === 'bootstrap') {
        setAuthScreenMode(authParam);
      }
      if (errParam) {
        setAuthQueryError(errParam);
        if (authParam !== 'login' && authParam !== 'bootstrap') {
          setAuthScreenMode('login');
        }
      }
      if (authParam || errParam) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch {
      // Ignore query inspection errors
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    try {
      const savedTheme =
        localStorage.getItem(THEME_STORAGE_KEY) || localStorage.getItem(LEGACY_THEME_STORAGE_KEY);
      if (savedTheme === 'dark' || savedTheme === 'light') {
        setTheme(savedTheme);
        document.documentElement.classList.toggle('dark', savedTheme === 'dark');
      }
    } catch {
      // Ignore storage access errors in restricted iframes
    }

    const bootstrapSession = async () => {
      try {
        const res = await fetch('/api/v1/auth/session', {
          headers: buildAuthHeaders(authToken),
        });
        const data = (await res.json()) as {
          databaseConfigured?: boolean;
          authenticated?: boolean;
          needsBootstrap?: boolean;
          user?: { id: string; email: string; displayName: string | null };
          workspace?: { id: string; name: string; slug: string; mode?: WorkspaceMode };
          role?: WorkspaceRole;
        };

        if (cancelled) return;

        const dbActive = Boolean(data.databaseConfigured);
        const authed = Boolean(data.authenticated);
        const wsId = data.workspace?.id || 'ws_default_local';

        if (data.role) {
          setActiveRole(data.role);
        }

        if (dbActive && authed) {
          await Promise.all([
            loadDatabaseDrafts(authToken),
            loadWorkspaceProfileAndVoice(authToken, wsId, true),
          ]);
        } else if (!dbActive) {
          try {
            const savedDrafts = localStorage.getItem(DRAFT_STORAGE_KEY);
            if (savedDrafts) {
              const parsed = JSON.parse(savedDrafts);
              if (Array.isArray(parsed)) setDrafts(parsed);
            }
          } catch {
            // Ignore
          }
          await loadWorkspaceProfileAndVoice(null, wsId, false);
        }

        if (cancelled) return;

        setVoiceHydrated(Boolean(!dbActive || authed));
        setSessionState({
          loading: false,
          databaseConfigured: dbActive,
          authenticated: authed,
          needsBootstrap: Boolean(data.needsBootstrap),
          user: data.user ?? null,
          workspace: data.workspace ?? null,
        });
      } catch {
        if (cancelled) return;
        setVoiceHydrated(true);
        setSessionState((prev) => ({
          ...prev,
          loading: false,
        }));
        setErrorBanner('Could not initialize workspace session.');
      }
    };

    void bootstrapSession();

    return () => {
      cancelled = true;
    };
  }, [authToken, loadDatabaseDrafts, loadWorkspaceProfileAndVoice]);

  // Persist local drafts & non-sensitive voice mirror after initial hydration
  useEffect(() => {
    if (sessionState.loading || sessionState.databaseConfigured) return;
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(drafts));
    } catch {
      // Ignore
    }
  }, [drafts, sessionState.loading, sessionState.databaseConfigured]);

  useEffect(() => {
    if (
      sessionState.loading ||
      !voiceHydrated ||
      (sessionState.databaseConfigured && !sessionState.authenticated)
    ) {
      return;
    }
    try {
      localStorage.setItem(
        `${LOCAL_VOICE_STORAGE_KEY_PREFIX}${workspaceId}`,
        JSON.stringify(voiceProfile)
      );
    } catch {
      // Ignore
    }
  }, [
    voiceProfile,
    workspaceId,
    sessionState.loading,
    sessionState.databaseConfigured,
    sessionState.authenticated,
    voiceHydrated,
  ]);

  // Auto-open VoiceCalibrationModal only after real voice hydration when workspace is uncalibrated
  useEffect(() => {
    if (
      sessionState.loading ||
      !voiceHydrated ||
      (sessionState.databaseConfigured && !sessionState.authenticated) ||
      viewingOverview ||
      autoOpenedVoiceRef.current
    ) {
      return;
    }

    autoOpenedVoiceRef.current = true;
    if (!hasCalibratedVoiceProfile(voiceProfile)) {
      setVoiceModalOpen(true);
    }
  }, [
    sessionState.loading,
    sessionState.databaseConfigured,
    sessionState.authenticated,
    voiceHydrated,
    viewingOverview,
    voiceProfile,
  ]);

  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === 'light' ? 'dark' : 'light';
      document.documentElement.classList.toggle('dark', next === 'dark');
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const handleAuthenticated = async (payload: AuthSuccessPayload) => {
    autoOpenedVoiceRef.current = false;
    setVoiceHydrated(false);
    setAuthToken(payload.token);
    setActiveRole(payload.role);
    setAuthScreenMode('none');
    setAuthQueryError(null);
    setErrorBanner(null);
    setViewingOverview(false);
    setSection('home');
    setSessionState({
      loading: true,
      databaseConfigured: true,
      authenticated: true,
      needsBootstrap: false,
      user: payload.user,
      workspace: payload.workspace,
    });
    await Promise.all([
      loadDatabaseDrafts(payload.token),
      loadWorkspaceProfileAndVoice(payload.token, payload.workspace.id, true),
    ]);
    setVoiceHydrated(true);
    setSessionState({
      loading: false,
      databaseConfigured: true,
      authenticated: true,
      needsBootstrap: false,
      user: payload.user,
      workspace: payload.workspace,
    });
    showNotice(`Signed in to ${payload.workspace.name}.`);
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/v1/auth/logout', {
        method: 'POST',
        headers: buildAuthHeaders(authToken),
      });
    } catch {
      // Clear local session regardless
    }
    autoOpenedVoiceRef.current = false;
    setVoiceHydrated(false);
    setVoiceProfile(buildDefaultVoiceProfile('ws_default_local'));
    clearStudioClientCache();
    setDbUsageBaseline(null);
    setSessionCycles([]);
    setSpendPopoverOpen(false);
    setAuthToken(null);
    setDrafts([]);
    setAuthScreenMode('none');
    setAuthQueryError(null);
    setErrorBanner(null);
    setViewingOverview(false);
    setVoiceModalOpen(false);
    setSessionState((prev) => ({
      ...prev,
      authenticated: false,
      user: null,
      workspace: null,
    }));
  };

  const handleStageDraft = (
    record: WorkspaceDraftRecord,
    context?: { articleId?: string }
  ) => {
    setErrorBanner(null);
    const previousDrafts = drafts;
    setDrafts((prev) => {
      const withoutSameId = prev.filter((d) => d.id !== record.id);
      return [record, ...withoutSameId];
    });

    if (!sessionState.databaseConfigured) return;

    void (async () => {
      try {
        const res = await fetch('/api/v1/drafts', {
          method: 'POST',
          headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            id: record.id,
            articleId: context?.articleId,
            platform: record.platform,
            status: record.status,
            post: record.post,
            replyLink: record.replyLink,
            topicTag: record.topicTag,
            mediaPrompt: record.mediaPrompt,
            imageAsset: record.imageAsset ?? null,
            carouselPack: record.carouselPack,
            syntheticMediaDisclosure: Boolean(record.syntheticMediaDisclosure),
            disclosureLabel: record.disclosureLabel,
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          draft?: WorkspaceDraftRecord;
          error?: string;
        } | null;
        if (!res.ok || !data?.ok || !data.draft) {
          setDrafts(previousDrafts);
          setErrorBanner(data?.error || `Failed to save draft (HTTP ${res.status}).`);
          return;
        }
        const savedDraft = data.draft;
        setDrafts((prev) => {
          const rest = prev.filter((d) => d.id !== record.id && d.id !== savedDraft.id);
          return [savedDraft, ...rest];
        });
      } catch {
        setDrafts(previousDrafts);
        setErrorBanner('Network error while saving draft to Review Queue.');
      }
    })();
  };

  const handleUpdateStatus = (
    id: string,
    status: DraftStatus,
    scheduledAtIso?: string,
    options?: { skipServerSync?: boolean }
  ) => {
    setErrorBanner(null);
    const previousDrafts = drafts;
    setDrafts((prev) =>
      prev.map((d) =>
        d.id === id
          ? {
              ...d,
              status,
              scheduledAtIso:
                status === 'PUBLISHED' && scheduledAtIso === undefined
                  ? d.scheduledAtIso
                  : scheduledAtIso ?? d.scheduledAtIso,
              publishedAtIso:
                status === 'PUBLISHED' ? new Date().toISOString() : d.publishedAtIso,
              updatedAtIso: new Date().toISOString(),
            }
          : d
      )
    );

    if (!sessionState.databaseConfigured) {
      showNotice(`Draft moved to ${status}.`);
      return;
    }

    if (options?.skipServerSync) {
      void loadDatabaseDrafts(authToken);
      showNotice(`Draft moved to ${status}.`);
      return;
    }

    void (async () => {
      try {
        const res = await fetch(`/api/v1/drafts/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
          body: JSON.stringify({ status, scheduledAtIso }),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          draft?: WorkspaceDraftRecord;
          error?: string;
        } | null;
        if (!res.ok || !data?.ok) {
          setDrafts(previousDrafts);
          setErrorBanner(data?.error || `Failed to update status (HTTP ${res.status}).`);
          return;
        }
        if (data.draft) {
          const updated = data.draft;
          setDrafts((prev) => prev.map((d) => (d.id === id ? updated : d)));
        }
        showNotice(`Draft moved to ${status}.`);
      } catch {
        setDrafts(previousDrafts);
        setErrorBanner('Network error while updating draft status.');
      }
    })();
  };

  const handleUpdatePost = (id: string, post: string) => {
    setDrafts((prev) =>
      prev.map((d) => (d.id === id ? { ...d, post, updatedAtIso: new Date().toISOString() } : d))
    );

    if (!sessionState.databaseConfigured) return;

    if (postUpdateTimersRef.current[id]) {
      window.clearTimeout(postUpdateTimersRef.current[id]);
    }
    postUpdateTimersRef.current[id] = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await fetch(`/api/v1/drafts/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
            body: JSON.stringify({ post }),
          });
          if (!res.ok) {
            const data = (await res.json().catch(() => null)) as { error?: string } | null;
            setErrorBanner(data?.error || `Could not save draft edit (HTTP ${res.status}).`);
            await loadDatabaseDrafts(authToken);
          }
        } catch {
          setErrorBanner('Network error saving draft edit.');
        }
      })();
    }, 600);
  };

  const handleUpdateReplyLink = (id: string, replyLink: string) => {
    setDrafts((prev) =>
      prev.map((d) =>
        d.id === id ? { ...d, replyLink, updatedAtIso: new Date().toISOString() } : d
      )
    );

    if (!sessionState.databaseConfigured) return;

    const trimmed = replyLink.trim();
    const fmt = validateHttpUrlFormat(trimmed);
    if (!fmt.ok) return;

    const timerKey = `reply_${id}`;
    if (postUpdateTimersRef.current[timerKey]) {
      window.clearTimeout(postUpdateTimersRef.current[timerKey]);
    }
    postUpdateTimersRef.current[timerKey] = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await fetch(`/api/v1/drafts/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
            body: JSON.stringify({ replyLink: fmt.normalizedUrl }),
          });
          if (!res.ok) {
            const data = (await res.json().catch(() => null)) as { error?: string } | null;
            setErrorBanner(
              data?.error || `Could not save first comment link (HTTP ${res.status}).`
            );
            await loadDatabaseDrafts(authToken);
          }
        } catch {
          setErrorBanner('Network error saving first comment link.');
        }
      })();
    }, 600);
  };

  const handleUpdateDisclosure = (
    id: string,
    enabled: boolean,
    disclosureLabel?: string
  ) => {
    setErrorBanner(null);
    const previousDrafts = drafts;
    setDrafts((prev) =>
      prev.map((d) =>
        d.id === id
          ? {
              ...d,
              syntheticMediaDisclosure: enabled,
              disclosureLabel: disclosureLabel ?? d.disclosureLabel,
              updatedAtIso: new Date().toISOString(),
            }
          : d
      )
    );

    if (!sessionState.databaseConfigured) {
      showNotice(
        enabled
          ? 'Synthetic media disclosure enabled for this draft.'
          : 'Synthetic media disclosure removed for this draft.'
      );
      return;
    }

    void (async () => {
      try {
        const res = await fetch(`/api/v1/drafts/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            syntheticMediaDisclosure: enabled,
            ...(disclosureLabel !== undefined ? { disclosureLabel } : {}),
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          draft?: WorkspaceDraftRecord;
          error?: string;
        } | null;
        if (!res.ok || !data?.ok) {
          setDrafts(previousDrafts);
          setErrorBanner(data?.error || `Failed to save disclosure flag (HTTP ${res.status}).`);
          return;
        }
        if (data.draft) {
          const updated = data.draft;
          setDrafts((prev) => prev.map((d) => (d.id === id ? updated : d)));
        }
        showNotice(
          enabled
            ? 'Synthetic media disclosure enabled for this draft.'
            : 'Synthetic media disclosure removed for this draft.'
        );
      } catch {
        setDrafts(previousDrafts);
        setErrorBanner('Network error while saving disclosure flag.');
      }
    })();
  };

  const handleAddComment = (id: string, body: string) => {
    setErrorBanner(null);
    const tempId = `cmt-${Date.now()}`;
    const optimisticComment: DraftComment = {
      id: tempId,
      authorName: sessionState.user?.displayName || sessionState.user?.email || 'Workspace Member',
      authorRole: activeRole,
      body,
      createdAtIso: new Date().toISOString(),
    };

    setDrafts((prev) =>
      prev.map((d) =>
        d.id === id
          ? {
              ...d,
              comments: [...d.comments, optimisticComment],
              updatedAtIso: new Date().toISOString(),
            }
          : d
      )
    );

    if (!sessionState.databaseConfigured) return;

    void (async () => {
      try {
        const res = await fetch(`/api/v1/drafts/${encodeURIComponent(id)}/comments`, {
          method: 'POST',
          headers: buildAuthHeaders(authToken, { 'Content-Type': 'application/json' }),
          body: JSON.stringify({ body }),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          comment?: DraftComment;
          error?: string;
        } | null;
        if (!res.ok || !data?.ok || !data.comment) {
          setDrafts((prev) =>
            prev.map((d) =>
              d.id === id
                ? { ...d, comments: d.comments.filter((c) => c.id !== tempId) }
                : d
            )
          );
          setErrorBanner(data?.error || `Could not post reviewer note (HTTP ${res.status}).`);
          return;
        }
        const savedComment = data.comment;
        setDrafts((prev) =>
          prev.map((d) =>
            d.id === id
              ? {
                  ...d,
                  comments: d.comments.map((c) => (c.id === tempId ? savedComment : c)),
                }
              : d
          )
        );
      } catch {
        setDrafts((prev) =>
          prev.map((d) =>
            d.id === id
              ? { ...d, comments: d.comments.filter((c) => c.id !== tempId) }
              : d
          )
        );
        setErrorBanner('Network error while posting reviewer note.');
      }
    })();
  };

  const handleDeleteDraft = (id: string) => {
    setErrorBanner(null);
    const previousDrafts = drafts;
    setDrafts((prev) => prev.filter((d) => d.id !== id));

    if (!sessionState.databaseConfigured) {
      showNotice('Draft removed from queue.');
      return;
    }

    void (async () => {
      try {
        const res = await fetch(`/api/v1/drafts/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: buildAuthHeaders(authToken),
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => null)) as { error?: string } | null;
          setDrafts(previousDrafts);
          setErrorBanner(data?.error || 'Could not delete draft.');
          return;
        }
        showNotice('Draft removed from queue.');
      } catch {
        setDrafts(previousDrafts);
        setErrorBanner('Network error while deleting draft.');
      }
    })();
  };

  if (sessionState.loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] text-[var(--ink-muted)]">
        <div className="inline-flex items-center gap-2 text-xs font-mono">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Initializing workspace session…</span>
        </div>
      </div>
    );
  }

  if (sessionState.databaseConfigured && !sessionState.authenticated) {
    if (authScreenMode === 'none') {
      return (
        <ServiceOverviewDashboard
          authenticated={false}
          databaseConfigured={sessionState.databaseConfigured}
          theme={theme}
          onToggleTheme={toggleTheme}
          onSignIn={() => {
            setAuthQueryError(null);
            setAuthScreenMode('login');
          }}
          onCreateWorkspace={() => {
            setAuthQueryError(null);
            setAuthScreenMode('bootstrap');
          }}
          onEnterStudio={() => setAuthScreenMode('login')}
        />
      );
    }

    return (
      <WorkspaceAuthGate
        needsBootstrap={sessionState.needsBootstrap}
        initialMode={authScreenMode}
        externalError={authQueryError}
        theme={theme}
        onToggleTheme={toggleTheme}
        onBackToOverview={() => {
          setAuthQueryError(null);
          setAuthScreenMode('none');
        }}
        onAuthenticated={(payload) => void handleAuthenticated(payload)}
      />
    );
  }

  if (viewingOverview) {
    return (
      <ServiceOverviewDashboard
        authenticated={sessionState.authenticated}
        databaseConfigured={sessionState.databaseConfigured}
        workspaceName={workspaceName}
        userEmail={sessionState.user?.email}
        theme={theme}
        onToggleTheme={toggleTheme}
        onSignIn={() => setAuthScreenMode('login')}
        onCreateWorkspace={() => setAuthScreenMode('bootstrap')}
        onEnterStudio={() => setViewingOverview(false)}
        onSignOut={() => void handleLogout()}
      />
    );
  }

  const chatVisible = !voiceProfile.voiceLocked || chatUnlockedForTuning;
  const effectiveSection: ActiveSection =
    section === 'chat' && !chatVisible ? 'studio' : section;

  const primaryNavItems: Array<{
    id: ActiveSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'home', label: 'Home', icon: Home },
    ...(chatVisible
      ? [{ id: 'chat' as ActiveSection, label: 'Chat', icon: MessageSquareText }]
      : []),
    { id: 'studio', label: 'Studio', icon: PenLine },
    { id: 'queue', label: 'Review Queue', icon: ClipboardCheck, count: drafts.length },
    { id: 'workspace', label: 'Connections', icon: Waypoints },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const sectionTitle =
    effectiveSection === 'home'
      ? 'Home'
      : effectiveSection === 'chat'
        ? 'Chat'
        : effectiveSection === 'studio'
          ? 'Studio'
          : effectiveSection === 'queue'
            ? 'Review Queue'
            : effectiveSection === 'workspace'
              ? 'Connections'
              : 'Settings';

  const isChatViewportLocked = effectiveSection === 'chat';

  return (
    <div
      className={`flex bg-[var(--bg-canvas)] text-[var(--ink-primary)] ${
        isChatViewportLocked ? 'h-[100dvh] overflow-hidden' : 'min-h-screen'
      }`}
    >
      {/* Mobile Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/45 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* 264px Sticky Left Sidebar Rail */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-[264px] shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-5 py-6 flex flex-col justify-between studio-transition lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex flex-col gap-7 min-w-0">
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="font-display text-[20px] leading-[26px] font-semibold tracking-tight text-[var(--ink-primary)] whitespace-nowrap">
              Editorial Studio
            </span>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden w-8 h-8 inline-flex items-center justify-center rounded text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer shrink-0"
              aria-label="Close navigation menu"
            >
              <X className="w-[18px] h-[18px]" />
            </button>
          </div>

          <nav className="flex flex-col gap-1" aria-label="Workspace navigation">
            {primaryNavItems.map((item) => {
              const Icon = item.icon;
              const active = effectiveSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    setSection(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded font-display text-[14px] leading-[20px] font-semibold studio-transition whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] border border-[var(--border-hairline)]'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-surface)]/60 border border-transparent'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5 min-w-0">
                    <Icon className="w-[18px] h-[18px] shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {item.count !== undefined && item.count > 0 && (
                    <span className="font-mono text-[12px] font-medium tabular-nums text-[var(--ink-secondary)] shrink-0">
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => {
                setViewingOverview(true);
                setMobileMenuOpen(false);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded font-display text-[14px] leading-[20px] font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-surface)]/60 border border-transparent studio-transition whitespace-nowrap cursor-pointer"
            >
              <Info className="w-[18px] h-[18px] shrink-0" />
              <span>Service Overview</span>
            </button>
          </nav>
        </div>

        {/* 64px Bottom Clearance */}
        <div className="h-16" aria-hidden="true" />
      </aside>

      {/* Main Column */}
      <div
        className={`flex-1 flex flex-col min-w-0 ${
          isChatViewportLocked ? 'min-h-0 overflow-hidden' : ''
        }`}
      >
        {/* Top Header Bar: Title + Theme Toggle + Sign Out */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden inline-flex items-center justify-center w-9 h-9 -ml-1 rounded text-[var(--ink-primary)] hover:bg-[var(--bg-inset)] cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="font-display text-[17px] leading-[24px] lg:text-[19px] lg:leading-[26px] font-semibold text-[var(--ink-primary)] truncate">
              {sectionTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2 lg:gap-2.5 shrink-0">
            {/* Locked-Tone Badge + Adjust Tone */}
            <div className="hidden md:inline-flex items-center gap-1.5 h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-inset)] text-[12px]">
              <Lock className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
              <span className="font-medium text-[var(--ink-primary)] max-w-[140px] truncate">
                {voiceProfile.voiceLocked ? voiceProfile.name : 'Tone Open'}
              </span>
              <span className="text-[var(--ink-muted)]">·</span>
              <button
                type="button"
                onClick={() => void handleAdjustTone()}
                className="inline-flex items-center gap-1 font-bold text-[var(--accent-primary)] hover:underline cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>Adjust Tone</span>
              </button>
            </div>

            {/* Live Session Telemetry Indicator & Popover */}
            <div className="relative" ref={spendPopoverRef}>
              <button
                type="button"
                onClick={() => setSpendPopoverOpen((v) => !v)}
                aria-expanded={spendPopoverOpen}
                aria-label="Session spend summary"
                className={`inline-flex items-center gap-1.5 h-9 px-2.5 rounded border text-[11px] lg:text-[12px] font-mono tabular-nums studio-transition cursor-pointer whitespace-nowrap ${
                  spendPopoverOpen || sessionTotals.cycleCount > 0
                    ? 'border-[var(--accent-primary)]/45 bg-[var(--accent-tint)] text-[var(--accent-tint-ink)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-inset)]'
                }`}
              >
                <Coins className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                <span>
                  {(sessionTotals.totalTokensIn + sessionTotals.totalTokensOut).toLocaleString()} tok
                </span>
                <span className="text-[var(--ink-muted)]">·</span>
                <span>{formatUsd(sessionTotals.totalCostUsd)}</span>
                <span className="hidden sm:inline text-[var(--ink-muted)]">/</span>
                <span className="hidden sm:inline">{formatInr(sessionTotals.totalCostInr)}</span>
              </button>

              {spendPopoverOpen && (
                <div
                  role="dialog"
                  aria-label="Session spend breakdown"
                  className="absolute right-0 mt-2 w-[310px] sm:w-[360px] rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] dark:bg-[var(--bg-surface)] studio-modal-shadow z-50 p-3.5 flex flex-col gap-3"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2">
                    <div>
                      <div className="text-[12px] font-bold text-[var(--ink-primary)]">
                        Cumulative AI Spend &amp; Latency
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[var(--ink-secondary)]">
                        {sessionTotals.cycleCount} run{sessionTotals.cycleCount === 1 ? '' : 's'} ·{' '}
                        {formatDurationMs(sessionTotals.totalDurationMs)}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-[13px] font-bold text-[var(--accent-primary)]">
                        {formatUsd(sessionTotals.totalCostUsd)}
                      </div>
                      <div className="text-[11px] text-[var(--ink-secondary)]">
                        {formatInr(sessionTotals.totalCostInr)}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums bg-[var(--bg-container-low)] rounded p-2 border border-[var(--border-hairline)]">
                    <div>
                      <div className="text-[var(--ink-muted)] text-[10px]">TOKENS IN</div>
                      <div className="font-bold text-[var(--ink-primary)]">
                        {sessionTotals.totalTokensIn.toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--ink-muted)] text-[10px]">TOKENS OUT</div>
                      <div className="font-bold text-[var(--ink-primary)]">
                        {sessionTotals.totalTokensOut.toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--ink-muted)] text-[10px]">GROUNDING</div>
                      <div className="font-bold text-[var(--ink-primary)]">
                        {sessionTotals.totalGroundingQueries} q
                      </div>
                    </div>
                  </div>

                  {popoverCycles.length === 0 ? (
                    <p className="text-[12px] text-[var(--ink-secondary)] py-2">
                      No AI runs recorded yet. Refresh Home, analyze a source, or draft a post to measure real usage.
                    </p>
                  ) : (
                    <ul className="max-h-60 overflow-y-auto divide-y divide-[var(--border-hairline)]">
                      {popoverCycles.slice(0, 15).map((cyc) => (
                        <li key={cyc.id} className="py-2 flex items-start justify-between gap-2 text-[11px]">
                          <div className="min-w-0">
                            <div className="font-bold text-[var(--ink-primary)] truncate">
                              {cyc.label}
                            </div>
                            <div className="font-mono tabular-nums text-[var(--ink-secondary)] truncate">
                              {cyc.model || 'extract'} · {formatDurationMs(cyc.durationMs)} ·{' '}
                              {(cyc.tokensIn + cyc.tokensOut + (cyc.thoughtTokens || 0)).toLocaleString()} tok
                              {cyc.groundingQueries > 0 ? ` · ${cyc.groundingQueries}g` : ''}
                            </div>
                          </div>
                          <div className="text-right font-mono tabular-nums shrink-0">
                            <div className="font-bold text-[var(--ink-primary)]">
                              {formatUsd(cyc.costUsd)}
                            </div>
                            <div className="text-[var(--ink-muted)]">
                              {formatInr(cyc.costInr)}
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="inline-flex items-center justify-center w-9 h-9 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-inset)] studio-transition cursor-pointer shrink-0"
            >
              {theme === 'dark' ? (
                <Sun className="w-[17px] h-[17px]" />
              ) : (
                <Moon className="w-[17px] h-[17px]" />
              )}
            </button>

            {sessionState.databaseConfigured && sessionState.authenticated && (
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex items-center justify-center px-2 py-1 rounded text-[var(--ink-secondary)] text-[12px] lg:text-[14px] font-bold hover:text-[var(--ink-primary)] hover:bg-[var(--bg-inset)] studio-transition whitespace-nowrap cursor-pointer"
              >
                Sign Out
              </button>
            )}
          </div>
        </header>

        {/* Global Fail-Loud Error Banner */}
        {errorBanner && (
          <div
            role="alert"
            className="border-b border-[#BA1A1A]/40 bg-[#BA1A1A]/10 px-4 lg:px-8 py-2.5 flex items-center justify-between gap-3 text-[13px] text-[#BA1A1A] dark:text-[#F87171]"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="truncate">{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="font-mono text-[12px] underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Active View Content */}
        <main
          className={`flex-1 flex flex-col min-w-0 ${
            isChatViewportLocked ? 'min-h-0 overflow-hidden' : ''
          }`}
        >
          {effectiveSection === 'home' && (
            <HomeFeedView
              workspaceId={workspaceId}
              authToken={authToken}
              databaseConfigured={sessionState.databaseConfigured}
              onOpenStudioNew={() => {
                setHandoffToStudio({
                  id: 'new_blank',
                  sourceText: '',
                  preselectCarousel: false,
                });
                setSection('studio');
                setMobileMenuOpen(false);
              }}
              onOpenItemInStudio={(handoff) => {
                setHandoffToStudio(handoff);
                setSection('studio');
                setMobileMenuOpen(false);
              }}
              onOpenVoiceModal={() => void handleAdjustTone()}
              onRecordCycle={handleRecordCycle}
              onNotify={showNotice}
            />
          )}

          {effectiveSection === 'chat' && (
            <ChatView
              workspaceId={workspaceId}
              authToken={authToken}
              databaseConfigured={sessionState.databaseConfigured}
              voiceProfile={voiceProfile}
              onOpenCalibrationModal={() => setVoiceModalOpen(true)}
              onApproveAndLockVoice={() => void handleApproveAndLockFromChat()}
              onSendToStudio={(handoff) => {
                setHandoffToStudio(handoff);
                setSection('studio');
                setMobileMenuOpen(false);
              }}
              onRecordCycle={handleRecordCycle}
              onNotify={showNotice}
            />
          )}

          {effectiveSection === 'studio' && (
            <StudioView
              workspaceId={workspaceId}
              workspaceName={workspaceName}
              creatorHandle={creatorHandle}
              brandSlug={sessionState.workspace?.slug}
              databaseConfigured={sessionState.databaseConfigured}
              schemaReady={schemaReady}
              authToken={authToken}
              voiceProfile={voiceProfile}
              handoff={handoffToStudio}
              onConsumeHandoff={() => setHandoffToStudio(null)}
              onOpenVoiceModal={() => void handleAdjustTone()}
              onStageDraft={handleStageDraft}
              onDraftPersisted={() => {
                if (sessionState.databaseConfigured && sessionState.authenticated) {
                  void loadDatabaseDrafts(authToken);
                }
              }}
              onBriefUpdated={() => invalidateHomeFeedCache(workspaceId)}
              onRecordCycle={handleRecordCycle}
              onNotify={showNotice}
            />
          )}

          {effectiveSection === 'queue' && (
            <ReviewQueueView
              drafts={drafts}
              activeRole={activeRole}
              brandSlug={sessionState.workspace?.slug}
              authToken={authToken}
              onUpdateStatus={handleUpdateStatus}
              onUpdatePost={handleUpdatePost}
              onUpdateReplyLink={handleUpdateReplyLink}
              onUpdateDisclosure={handleUpdateDisclosure}
              onAddComment={handleAddComment}
              onDeleteDraft={handleDeleteDraft}
              onGoToStudio={() => setSection('studio')}
            />
          )}

          {effectiveSection === 'workspace' && (
            <WorkspaceConnectionsView
              workspaceName={workspaceName}
              workspaceId={workspaceId}
              activeRole={activeRole}
              authToken={authToken}
              databaseConfigured={sessionState.databaseConfigured}
              userEmail={sessionState.user?.email}
              onChangeRole={(role) => {
                setActiveRole(role);
                showNotice(`Switched active workspace role to ${role}.`);
              }}
            />
          )}

          {effectiveSection === 'settings' && (
            <SettingsView
              workspaceId={workspaceId}
              workspaceName={workspaceName}
              creatorHandle={creatorHandle}
              activeRole={activeRole}
              voiceProfile={voiceProfile}
              authToken={authToken}
              databaseConfigured={sessionState.databaseConfigured}
              onOpenVoiceModal={() => void handleAdjustTone()}
              onSettingsSaved={(next) => {
                setCreatorHandle(next.creatorHandle);
                setSessionState((prev) =>
                  prev.workspace
                    ? {
                        ...prev,
                        workspace: { ...prev.workspace, name: next.workspaceName },
                      }
                    : prev
                );
              }}
              onNotify={showNotice}
            />
          )}
        </main>
      </div>

      {/* Zero-Form Split-Pane Voice Calibration Modal */}
      <VoiceCalibrationModal
        open={voiceModalOpen}
        voiceProfile={voiceProfile}
        databaseConfigured={sessionState.databaseConfigured}
        schemaReady={schemaReady}
        authToken={authToken}
        theme={theme}
        onToggleTheme={toggleTheme}
        onClose={() => setVoiceModalOpen(false)}
        onApprovedAndLocked={() => {
          setChatUnlockedForTuning(false);
          setSection('studio');
          setMobileMenuOpen(false);
        }}
        onOpenDeepChat={() => {
          setChatUnlockedForTuning(true);
          setSection('chat');
          setMobileMenuOpen(false);
        }}
        onUpdateVoiceProfile={(next) => {
          if (
            next.voiceProfileJson.starterAnswers.primaryNiche.trim() !==
            voiceProfile.voiceProfileJson.starterAnswers.primaryNiche.trim()
          ) {
            invalidateHomeFeedCache(workspaceId);
          }
          setVoiceProfile(next);
        }}
        onAppendUsage={() => {}}
        onRecordCycle={handleRecordCycle}
        onNotify={showNotice}
      />

      {/* Subtle Notice Banner */}
      {noticeMessage && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 inline-flex items-center gap-2 px-4 py-2.5 rounded bg-[var(--ink-primary)] text-[var(--bg-canvas)] text-xs font-medium shadow-md studio-fade-180"
        >
          <CheckCircle2 className="w-4 h-4 text-[var(--status-success)] shrink-0" />
          <span>{noticeMessage}</span>
        </div>
      )}
    </div>
  );
}
