import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  RankedArticle,
  AIVideo,
  UserSettings,
  ApiProvider,
  QueuedPost,
  QueueStatus,
  BufferChannel,
  BrandVoiceProfile,
  CustomRssFeed,
  BookmarkedStory,
  AgentPlatform,
  AggregatedBufferMetrics,
  ImageProviderId,
  ImageProviderStatus,
} from './types';
import { analyzeAndRankAINews, fetchImageProvidersStatus } from './services/geminiService';
import { GANESH_DEFAULT_BRAND_VOICE } from './utils/defaultBrandVoice';
import { CURATED_TOPICS, TopicBeat, createCustomTopic, resolveTopicBeat } from './utils/topics';
import { deduplicateArticles24h, TWENTY_FOUR_HOURS_MS } from './utils/articleCleanup';
import {
  WARMUP_START_STORAGE_KEY,
  getStartTimestampForWarmupDay,
  getWarmupStatus,
} from './utils/accountWarmup';
import Sidebar, { WorkspaceView } from './components/Sidebar';
import DailyModeView from './components/DailyModeView';
import NewsCard from './components/NewsCard';
import VideoCard from './components/VideoCard';
import AgentStudio from './components/AgentStudio';
import ApprovalQueue from './components/ApprovalQueue';
import AnalyticsView from './components/AnalyticsView';
import BrandVoiceModal from './components/BrandVoiceModal';
import UrlIngestModal, { UrlIngestTiming } from './components/UrlIngestModal';
import SynthesisSheet from './components/SynthesisSheet';
import ArticleInspectorDrawer from './components/ArticleInspectorDrawer';
import CarouselPdfStudioModal, { CarouselStudioSeed } from './components/CarouselPdfStudioModal';
import ConceptLabView from './components/ConceptLabView';
import {
  Search,
  RefreshCw,
  Link2,
  LayoutGrid,
  List,
  Menu,
  X,
  Layers,
  AlertTriangle,
  Bookmark,
  Rss,
  CheckCircle2,
} from 'lucide-react';

const SETTINGS_STORAGE_KEY = 'ai_news_analyst_settings';
const VOICE_PROFILES_KEY = 'ai_news_analyst_voice_profiles_v1';
const ACTIVE_VOICE_ID_KEY = 'ai_news_analyst_active_voice_id_v1';
const QUEUE_STORAGE_KEY = 'ai_news_analyst_queue_v1';
const ACTIVE_TOPIC_STORAGE_KEY = 'ai_news_analyst_active_topic_v1';
const CUSTOM_TOPICS_STORAGE_KEY = 'ai_news_analyst_custom_topics_v1';
const CUSTOM_RSS_STORAGE_KEY = 'ai_news_analyst_custom_rss_v1';
const BOOKMARKS_STORAGE_KEY = 'ai_news_analyst_bookmarks_v1';
const THEME_STORAGE_KEY = 'ai_news_analyst_theme_v1';
const LEARN_FROM_WINNERS_KEY = 'ai_news_analyst_learn_winners_v1';
const COMPLETED_CONCEPTS_KEY = 'ai_news_analyst_completed_concepts_v1';

const DEFAULT_SETTINGS: UserSettings = {
  provider: 'server_default',
  apiKey: '',
  model: 'gemini-4-hydrogen',
  customBaseUrl: '',
  imageProvider: 'gemini_svg',
  brandVoice: GANESH_DEFAULT_BRAND_VOICE,
};

const DEFAULT_VOICE_PROFILES: BrandVoiceProfile[] = [
  {
    id: 'voice-ganesh-default',
    name: 'Ganesh — AI Builder',
    description: 'Full-stack dev & AI builder',
    voice: GANESH_DEFAULT_BRAND_VOICE,
    isDefault: true,
  },
];

type SortMode = 'rank' | 'newest' | 'momentum' | 'impact';

