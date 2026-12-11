import React, { useState } from 'react';
import { BrandVoiceProfile, CustomRssFeed } from '../types';
import { CURATED_TOPICS, TopicBeat } from '../utils/topics';
import {
  Newspaper,
  PlaySquare,
  Bookmark,
  Users,
  CalendarClock,
  BarChart3,
  Plus,
  X,
  Rss,
  Mic,
  Sun,
  Moon,
  SlidersHorizontal,
  Link2,
  Trash2,
  BookOpen,
  Sparkles,
} from 'lucide-react';

export type WorkspaceView = 'daily' | 'articles' | 'videos' | 'bookmarks' | 'concepts' | 'agent' | 'queue' | 'analytics';

interface SidebarProps {
  activeView: WorkspaceView;
  onSelectView: (view: WorkspaceView) => void;
  activeTopic: TopicBeat;
  customTopics: TopicBeat[];
  onSelectTopic: (beat: TopicBeat) => void;
  onAddCustomTopic: (label: string) => void;
  onRemoveCustomTopic: (id: string) => void;
  customRssFeeds: CustomRssFeed[];
  onRemoveCustomRssFeed: (id: string) => void;
  onOpenIngestModal: (tab: 'url' | 'rss') => void;
  voiceProfiles: BrandVoiceProfile[];
  activeVoiceId: string;
  onSelectVoiceProfile: (id: string) => void;
  onOpenVoiceLibrary: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  counts: {
    articles: number;
    videos: number;
    bookmarks: number;
    queue: number;
    conceptsDone?: number;
  };
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  onSelectView,
  activeTopic,
  customTopics,
  onSelectTopic,
  onAddCustomTopic,
  onRemoveCustomTopic,
  customRssFeeds,
  onRemoveCustomRssFeed,
  onOpenIngestModal,
  voiceProfiles,
  activeVoiceId,
  onSelectVoiceProfile,
  onOpenVoiceLibrary,
  theme,
  onToggleTheme,
  onOpenSettings,
  counts,
  mobileOpen,
  onCloseMobile,
}) => {
  const [newTopicText, setNewTopicText] = useState('');
  const [showTopicInput, setShowTopicInput] = useState(false);

  const activeBeatFeeds = customRssFeeds.filter((f) => f.topicId === activeTopic.id);

  const handleSubmitTopic = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTopicText.trim()) return;
    onAddCustomTopic(newTopicText.trim());
    setNewTopicText('');
    setShowTopicInput(false);
    onCloseMobile();
  };

  const navItems: {
    id: WorkspaceView;
    label: string;
    icon: React.ReactNode;
    count?: number;
  }[] = [
    {
      id: 'daily',
      label: '15m Daily Mode',
      icon: <Sparkles className="w-4 h-4" />,
    },
    {
      id: 'articles',
      label: 'News Feed',
      icon: <Newspaper className="w-4 h-4" />,
      count: counts.articles > 0 ? counts.articles : undefined,
    },
    {
      id: 'videos',
      label: 'Videos',
      icon: <PlaySquare className="w-4 h-4" />,
      count: counts.videos > 0 ? counts.videos : undefined,
    },
    {
      id: 'bookmarks',
      label: 'Saved',
      icon: <Bookmark className="w-4 h-4" />,
      count: counts.bookmarks > 0 ? counts.bookmarks : undefined,
    },
    {
      id: 'concepts',
      label: 'Concept Lab',
      icon: <BookOpen className="w-4 h-4" />,
      count: counts.conceptsDone && counts.conceptsDone > 0 ? counts.conceptsDone : undefined,
    },
    {
      id: 'agent',
      label: 'Editorial Crew',
      icon: <Users className="w-4 h-4" />,
    },
    {
      id: 'queue',
      label: 'Queue & Calendar',
      icon: <CalendarClock className="w-4 h-4" />,
      count: counts.queue > 0 ? counts.queue : undefined,
    },
    {
      id: 'analytics',
      label: 'Performance',
      icon: <BarChart3 className="w-4 h-4" />,
    },
  ];

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white/85 dark:bg-[#16181D]/90 backdrop-blur-xl border-r border-black/[0.07] dark:border-white/[0.08]">
      {/* Brand Header */}
      <div className="h-14 px-5 flex items-center justify-between border-b border-black/[0.06] dark:border-white/[0.07] shrink-0">
        <button
          type="button"
          onClick={() => {
            onSelectView('daily');
            onCloseMobile();
          }}
          className="font-display text-[15px] font-bold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] whitespace-nowrap cursor-pointer"
        >
          AI News Analyst
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-1.5 rounded-lg text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white cursor-pointer"
          aria-label="Close navigation menu"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Navigation Body */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        {/* Quick Source Import CTA */}
        <div>
          <button
            type="button"
            onClick={() => {
              onOpenIngestModal('url');
              onCloseMobile();
            }}
            className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-[#0071E3] hover:bg-[#0077ED] dark:bg-[#0A84FF] dark:hover:bg-[#3399FF] text-white shadow-sm transition-colors cursor-pointer whitespace-nowrap"
          >
            <Link2 className="w-3.5 h-3.5" />
            Analyze URL or Add RSS
          </button>
        </div>

        {/* Primary Workspace Navigation */}
        <nav aria-label="Workspace views" className="space-y-0.5">
          {navItems.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectView(item.id);
                  onCloseMobile();
                }}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-black/[0.06] dark:bg-white/[0.1] text-[#1D1D1F] dark:text-white font-semibold'
                    : 'text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.03] dark:hover:bg-white/[0.05] hover:text-[#1D1D1F] dark:hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <span className={active ? 'text-[#0071E3] dark:text-[#0A84FF]' : 'opacity-75'}>
                    {item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>
                {item.count !== undefined && (
                  <span className="font-mono text-[11px] text-[#86868B] dark:text-[#8E8E93] tabular-nums">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Curated & Unlimited Custom Topic Beats */}
        <div className="space-y-1.5">
          <div className="px-3 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-[#86868B] dark:text-[#8E8E93] tracking-wide">
              Topic Beats
            </span>
            <button
              type="button"
              onClick={() => setShowTopicInput((v) => !v)}
              className="p-1 rounded-md text-[#6E6E73] dark:text-[#98989D] hover:text-[#0071E3] dark:hover:text-[#0A84FF] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
              title="Add any custom topic"
              aria-label="Add custom topic"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {showTopicInput && (
            <form onSubmit={handleSubmitTopic} className="px-2 pb-1.5">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  autoFocus
                  value={newTopicText}
                  onChange={(e) => setNewTopicText(e.target.value)}
                  placeholder="Any topic (Biotech, SaaS...)"
                  maxLength={80}
                  className="flex-1 min-w-0 bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.1] dark:border-white/[0.12] focus:border-[#0071E3] rounded-lg px-2.5 py-1.5 text-xs text-[#1D1D1F] dark:text-white placeholder-[#86868B] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!newTopicText.trim()}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#1D1D1F] dark:bg-white text-white dark:text-[#1D1D1F] disabled:opacity-40 cursor-pointer"
                >
                  Add
                </button>
              </div>
            </form>
          )}

          <div className="space-y-0.5">
            {CURATED_TOPICS.map((beat) => {
              const selected = activeTopic.id === beat.id;
              return (
                <button
                  key={beat.id}
                  type="button"
                  onClick={() => {
                    onSelectTopic(beat);
                    if (activeView === 'bookmarks' || activeView === 'concepts') onSelectView('articles');
                    onCloseMobile();
                  }}
                  className={`w-full text-left px-3 py-1.5 rounded-lg text-[13px] transition-colors truncate cursor-pointer ${
                    selected
                      ? 'bg-[#0071E3]/10 dark:bg-[#0A84FF]/15 text-[#0071E3] dark:text-[#5AC8FA] font-semibold'
                      : 'text-[#424245] dark:text-[#AEAEB2] hover:bg-black/[0.03] dark:hover:bg-white/[0.05]'
                  }`}
                >
                  {beat.label}
                </button>
              );
            })}

            {customTopics.length > 0 && (
              <div className="pt-2 mt-2 border-t border-black/[0.06] dark:border-white/[0.07] space-y-0.5">
                <div className="px-3 pb-1 text-[11px] font-medium text-[#86868B] dark:text-[#8E8E93]">
                  Your Custom Topics ({customTopics.length})
                </div>
                {customTopics.map((beat) => {
                  const selected = activeTopic.id === beat.id;
                  return (
                    <div
                      key={beat.id}
                      className={`group flex items-center justify-between gap-1 rounded-lg pr-1.5 transition-colors ${
                        selected
                          ? 'bg-[#0071E3]/10 dark:bg-[#0A84FF]/15 text-[#0071E3] dark:text-[#5AC8FA] font-semibold'
                          : 'text-[#424245] dark:text-[#AEAEB2] hover:bg-black/[0.03] dark:hover:bg-white/[0.05]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectTopic(beat);
                          if (activeView === 'bookmarks' || activeView === 'concepts') onSelectView('articles');
                          onCloseMobile();
                        }}
                        className="flex-1 text-left px-3 py-1.5 text-[13px] truncate cursor-pointer"
                      >
                        {beat.label}
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveCustomTopic(beat.id)}
                        className="p-1 rounded text-[#86868B] opacity-0 group-hover:opacity-100 hover:text-red-600 transition-opacity cursor-pointer"
                        aria-label={`Remove ${beat.label}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Custom RSS Feeds attached to Active Beat */}
        <div className="space-y-1.5 pt-2 border-t border-black/[0.06] dark:border-white/[0.07]">
          <div className="px-3 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-[#86868B] dark:text-[#8E8E93] tracking-wide">
              Custom RSS ({activeBeatFeeds.length})
            </span>
            <button
              type="button"
              onClick={() => {
                onOpenIngestModal('rss');
                onCloseMobile();
              }}
              className="p-1 rounded-md text-[#6E6E73] dark:text-[#98989D] hover:text-[#0071E3] dark:hover:text-[#0A84FF] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
              title="Attach a custom RSS feed to this topic"
              aria-label="Attach custom RSS feed"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {activeBeatFeeds.length === 0 ? (
            <button
              type="button"
              onClick={() => {
                onOpenIngestModal('rss');
                onCloseMobile();
              }}
              className="w-full text-left px-3 py-1.5 rounded-lg text-xs text-[#86868B] dark:text-[#8E8E93] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.03] dark:hover:bg-white/[0.05] transition-colors flex items-center gap-2 cursor-pointer"
            >
              <Rss className="w-3.5 h-3.5 shrink-0" />
              <span>Attach RSS to {activeTopic.label}</span>
            </button>
          ) : (
            <div className="space-y-0.5">
              {activeBeatFeeds.map((feed) => (
                <div
                  key={feed.id}
                  className="group flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg text-xs text-[#424245] dark:text-[#AEAEB2] hover:bg-black/[0.03] dark:hover:bg-white/[0.05]"
                >
                  <span className="flex items-center gap-2 truncate">
                    <Rss className="w-3 h-3 text-[#0071E3] dark:text-[#0A84FF] shrink-0" />
                    <span className="truncate">{feed.name}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => onRemoveCustomRssFeed(feed.id)}
                    className="p-0.5 text-[#86868B] opacity-0 group-hover:opacity-100 hover:text-red-600 transition-opacity cursor-pointer"
                    aria-label={`Remove ${feed.name} RSS feed`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Profile & Utility Footer */}
      <div className="p-3 border-t border-black/[0.06] dark:border-white/[0.07] space-y-2.5 shrink-0">
        {/* Active Brand Voice Profile Switcher */}
        <div className="space-y-1">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-medium text-[#86868B] dark:text-[#8E8E93] flex items-center gap-1.5">
              <Mic className="w-3 h-3 text-[#0071E3] dark:text-[#0A84FF]" />
              Brand Voice
            </span>
            <button
              type="button"
              onClick={() => {
                onOpenVoiceLibrary();
                onCloseMobile();
              }}
              className="text-[11px] font-semibold text-[#0071E3] dark:text-[#0A84FF] hover:underline cursor-pointer"
            >
              Manage
            </button>
          </div>
          <select
            value={activeVoiceId}
            onChange={(e) => onSelectVoiceProfile(e.target.value)}
            aria-label="Active Brand Voice Profile"
            className="w-full bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.08] dark:border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0071E3] cursor-pointer truncate"
          >
            {voiceProfiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        {/* Theme & Settings Row */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleTheme}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.07] dark:border-white/[0.09] text-[#424245] dark:text-[#D1D1D6] hover:text-[#1D1D1F] dark:hover:text-white transition-colors cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onOpenSettings();
              onCloseMobile();
            }}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#F5F5F7] dark:bg-[#0B0C10] border border-black/[0.07] dark:border-white/[0.09] text-[#424245] dark:text-[#D1D1D6] hover:text-[#1D1D1F] dark:hover:text-white transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Models</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Persistent Sidebar */}
      <aside className="hidden lg:block w-[260px] shrink-0 sticky top-0 h-screen z-20">
        {sidebarContent}
      </aside>

      {/* Mobile Slide-Out Sidebar Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative w-[280px] max-w-[85vw] h-full z-10 shadow-2xl">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
};

export default Sidebar;
