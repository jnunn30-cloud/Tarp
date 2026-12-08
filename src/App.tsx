import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CanvasAssignment,
  CanvasConnectionMode,
  CanvasStatusResponse,
  CanvasWorkspaceData,
  CblSheetsResponse,
  SubmitAssignmentResult,
} from './shared/types.ts';
import { TopBar, type WorkspaceView } from './components/TopBar.tsx';
import { ConnectCanvasView } from './components/ConnectCanvasView.tsx';
import { CourseSidebar } from './components/CourseSidebar.tsx';
import { UpcomingStreamView, type TodoStatusTab } from './components/UpcomingStreamView.tsx';
import { CourseGridView } from './components/CourseGridView.tsx';
import { WeekCalendarView } from './components/WeekCalendarView.tsx';
import { CblSheetsView } from './components/CblSheetsView.tsx';
import { ClassSummaryView } from './components/ClassSummaryView.tsx';
import { AssignmentDrawer } from './components/AssignmentDrawer.tsx';
import {
  clearEncryptedCredentials,
  loadEncryptedCredentials,
  saveEncryptedCredentials,
  saveLastCanvasDomain,
  type SavedCanvasInput,
} from './utils/deviceVault.ts';

const LOCAL_DONE_STORAGE_KEY = 'coursestream_local_done_ids_v1';

