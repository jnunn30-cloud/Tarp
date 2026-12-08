import { RefreshCw, Link2, LogOut } from 'lucide-react';

export type WorkspaceView = 'upcoming' | 'classes' | 'calendar' | 'summary' | 'cbl' | 'missing';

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
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'classes', label: 'Classes' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'summary', label: 'Summary' },
  { id: 'cbl', label: 'CBL Sheets' },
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
  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Brand wordmark (single text element) */}
        <button
          type="button"
          onClick={() => onSelectView('upcoming')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
        >
          Tarp
        </button>

        {/* Zone 2: Navigation links */}
        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6 h-full">
          {NAV_ITEMS.map((item) => {
            const isActive =
              activeView === item.id || (item.id === 'upcoming' && activeView === 'missing');
            const showCount = item.id === 'summary' && connected && missingCount > 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                className={`relative h-full px-1 flex items-center gap-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  isActive
                    ? 'text-blue-700'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>{item.label}</span>
                {showCount && (
                  <span className="text-xs font-mono tabular-nums text-red-600 font-semibold">
                    ({missingCount})
                  </span>
                )}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600 rounded-t"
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
            className="inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-lg text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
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
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:text-red-700 hover:border-red-200 hover:bg-red-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2"
            >
              <LogOut className="w-4 h-4" />
              <span>{isLoggingOut ? 'Logging out...' : 'Log out'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Mobile navigation strip */}
      <nav
        aria-label="Mobile navigation"
        className="flex md:hidden items-center justify-around border-t border-slate-100 px-2 h-11 bg-white"
      >
        {NAV_ITEMS.map((item) => {
          const isActive =
            activeView === item.id || (item.id === 'upcoming' && activeView === 'missing');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectView(item.id)}
              className={`px-2 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 rounded-md transition-colors ${
                isActive ? 'text-blue-700 bg-blue-50' : 'text-slate-600 hover:text-slate-900'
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
