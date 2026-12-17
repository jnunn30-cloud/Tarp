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
import { CourseDetailView } from './components/CourseDetailView.tsx';
import { NotificationsView } from './components/NotificationsView.tsx';
import { WeekCalendarView } from './components/WeekCalendarView.tsx';
import { CblSheetsView } from './components/CblSheetsView.tsx';
import { ClassSummaryView } from './components/ClassSummaryView.tsx';
import { CommandCenterView } from './components/CommandCenterView.tsx';
import { TodoPlannerView } from './components/TodoPlannerView.tsx';
import { PersonalizationView } from './components/PersonalizationView.tsx';
import { AiTutorView } from './components/AiTutorView.tsx';
import { WorkGraderView } from './components/WorkGraderView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { AssignmentDrawer } from './components/AssignmentDrawer.tsx';
import { ExtensionEmailModal } from './components/ExtensionEmailModal.tsx';
import {
  clearEncryptedCredentials,
  loadEncryptedCredentials,
  saveEncryptedCredentials,
  saveLastCanvasDomain,
  type SavedCanvasInput,
} from './utils/deviceVault.ts';
import {
  DEFAULT_PERSONALIZATION_SETTINGS,
  THEMES,
  applyThemeToDocument,
  isHexDark,
  loadPersonalization,
  savePersonalization,
  type PersonalizationSettings,
} from './utils/themeManager.ts';
import {
  clearCustomBackgroundImage,
  loadCustomBackgroundImage,
  processAndSaveBackgroundImage,
  type StoredBackgroundImage,
} from './utils/backgroundVault.ts';
import {
  loadTeacherContacts,
  saveTeacherContacts,
  type TeacherContact,
} from './utils/teacherContacts.ts';
import {
  fetchTeacherGmailMessages,
  initGmailAuth,
  signInWithGoogleForGmail,
  signOutGmail,
  type GmailAuthState,
  type TeacherGmailMessage,
} from './utils/gmailClient.ts';
import {
  clearNotificationStorage,
  loadDismissedNotificationIds,
  loadGradedEvents,
  loadReadNotificationIds,
  reconcileGradedNotifications,
  saveDismissedNotificationIds,
  saveReadNotificationIds,
  type GradedAssignmentEvent,
} from './utils/notificationsStore.ts';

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
  const [personalization, setPersonalization] = useState<PersonalizationSettings>(() => {
    const loaded = loadPersonalization();
    applyThemeToDocument(loaded, false);
    return loaded;
  });
  const [customBgImage, setCustomBgImage] = useState<StoredBackgroundImage | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [workspace, setWorkspace] = useState<CanvasWorkspaceData | null>(null);
  const [activeView, setActiveView] = useState<WorkspaceView>(() => loadPersonalization().defaultHomeView);
  const [statusTab, setStatusTab] = useState<TodoStatusTab>('assigned');
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [selectedAssignment, setSelectedAssignment] = useState<CanvasAssignment | null>(null);
  const [tutorAssignmentId, setTutorAssignmentId] = useState<string | null>(null);
  const [graderAssignmentId, setGraderAssignmentId] = useState<string | null>(null);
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

  const [teacherContacts, setTeacherContacts] = useState<Record<string, TeacherContact>>(() =>
    loadTeacherContacts()
  );
  const [gmailAuth, setGmailAuth] = useState<GmailAuthState>({
    signedIn: false,
    email: null,
    displayName: null,
  });
  const [isSigningInGmail, setIsSigningInGmail] = useState(false);
  const [gmailAuthError, setGmailAuthError] = useState<string | null>(null);
  const [extensionAssignment, setExtensionAssignment] = useState<CanvasAssignment | null>(null);

  const [gradedEvents, setGradedEvents] = useState<GradedAssignmentEvent[]>(() =>
    loadGradedEvents()
  );
  const [teacherEmails, setTeacherEmails] = useState<TeacherGmailMessage[]>([]);
  const [readNotificationIds, setReadNotificationIds] = useState<Set<string>>(() =>
    loadReadNotificationIds()
  );
  const [dismissedNotificationIds, setDismissedNotificationIds] = useState<Set<string>>(() =>
    loadDismissedNotificationIds()
  );
  const [isCheckingNotifications, setIsCheckingNotifications] = useState(false);
  const [notificationsCheckedAt, setNotificationsCheckedAt] = useState<string | null>(null);
  const [gmailNotifError, setGmailNotifError] = useState<string | null>(null);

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
      options?: { silent?: boolean; stayOnCurrentView?: boolean }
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
          if (!options?.stayOnCurrentView) {
            setActiveView(personalization.defaultHomeView);
          }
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
    [personalization.defaultHomeView]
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

  const syncFromCanvas = useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = Boolean(options?.silent);
      if (!silent) {
        setIsSyncing(true);
        setSyncError(null);
      }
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
            if (!silent) {
              setWorkspace(null);
            }
            return;
          }
          throw new Error(json.error || 'Could not sync with Canvas.');
        }
        setWorkspace(json.data);
        if (
          !silent &&
          (activeView === 'cbl' ||
            activeView === 'command' ||
            activeView === 'summary' ||
            activeView === 'course' ||
            activeView === 'classes')
        ) {
          if (json.data.mode === 'token') {
            void fetchCblData();
          }
        }
      } catch (err) {
        if (!silent) {
          setSyncError(err instanceof Error ? err.message : 'Failed to sync with Canvas.');
        }
      } finally {
        if (!silent) {
          setIsSyncing(false);
        }
      }
    },
    [authHeaders, performConnect, activeView, fetchCblData]
  );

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
      setTutorAssignmentId(null);
      setGraderAssignmentId(null);
      setFocusSubmitSection(false);
      setShowSwitchModal(false);
      setActiveView('command');
      setStatusTab('assigned');
      clearNotificationStorage();
      setGradedEvents([]);
      setTeacherEmails([]);
      setReadNotificationIds(new Set());
      setDismissedNotificationIds(new Set());
      setNotificationsCheckedAt(null);
      setGmailNotifError(null);
      setSyncError(null);
      setConnectError(null);
      setLogoutNotice('You have been logged out and your saved Canvas credentials on this device were cleared.');
      setIsLoggingOut(false);
    }
  }

  useEffect(() => {
    let mounted = true;
    void loadCustomBackgroundImage().then((stored) => {
      if (mounted && stored) {
        setCustomBgImage(stored);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const unsubscribe = initGmailAuth((nextState) => {
      setGmailAuth(nextState);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    applyThemeToDocument(personalization, Boolean(customBgImage));
    savePersonalization(personalization);
  }, [personalization, customBgImage]);

  function handleSaveTeacherContact(courseId: string, contact: TeacherContact) {
    setTeacherContacts((prev) => {
      const next = { ...prev };
      if (!contact.email.trim() && !contact.teacherName.trim()) {
        delete next[courseId];
      } else {
        next[courseId] = {
          teacherName: contact.teacherName.trim(),
          email: contact.email.trim(),
        };
      }
      saveTeacherContacts(next);
      return next;
    });
  }

  async function handleSignInGmail() {
    setIsSigningInGmail(true);
    setGmailAuthError(null);
    setGmailNotifError(null);
    try {
      const state = await signInWithGoogleForGmail();
      setGmailAuth(state);
    } catch (err) {
      setGmailAuthError(
        err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.'
      );
    } finally {
      setIsSigningInGmail(false);
    }
  }

  async function handleSignOutGmail() {
    setGmailAuthError(null);
    setGmailNotifError(null);
    setTeacherEmails([]);
    await signOutGmail();
    setGmailAuth({ signedIn: false, email: null, displayName: null });
  }

  useEffect(() => {
    if (!workspace) return;
    if (workspace.mode === 'token') {
      const updated = reconcileGradedNotifications(workspace.assignments);
      setGradedEvents(updated);
    } else {
      setGradedEvents([]);
    }
    setNotificationsCheckedAt(workspace.syncedAt);
  }, [workspace]);

  const checkTeacherEmails = useCallback(async () => {
    if (!workspace || !gmailAuth.signedIn) {
      setTeacherEmails([]);
      return;
    }
    try {
      const messages = await fetchTeacherGmailMessages({
        courses: workspace.courses,
        teacherContacts,
        userEmail: gmailAuth.email,
      });
      setTeacherEmails(messages);
      setGmailNotifError(null);
      setNotificationsCheckedAt(new Date().toISOString());
    } catch (err) {
      setGmailNotifError(
        err instanceof Error ? err.message : 'Could not check Gmail for teacher emails.'
      );
    }
  }, [workspace, gmailAuth.signedIn, gmailAuth.email, teacherContacts]);

  useEffect(() => {
    if (workspace && gmailAuth.signedIn) {
      void checkTeacherEmails();
    } else if (!gmailAuth.signedIn) {
      setTeacherEmails([]);
    }
  }, [workspace?.syncedAt, gmailAuth.signedIn, checkTeacherEmails]);

  useEffect(() => {
    if (!workspace) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void syncFromCanvas({ silent: true });
      if (gmailAuth.signedIn) {
        void checkTeacherEmails();
      }
    }, 180_000);
    return () => window.clearInterval(interval);
  }, [workspace, gmailAuth.signedIn, syncFromCanvas, checkTeacherEmails]);

  async function handleCheckNotificationsNow() {
    setIsCheckingNotifications(true);
    try {
      await Promise.all([
        syncFromCanvas({ silent: true }),
        gmailAuth.signedIn ? checkTeacherEmails() : Promise.resolve(),
      ]);
      setNotificationsCheckedAt(new Date().toISOString());
    } finally {
      setIsCheckingNotifications(false);
    }
  }

  function handleMarkNotificationRead(id: string) {
    setReadNotificationIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      saveReadNotificationIds(next);
      return next;
    });
  }

  function handleMarkAllNotificationsRead(ids: string[]) {
    if (ids.length === 0) return;
    setReadNotificationIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        next.add(id);
      }
      saveReadNotificationIds(next);
      return next;
    });
  }

  function handleDismissNotification(id: string) {
    setDismissedNotificationIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      saveDismissedNotificationIds(next);
      return next;
    });
  }

  function handleUpdatePersonalization(patch: Partial<PersonalizationSettings>) {
    setPersonalization((prev) => ({ ...prev, ...patch }));
  }

  function handleResetPersonalization() {
    setPersonalization(DEFAULT_PERSONALIZATION_SETTINGS);
    setCustomBgImage(null);
    void clearCustomBackgroundImage();
  }

  async function handleUploadBackgroundImage(file: File) {
    const saved = await processAndSaveBackgroundImage(file);
    setCustomBgImage(saved);
  }

  async function handleClearBackgroundImage() {
    setCustomBgImage(null);
    await clearCustomBackgroundImage();
  }

  function handleClearLocalDone() {
    const empty = new Set<string>();
    setLocalDoneIds(empty);
    saveLocalDoneIds(empty);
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
                isIncomplete: false,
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
            isIncomplete: false,
          }
        : prev
    );
  }

  useEffect(() => {
    if (
      workspace?.mode === 'token' &&
      (activeView === 'command' ||
        activeView === 'summary' ||
        activeView === 'cbl' ||
        activeView === 'course' ||
        activeView === 'classes') &&
      !cblData &&
      !isCblLoading &&
      !cblError
    ) {
      void fetchCblData();
    }
  }, [workspace?.mode, activeView, cblData, isCblLoading, cblError, fetchCblData]);

  function handleSelectView(view: WorkspaceView) {
    setActiveView(view);
    if (view === 'missing') {
      setStatusTab('missing');
    } else if (view === 'upcoming' && statusTab === 'missing') {
      setStatusTab('assigned');
    } else if (
      (view === 'cbl' ||
        view === 'summary' ||
        view === 'command' ||
        view === 'course' ||
        view === 'classes') &&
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

  const unreadNotificationsCount = useMemo(() => {
    if (!workspace) return 0;
    let count = 0;
    for (const ev of gradedEvents) {
      if (!dismissedNotificationIds.has(ev.id) && !readNotificationIds.has(ev.id)) {
        count += 1;
      }
    }
    for (const msg of teacherEmails) {
      const notifId = `email:${msg.id}`;
      if (
        !dismissedNotificationIds.has(notifId) &&
        !readNotificationIds.has(notifId) &&
        msg.isUnreadInGmail
      ) {
        count += 1;
      }
    }
    return count;
  }, [workspace, gradedEvents, teacherEmails, readNotificationIds, dismissedNotificationIds]);

  const activeThemeDef = THEMES.find((t) => t.id === personalization.themeId) ?? THEMES[0];
  const effectiveSurfaceForScrim =
    personalization.customPalette?.surface ??
    personalization.customPalette?.bg ??
    activeThemeDef.preview.surface;
  const isBackdropDark = isHexDark(effectiveSurfaceForScrim);
  const backdropScrimColor = isBackdropDark
    ? `rgba(6, 10, 20, ${personalization.backgroundOverlayOpacity / 100})`
    : `rgba(255, 255, 255, ${personalization.backgroundOverlayOpacity / 100})`;

  return (
    <div className="min-h-screen tarp-canvas-bg flex flex-col relative">
      {customBgImage && (
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none z-0 overflow-hidden"
        >
          <div
            className="absolute -inset-6"
            style={{
              backgroundImage: `url(${customBgImage.dataUrl})`,
              backgroundSize:
                personalization.backgroundImageFit === 'tile'
                  ? '280px'
                  : personalization.backgroundImageFit,
              backgroundPosition: 'center',
              backgroundRepeat:
                personalization.backgroundImageFit === 'tile' ? 'repeat' : 'no-repeat',
              filter:
                personalization.backgroundBlurPx > 0
                  ? `blur(${personalization.backgroundBlurPx}px)`
                  : undefined,
            }}
          />
          <div
            className="absolute inset-0"
            style={{ backgroundColor: backdropScrimColor }}
          />
        </div>
      )}

      <TopBar
        connected={Boolean(workspace)}
        activeView={activeView}
        onSelectView={handleSelectView}
        onPrimaryAction={() => {
          if (workspace) {
            void syncFromCanvas();
          } else {
            if (
              activeView === 'personalize' ||
              activeView === 'todo' ||
              activeView === 'tutor' ||
              activeView === 'grader' ||
              activeView === 'settings'
            ) {
              setActiveView('command');
            }
            requestAnimationFrame(() => {
              const target =
                document.getElementById('canvas-ics-input') ??
                document.getElementById('canvas-domain-input');
              target?.focus();
            });
          }
        }}
        onLogout={() => void handleLogout()}
        isSyncing={isSyncing}
        isLoggingOut={isLoggingOut}
        missingCount={globalMissingCount}
        unreadNotificationsCount={unreadNotificationsCount}
      />

      {initializing ? (
        <main className="relative z-10 max-w-[960px] w-full mx-auto px-4 sm:px-6 py-8 space-y-4">
          <div className="h-10 w-64 bg-[var(--tarp-surface-strong)] rounded-lg animate-pulse" />
          <div className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl divide-y divide-[var(--tarp-border-subtle)]">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="px-5 py-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 flex-1">
                  <div className="w-9 h-9 rounded-lg bg-[var(--tarp-surface-strong)] animate-pulse" />
                  <div className="space-y-2 flex-1 max-w-md">
                    <div className="h-4 w-3/4 bg-[var(--tarp-surface-strong)] rounded animate-pulse" />
                    <div className="h-3 w-1/2 bg-[var(--tarp-surface-muted)] rounded animate-pulse" />
                  </div>
                </div>
                <div className="h-4 w-24 bg-[var(--tarp-surface-strong)] rounded animate-pulse" />
              </div>
            ))}
          </div>
        </main>
      ) : !workspace ? (
        activeView === 'personalize' ? (
          <main className="relative z-10 flex-1 min-w-0">
            <PersonalizationView
              settings={personalization}
              onUpdateSettings={handleUpdatePersonalization}
              onResetDefaults={handleResetPersonalization}
              backgroundImage={customBgImage}
              onUploadBackgroundImage={handleUploadBackgroundImage}
              onClearBackgroundImage={handleClearBackgroundImage}
            />
          </main>
        ) : activeView === 'todo' ? (
          <main className="relative z-10 flex-1 min-w-0">
            <TodoPlannerView
              connected={false}
              courses={[]}
              assignments={[]}
              localDoneIds={localDoneIds}
              onToggleLocalDone={handleToggleLocalDone}
              onOpenAssignment={() => {}}
              onAskTutor={() => setActiveView('tutor')}
            />
          </main>
        ) : activeView === 'tutor' ? (
          <main className="relative z-10 flex-1 min-w-0">
            <AiTutorView
              courses={[]}
              assignments={[]}
              selectedAssignmentId={null}
              onSelectAssignmentId={() => {}}
              connected={false}
              defaultEngine={personalization.tutorEngine}
              defaultModelSize={personalization.tutorModelSize}
              defaultMode={personalization.tutorHelpMode}
            />
          </main>
        ) : activeView === 'grader' ? (
          <main className="relative z-10 flex-1 min-w-0">
            <WorkGraderView
              assignments={[]}
              selectedAssignmentId={null}
              onSelectAssignmentId={() => {}}
              connected={false}
              onAskTutor={() => setActiveView('tutor')}
            />
          </main>
        ) : activeView === 'settings' ? (
          <main className="relative z-10 flex-1 min-w-0">
            <SettingsView
              workspace={null}
              settings={personalization}
              onUpdateSettings={handleUpdatePersonalization}
              onResetDefaults={handleResetPersonalization}
              onConnectCanvas={(payload) =>
                performConnect(payload, { silent: false, stayOnCurrentView: true })
              }
              isConnecting={isConnecting}
              connectError={connectError}
              onSyncCanvas={() => void syncFromCanvas()}
              isSyncing={isSyncing}
              onLogout={() => void handleLogout()}
              isLoggingOut={isLoggingOut}
              localDoneCount={localDoneIds.size}
              onClearLocalDone={handleClearLocalDone}
              onClearSavedDeviceVault={clearEncryptedCredentials}
              onOpenPersonalize={() => setActiveView('personalize')}
              gmailAuth={gmailAuth}
              isSigningInGmail={isSigningInGmail}
              gmailAuthError={gmailAuthError}
              onSignInGmail={handleSignInGmail}
              onSignOutGmail={handleSignOutGmail}
              teacherContacts={teacherContacts}
              onSaveTeacherContact={handleSaveTeacherContact}
            />
          </main>
        ) : (
          <div className="relative z-10 flex-1 flex flex-col">
            <ConnectCanvasView
              onConnect={handleConnect}
              isConnecting={isConnecting}
              errorMessage={connectError}
              noticeMessage={logoutNotice}
            />
          </div>
        )
      ) : (
        <div className="relative z-10 flex-1 flex max-w-[1440px] w-full mx-auto">
          <CourseSidebar
            courses={workspace.courses}
            selectedCourseId={selectedCourseId}
            onSelectCourse={(courseId) => {
              setSelectedCourseId(courseId);
              if (courseId) {
                handleSelectView('course');
              } else if (activeView === 'course') {
                handleSelectView('classes');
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
                  className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-sm text-red-800 dark:text-red-300 flex items-center justify-between gap-4"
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
            <div className="lg:hidden px-4 pt-4 flex items-center justify-between gap-2 text-xs text-[var(--tarp-text-muted)]">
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
                  className="font-medium text-[var(--tarp-accent-text)]"
                >
                  Switch
                </button>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  disabled={isLoggingOut}
                  className="font-medium text-[var(--tarp-text-muted)] hover:text-red-600 dark:hover:text-red-400 disabled:opacity-60"
                >
                  {isLoggingOut ? 'Logging out...' : 'Log out'}
                </button>
              </div>
            </div>

            {activeView === 'command' && (
              <CommandCenterView
                user={workspace.user}
                customNickname={personalization.customNickname}
                syncedAt={workspace.syncedAt}
                connectionMode={workspace.mode}
                courses={workspace.courses}
                assignments={workspace.assignments}
                cblData={cblData}
                selectedCourseId={selectedCourseId}
                onClearCourseFilter={() => setSelectedCourseId(null)}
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
                onNavigate={(view, options) => {
                  if (options && 'courseId' in options) {
                    setSelectedCourseId(options.courseId ?? null);
                  }
                  if (options?.statusTab) {
                    setStatusTab(options.statusTab);
                  }
                  handleSelectView(view);
                }}
                onSwitchAccount={() => {
                  setConnectError(null);
                  setShowSwitchModal(true);
                }}
              />
            )}

            {activeView === 'todo' && (
              <TodoPlannerView
                connected
                courses={workspace.courses}
                assignments={workspace.assignments}
                localDoneIds={localDoneIds}
                onToggleLocalDone={handleToggleLocalDone}
                onOpenAssignment={(item) => {
                  setFocusSubmitSection(false);
                  setSelectedAssignment(item);
                }}
                onAskTutor={(item) => {
                  setTutorAssignmentId(item.id);
                  setActiveView('tutor');
                }}
              />
            )}

            {activeView === 'personalize' && (
              <PersonalizationView
                settings={personalization}
                onUpdateSettings={handleUpdatePersonalization}
                onResetDefaults={handleResetPersonalization}
                backgroundImage={customBgImage}
                onUploadBackgroundImage={handleUploadBackgroundImage}
                onClearBackgroundImage={handleClearBackgroundImage}
              />
            )}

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
                cblData={cblData}
                localDoneIds={localDoneIds}
                teacherContacts={teacherContacts}
                onSaveTeacherContact={handleSaveTeacherContact}
                onSelectCourseWork={(courseId) => {
                  setSelectedCourseId(courseId);
                  handleSelectView('course');
                }}
                onOpenAssignment={setSelectedAssignment}
              />
            )}

            {activeView === 'course' &&
              (() => {
                const activeCourse =
                  workspace.courses.find((c) => c.id === selectedCourseId) ??
                  workspace.courses[0];
                if (!activeCourse) {
                  return (
                    <CourseGridView
                      courses={workspace.courses}
                      assignments={workspace.assignments}
                      cblData={cblData}
                      localDoneIds={localDoneIds}
                      teacherContacts={teacherContacts}
                      onSaveTeacherContact={handleSaveTeacherContact}
                      onSelectCourseWork={(courseId) => {
                        setSelectedCourseId(courseId);
                        handleSelectView('course');
                      }}
                      onOpenAssignment={setSelectedAssignment}
                    />
                  );
                }
                const courseCblSheet = cblData?.courses.find(
                  (c) => c.courseId === activeCourse.id
                );
                return (
                  <CourseDetailView
                    course={activeCourse}
                    courses={workspace.courses}
                    assignments={workspace.assignments}
                    cblSheet={courseCblSheet}
                    connectionMode={workspace.mode}
                    localDoneIds={localDoneIds}
                    teacherContact={teacherContacts[activeCourse.id]}
                    onSaveTeacherContact={handleSaveTeacherContact}
                    onSelectCourse={(courseId) => {
                      setSelectedCourseId(courseId);
                      handleSelectView('course');
                    }}
                    onBackToClasses={() => {
                      setSelectedCourseId(null);
                      handleSelectView('classes');
                    }}
                    onToggleLocalDone={handleToggleLocalDone}
                    onOpenAssignment={(item) => {
                      setFocusSubmitSection(false);
                      setSelectedAssignment(item);
                    }}
                    onOpenTurnIn={(item) => {
                      setFocusSubmitSection(true);
                      setSelectedAssignment(item);
                    }}
                    onAskTutor={(item) => {
                      setTutorAssignmentId(item.id);
                      setActiveView('tutor');
                    }}
                    onOpenCblSheet={(courseId) => {
                      setSelectedCourseId(courseId);
                      handleSelectView('cbl');
                    }}
                  />
                );
              })()}

            {activeView === 'notifications' && (
              <NotificationsView
                connectionMode={workspace.mode}
                courses={workspace.courses}
                assignments={workspace.assignments}
                gradedEvents={gradedEvents}
                teacherEmails={teacherEmails}
                readIds={readNotificationIds}
                dismissedIds={dismissedNotificationIds}
                onMarkRead={handleMarkNotificationRead}
                onMarkAllRead={handleMarkAllNotificationsRead}
                onDismiss={handleDismissNotification}
                onOpenAssignment={(item) => {
                  setFocusSubmitSection(false);
                  setSelectedAssignment(item);
                }}
                onOpenCourse={(courseId) => {
                  setSelectedCourseId(courseId);
                  handleSelectView('course');
                }}
                onCheckNow={handleCheckNotificationsNow}
                isChecking={isCheckingNotifications}
                lastCheckedAt={notificationsCheckedAt}
                gmailAuth={gmailAuth}
                isSigningInGmail={isSigningInGmail}
                gmailError={gmailNotifError || gmailAuthError}
                onSignInGmail={handleSignInGmail}
                teacherContacts={teacherContacts}
                onOpenSettings={() => handleSelectView('settings')}
                onSwitchCanvasAccount={() => {
                  setConnectError(null);
                  setShowSwitchModal(true);
                }}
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
                onOpenCourse={(courseId) => {
                  setSelectedCourseId(courseId);
                  handleSelectView('course');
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

            {activeView === 'tutor' && (
              <AiTutorView
                courses={workspace.courses}
                assignments={workspace.assignments}
                selectedAssignmentId={tutorAssignmentId}
                onSelectAssignmentId={setTutorAssignmentId}
                connected
                defaultEngine={personalization.tutorEngine}
                defaultModelSize={personalization.tutorModelSize}
                defaultMode={personalization.tutorHelpMode}
              />
            )}

            {activeView === 'grader' && (
              <WorkGraderView
                assignments={workspace.assignments}
                selectedAssignmentId={graderAssignmentId}
                onSelectAssignmentId={setGraderAssignmentId}
                connected
                onAskTutor={(assignmentId) => {
                  setTutorAssignmentId(assignmentId);
                  setActiveView('tutor');
                }}
                onOpenAssignment={(item) => {
                  setFocusSubmitSection(false);
                  setSelectedAssignment(item);
                }}
              />
            )}

            {activeView === 'settings' && (
              <SettingsView
                workspace={workspace}
                settings={personalization}
                onUpdateSettings={handleUpdatePersonalization}
                onResetDefaults={handleResetPersonalization}
                onConnectCanvas={(payload) =>
                  performConnect(payload, { silent: false, stayOnCurrentView: true })
                }
                isConnecting={isConnecting}
                connectError={connectError}
                onSyncCanvas={() => void syncFromCanvas()}
                isSyncing={isSyncing}
                onLogout={() => void handleLogout()}
                isLoggingOut={isLoggingOut}
                localDoneCount={localDoneIds.size}
                onClearLocalDone={handleClearLocalDone}
                onClearSavedDeviceVault={clearEncryptedCredentials}
                onOpenPersonalize={() => setActiveView('personalize')}
                gmailAuth={gmailAuth}
                isSigningInGmail={isSigningInGmail}
                gmailAuthError={gmailAuthError}
                onSignInGmail={handleSignInGmail}
                onSignOutGmail={handleSignOutGmail}
                teacherContacts={teacherContacts}
                onSaveTeacherContact={handleSaveTeacherContact}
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
        onAskTutor={(item) => {
          setTutorAssignmentId(item.id);
          setSelectedAssignment(null);
          setFocusSubmitSection(false);
          setActiveView('tutor');
        }}
        onGradeWork={(item) => {
          setGraderAssignmentId(item.id);
          setSelectedAssignment(null);
          setFocusSubmitSection(false);
          setActiveView('grader');
        }}
        teacherContact={
          selectedAssignment ? teacherContacts[selectedAssignment.courseId] : undefined
        }
        courseTeacherName={
          selectedAssignment
            ? workspace?.courses.find((c) => c.id === selectedAssignment.courseId)?.teacherName
            : undefined
        }
        onSaveTeacherContact={handleSaveTeacherContact}
        gmailAuth={gmailAuth}
        isSigningInGmail={isSigningInGmail}
        gmailAuthError={gmailAuthError}
        onSignInGmail={handleSignInGmail}
        onRequestExtension={(item) => {
          setSelectedAssignment(null);
          setFocusSubmitSection(false);
          setExtensionAssignment(item);
        }}
      />

      <ExtensionEmailModal
        assignment={extensionAssignment}
        course={
          extensionAssignment
            ? workspace?.courses.find((c) => c.id === extensionAssignment.courseId)
            : undefined
        }
        teacherContact={
          extensionAssignment ? teacherContacts[extensionAssignment.courseId] : undefined
        }
        studentName={workspace?.user.name || personalization.customNickname || ''}
        gmailAuth={gmailAuth}
        isSigningInGmail={isSigningInGmail}
        gmailAuthError={gmailAuthError}
        onSignInGmail={handleSignInGmail}
        onSaveTeacherContact={handleSaveTeacherContact}
        onClose={() => setExtensionAssignment(null)}
      />
    </div>
  );
}
