import { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  ClipboardCheck,
  LayoutGrid,
  Link2,
  LogOut,
  Palette,
  RefreshCw,
  Settings,
  FileCheck2,
} from 'lucide-react';

export type WorkspaceView =
  | 'command'
  | 'todo'
  | 'upcoming'
  | 'classes'
  | 'course'
  | 'notifications'
  | 'calendar'
  | 'summary'
  | 'cbl'
  | 'grader'
  | 'tutor'
  | 'personalize'
  | 'settings'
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
  unreadNotificationsCount?: number;
}

type OpenMenuId = 'academics' | 'workspace' | null;

export function TopBar({
  connected,
  activeView,
  onSelectView,
  onPrimaryAction,
  onLogout,
  isSyncing,
  isLoggingOut = false,
  missingCount,
  unreadNotificationsCount = 0,
}: TopBarProps) {
  const [openMenu, setOpenMenu] = useState<OpenMenuId>(null);
  const headerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;

    function handlePointerDown(event: MouseEvent) {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpenMenu(null);
      }
    }

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu]);

  function selectView(view: WorkspaceView) {
    setOpenMenu(null);
    onSelectView(view);
  }

  function toggleMenu(menu: Exclude<OpenMenuId, null>) {
    setOpenMenu((prev) => (prev === menu ? null : menu));
  }

  const primaryTabs: Array<{ id: WorkspaceView; label: string; mobileLabel: string }> = connected
    ? [
        { id: 'command', label: 'Command Center', mobileLabel: 'Home' },
        { id: 'todo', label: 'To-Do', mobileLabel: 'To-Do' },
        { id: 'upcoming', label: 'Upcoming', mobileLabel: 'Upcoming' },
        { id: 'classes', label: 'Classes', mobileLabel: 'Classes' },
        { id: 'notifications', label: 'Notifications', mobileLabel: 'Alerts' },
        { id: 'tutor', label: 'Robert', mobileLabel: 'Robert' },
      ]
    : [
        { id: 'command', label: 'Home', mobileLabel: 'Home' },
        { id: 'todo', label: 'To-Do', mobileLabel: 'To-Do' },
        { id: 'tutor', label: 'Robert', mobileLabel: 'Robert' },
        { id: 'grader', label: 'Work Grader', mobileLabel: 'Grader' },
      ];

  interface DropdownMenuItem {
    id: WorkspaceView;
    label: string;
    description: string;
    icon: typeof Calendar;
    badgeCount?: number;
  }

  const academicMenuItems: DropdownMenuItem[] = [
    {
      id: 'calendar',
      label: 'Calendar',
      description: 'Weekly schedule and due dates',
      icon: Calendar,
    },
    {
      id: 'summary',
      label: 'Summary',
      description: 'Class overview and missing work',
      icon: LayoutGrid,
      badgeCount: missingCount > 0 ? missingCount : undefined,
    },
    {
      id: 'cbl',
      label: 'CBL Sheets',
      description: 'Mastery outcomes and grading sheets',
      icon: ClipboardCheck,
    },
    {
      id: 'grader',
      label: 'Work Grader',
      description: 'Grade slides or docs against rubrics',
      icon: FileCheck2,
    },
  ];

  const workspaceMenuItems: DropdownMenuItem[] = [
    {
      id: 'personalize',
      label: 'Personalize',
      description: 'Theme, accent color, and layout',
      icon: Palette,
    },
    {
      id: 'settings',
      label: 'Settings',
      description: 'Canvas connection, Robert, and data',
      icon: Settings,
    },
  ];

  const isAcademicActive =
    connected &&
    (activeView === 'calendar' ||
      activeView === 'summary' ||
      activeView === 'cbl' ||
      activeView === 'grader');
  const isWorkspaceActive = activeView === 'personalize' || activeView === 'settings';

  function isTabActive(id: WorkspaceView): boolean {
    if (id === 'upcoming') {
      return activeView === 'upcoming' || activeView === 'missing';
    }
    if (id === 'classes') {
      return activeView === 'classes' || activeView === 'course';
    }
    return activeView === id;
  }

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-30 bg-[var(--tarp-surface)] border-b border-[var(--tarp-border)] transition-colors"
    >
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => selectView('command')}
          className="font-display text-lg font-bold tracking-tight text-[var(--tarp-text)] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tarp-accent)] rounded"
        >
          Tarp
        </button>

        {/* Zone 2: Commonly used direct tabs + organized dropdown menus */}
        <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-4 xl:gap-6 h-full">
          {primaryTabs.map((item) => {
            const active = isTabActive(item.id);
            const showMissingOnUpcoming =
              item.id === 'upcoming' && connected && missingCount > 0;
            const showUnreadOnNotifs =
              item.id === 'notifications' && connected && unreadNotificationsCount > 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectView(item.id)}
                className={`relative h-full px-1 flex items-center gap-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tarp-accent)] ${
                  active
                    ? 'text-[var(--tarp-accent-text)]'
                    : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
                }`}
              >
                <span>{item.label}</span>
                {showMissingOnUpcoming && (
                  <span className="text-xs font-mono tabular-nums text-red-600 dark:text-red-400 font-semibold">
                    ({missingCount})
                  </span>
                )}
                {showUnreadOnNotifs && (
                  <span className="text-xs font-mono tabular-nums text-[var(--tarp-accent-text)] font-semibold">
                    ({unreadNotificationsCount})
                  </span>
                )}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--tarp-accent)] rounded-t"
                  />
                )}
              </button>
            );
          })}

          {connected && (
            <div className="relative h-full flex items-center">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={openMenu === 'academics'}
                onClick={() => toggleMenu('academics')}
                className={`relative h-full px-1 flex items-center gap-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tarp-accent)] ${
                  isAcademicActive || openMenu === 'academics'
                    ? 'text-[var(--tarp-accent-text)]'
                    : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
                }`}
              >
                <span>Grades &amp; Plan</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-150 ${
                    openMenu === 'academics' ? 'rotate-180' : ''
                  }`}
                />
                {isAcademicActive && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--tarp-accent)] rounded-t"
                  />
                )}
              </button>

              {openMenu === 'academics' && (
                <div
                  role="menu"
                  aria-label="Grades and planning views"
                  className="absolute left-0 top-full mt-1.5 w-64 rounded-xl bg-[var(--tarp-surface)] border border-[var(--tarp-border)] shadow-lg p-1.5 z-50"
                >
                  {academicMenuItems.map((item) => {
                    const Icon = item.icon;
                    const active = activeView === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitem"
                        onClick={() => selectView(item.id)}
                        className={`w-full flex items-start gap-2.5 px-3 py-2 rounded-lg text-left transition-colors ${
                          active
                            ? 'bg-[var(--tarp-accent-soft)] text-[var(--tarp-accent-text)]'
                            : 'text-[var(--tarp-text)] hover:bg-[var(--tarp-surface-muted)]'
                        }`}
                      >
                        <Icon className="w-4 h-4 mt-0.5 shrink-0 opacity-80" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-medium whitespace-nowrap">
                              {item.label}
                              {item.badgeCount ? (
                                <span className="ml-1.5 text-xs font-mono tabular-nums text-red-600 dark:text-red-400 font-semibold">
                                  ({item.badgeCount})
                                </span>
                              ) : null}
                            </span>
                            {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                          </div>
                          <p className="text-xs text-[var(--tarp-text-muted)] truncate">
                            {item.description}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="relative h-full flex items-center">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={openMenu === 'workspace'}
              onClick={() => toggleMenu('workspace')}
              className={`relative h-full px-1 flex items-center gap-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tarp-accent)] ${
                isWorkspaceActive || openMenu === 'workspace'
                  ? 'text-[var(--tarp-accent-text)]'
                  : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
              }`}
            >
              <span>Workspace</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-150 ${
                  openMenu === 'workspace' ? 'rotate-180' : ''
                }`}
              />
              {isWorkspaceActive && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--tarp-accent)] rounded-t"
                />
              )}
            </button>

            {openMenu === 'workspace' && (
              <div
                role="menu"
                aria-label="Workspace settings and session"
                className="absolute right-0 top-full mt-1.5 w-64 rounded-xl bg-[var(--tarp-surface)] border border-[var(--tarp-border)] shadow-lg p-1.5 z-50"
              >
                {workspaceMenuItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeView === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      onClick={() => selectView(item.id)}
                      className={`w-full flex items-start gap-2.5 px-3 py-2 rounded-lg text-left transition-colors ${
                        active
                          ? 'bg-[var(--tarp-accent-soft)] text-[var(--tarp-accent-text)]'
                          : 'text-[var(--tarp-text)] hover:bg-[var(--tarp-surface-muted)]'
                      }`}
                    >
                      <Icon className="w-4 h-4 mt-0.5 shrink-0 opacity-80" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium whitespace-nowrap">
                            {item.label}
                          </span>
                          {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </div>
                        <p className="text-xs text-[var(--tarp-text-muted)] truncate">
                          {item.description}
                        </p>
                      </div>
                    </button>
                  );
                })}

                {connected && (
                  <>
                    <div
                      role="separator"
                      className="my-1.5 border-t border-[var(--tarp-border-subtle)]"
                    />
                    <button
                      type="button"
                      role="menuitem"
                      disabled={isLoggingOut}
                      onClick={() => {
                        setOpenMenu(null);
                        onLogout();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-60 transition-colors"
                    >
                      <LogOut className="w-4 h-4 shrink-0" />
                      <span>{isLoggingOut ? 'Logging out...' : 'Log out'}</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => {
              setOpenMenu(null);
              onPrimaryAction();
            }}
            disabled={isSyncing || isLoggingOut}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tarp-accent)] focus-visible:ring-offset-2"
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
        </div>
      </div>

      {/* Mobile / Tablet compact bar with direct common tabs + dropdown triggers */}
      <nav
        aria-label="Mobile navigation"
        className="flex lg:hidden items-center justify-between gap-1 border-t border-[var(--tarp-border-subtle)] px-3 h-11 bg-[var(--tarp-surface)]"
      >
        <div className="flex items-center gap-1 overflow-x-auto">
          {primaryTabs.map((item) => {
            const active = isTabActive(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectView(item.id)}
                className={`px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 rounded-md transition-colors ${
                  active
                    ? 'text-[var(--tarp-accent-text)] bg-[var(--tarp-accent-soft)]'
                    : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
                }`}
              >
                {item.mobileLabel}
                {item.id === 'upcoming' && connected && missingCount > 0 ? ` (${missingCount})` : ''}
                {item.id === 'notifications' && connected && unreadNotificationsCount > 0
                  ? ` (${unreadNotificationsCount})`
                  : ''}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {connected && (
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={openMenu === 'academics'}
              onClick={() => toggleMenu('academics')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 rounded-md transition-colors ${
                isAcademicActive || openMenu === 'academics'
                  ? 'text-[var(--tarp-accent-text)] bg-[var(--tarp-accent-soft)]'
                  : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
              }`}
            >
              <span>Grades</span>
              <ChevronDown
                className={`w-3 h-3 transition-transform duration-150 ${
                  openMenu === 'academics' ? 'rotate-180' : ''
                }`}
              />
            </button>
          )}

          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={openMenu === 'workspace'}
            onClick={() => toggleMenu('workspace')}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 rounded-md transition-colors ${
              isWorkspaceActive || openMenu === 'workspace'
                ? 'text-[var(--tarp-accent-text)] bg-[var(--tarp-accent-soft)]'
                : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
            }`}
          >
            <span>More</span>
            <ChevronDown
              className={`w-3 h-3 transition-transform duration-150 ${
                openMenu === 'workspace' ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>
      </nav>

      {/* Mobile dropdown panel anchored to header so it is never clipped */}
      {openMenu && (
        <div
          role="menu"
          aria-label={openMenu === 'academics' ? 'Grades and planning views' : 'Workspace menu'}
          className="lg:hidden absolute inset-x-3 top-full mt-1.5 rounded-xl bg-[var(--tarp-surface)] border border-[var(--tarp-border)] shadow-lg p-1.5 z-50"
        >
          {(openMenu === 'academics' ? academicMenuItems : workspaceMenuItems).map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                onClick={() => selectView(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left transition-colors ${
                  active
                    ? 'bg-[var(--tarp-accent-soft)] text-[var(--tarp-accent-text)]'
                    : 'text-[var(--tarp-text)] hover:bg-[var(--tarp-surface-muted)]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0 opacity-80" />
                <div className="min-w-0 flex-1">
                  <span className="text-sm font-medium">
                    {item.label}
                    {item.badgeCount ? (
                      <span className="ml-1.5 text-xs font-mono tabular-nums text-red-600 dark:text-red-400 font-semibold">
                        ({item.badgeCount})
                      </span>
                    ) : null}
                  </span>
                </div>
                {active && <Check className="w-4 h-4 shrink-0" />}
              </button>
            );
          })}

          {openMenu === 'workspace' && connected && (
            <>
              <div
                role="separator"
                className="my-1.5 border-t border-[var(--tarp-border-subtle)]"
              />
              <button
                type="button"
                role="menuitem"
                disabled={isLoggingOut}
                onClick={() => {
                  setOpenMenu(null);
                  onLogout();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-60 transition-colors"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>{isLoggingOut ? 'Logging out...' : 'Log out'}</span>
              </button>
            </>
          )}
        </div>
      )}
    </header>
  );
}
