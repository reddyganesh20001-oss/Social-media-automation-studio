import React from 'react';

export type WorkspaceTab = 'articles' | 'videos' | 'agent' | 'queue';

interface HeaderProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  articleCount: number;
  videoCount: number;
  queueCount: number;
}

const Header: React.FC<HeaderProps> = ({
  activeTab,
  onSelectTab,
  articleCount,
  videoCount,
  queueCount,
}) => {
  const navItems: { id: WorkspaceTab; label: string; count?: number }[] = [
    { id: 'articles', label: 'News Feed', count: articleCount > 0 ? articleCount : undefined },
    { id: 'videos', label: 'Videos', count: videoCount > 0 ? videoCount : undefined },
    { id: 'agent', label: 'Content Agent' },
    { id: 'queue', label: 'Publishing Queue', count: queueCount > 0 ? queueCount : undefined },
  ];

  return (
    <header className="sticky top-0 z-30 bg-white/90 dark:bg-[#0A0E17]/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/90">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab('articles')}
          className="font-display text-lg font-bold tracking-tight text-slate-950 dark:text-white whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
        >
          AI News Analyst
        </button>

        {/* Zone 2: Clean Single-Line Navigation Links */}
        <nav
          aria-label="Primary workspace navigation"
          className="hidden md:flex items-center gap-7 h-full"
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative h-full inline-flex items-center gap-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  isActive
                    ? 'text-slate-950 dark:text-white font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-slate-100'
                }`}
              >
                <span>{item.label}</span>
                {item.count !== undefined && (
                  <span className="font-mono text-xs text-slate-400 dark:text-slate-500 tabular-nums">
                    {item.count}
                  </span>
                )}
                {isActive && (
                  <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600 dark:bg-blue-400" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => onSelectTab(activeTab === 'agent' ? 'queue' : 'agent')}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-950 hover:bg-slate-800 text-white dark:bg-white dark:hover:bg-slate-200 dark:text-slate-950 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {activeTab === 'agent' ? 'Open Queue' : 'Run Agent'}
          </button>
        </div>
      </div>

      {/* Mobile horizontal nav row (compact, stays well within 15% mobile sticky cap) */}
      <nav
        aria-label="Mobile workspace navigation"
        className="flex md:hidden items-center gap-5 px-4 overflow-x-auto border-t border-slate-100 dark:border-slate-800/80 h-10"
      >
        {navItems.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative h-full inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? 'text-slate-950 dark:text-white font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <span>{item.label}</span>
              {item.count !== undefined && (
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {item.count}
                </span>
              )}
              {isActive && (
                <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600 dark:bg-blue-400" />
              )}
            </button>
          );
        })}
      </nav>
    </header>
  );
};

export default Header;
