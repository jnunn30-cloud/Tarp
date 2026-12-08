import { RefreshCw, Link2, LogOut } from 'lucide-react';

export type WorkspaceView =
  | 'command'
  | 'upcoming'
  | 'classes'
  | 'calendar'
  | 'summary'
  | 'cbl'
  | 'tutor'
  | 'personalize'
  | 'missing';

interface TopBarProps {
  connected: boolean;
  activeView: WorkspaceView;
  onSelectView: (view: WorkspaceView) => void;
  onPrimaryAction: () => void;
  onLogout: () => void;
  isSyncing: boolean;
  isLoggingOut?: boolean;
  missingCount: number;
}

const NAV_ITEMS: Array<{ id: WorkspaceView; label: string }> = [
  { id: 'command', label: 'Command Center' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'classes', label: 'Classes' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'summary', label: 'Summary' },
  { id: 'cbl', label: 'CBL Sheets' },
  { id: 'tutor', label: 'Tutor' },
  { id: 'personalize', label: 'Personalize' },
];

export function TopBar({
  connected,
  activeView,
  onSelectView,
  onPrimaryAction,
  onLogout,
  isSyncing,
  isLoggingOut = false,
  missingCount,
}: TopBarProps) {
  const visibleNavItems = connected
    ? NAV_ITEMS
    : NAV_ITEMS.filter((item) => item.id === 'tutor' || item.id === 'personalize');

  return (
    <header className="sticky top-0 z-30 bg-[var(--tarp-surface)] border-b border-[var(--tarp-border)] transition-colors">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 lg:gap-6">
        {/* Zone 1: Brand wordmark (single text element) */}
        <button
          type="button"
          onClick={() => onSelectView('command')}
          className="font-display text-lg font-bold tracking-tight text-[var(--tarp-text)] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tarp-accent)] rounded"
        >
          Tarp
        </button>

        {/* Zone 2: Navigation links */}
        <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-5 h-full">
          {visibleNavItems.map((item) => {
            const isActive =
              activeView === item.id || (item.id === 'upcoming' && activeView === 'missing');
            const showCount = item.id === 'summary' && connected && missingCount > 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                className={`relative h-full px-1 flex items-center gap-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tarp-accent)] ${
                  isActive
                    ? 'text-[var(--tarp-accent-text)]'
                    : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
                }`}
              >
                <span>{item.label}</span>
                {showCount && (
                  <span className="text-xs font-mono tabular-nums text-red-600 dark:text-red-400 font-semibold">
                    ({missingCount})
                  </span>
                )}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--tarp-accent)] rounded-t"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Primary action + Log out */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onPrimaryAction}
            disabled={isSyncing || isLoggingOut}
            className="inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-lg text-sm font-medium bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tarp-accent)] focus-visible:ring-offset-2"
          >
            {connected ? (
              <>
                <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>{isSyncing ? 'Syncing' : 'Sync Canvas'}</span>
              </>
            ) : (
              <>
                <Link2 className="w-4 h-4" />
                <span>Connect Canvas</span>
              </>
            )}
          </button>

          {connected && (
            <button
              type="button"
              onClick={onLogout}
              disabled={isLoggingOut}
              title="Log out of Canvas and clear saved session"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium text-[var(--tarp-text-secondary)] bg-[var(--tarp-surface)] border border-[var(--tarp-border)] hover:text-red-600 dark:hover:text-red-400 hover:border-red-300 dark:hover:border-red-800 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2"
            >
              <LogOut className="w-4 h-4" />
              <span>{isLoggingOut ? 'Logging out...' : 'Log out'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Mobile / Tablet navigation strip */}
      <nav
        aria-label="Mobile navigation"
        className="flex lg:hidden items-center gap-1 overflow-x-auto border-t border-[var(--tarp-border-subtle)] px-2 h-11 bg-[var(--tarp-surface)]"
      >
        {visibleNavItems.map((item) => {
          const isActive =
            activeView === item.id || (item.id === 'upcoming' && activeView === 'missing');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectView(item.id)}
              className={`px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 rounded-md transition-colors ${
                isActive
                  ? 'text-[var(--tarp-accent-text)] bg-[var(--tarp-accent-soft)]'
                  : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
              }`}
            >
              {item.label}
              {item.id === 'summary' && connected && missingCount > 0 ? ` (${missingCount})` : ''}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