const App: React.FC = () => {
  // Theme state (Light default, full Dark parity)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // Ignore storage error
    }
    return 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage error
    }
  }, [theme]);

  // Navigation & layout state
  const [activeView, setActiveView] = useState<WorkspaceView>('daily');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false);
  const [density, setDensity] = useState<'grid' | 'list'>('grid');

  // Account Warm-Up Day & Phase Tracker (defaults to Day 1 on first launch)
  const [warmupStartTs, setWarmupStartTs] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(WARMUP_START_STORAGE_KEY);
      if (saved) {
        const parsed = Number(saved);
        if (Number.isFinite(parsed) && parsed > 0) return parsed;
      }
      const now = Date.now();
      localStorage.setItem(WARMUP_START_STORAGE_KEY, String(now));
      return now;
    } catch {
      return Date.now();
    }
  });

  const warmupStatus = useMemo(() => getWarmupStatus(warmupStartTs), [warmupStartTs]);

  // Dynamic topics (curated + unlimited custom)
  const [customTopics, setCustomTopics] = useState<TopicBeat[]>(() => {
    try {
      const saved = localStorage.getItem(CUSTOM_TOPICS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore storage error
    }
    return [];
  });

  const [activeTopic, setActiveTopic] = useState<TopicBeat>(() => {
    try {
      const saved = localStorage.getItem(ACTIVE_TOPIC_STORAGE_KEY);
      if (saved) return resolveTopicBeat(saved);
    } catch {
      // Ignore storage error
    }
    return CURATED_TOPICS[0];
  });

  // Custom RSS feeds per topic
  const [customRssFeeds, setCustomRssFeeds] = useState<CustomRssFeed[]>(() => {
    try {
      const saved = localStorage.getItem(CUSTOM_RSS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore storage error
    }
    return [];
  });

  // Multi-profile Brand Voice library (with seamless legacy migration)
  const [voiceProfiles, setVoiceProfiles] = useState<BrandVoiceProfile[]>(() => {
    try {
      const saved = localStorage.getItem(VOICE_PROFILES_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
      const legacyRaw = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (legacyRaw) {
        const legacy = JSON.parse(legacyRaw);
        if (legacy?.brandVoice?.persona) {
          return [
            {
              id: 'voice-ganesh-default',
              name: 'My Brand Voice',
              description: legacy.brandVoice.persona.slice(0, 48),
              voice: legacy.brandVoice,
              isDefault: true,
            },
          ];
        }
      }
    } catch {
      // Ignore storage error
    }
    return DEFAULT_VOICE_PROFILES;
  });

  const [activeVoiceId, setActiveVoiceId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(ACTIVE_VOICE_ID_KEY);
      if (saved) return saved;
    } catch {
      // Ignore storage error
    }
    return 'voice-ganesh-default';
  });

  const activeVoiceProfile = useMemo(() => {
    return voiceProfiles.find((p) => p.id === activeVoiceId) || voiceProfiles[0] || DEFAULT_VOICE_PROFILES[0];
  }, [voiceProfiles, activeVoiceId]);

  // Model & Provider Settings
  const [settings, setSettings] = useState<UserSettings>(() => {
    try {
      const saved = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return { ...DEFAULT_SETTINGS, ...parsed };
      }
    } catch {
      // Ignore storage error
    }
    return DEFAULT_SETTINGS;
  });

  // Closed-Loop AI Learning toggle (feeds top Buffer winners + starred posts back into AI drafting)
  const [learnFromWinners, setLearnFromWinners] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(LEARN_FROM_WINNERS_KEY);
      if (saved !== null) return saved === 'true';
    } catch {
      // Ignore
    }
    return true;
  });

  useEffect(() => {
    try {
      localStorage.setItem(LEARN_FROM_WINNERS_KEY, String(learnFromWinners));
    } catch {
      // Ignore
    }
  }, [learnFromWinners]);

  // Saved Bookmarks
  const [bookmarks, setBookmarks] = useState<BookmarkedStory[]>(() => {
    try {
      const saved = localStorage.getItem(BOOKMARKS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore storage error
    }
    return [];
  });

  // Publishing Queue
  const [queuedPosts, setQueuedPosts] = useState<QueuedPost[]>(() => {
    try {
      const saved = localStorage.getItem(QUEUE_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore storage error
    }
    return [];
  });

  // Weekend AI Concept Lab curriculum progress
  const [completedConceptIds, setCompletedConceptIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(COMPLETED_CONCEPTS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore storage error
    }
    return [];
  });

  const handleToggleConceptComplete = useCallback((lessonId: string) => {
    setCompletedConceptIds((prev) =>
      prev.includes(lessonId) ? prev.filter((id) => id !== lessonId) : [...prev, lessonId]
    );
  }, []);

  // Compute top winning posts (starred winners + highest synced Buffer performance)
  const winningPostsForLearning = useMemo(() => {
    const candidates = queuedPosts.filter(
      (p) =>
        p.isStarredWinner ||
        (p.analytics &&
          ((p.analytics.impressions || 0) >= 100 ||
            (p.analytics.reactions || 0) + (p.analytics.comments || 0) + (p.analytics.reposts || 0) >= 5))
    );
    return [...candidates]
      .sort((a, b) => {
        if (Boolean(b.isStarredWinner) !== Boolean(a.isStarredWinner)) {
          return b.isStarredWinner ? 1 : -1;
        }
        const rateDiff = (b.analytics?.engagementRate || 0) - (a.analytics?.engagementRate || 0);
        if (rateDiff !== 0) return rateDiff;
        return (b.analytics?.impressions || 0) - (a.analytics?.impressions || 0);
      })
      .slice(0, 4);
  }, [queuedPosts]);

  // Always inject active Brand Voice profile (+ closed-loop winning examples when enabled)
  const effectiveSettings: UserSettings = useMemo(() => {
    const winningPostSamples =
      learnFromWinners && winningPostsForLearning.length > 0
        ? winningPostsForLearning
            .map((p, idx) => {
              const statLine = p.analytics?.impressions
                ? ` (${p.analytics.impressions.toLocaleString()} impressions, ${p.analytics.engagementRate ?? 0}% ER)`
                : ' (Pinned Winner)';
              return `[Winner #${idx + 1} · ${p.platform.toUpperCase()} · ${p.version}${statLine}]\n${p.content.slice(0, 420)}`;
            })
            .join('\n\n')
        : undefined;

    return {
      ...settings,
      brandVoice: {
        ...activeVoiceProfile.voice,
        winningPostSamples,
      },
    };
  }, [settings, activeVoiceProfile, learnFromWinners, winningPostsForLearning]);

  // Live Feed Data
  const [articles, setArticles] = useState<RankedArticle[]>([]);
  const [videos, setVideos] = useState<AIVideo[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  // Instant Client Search, Sort, Date Filter
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortMode, setSortMode] = useState<SortMode>('rank');
  const [selectedDate, setSelectedDate] = useState<string>('All');

  // Multi-Select Story Synthesis State
  const [selectedUrls, setSelectedUrls] = useState<string[]>([]);
  const [synthesisOpen, setSynthesisOpen] = useState<boolean>(false);
  const [synthesisPlatform, setSynthesisPlatform] = useState<AgentPlatform>('x');

  // Modals & Slide-Over Inspector Drawer
  const [inspectedArticle, setInspectedArticle] = useState<RankedArticle | null>(null);
  const [dailySelectedUrl, setDailySelectedUrl] = useState<string | null>(null);
  const [dailyIngestTiming, setDailyIngestTiming] = useState<
    (UrlIngestTiming & { url: string; runId: number }) | null
  >(null);
  const [carouselSeed, setCarouselSeed] = useState<CarouselStudioSeed | null>(null);
  const [ingestModalOpen, setIngestModalOpen] = useState<boolean>(false);
  const [ingestInitialTab, setIngestInitialTab] = useState<'url' | 'rss'>('url');
  const [voiceModalOpen, setVoiceModalOpen] = useState<boolean>(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState<boolean>(false);
  const [settingsTab, setSettingsTab] = useState<'text' | 'image' | 'branding'>('text');

  // Settings form state
  const [draftProvider, setDraftProvider] = useState<ApiProvider>(settings.provider);
  const [draftModel, setDraftModel] = useState<string>(settings.model);
  const [draftApiKey, setDraftApiKey] = useState<string>(settings.apiKey);
  const [draftCustomBaseUrl, setDraftCustomBaseUrl] = useState<string>(settings.customBaseUrl || '');
  const [draftImageProvider, setDraftImageProvider] = useState<ImageProviderId>(
    settings.imageProvider || 'gemini_svg'
  );
  const [draftImageModel, setDraftImageModel] = useState<string>(settings.imageModel || '');
  const [draftCreatorName, setDraftCreatorName] = useState<string>(settings.creatorName || '');
  const [draftCreatorHandle, setDraftCreatorHandle] = useState<string>(settings.creatorHandle || '');
  const [draftWarmupDay, setDraftWarmupDay] = useState<number>(warmupStatus.dayNumber);
  const [imageProvidersStatus, setImageProvidersStatus] = useState<ImageProviderStatus[]>([]);

  // Buffer GraphQL State & Metrics Sync State
  const [bufferConfigured, setBufferConfigured] = useState<boolean>(false);
  const [bufferChannels, setBufferChannels] = useState<BufferChannel[]>([]);
  const [bufferAccountEmail, setBufferAccountEmail] = useState<string | undefined>(undefined);
  const [bufferLoading, setBufferLoading] = useState<boolean>(false);
  const [bufferError, setBufferError] = useState<string | null>(null);
  const [metricsWindowDays, setMetricsWindowDays] = useState<7 | 30 | 90>(30);
  const [aggregatedMetrics, setAggregatedMetrics] = useState<AggregatedBufferMetrics | null>(null);
  const [isSyncingMetrics, setIsSyncingMetrics] = useState<boolean>(false);
  const [metricsSyncError, setMetricsSyncError] = useState<string | null>(null);
  const [lastMetricsSyncAt, setLastMetricsSyncAt] = useState<number | null>(null);

  // Inline Toast
  const [toast, setToast] = useState<string | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2800);
  }, []);

  // Persist local stores cleanly
  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_TOPICS_STORAGE_KEY, JSON.stringify(customTopics));
    } catch {
      // Ignore
    }
  }, [customTopics]);

  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_TOPIC_STORAGE_KEY, activeTopic.isCustom ? activeTopic.query : activeTopic.id);
    } catch {
      // Ignore
    }
  }, [activeTopic]);

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_RSS_STORAGE_KEY, JSON.stringify(customRssFeeds));
    } catch {
      // Ignore
    }
  }, [customRssFeeds]);

  useEffect(() => {
    try {
      localStorage.setItem(VOICE_PROFILES_KEY, JSON.stringify(voiceProfiles));
      localStorage.setItem(ACTIVE_VOICE_ID_KEY, activeVoiceId);
    } catch {
      // Ignore
    }
  }, [voiceProfiles, activeVoiceId]);

  useEffect(() => {
    try {
      localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(bookmarks));
    } catch {
      // Ignore
    }
  }, [bookmarks]);

  useEffect(() => {
    try {
      localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(queuedPosts));
    } catch {
      // Ignore
    }
  }, [queuedPosts]);

  useEffect(() => {
    try {
      localStorage.setItem(COMPLETED_CONCEPTS_KEY, JSON.stringify(completedConceptIds));
    } catch {
      // Ignore
    }
  }, [completedConceptIds]);

  useEffect(() => {
    try {
      localStorage.setItem(WARMUP_START_STORAGE_KEY, String(warmupStartTs));
    } catch {
      // Ignore
    }
  }, [warmupStartTs]);

  // Active topic's custom RSS feeds
  const activeTopicRssFeeds = useMemo(
    () => customRssFeeds.filter((f) => f.topicId === activeTopic.id),
    [customRssFeeds, activeTopic.id]
  );

  // Fetch Buffer channels
  const fetchBufferChannels = useCallback(async () => {
    setBufferLoading(true);
    setBufferError(null);
    try {
      const res = await fetch('/api/buffer/channels');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Failed to load Buffer channels (HTTP ${res.status})`);
      }
      setBufferConfigured(Boolean(data.configured));
      setBufferChannels(Array.isArray(data.channels) ? data.channels : []);
      setBufferAccountEmail(data.accountEmail);
      if (data.error) setBufferError(data.error);
    } catch (err) {
      setBufferError(err instanceof Error ? err.message : 'Unable to reach Buffer.');
    } finally {
      setBufferLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBufferChannels();
  }, [fetchBufferChannels]);

  // Sync live per-post & aggregated metrics via Buffer GraphQL API
  const syncBufferMetrics = useCallback(
    async (windowOverride?: 7 | 30 | 90) => {
      if (isSyncingMetrics) return;
      const days = windowOverride ?? metricsWindowDays;
      setIsSyncingMetrics(true);
      setMetricsSyncError(null);
      try {
        const postIds = queuedPosts
          .map((p) => p.bufferPostId)
          .filter((id): id is string => Boolean(id));

        const res = await fetch('/api/buffer/sync-metrics', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ postIds, windowDays: days }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || `Failed to sync metrics (HTTP ${res.status})`);
        }
        if (data.aggregated) {
          setAggregatedMetrics(data.aggregated);
        }
        if (data.byPostId && typeof data.byPostId === 'object') {
          const map = data.byPostId as Record<string, any>;
          setQueuedPosts((prev) =>
            prev.map((post) => {
              if (!post.bufferPostId || !map[post.bufferPostId]) return post;
              const snap = map[post.bufferPostId];
              return {
                ...post,
                status: snap.bufferStatus === 'sent' ? 'published' : post.status,
                analytics: snap,
                updatedAt: Date.now(),
              };
            })
          );
        }
        setLastMetricsSyncAt(data.syncedAt || Date.now());
        if (data.warning) {
          setMetricsSyncError(data.warning);
        } else {
          showToast('Synced live Buffer post metrics.');
        }
      } catch (err) {
        setMetricsSyncError(err instanceof Error ? err.message : 'Unable to sync Buffer metrics.');
      } finally {
        setIsSyncingMetrics(false);
      }
    },
    [isSyncingMetrics, metricsWindowDays, queuedPosts, showToast]
  );

  const handleToggleStarWinner = (postId: string) => {
    setQueuedPosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, isStarredWinner: !p.isStarredWinner } : p))
    );
  };

  // Fetch Live News + Videos for active beat + attached Custom RSS feeds
  const fetchNews = useCallback(
    async (
      forceRefresh: boolean = false,
      targetBeat: TopicBeat = activeTopic,
      rssOverride?: CustomRssFeed[]
    ) => {
      setIsLoading(true);
      setError(null);
      try {
        const topicParam = targetBeat.isCustom ? targetBeat.query : targetBeat.id;
        const beatFeeds = (rssOverride ?? customRssFeeds)
          .filter((f) => f.topicId === targetBeat.id)
          .map((f) => ({ name: f.name, url: f.url }));

        const data = await analyzeAndRankAINews(
          effectiveSettings,
          forceRefresh,
          topicParam,
          beatFeeds.length > 0 ? beatFeeds : undefined
        );
        const cleaned = deduplicateArticles24h(data.articles || [], TWENTY_FOUR_HOURS_MS);
        setArticles(cleaned.articles);
        setVideos(data.videos || []);
        setLastUpdated(new Date());
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to fetch live news feed.');
      } finally {
        setIsLoading(false);
      }
    },
    [activeTopic, customRssFeeds, effectiveSettings]
  );

  useEffect(() => {
    fetchNews(false, activeTopic);
  }, [activeTopic.id]);

  // Automated periodic cleanup utility: scans 'articles' state every 60s for duplicate
  // canonical URLs and different-outlet duplicate coverage of the same news within 24h,
  // keeping only the most recent version and merging multi-outlet momentum.
  useEffect(() => {
    const CLEANUP_INTERVAL_MS = 60_000;
    const runPeriodicCleanup = () => {
      setArticles((prev) => {
        if (prev.length <= 1) return prev;
        const result = deduplicateArticles24h(prev, TWENTY_FOUR_HOURS_MS);
        return result.totalRemoved > 0 ? result.articles : prev;
      });
    };

    const timerId = window.setInterval(runPeriodicCleanup, CLEANUP_INTERVAL_MS);
    return () => window.clearInterval(timerId);
  }, []);

  // Topic Actions
  const handleSelectTopic = (beat: TopicBeat) => {
    setActiveTopic(beat);
    setSearchQuery('');
    setSelectedDate('All');
    setSelectedUrls([]);
    if (activeView === 'bookmarks' || activeView === 'concepts') setActiveView('articles');
  };

  const handleAddCustomTopic = (label: string) => {
    const newBeat = createCustomTopic(label);
    if (!newBeat.isCustom) {
      handleSelectTopic(newBeat);
      return;
    }
    setCustomTopics((prev) => {
      if (prev.some((t) => t.id === newBeat.id)) return prev;
      return [newBeat, ...prev];
    });
    handleSelectTopic(newBeat);
    showToast(`Added custom topic "${newBeat.label}"`);
  };

  const handleRemoveCustomTopic = (id: string) => {
    setCustomTopics((prev) => prev.filter((t) => t.id !== id));
    setCustomRssFeeds((prev) => prev.filter((f) => f.topicId !== id));
    if (activeTopic.id === id) {
      handleSelectTopic(CURATED_TOPICS[0]);
    }
  };

  // Custom RSS Feed Actions
  const handleAttachRssFeed = (name: string, url: string) => {
    const exists = customRssFeeds.some(
      (f) => f.topicId === activeTopic.id && f.url.toLowerCase() === url.toLowerCase()
    );
    if (exists) {
      showToast('That RSS feed is already attached to this topic.');
      return;
    }
    const newFeed: CustomRssFeed = {
      id: `rss-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      url,
      topicId: activeTopic.id,
      addedAt: Date.now(),
    };
    const updatedFeeds = [...customRssFeeds, newFeed];
    setCustomRssFeeds(updatedFeeds);
    showToast(`Attached "${name}" RSS feed — refreshing live feed...`);
    fetchNews(true, activeTopic, updatedFeeds);
  };

  const handleRemoveCustomRssFeed = (id: string) => {
    const updatedFeeds = customRssFeeds.filter((f) => f.id !== id);
    setCustomRssFeeds(updatedFeeds);
    showToast('Removed custom RSS feed.');
    fetchNews(true, activeTopic, updatedFeeds);
  };

  // Direct URL / YouTube Ingestion Handler
  const handleArticleIngested = (ingested: RankedArticle, timing?: UrlIngestTiming) => {
    setArticles((prev) => {
      const cleaned = deduplicateArticles24h([ingested, ...prev], TWENTY_FOUR_HOURS_MS);
      return cleaned.articles;
    });
    if (activeView === 'daily') {
      setDailySelectedUrl(ingested.url);
      if (timing) {
        setDailyIngestTiming({
          url: ingested.url,
          extractMs: timing.extractMs,
          startedAt: timing.startedAt,
          runId: Date.now(),
        });
      }
      showToast(
        timing
          ? `Extracted in ${(timing.extractMs / 1000).toFixed(2)}s — generating Daily Dashboard cards`
          : `Loaded "${ingested.title.slice(0, 48)}..." onto Daily Dashboard`
      );
      return;
    }
    setInspectedArticle(ingested);
    showToast(`Loaded "${ingested.title.slice(0, 48)}..."`);
  };

  // Bookmark Actions
  const bookmarkUrlSet = useMemo(() => new Set(bookmarks.map((b) => b.url)), [bookmarks]);

  const handleToggleBookmark = (article: RankedArticle) => {
    setBookmarks((prev) => {
      if (prev.some((b) => b.url === article.url)) {
        return prev.filter((b) => b.url !== article.url);
      }
      const entry: BookmarkedStory = {
        ...article,
        savedAt: Date.now(),
        topicLabel: activeTopic.label,
      };
      return [entry, ...prev];
    });
  };

  // Multi-Select Synthesis Actions
  const selectedUrlSet = useMemo(() => new Set(selectedUrls), [selectedUrls]);

  const handleToggleSelectStory = (url: string) => {
    setSelectedUrls((prev) => {
      if (prev.includes(url)) return prev.filter((u) => u !== url);
      if (prev.length >= 8) {
        showToast('You can synthesize up to 8 stories at once.');
        return prev;
      }
      return [...prev, url];
    });
  };

  const selectedArticlesForSynthesis = useMemo(() => {
    const byUrl = new Map<string, RankedArticle>();
    articles.forEach((a) => byUrl.set(a.url, a));
    bookmarks.forEach((b) => {
      if (!byUrl.has(b.url)) byUrl.set(b.url, b);
    });
    return selectedUrls
      .map((u) => byUrl.get(u))
      .filter((a): a is RankedArticle => Boolean(a));
  }, [selectedUrls, articles, bookmarks]);

  // Queue Actions
  const handleAddQueuedPost = useCallback((post: QueuedPost) => {
    setQueuedPosts((prev) => {
      if (prev.some((p) => p.id === post.id)) return prev;
      return [post, ...prev];
    });
  }, []);

  const handleUpdateQueueContent = (id: string, content: string) => {
    setQueuedPosts((prev) =>
      prev.map((p) => (p.id === id ? { ...p, content, updatedAt: Date.now() } : p))
    );
  };

  const handleUpdateQueueStatus = (id: string, status: QueueStatus) => {
    setQueuedPosts((prev) =>
      prev.map((p) => (p.id === id ? { ...p, status, updatedAt: Date.now() } : p))
    );
  };

  const handleUpdateQueuedPost = (id: string, patch: Partial<QueuedPost>) => {
    setQueuedPosts((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const handleDeleteQueuedPost = (id: string) => {
    setQueuedPosts((prev) => prev.filter((p) => p.id !== id));
  };

  // Video -> Inspector Drawer adapter
  const handleAnalyzeVideo = (video: AIVideo) => {
    const asArticle: RankedArticle = {
      rank: video.rank,
      title: video.title,
      source: video.channel,
      url: video.url,
      publishedDate: video.publishedDate,
      publishedTime: '',
      timestamp: video.timestamp,
      category: video.category || activeTopic.label,
      readingTime: video.duration || 'Video',
      heroImage: video.thumbnail,
      contentType: 'video',
      analysis: {
        growthPotential: 8.5,
        reachSpeed: 8.5,
        summary: video.description || `YouTube video from ${video.channel}: ${video.title}`,
      },
    };
    setInspectedArticle(asArticle);
  };

  // Derived Dates & Filtered/Sorted Feed
  const uniqueDates = useMemo(() => {
    const dates = new Set<string>();
    articles.forEach((a) => {
      if (a.publishedDate) dates.add(a.publishedDate);
    });
    return ['All', ...Array.from(dates).slice(0, 8)];
  }, [articles]);

  const filteredArticles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = articles.filter((a) => {
      if (selectedDate !== 'All' && a.publishedDate !== selectedDate) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.source.toLowerCase().includes(q) ||
        a.analysis.summary.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'newest') return (b.timestamp || 0) - (a.timestamp || 0);
      if (sortMode === 'momentum') {
        const diff = (b.coverageCount || 1) - (a.coverageCount || 1);
        return diff !== 0 ? diff : a.rank - b.rank;
      }
      if (sortMode === 'impact') {
        const scoreB = b.analysis.growthPotential + b.analysis.reachSpeed;
        const scoreA = a.analysis.growthPotential + a.analysis.reachSpeed;
        return scoreB - scoreA;
      }
      return a.rank - b.rank;
    });
  }, [articles, searchQuery, selectedDate, sortMode]);

  const filteredVideos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return videos;
    return videos.filter(
      (v) =>
        v.title.toLowerCase().includes(q) ||
        v.channel.toLowerCase().includes(q) ||
        v.description.toLowerCase().includes(q)
    );
  }, [videos, searchQuery]);

  const filteredBookmarks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return bookmarks;
    return bookmarks.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.source.toLowerCase().includes(q) ||
        (b.topicLabel || '').toLowerCase().includes(q)
    );
  }, [bookmarks, searchQuery]);

  // Save Model Settings
  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const updated: UserSettings = {
      ...settings,
      provider: draftProvider,
      model: draftModel.trim() || 'gemini-4-hydrogen',
      apiKey: draftProvider === 'server_default' ? '' : draftApiKey.trim(),
      customBaseUrl: draftCustomBaseUrl.trim(),
      imageProvider: draftImageProvider,
      imageModel: draftImageModel.trim(),
      creatorName: draftCreatorName.trim(),
      creatorHandle: draftCreatorHandle.trim(),
    };
    setSettings(updated);
    setWarmupStartTs(getStartTimestampForWarmupDay(draftWarmupDay));
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore
    }
    setSettingsModalOpen(false);
    showToast('Settings & account warm-up preferences saved.');
  };

  // Top Header Title by View
  const viewTitle =
    activeView === 'daily'
      ? '15-Minute Daily Mode'
      : activeView === 'bookmarks'
        ? 'Saved Stories'
        : activeView === 'concepts'
          ? 'Weekend AI Concept Lab'
          : activeView === 'agent'
            ? '5-Role Editorial Crew'
            : activeView === 'queue'
              ? 'Publishing Queue'
              : activeView === 'analytics'
                ? 'Performance & Learning'
                : activeView === 'videos'
                  ? `${activeTopic.label} · Videos`
                  : activeTopic.label;

  const showLeadHero =
    activeView === 'articles' &&
    density === 'grid' &&
    filteredArticles.length > 0 &&
    !searchQuery.trim();

  const leadArticle = showLeadHero ? filteredArticles[0] : null;
  const remainingArticles = showLeadHero ? filteredArticles.slice(1) : filteredArticles;

  return (
    <div className="min-h-screen flex bg-[#F5F5F7] dark:bg-[#0B0C10] text-[#1D1D1F] dark:text-[#F5F5F7]">
      {/* Translucent Apple Left Workspace Sidebar */}
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        activeTopic={activeTopic}
        customTopics={customTopics}
        onSelectTopic={handleSelectTopic}
        onAddCustomTopic={handleAddCustomTopic}
        onRemoveCustomTopic={handleRemoveCustomTopic}
        customRssFeeds={activeTopicRssFeeds}
        onRemoveCustomRssFeed={handleRemoveCustomRssFeed}
        onOpenIngestModal={(tab) => {
          setIngestInitialTab(tab);
          setIngestModalOpen(true);
        }}
        voiceProfiles={voiceProfiles}
        activeVoiceId={activeVoiceProfile.id}
        onSelectVoiceProfile={(id) => {
          setActiveVoiceId(id);
          const found = voiceProfiles.find((p) => p.id === id);
          if (found) showToast(`Switched Brand Voice to "${found.name}"`);
        }}
        onOpenVoiceLibrary={() => setVoiceModalOpen(true)}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        onOpenSettings={() => {
          setDraftProvider(settings.provider);
          setDraftModel(settings.model);
          setDraftApiKey(settings.apiKey);
          setDraftCustomBaseUrl(settings.customBaseUrl || '');
          setDraftImageProvider(settings.imageProvider || 'gemini_svg');
          setDraftImageModel(settings.imageModel || '');
          setDraftCreatorName(settings.creatorName || '');
          setDraftCreatorHandle(settings.creatorHandle || '');
          setDraftWarmupDay(warmupStatus.dayNumber);
          setSettingsTab('text');
          setSettingsModalOpen(true);
          fetchImageProvidersStatus()
            .then((res) => setImageProvidersStatus(res.providers || []))
            .catch(() => {});
        }}
        counts={{
          articles: articles.length,
          videos: videos.length,
          bookmarks: bookmarks.length,
          queue: queuedPosts.length,
          conceptsDone: completedConceptIds.length,
        }}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Sticky 3-Zone Translucent Apple Header (Zero-Pill Inline Metadata) */}
        <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 lg:px-8 bg-white/80 dark:bg-[#111318]/80 backdrop-blur-xl border-b border-black/[0.06] dark:border-white/[0.07] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="lg:hidden p-1.5 -ml-1 rounded-lg text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white cursor-pointer"
              aria-label="Open navigation sidebar"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0 flex items-center gap-2.5">
              <h1 className="font-display text-[15px] font-bold text-[#1D1D1F] dark:text-[#F5F5F7] tracking-tight truncate">
                {viewTitle}
              </h1>
              <button
                type="button"
                onClick={() => {
                  setDraftProvider(settings.provider);
                  setDraftModel(settings.model);
                  setDraftApiKey(settings.apiKey);
                  setDraftCustomBaseUrl(settings.customBaseUrl || '');
                  setDraftImageProvider(settings.imageProvider || 'gemini_svg');
                  setDraftImageModel(settings.imageModel || '');
                  setDraftCreatorName(settings.creatorName || '');
                  setDraftCreatorHandle(settings.creatorHandle || '');
                  setDraftWarmupDay(warmupStatus.dayNumber);
                  setSettingsTab('text');
                  setSettingsModalOpen(true);
                }}
                title="Adjust account warm-up day in Settings"
                className="hidden md:inline text-xs font-mono tabular-nums text-[#6E6E73] dark:text-[#98989D] hover:text-[#0071E3] dark:hover:text-[#0A84FF] transition-colors cursor-pointer truncate"
              >
                · {warmupStatus.shortHeaderLabel}
              </button>
            </div>
            {lastUpdated && (activeView === 'articles' || activeView === 'videos') && (
              <span className="hidden xl:inline text-xs text-[#6E6E73] dark:text-[#98989D] font-mono tabular-nums shrink-0">
                · Updated{' '}
                {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setIngestInitialTab('url');
                setIngestModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] dark:hover:bg-[#1E90FF] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Analyze URL / RSS</span>
              <span className="sm:hidden">URL / RSS</span>
            </button>

            {(activeView === 'daily' || activeView === 'articles' || activeView === 'videos') && (
              <button
                type="button"
                onClick={() => fetchNews(true, activeTopic)}
                disabled={isLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-black/[0.09] dark:border-white/[0.12] bg-white dark:bg-[#16181D] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-black/[0.2] dark:hover:border-white/[0.22] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                title="Refresh live news feeds"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Refresh</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Scroll Viewport */}
        <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-28">
          {/* 15-MINUTE DAILY MODE GUIDED WORKFLOW */}
          {activeView === 'daily' && (
            <DailyModeView
              articles={articles}
              isLoadingFeed={isLoading}
              activeTopic={activeTopic}
              activeVoiceName={activeVoiceProfile.name}
              settings={effectiveSettings}
              queuedPosts={queuedPosts}
              warmupStatus={warmupStatus}
              externalSelectedUrl={dailySelectedUrl}
              externalIngestTiming={dailyIngestTiming}
              onRefreshFeed={() => fetchNews(true, activeTopic)}
              onOpenIngestModal={() => {
                setIngestInitialTab('url');
                setIngestModalOpen(true);
              }}
              onBrowseFullFeed={() => setActiveView('articles')}
              onSaveDraftsToQueue={(newPosts) => {
                newPosts.forEach((p) => handleAddQueuedPost(p));
                showToast('Daily X, Threads & LinkedIn drafts saved to Queue.');
              }}
              onGoToQueue={() => setActiveView('queue')}
            />
          )}
          {/* ARTICLES FEED VIEW */}
          {activeView === 'articles' && (
            <div className="space-y-6">
              {/* Single-Row Apple Workspace Toolbar */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-[#86868B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={`Search ${articles.length} ${activeTopic.label} stories...`}
                    className="w-full pl-10 pr-8 py-2 rounded-xl bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.09] text-sm text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:border-[#0071E3] dark:focus:border-[#0A84FF]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white cursor-pointer"
                      aria-label="Clear search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Sort Selector */}
                  <select
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as SortMode)}
                    aria-label="Sort stories"
                    className="px-3 py-2 rounded-xl bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.09] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3]"
                  >
                    <option value="rank">Sort: Top Ranked</option>
                    <option value="newest">Sort: Newest First</option>
                    <option value="momentum">Sort: Multi-Outlet</option>
                    <option value="impact">Sort: Highest Impact</option>
                  </select>

                  {/* Date Filter */}
                  {uniqueDates.length > 2 && (
                    <select
                      value={selectedDate}
                      onChange={(e) => setSelectedDate(e.target.value)}
                      aria-label="Filter by publication date"
                      className="px-3 py-2 rounded-xl bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.09] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3]"
                    >
                      {uniqueDates.map((d) => (
                        <option key={d} value={d}>
                          {d === 'All' ? 'All Dates' : d}
                        </option>
                      ))}
                    </select>
                  )}

                  {/* Magazine Grid vs Compact List Toggle */}
                  <div className="inline-flex p-0.5 rounded-xl bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.09]">
                    <button
                      type="button"
                      onClick={() => setDensity('grid')}
                      className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                        density === 'grid'
                          ? 'bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F]'
                          : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
                      }`}
                      title="Magazine Grid"
                      aria-label="Magazine Grid view"
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDensity('list')}
                      className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                        density === 'list'
                          ? 'bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F]'
                          : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white'
                      }`}
                      title="Compact Editorial List"
                      aria-label="Compact List view"
                    >
                      <List className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Active Custom RSS Strip (only when feeds attached) */}
              {activeTopicRssFeeds.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-white/80 dark:bg-[#16181D]/80 border border-black/[0.06] dark:border-white/[0.07] text-xs">
                  <div className="flex flex-wrap items-center gap-2 text-[#6E6E73] dark:text-[#98989D]">
                    <Rss className="w-3.5 h-3.5 text-[#0071E3] dark:text-[#0A84FF]" />
                    <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                      Custom RSS Active:
                    </span>
                    <span>{activeTopicRssFeeds.map((f) => f.name).join(' · ')}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIngestInitialTab('rss');
                      setIngestModalOpen(true);
                    }}
                    className="font-semibold text-[#0071E3] dark:text-[#0A84FF] hover:underline cursor-pointer"
                  >
                    + Add Feed
                  </button>
                </div>
              )}

              {/* Error Banner */}
              {error && (
                <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => fetchNews(true, activeTopic)}
                    className="px-3 py-1 rounded-lg bg-red-600 text-white font-semibold cursor-pointer shrink-0"
                  >
                    Retry
                  </button>
                </div>
              )}

              {/* Loading Skeleton Matching Lead Story + Grid Geometry */}
              {isLoading ? (
                <div className="space-y-6 animate-pulse">
                  <div className="bg-white dark:bg-[#16181D] border border-black/[0.06] dark:border-white/[0.06] rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 h-[320px]">
                    <div className="lg:col-span-7 bg-[#E5E5EA] dark:bg-[#1F222A]" />
                    <div className="lg:col-span-5 p-6 space-y-4">
                      <div className="h-3 w-1/3 rounded bg-[#E5E5EA] dark:bg-[#22252E]" />
                      <div className="h-7 w-full rounded bg-[#E5E5EA] dark:bg-[#22252E]" />
                      <div className="h-7 w-4/5 rounded bg-[#E5E5EA] dark:bg-[#22252E]" />
                      <div className="h-16 w-full rounded bg-[#EFEFF4] dark:bg-[#1C1E26]" />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <div
                        key={n}
                        className="bg-white dark:bg-[#16181D] border border-black/[0.06] dark:border-white/[0.06] rounded-2xl h-[340px]"
                      />
                    ))}
                  </div>
                </div>
              ) : filteredArticles.length === 0 ? (
                <div className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl p-12 text-center">
                  <p className="font-display text-base font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] mb-1">
                    No matching stories found
                  </p>
                  <p className="text-xs text-[#6E6E73] dark:text-[#98989D] mb-4">
                    Clear your search filter, attach a custom RSS feed, or paste any external article URL directly.
                  </p>
                  <div className="flex items-center justify-center gap-2.5">
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="px-4 py-2 rounded-xl border border-black/[0.1] dark:border-white/[0.12] text-xs font-semibold cursor-pointer"
                      >
                        Clear Search
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setIngestInitialTab('url');
                        setIngestModalOpen(true);
                      }}
                      className="px-4 py-2 rounded-xl bg-[#0071E3] text-white text-xs font-semibold cursor-pointer"
                    >
                      Analyze Any URL
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Dominant Apple Lead Story Hero */}
                  {leadArticle && (
                    <NewsCard
                      article={leadArticle}
                      variant="lead"
                      isBookmarked={bookmarkUrlSet.has(leadArticle.url)}
                      isSelected={selectedUrlSet.has(leadArticle.url)}
                      onToggleBookmark={() => handleToggleBookmark(leadArticle)}
                      onToggleSelect={() => handleToggleSelectStory(leadArticle.url)}
                      onClick={() => setInspectedArticle(leadArticle)}
                    />
                  )}

                  {/* Remaining Stories in Magazine Grid or Compact List */}
                  {density === 'grid' ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                      {remainingArticles.map((article) => (
                        <NewsCard
                          key={article.url}
                          article={article}
                          variant="grid"
                          isBookmarked={bookmarkUrlSet.has(article.url)}
                          isSelected={selectedUrlSet.has(article.url)}
                          onToggleBookmark={() => handleToggleBookmark(article)}
                          onToggleSelect={() => handleToggleSelectStory(article.url)}
                          onClick={() => setInspectedArticle(article)}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl overflow-hidden">
                      {filteredArticles.map((article) => (
                        <NewsCard
                          key={article.url}
                          article={article}
                          variant="list"
                          isBookmarked={bookmarkUrlSet.has(article.url)}
                          isSelected={selectedUrlSet.has(article.url)}
                          onToggleBookmark={() => handleToggleBookmark(article)}
                          onToggleSelect={() => handleToggleSelectStory(article.url)}
                          onClick={() => setInspectedArticle(article)}
                        />
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* VIDEOS VIEW */}
          {activeView === 'videos' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-[#86868B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={`Search ${videos.length} videos...`}
                    className="w-full pl-10 pr-8 py-2 rounded-xl bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.09] text-sm text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:border-[#0071E3]"
                  />
                </div>
                <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
                  Click <strong>Draft Social Posts</strong> on any video or paste any YouTube URL via <strong>Analyze URL</strong>.
                </p>
              </div>

              {isLoading ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 animate-pulse">
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <div
                      key={n}
                      className="bg-white dark:bg-[#16181D] border border-black/[0.06] dark:border-white/[0.06] rounded-2xl h-[320px]"
                    />
                  ))}
                </div>
              ) : filteredVideos.length === 0 ? (
                <div className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl p-12 text-center">
                  <p className="font-display text-base font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] mb-1">
                    No videos loaded for this beat yet
                  </p>
                  <p className="text-xs text-[#6E6E73] dark:text-[#98989D] mb-4">
                    Paste any YouTube link directly using Analyze URL / RSS to draft posts immediately.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setIngestInitialTab('url');
                      setIngestModalOpen(true);
                    }}
                    className="px-4 py-2 rounded-xl bg-[#0071E3] text-white text-xs font-semibold cursor-pointer"
                  >
                    Paste YouTube Link
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                  {filteredVideos.map((video) => (
                    <VideoCard
                      key={video.url}
                      video={video}
                      onAnalyze={handleAnalyzeVideo}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SAVED BOOKMARKS VIEW */}
          {activeView === 'bookmarks' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-[#6E6E73] dark:text-[#98989D] mb-0.5 tabular-nums">
                    {bookmarks.length} saved across all topic beats
                  </p>
                  <h2 className="font-display text-2xl font-bold text-[#1D1D1F] dark:text-[#F5F5F7] tracking-tight">
                    Reading List & Bookmarks
                  </h2>
                </div>
                {bookmarks.length > 0 && (
                  <div className="relative w-full sm:w-72">
                    <Search className="w-4 h-4 text-[#86868B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter saved stories..."
                      className="w-full pl-10 pr-4 py-2 rounded-xl bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.09] text-sm focus:outline-none focus:border-[#0071E3]"
                    />
                  </div>
                )}
              </div>

              {filteredBookmarks.length === 0 ? (
                <div className="bg-white dark:bg-[#16181D] border border-black/[0.07] dark:border-white/[0.08] rounded-2xl p-12 text-center">
                  <Bookmark className="w-8 h-8 text-[#86868B] mx-auto mb-3" />
                  <p className="font-display text-base font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] mb-1">
                    Your reading list is empty
                  </p>
                  <p className="text-xs text-[#6E6E73] dark:text-[#98989D] mb-4">
                    Click the bookmark icon on any story across any topic beat to save it here for drafting or cross-beat synthesis.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveView('articles')}
                    className="px-4 py-2 rounded-xl bg-[#0071E3] text-white text-xs font-semibold cursor-pointer"
                  >
                    Browse Top Stories
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                  {filteredBookmarks.map((story) => (
                    <NewsCard
                      key={story.url}
                      article={story}
                      variant="grid"
                      isBookmarked={true}
                      isSelected={selectedUrlSet.has(story.url)}
                      onToggleBookmark={() => handleToggleBookmark(story)}
                      onToggleSelect={() => handleToggleSelectStory(story.url)}
                      onClick={() => setInspectedArticle(story)}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* WEEKEND AI CONCEPT LAB (FOUNDATIONS TO PRODUCTION CAROUSELS) */}
          {activeView === 'concepts' && (
            <ConceptLabView
              completedLessonIds={completedConceptIds}
              onToggleLessonComplete={handleToggleConceptComplete}
              onOpenCarouselStudio={(seed) => setCarouselSeed(seed)}
            />
          )}

          {/* 5-ROLE GSTACK CONTENT AGENT VIEW */}
          {activeView === 'agent' && (
            <AgentStudio
              activeTopic={activeTopic}
              activeVoiceName={activeVoiceProfile.name}
              customRssFeeds={activeTopicRssFeeds}
              articles={articles}
              videos={videos}
              queuedPosts={queuedPosts}
              settings={effectiveSettings}
              hasBrandVoice={Boolean(activeVoiceProfile.voice.persona.trim())}
              bufferConfigured={bufferConfigured}
              bufferChannels={bufferChannels}
              warmupDay={warmupStatus.dayNumber}
              isAutoPublishLocked={warmupStatus.isAutoPublishLocked}
              onOpenBrandVoice={() => setVoiceModalOpen(true)}
              onAddQueuedPost={handleAddQueuedPost}
              onGoToQueue={() => setActiveView('queue')}
            />
          )}

          {/* PUBLISHING QUEUE & CALENDAR VIEW */}
          {activeView === 'queue' && (
            <ApprovalQueue
              posts={queuedPosts}
              settings={effectiveSettings}
              bufferConfigured={bufferConfigured}
              bufferChannels={bufferChannels}
              bufferAccountEmail={bufferAccountEmail}
              bufferLoading={bufferLoading}
              bufferError={bufferError}
              onRefreshBuffer={fetchBufferChannels}
              onUpdateContent={handleUpdateQueueContent}
              onUpdateStatus={handleUpdateQueueStatus}
              onUpdatePost={handleUpdateQueuedPost}
              onDelete={handleDeleteQueuedPost}
              onOpenCarouselStudio={(seed) => setCarouselSeed(seed)}
            />
          )}

          {/* PERFORMANCE & CLOSED-LOOP AI LEARNING VIEW */}
          {activeView === 'analytics' && (
            <AnalyticsView
              posts={queuedPosts}
              bufferConfigured={bufferConfigured}
              bufferChannels={bufferChannels}
              aggregatedMetrics={aggregatedMetrics}
              windowDays={metricsWindowDays}
              onChangeWindowDays={(days) => {
                setMetricsWindowDays(days);
                if (bufferConfigured) syncBufferMetrics(days);
              }}
              isSyncing={isSyncingMetrics}
              syncError={metricsSyncError}
              lastSyncedAt={lastMetricsSyncAt}
              onSyncMetrics={() => syncBufferMetrics()}
              learnFromWinners={learnFromWinners}
              onToggleLearnFromWinners={() => {
                setLearnFromWinners((prev) => {
                  const next = !prev;
                  showToast(
                    next
                      ? 'Closed-Loop AI Learning enabled — future drafts will study your top winners.'
                      : 'Closed-Loop AI Learning paused.'
                  );
                  return next;
                });
              }}
              activeLearningCount={winningPostsForLearning.length}
              onToggleStarWinner={handleToggleStarWinner}
              onGoToQueue={() => setActiveView('queue')}
            />
          )}
        </main>
      </div>

      {/* Floating Frosted-Glass Multi-Select Synthesis Dock */}
      {selectedArticlesForSynthesis.length >= 2 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 px-4 w-full max-w-xl">
          <div className="bg-white/90 dark:bg-[#1C1E26]/92 backdrop-blur-xl border border-black/[0.12] dark:border-white/[0.14] rounded-2xl px-4 py-3 shadow-[0_12px_40px_rgba(0,0,0,0.16)] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Layers className="w-4 h-4 text-[#0071E3] dark:text-[#0A84FF]" />
              <span className="text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                {selectedArticlesForSynthesis.length} stories selected
              </span>
              <button
                type="button"
                onClick={() => setSelectedUrls([])}
                className="text-xs text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white underline cursor-pointer"
              >
                Clear
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'x', label: 'X' },
                  { id: 'threads', label: 'Threads' },
                  { id: 'linkedin', label: 'LinkedIn' },
                ] as { id: AgentPlatform; label: string }[]
              ).map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => {
                    setSynthesisPlatform(ch.id);
                    setSynthesisOpen(true);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  Synthesize {ch.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Non-blocking Apple Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F] text-xs font-semibold shadow-lg flex items-center gap-2">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-600 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Slide-Over Editorial Inspector Drawer */}
      <ArticleInspectorDrawer
        article={inspectedArticle}
        activeTopicLabel={activeTopic.label}
        activeVoiceName={activeVoiceProfile.name}
        settings={effectiveSettings}
        isBookmarked={inspectedArticle ? bookmarkUrlSet.has(inspectedArticle.url) : false}
        bufferConfigured={bufferConfigured}
        bufferChannels={bufferChannels}
        queuedPosts={queuedPosts}
        onClose={() => setInspectedArticle(null)}
        onToggleBookmark={handleToggleBookmark}
        onSaveToQueue={(post) => {
          handleAddQueuedPost(post);
          showToast('Saved post to Publishing Queue.');
        }}
        onGoToQueue={() => setActiveView('queue')}
        onOpenVoiceLibrary={() => setVoiceModalOpen(true)}
        onOpenCarouselStudio={(seed) => setCarouselSeed(seed)}
      />

      {/* Multi-Select Cross-Source Synthesis Slide-Over */}
      <SynthesisSheet
        isOpen={synthesisOpen}
        selectedArticles={selectedArticlesForSynthesis}
        initialPlatform={synthesisPlatform}
        activeTopicLabel={activeTopic.label}
        settings={effectiveSettings}
        onClose={() => setSynthesisOpen(false)}
        onRemoveArticle={(url) => setSelectedUrls((prev) => prev.filter((u) => u !== url))}
        onSaveToQueue={(post) => {
          handleAddQueuedPost(post);
          setSelectedUrls([]);
          showToast('Synthesized post approved & added to Queue.');
        }}
        onGoToQueue={() => setActiveView('queue')}
        onOpenCarouselStudio={(seed) => setCarouselSeed(seed)}
      />

      {/* 8-Slide LinkedIn Carousel PDF & Motion Video Studio */}
      <CarouselPdfStudioModal
        seed={carouselSeed}
        settings={effectiveSettings}
        onClose={() => setCarouselSeed(null)}
        onSaveCompanionToQueue={(post, lessonId) => {
          handleAddQueuedPost(post);
          if (lessonId) {
            setCompletedConceptIds((prev) =>
              prev.includes(lessonId) ? prev : [...prev, lessonId]
            );
          }
          showToast('Carousel companion caption saved to Queue.');
        }}
      />

      {/* Analyze Any URL / Attach Custom RSS Command Sheet */}
      <UrlIngestModal
        isOpen={ingestModalOpen}
        initialTab={ingestInitialTab}
        activeTopicLabel={activeTopic.label}
        onClose={() => setIngestModalOpen(false)}
        onArticleIngested={handleArticleIngested}
        onAttachRssFeed={handleAttachRssFeed}
      />

      {/* Multi-Profile Brand Voice Library Modal */}
      <BrandVoiceModal
        isOpen={voiceModalOpen}
        profiles={voiceProfiles}
        activeProfileId={activeVoiceProfile.id}
        onSaveLibrary={(updatedProfiles, nextActiveId) => {
          setVoiceProfiles(updatedProfiles);
          setActiveVoiceId(nextActiveId);
          showToast('Brand Voice library updated.');
        }}
        onClose={() => setVoiceModalOpen(false)}
      />

      {/* Clean Apple AI Model & Provider Settings Modal */}
      {settingsModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Model Settings"
          onClick={() => setSettingsModalOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-[#16181D] border border-black/[0.08] dark:border-white/[0.09] rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                Model & Provider Settings
              </h2>
              <button
                type="button"
                onClick={() => setSettingsModalOpen(false)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-[#6E6E73] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
                aria-label="Close settings"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSettings} className="p-6 space-y-4">
              {/* Segmented Settings Tabs */}
              <div className="inline-flex w-full p-1 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.06] dark:border-white/[0.06]">
                {(
                  [
                    { id: 'text', label: 'Text & Strategy' },
                    { id: 'image', label: 'Image Providers' },
                    { id: 'branding', label: 'Card Branding' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSettingsTab(tab.id)}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                      settingsTab === tab.id
                        ? 'bg-white dark:bg-[#22252E] text-[#1D1D1F] dark:text-[#F5F5F7] shadow-sm'
                        : 'text-[#6E6E73] dark:text-[#98989D]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {settingsTab === 'text' && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] mb-1.5">
                      AI Text Provider
                    </label>
                    <select
                      value={draftProvider}
                      onChange={(e) => setDraftProvider(e.target.value as ApiProvider)}
                      className="w-full px-3.5 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-sm text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0071E3]"
                    >
                      <option value="server_default">Server Default (Gemini — Recommended)</option>
                      <option value="openai">OpenAI</option>
                      <option value="groq">Groq</option>
                      <option value="openrouter">OpenRouter</option>
                      <option value="custom_openai">Custom OpenAI-Compatible</option>
                    </select>
                  </div>

                  {draftProvider !== 'server_default' && (
                    <>
                      <div>
                        <label className="block text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] mb-1.5">
                          Model Name
                        </label>
                        <input
                          type="text"
                          value={draftModel}
                          onChange={(e) => setDraftModel(e.target.value)}
                          placeholder="e.g., gpt-4o-mini or llama-3.3-70b-versatile"
                          className="w-full px-3.5 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] mb-1.5">
                          Provider API Key
                        </label>
                        <input
                          type="password"
                          value={draftApiKey}
                          onChange={(e) => setDraftApiKey(e.target.value)}
                          placeholder="Stored locally in your browser"
                          className="w-full px-3.5 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-sm"
                        />
                      </div>
                      {draftProvider === 'custom_openai' && (
                        <div>
                          <label className="block text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] mb-1.5">
                            Custom Base URL
                          </label>
                          <input
                            type="url"
                            value={draftCustomBaseUrl}
                            onChange={(e) => setDraftCustomBaseUrl(e.target.value)}
                            placeholder="https://api.example.com/v1"
                            className="w-full px-3.5 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-sm"
                          />
                        </div>
                      )}
                    </>
                  )}

                  <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D] leading-relaxed">
                    Server Default uses the workspace&apos;s built-in Gemini text model automatically—with seamless fallback if an external provider hits rate limits.
                  </p>

                  <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.07] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                        Account Warm-Up Day (Safety Lock)
                      </label>
                      <span className="font-mono text-[11px] text-[#6E6E73] dark:text-[#98989D] tabular-nums">
                        {draftWarmupDay <= 14
                          ? 'Manual Mode'
                          : draftWarmupDay <= 30
                            ? 'Draft Review'
                            : 'Established'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        max={365}
                        value={draftWarmupDay}
                        onChange={(e) =>
                          setDraftWarmupDay(Math.max(1, Math.min(365, Number(e.target.value) || 1)))
                        }
                        className="w-24 px-3 py-1.5 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] font-mono text-sm text-[#1D1D1F] dark:text-[#F5F5F7]"
                      />
                      <button
                        type="button"
                        onClick={() => setDraftWarmupDay(1)}
                        className="px-2.5 py-1.5 rounded-lg border border-black/[0.08] dark:border-white/[0.1] text-xs font-medium text-[#515154] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white cursor-pointer"
                      >
                        New Account (Day 1)
                      </button>
                      <button
                        type="button"
                        onClick={() => setDraftWarmupDay(31)}
                        className="px-2.5 py-1.5 rounded-lg border border-black/[0.08] dark:border-white/[0.1] text-xs font-medium text-[#515154] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white cursor-pointer"
                      >
                        Established (Day 31+)
                      </button>
                    </div>
                    <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D] leading-relaxed">
                      Days 1–14 stay in native manual mode; Days 1–30 lock autonomous Buffer auto-publishing OFF to prevent new-account flags.
                    </p>
                  </div>
                </>
              )}

              {settingsTab === 'image' && (
                <div className="space-y-3">
                  <p className="text-xs text-[#6E6E73] dark:text-[#98989D] leading-relaxed">
                    <strong>Editorial Visual Cards</strong>, <strong>8-Slide LinkedIn Carousels (PDF + Motion Video)</strong>, and <strong>Free AI Diagrams &amp; Vector Art</strong> all run 100% on the free tier right now. Optional paid raster providers can be added later in <strong>Settings → Secrets</strong>:
                  </p>

                  <div className="divide-y divide-black/[0.06] dark:divide-white/[0.07] border border-black/[0.07] dark:border-white/[0.08] rounded-xl overflow-hidden">
                    {(imageProvidersStatus.length > 0
                      ? imageProvidersStatus
                      : [
                          {
                            id: 'gemini_svg' as const,
                            label: 'Free AI Diagrams & Vector Art (Gemini Free Tier)',
                            configured: true,
                            defaultModel: 'gemini-4-hydrogen',
                            secretHint: 'Included Free (Built-in Gemini)',
                            description: '100% free editorial diagrams & vector illustrations.',
                          },
                          {
                            id: 'openrouter' as const,
                            label: 'OpenRouter Paid Images (Optional Later)',
                            configured: false,
                            defaultModel: 'google/gemini-3.1-flash-lite-image',
                            secretHint: 'OPENROUTER_API_KEY (Paid credits)',
                            description: 'Raster image models via OpenRouter.',
                          },
                          {
                            id: 'openai' as const,
                            label: 'OpenAI Images (Optional Later)',
                            configured: false,
                            defaultModel: 'gpt-image-1',
                            secretHint: 'OPENAI_API_KEY (Paid)',
                            description: 'Editorial artwork via OpenAI Images API.',
                          },
                          {
                            id: 'custom_openai' as const,
                            label: 'Custom OpenAI-Compatible (Optional Later)',
                            configured: false,
                            defaultModel: 'FLUX.1-schnell',
                            secretHint: 'CUSTOM_IMAGE_BASE_URL + CUSTOM_IMAGE_API_KEY',
                            description: 'Together AI, Fireworks, or self-hosted server.',
                          },
                        ]
                    ).map((p) => (
                      <div key={p.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                            {p.label}
                          </p>
                          <p className="text-[11px] font-mono text-[#6E6E73] dark:text-[#98989D] truncate">
                            {p.secretHint}
                          </p>
                        </div>
                        <span
                          className={`text-[11px] font-semibold shrink-0 ${
                            p.configured
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-[#86868B]'
                          }`}
                        >
                          {p.configured ? (p.id === 'gemini_svg' ? 'Free · Ready' : 'Connected') : 'Optional'}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] mb-1.5">
                      Default AI Visual Provider
                    </label>
                    <select
                      value={draftImageProvider}
                      onChange={(e) => setDraftImageProvider(e.target.value as ImageProviderId)}
                      className="w-full px-3.5 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-sm text-[#1D1D1F] dark:text-[#F5F5F7]"
                    >
                      <option value="gemini_svg">Free AI Diagrams &amp; Vector Art (Gemini Free Tier — Recommended)</option>
                      <option value="openrouter">OpenRouter Paid Images (Optional Later)</option>
                      <option value="openai">OpenAI Images (Optional Later)</option>
                      <option value="custom_openai">Custom OpenAI-Compatible Endpoint (Optional Later)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] mb-1.5">
                      Optional Image Model Override
                    </label>
                    <input
                      type="text"
                      value={draftImageModel}
                      onChange={(e) => setDraftImageModel(e.target.value)}
                      placeholder="Leave blank for provider default"
                      className="w-full px-3.5 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-sm"
                    />
                  </div>
                </div>
              )}

              {settingsTab === 'branding' && (
                <div className="space-y-3">
                  <p className="text-xs text-[#6E6E73] dark:text-[#98989D] leading-relaxed">
                    Stamped automatically into the footer of your Editorial Visual Cards, Motion Videos, and 8-Slide LinkedIn PDF Carousels.
                  </p>
                  <div>
                    <label className="block text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] mb-1.5">
                      Creator / Brand Name
                    </label>
                    <input
                      type="text"
                      value={draftCreatorName}
                      onChange={(e) => setDraftCreatorName(e.target.value)}
                      placeholder="e.g., Ganesh Reddy"
                      className="w-full px-3.5 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] mb-1.5">
                      Social Handle
                    </label>
                    <input
                      type="text"
                      value={draftCreatorHandle}
                      onChange={(e) => setDraftCreatorHandle(e.target.value)}
                      placeholder="e.g., @ganeshai"
                      className="w-full px-3.5 py-2 rounded-xl bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] text-sm font-mono"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSettingsModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] text-white text-xs font-semibold cursor-pointer"
                >
                  Save Settings
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