function loadLocalDoneIds(): Set<string> {
  try {
    const raw = localStorage.getItem(LOCAL_DONE_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((v): v is string => typeof v === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function saveLocalDoneIds(ids: Set<string>): void {
  try {
    localStorage.setItem(LOCAL_DONE_STORAGE_KEY, JSON.stringify(Array.from(ids)));
  } catch {
    // Ignore storage quota errors
  }
}

export default function App() {
  const [initializing, setInitializing] = useState(true);
  const [workspace, setWorkspace] = useState<CanvasWorkspaceData | null>(null);
  const [activeView, setActiveView] = useState<WorkspaceView>('upcoming');
  const [statusTab, setStatusTab] = useState<TodoStatusTab>('assigned');
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [selectedAssignment, setSelectedAssignment] = useState<CanvasAssignment | null>(null);
  const [focusSubmitSection, setFocusSubmitSection] = useState(false);
  const [localDoneIds, setLocalDoneIds] = useState<Set<string>>(() => loadLocalDoneIds());

  const [isConnecting, setIsConnecting] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [logoutNotice, setLogoutNotice] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [showSwitchModal, setShowSwitchModal] = useState(false);

  const [cblData, setCblData] = useState<CblSheetsResponse | null>(null);
  const [isCblLoading, setIsCblLoading] = useState(false);
  const [cblError, setCblError] = useState<string | null>(null);

  // Kept in React memory only (never localStorage) as bearer fallback for cookie-restricted iframes
  const sessionTokenRef = useRef<string | null>(null);

  const authHeaders = useCallback((): HeadersInit => {
    const headers: Record<string, string> = {
      'X-Requested-With': 'XMLHttpRequest',
    };
    if (sessionTokenRef.current) {
      headers.Authorization = `Bearer ${sessionTokenRef.current}`;
    }
    return headers;
  }, []);

  const performConnect = useCallback(
    async (
      payload: SavedCanvasInput & { remember: boolean },
      options?: { silent?: boolean }
    ): Promise<boolean> => {
      const silent = Boolean(options?.silent);
      if (!silent) {
        setIsConnecting(true);
        setConnectError(null);
        setLogoutNotice(null);
      }
      try {
        const res = await fetch('/api/canvas/connect', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          credentials: 'include',
          body: JSON.stringify({
            mode: payload.mode,
            baseUrl: payload.baseUrl,
            accessToken: payload.accessToken,
            icsUrl: payload.icsUrl,
          }),
        });
        const json = (await res.json()) as {
          sessionToken?: string;
          data?: CanvasWorkspaceData;
          error?: string;
        };
        if (!res.ok || !json.data) {
          throw new Error(json.error || 'Unable to connect to Canvas.');
        }
        if (json.sessionToken) {
          sessionTokenRef.current = json.sessionToken;
        }
        saveLastCanvasDomain(payload.mode, payload.baseUrl);
        if (payload.remember) {
          await saveEncryptedCredentials({
            mode: payload.mode,
            baseUrl: payload.baseUrl,
            accessToken: payload.accessToken,
            icsUrl: payload.icsUrl,
          });
        } else {
          await clearEncryptedCredentials();
        }
        setWorkspace(json.data);
        setCblData(null);
        setLogoutNotice(null);
        if (!silent) {
          setSelectedCourseId(null);
          setShowSwitchModal(false);
          setActiveView('upcoming');
        }
        setSyncError(null);
        return true;
      } catch (err) {
        if (!silent) {
          setConnectError(err instanceof Error ? err.message : 'Unable to connect to Canvas.');
        }
        return false;
      } finally {
        if (!silent) {
          setIsConnecting(false);
        }
      }
    },
    []
  );

  const fetchCblData = useCallback(async () => {
    setIsCblLoading(true);
    setCblError(null);
    try {
      const res = await fetch('/api/canvas/cbl', {
        method: 'GET',
        headers: authHeaders(),
        credentials: 'include',
      });
      const json = (await res.json()) as { data?: CblSheetsResponse; error?: string };
      if (!res.ok || !json.data) {
        throw new Error(json.error || 'Could not load CBL grading sheets.');
      }
      setCblData(json.data);
    } catch (err) {
      setCblError(err instanceof Error ? err.message : 'Failed to load CBL grading sheets.');
    } finally {
      setIsCblLoading(false);
    }
  }, [authHeaders]);

  const syncFromCanvas = useCallback(async () => {
    setIsSyncing(true);
    setSyncError(null);
    try {
      const res = await fetch('/api/canvas/sync', {
        method: 'GET',
        headers: authHeaders(),
        credentials: 'include',
      });
      const json = (await res.json()) as { data?: CanvasWorkspaceData; error?: string };
      if (!res.ok || !json.data) {
        if (res.status === 401) {
          const saved = await loadEncryptedCredentials();
          if (saved) {
            const restored = await performConnect({ ...saved, remember: true }, { silent: true });
            if (restored) return;
          }
          setWorkspace(null);
          return;
        }
        throw new Error(json.error || 'Could not sync with Canvas.');
      }
      setWorkspace(json.data);
      if (activeView === 'cbl') {
        void fetchCblData();
      }
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Failed to sync with Canvas.');
    } finally {
      setIsSyncing(false);
    }
  }, [authHeaders, performConnect, activeView, fetchCblData]);

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      try {
        const res = await fetch('/api/canvas/status', {
          method: 'GET',
          credentials: 'include',
        });
        const status = (await res.json()) as CanvasStatusResponse;
        if (!active) return;
        if (status.connected) {
          await syncFromCanvas();
        } else {
          const saved = await loadEncryptedCredentials();
          if (saved && active) {
            await performConnect({ ...saved, remember: true }, { silent: true });
          }
        }
      } catch {
        // Stay on onboarding view
      } finally {
        if (active) setInitializing(false);
      }
    }
    bootstrap();
    return () => {
      active = false;
    };
  }, [syncFromCanvas, performConnect]);

  async function handleConnect(payload: {
    mode: CanvasConnectionMode;
    baseUrl?: string;
    accessToken?: string;
    icsUrl?: string;
    remember: boolean;
  }) {
    await performConnect(payload, { silent: false });
  }

  async function handleLogout() {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      await fetch('/api/canvas/disconnect', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
      });
    } catch {
      // Ignore network issues on local logout
    } finally {
      await clearEncryptedCredentials();
      sessionTokenRef.current = null;
      setWorkspace(null);
      setCblData(null);
      setCblError(null);
      setSelectedCourseId(null);
      setSelectedAssignment(null);
      setFocusSubmitSection(false);
      setShowSwitchModal(false);
      setActiveView('upcoming');
      setStatusTab('assigned');
      setSyncError(null);
      setConnectError(null);
      setLogoutNotice('You have been logged out and your saved Canvas credentials on this device were cleared.');
      setIsLoggingOut(false);
    }
  }

  function handleToggleLocalDone(assignmentId: string) {
    setLocalDoneIds((prev) => {
      const next = new Set(prev);
      if (next.has(assignmentId)) {
        next.delete(assignmentId);
      } else {
        next.add(assignmentId);
      }
      saveLocalDoneIds(next);
      return next;
    });
  }

  function handleSubmissionSuccess(result: SubmitAssignmentResult) {
    setWorkspace((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        assignments: prev.assignments.map((item) =>
          item.id === result.assignmentId
            ? {
                ...item,
                status: result.status,
                submittedAt: result.submittedAt,
                isLate: result.isLate,
                isMissing: false,
              }
            : item
        ),
      };
    });
    setSelectedAssignment((prev) =>
      prev && prev.id === result.assignmentId
        ? {
            ...prev,
            status: result.status,
            submittedAt: result.submittedAt,
            isLate: result.isLate,
            isMissing: false,
          }
        : prev
    );
  }

  function handleSelectView(view: WorkspaceView) {
    setActiveView(view);
    if (view === 'missing') {
      setStatusTab('missing');
    } else if (view === 'upcoming' && statusTab === 'missing') {
      setStatusTab('assigned');
    } else if (
      (view === 'cbl' || view === 'summary') &&
      workspace?.mode === 'token' &&
      !cblData &&
      !isCblLoading
    ) {
      void fetchCblData();
    }
  }

  const { counts, openCountByCourse, totalOpenCount } = useMemo(() => {
    const assignments = workspace?.assignments ?? [];
    let assigned = 0;
    let pastDue = 0;
    let missing = 0;
    let done = 0;
    const perCourse: Record<string, number> = {};
    let totalOpen = 0;

    for (const item of assignments) {
      const matchesCourse = !selectedCourseId || item.courseId === selectedCourseId;
      const isDone =
        item.status === 'submitted' || item.status === 'graded' || localDoneIds.has(item.id);

      if (!isDone) {
        perCourse[item.courseId] = (perCourse[item.courseId] ?? 0) + 1;
        totalOpen += 1;
      }

      if (!matchesCourse) continue;
      if (isDone) {
        done += 1;
      } else if (item.status === 'missing') {
        missing += 1;
      } else if (item.status === 'past_due') {
        pastDue += 1;
      } else {
        assigned += 1;
      }
    }

    return {
      counts: { assigned, pastDue, missing, done },
      openCountByCourse: perCourse,
      totalOpenCount: totalOpen,
    };
  }, [workspace, selectedCourseId, localDoneIds]);

  const globalMissingCount = useMemo(() => {
    if (!workspace) return 0;
    return workspace.assignments.filter((item) => {
      const isDone =
        item.status === 'submitted' || item.status === 'graded' || localDoneIds.has(item.id);
      return !isDone && item.status === 'missing';
    }).length;
  }, [workspace, localDoneIds]);

  return (
    <div className="min-h-screen bg-[#f8f9fa] text-slate-900 flex flex-col">
      <TopBar
        connected={Boolean(workspace)}
        activeView={activeView}
        onSelectView={handleSelectView}
        onPrimaryAction={() => {
          if (workspace) {
            void syncFromCanvas();
          } else {
            const target =
              document.getElementById('canvas-ics-input') ??
              document.getElementById('canvas-domain-input');
            target?.focus();
          }
        }}
        onLogout={() => void handleLogout()}
        isSyncing={isSyncing}
        isLoggingOut={isLoggingOut}
        missingCount={globalMissingCount}
      />

      {initializing ? (
        <main className="max-w-[960px] w-full mx-auto px-4 sm:px-6 py-8 space-y-4">
          <div className="h-10 w-64 bg-slate-200/80 rounded-lg animate-pulse" />
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="px-5 py-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 flex-1">
                  <div className="w-9 h-9 rounded-lg bg-slate-200/70 animate-pulse" />
                  <div className="space-y-2 flex-1 max-w-md">
                    <div className="h-4 w-3/4 bg-slate-200/80 rounded animate-pulse" />
                    <div className="h-3 w-1/2 bg-slate-200/60 rounded animate-pulse" />
                  </div>
                </div>
                <div className="h-4 w-24 bg-slate-200/70 rounded animate-pulse" />
              </div>
            ))}
          </div>
        </main>
      ) : !workspace ? (
        <ConnectCanvasView
          onConnect={handleConnect}
          isConnecting={isConnecting}
          errorMessage={connectError}
          noticeMessage={logoutNotice}
        />
      ) : (
        <div className="flex-1 flex max-w-[1440px] w-full mx-auto">
          <CourseSidebar
            courses={workspace.courses}
            selectedCourseId={selectedCourseId}
            onSelectCourse={(courseId) => {
              setSelectedCourseId(courseId);
              if (activeView === 'classes') {
                setActiveView('upcoming');
              }
            }}
            openCountByCourse={openCountByCourse}
            totalOpenCount={totalOpenCount}
            user={workspace.user}
            mode={workspace.mode}
            onSwitchAccount={() => {
              setConnectError(null);
              setShowSwitchModal(true);
            }}
            onDisconnect={() => void handleLogout()}
            isLoggingOut={isLoggingOut}
          />

          <main className="flex-1 min-w-0">
            {syncError && (
              <div className="max-w-[960px] mx-auto px-4 sm:px-6 pt-5">
                <div
                  role="alert"
                  className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 flex items-center justify-between gap-4"
                >
                  <span>{syncError}</span>
                  <button
                    type="button"
                    onClick={() => void syncFromCanvas()}
                    className="text-xs font-semibold underline shrink-0"
                  >
                    Retry
                  </button>
                </div>
              </div>
            )}

            {/* Mobile Account Strip */}
            <div className="lg:hidden px-4 pt-4 flex items-center justify-between gap-2 text-xs text-slate-600">
              <span className="truncate">
                {workspace.user.name} · {workspace.user.institutionHost}
              </span>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setConnectError(null);
                    setShowSwitchModal(true);
                  }}
                  className="font-medium text-blue-700"
                >
                  Switch
                </button>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  disabled={isLoggingOut}
                  className="font-medium text-slate-500 hover:text-red-700 disabled:opacity-60"
                >
                  {isLoggingOut ? 'Logging out...' : 'Log out'}
                </button>
              </div>
            </div>

            {(activeView === 'upcoming' || activeView === 'missing') && (
              <UpcomingStreamView
                assignments={workspace.assignments}
                courses={workspace.courses}
                connectionMode={workspace.mode}
                selectedCourseId={selectedCourseId}
                onSelectCourse={setSelectedCourseId}
                statusTab={statusTab}
                onChangeStatusTab={(tab) => {
                  setStatusTab(tab);
                  if (tab === 'missing') setActiveView('missing');
                  else if (activeView === 'missing') setActiveView('upcoming');
                }}
                localDoneIds={localDoneIds}
                onToggleLocalDone={handleToggleLocalDone}
                onOpenAssignment={(item) => {
                  setFocusSubmitSection(false);
                  setSelectedAssignment(item);
                }}
                onOpenTurnIn={(item) => {
                  setFocusSubmitSection(true);
                  setSelectedAssignment(item);
                }}
                onSwitchAccount={() => {
                  setConnectError(null);
                  setShowSwitchModal(true);
                }}
                counts={counts}
              />
            )}

            {activeView === 'classes' && (
              <CourseGridView
                courses={workspace.courses}
                assignments={workspace.assignments}
                localDoneIds={localDoneIds}
                onSelectCourseWork={(courseId) => {
                  setSelectedCourseId(courseId);
                  setStatusTab('assigned');
                  setActiveView('upcoming');
                }}
                onOpenAssignment={setSelectedAssignment}
              />
            )}

            {activeView === 'calendar' && (
              <WeekCalendarView
                assignments={workspace.assignments}
                selectedCourseId={selectedCourseId}
                localDoneIds={localDoneIds}
                onOpenAssignment={(item) => {
                  setFocusSubmitSection(false);
                  setSelectedAssignment(item);
                }}
              />
            )}

            {activeView === 'summary' && (
              <ClassSummaryView
                courses={workspace.courses}
                assignments={workspace.assignments}
                cblData={cblData}
                connectionMode={workspace.mode}
                localDoneIds={localDoneIds}
                onOpenAssignment={(item) => {
                  setFocusSubmitSection(false);
                  setSelectedAssignment(item);
                }}
                onOpenTurnIn={(item) => {
                  setFocusSubmitSection(true);
                  setSelectedAssignment(item);
                }}
                onOpenCblForCourse={(courseId) => {
                  setSelectedCourseId(courseId);
                  setActiveView('cbl');
                  if (workspace.mode === 'token' && !cblData && !isCblLoading) {
                    void fetchCblData();
                  }
                }}
                onSwitchAccount={() => {
                  setConnectError(null);
                  setShowSwitchModal(true);
                }}
              />
            )}

            {activeView === 'cbl' && (
              <CblSheetsView
                courses={workspace.courses}
                assignments={workspace.assignments}
                connectionMode={workspace.mode}
                institutionHost={workspace.user.institutionHost}
                selectedCourseId={selectedCourseId}
                onSelectCourse={setSelectedCourseId}
                cblData={cblData}
                isLoading={isCblLoading}
                errorMessage={cblError}
                onRefresh={() => void fetchCblData()}
                onSwitchAccount={() => {
                  setConnectError(null);
                  setShowSwitchModal(true);
                }}
              />
            )}
          </main>
        </div>
      )}

      {/* Switch Canvas Account Modal */}
      {showSwitchModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Switch Canvas account"
        >
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setShowSwitchModal(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-lg">
            <ConnectCanvasView
              isModal
              onCancel={() => setShowSwitchModal(false)}
              onConnect={handleConnect}
              isConnecting={isConnecting}
              errorMessage={connectError}
            />
          </div>
        </div>
      )}

      <AssignmentDrawer
        assignment={selectedAssignment}
        connectionMode={workspace?.mode}
        isLocalDone={selectedAssignment ? localDoneIds.has(selectedAssignment.id) : false}
        onToggleLocalDone={handleToggleLocalDone}
        onClose={() => {
          setSelectedAssignment(null);
          setFocusSubmitSection(false);
        }}
        getAuthHeaders={authHeaders}
        onSubmissionSuccess={handleSubmissionSuccess}
        onSwitchAccount={() => {
          setConnectError(null);
          setShowSwitchModal(true);
        }}
        focusSubmitSection={focusSubmitSection}
      />
    </div>
  );
}
