import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  FolderKanban,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  CanvasAssignment,
  CanvasConnectionMode,
  CanvasCourse,
  CanvasUserProfile,
  CblSheetsResponse,
} from '../shared/types.ts';
import type { WorkspaceView } from './TopBar.tsx';
import type { TodoStatusTab } from './UpcomingStreamView.tsx';
import { addDays, formatDueLabel, startOfDay } from '../utils/dateBuckets.ts';
import { computeCourseGradeInfo } from '../utils/gradeMetrics.ts';

interface FocusTask {
  id: string;
  text: string;
  done: boolean;
}

const FOCUS_STORAGE_KEY = 'tarp_command_focus_v1';

function loadFocusTasks(): FocusTask[] {
  try {
    const raw = localStorage.getItem(FOCUS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is FocusTask =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.text === 'string' &&
        typeof item.done === 'boolean'
    );
  } catch {
    return [];
  }
}

function saveFocusTasks(tasks: FocusTask[]): void {
  try {
    localStorage.setItem(FOCUS_STORAGE_KEY, JSON.stringify(tasks));
  } catch {
    // Ignore storage quota errors
  }
}

interface CommandCenterViewProps {
  user: CanvasUserProfile;
  customNickname?: string;
  syncedAt: string;
  connectionMode: CanvasConnectionMode;
  courses: CanvasCourse[];
  assignments: CanvasAssignment[];
  cblData: CblSheetsResponse | null;
  selectedCourseId: string | null;
  onClearCourseFilter: () => void;
  localDoneIds: Set<string>;
  onToggleLocalDone: (assignmentId: string) => void;
  onOpenAssignment: (assignment: CanvasAssignment) => void;
  onOpenTurnIn: (assignment: CanvasAssignment) => void;
  onNavigate: (view: WorkspaceView, options?: { courseId?: string | null; statusTab?: TodoStatusTab }) => void;
  onSwitchAccount: () => void;
}

function getGreeting(now: Date): string {
  const hour = now.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function getFirstName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed.includes('.')) {
    return trimmed;
  }
  return trimmed.split(/\s+/)[0] || trimmed;
}

export function CommandCenterView({
  user,
  customNickname = '',
  syncedAt,
  connectionMode,
  courses,
  assignments,
  cblData,
  selectedCourseId,
  onClearCourseFilter,
  localDoneIds,
  onToggleLocalDone,
  onOpenAssignment,
  onOpenTurnIn,
  onNavigate,
  onSwitchAccount,
}: CommandCenterViewProps) {
  const [focusTasks, setFocusTasks] = useState<FocusTask[]>(() => loadFocusTasks());
  const [newTaskText, setNewTaskText] = useState('');

  const now = new Date();
  const todayStart = startOfDay(now);
  const tomorrowStart = addDays(todayStart, 1);
  const dayAfterTomorrowStart = addDays(todayStart, 2);
  const sevenDaysOut = addDays(todayStart, 8);

  const selectedCourse = useMemo(
    () => courses.find((c) => c.id === selectedCourseId) ?? null,
    [courses, selectedCourseId]
  );

  const scopedAssignments = useMemo(
    () =>
      selectedCourseId
        ? assignments.filter((a) => a.courseId === selectedCourseId)
        : assignments,
    [assignments, selectedCourseId]
  );

  const cblByCourse = useMemo(() => {
    const map = new Map<string, CblSheetsResponse['courses'][number]>();
    for (const c of cblData?.courses ?? []) {
      map.set(c.courseId, c);
    }
    return map;
  }, [cblData]);

  const {
    dueToday,
    dueTomorrowCount,
    dueNext7Days,
    missingItems,
    pastDueItems,
    recentGraded,
    totalCompletedCount,
  } = useMemo(() => {
    const todayList: CanvasAssignment[] = [];
    const next7List: CanvasAssignment[] = [];
    const missingList: CanvasAssignment[] = [];
    const pastDueList: CanvasAssignment[] = [];
    const gradedList: CanvasAssignment[] = [];
    let tomorrowCount = 0;
    let completedCount = 0;

    for (const item of scopedAssignments) {
      const isLocalDone = localDoneIds.has(item.id);
      const isCompleted =
        item.status === 'submitted' || item.status === 'graded' || isLocalDone;

      if (isCompleted) {
        completedCount += 1;
        if (item.status === 'graded' && item.score !== null) {
          gradedList.push(item);
        }
        continue;
      }

      if (item.status === 'missing') {
        missingList.push(item);
        continue;
      }
      if (item.status === 'past_due') {
        pastDueList.push(item);
        continue;
      }

      if (item.dueAt) {
        const dueMs = Date.parse(item.dueAt);
        if (!Number.isNaN(dueMs)) {
          if (dueMs >= todayStart.getTime() && dueMs < tomorrowStart.getTime()) {
            todayList.push(item);
          }
          if (dueMs >= tomorrowStart.getTime() && dueMs < dayAfterTomorrowStart.getTime()) {
            tomorrowCount += 1;
          }
          if (dueMs >= todayStart.getTime() && dueMs < sevenDaysOut.getTime()) {
            next7List.push(item);
          }
        }
      }
    }

    const ascDue = (a: CanvasAssignment, b: CanvasAssignment) =>
      (a.dueAt ? Date.parse(a.dueAt) : Infinity) - (b.dueAt ? Date.parse(b.dueAt) : Infinity);
    const descDue = (a: CanvasAssignment, b: CanvasAssignment) =>
      (b.dueAt ? Date.parse(b.dueAt) : 0) - (a.dueAt ? Date.parse(a.dueAt) : 0);

    todayList.sort(ascDue);
    next7List.sort(ascDue);
    missingList.sort(descDue);
    pastDueList.sort(descDue);
    gradedList.sort(descDue);

    return {
      dueToday: todayList,
      dueTomorrowCount: tomorrowCount,
      dueNext7Days: next7List,
      missingItems: missingList,
      pastDueItems: pastDueList,
      recentGraded: gradedList,
      totalCompletedCount: completedCount,
    };
  }, [scopedAssignments, localDoneIds, todayStart, tomorrowStart, dayAfterTomorrowStart, sevenDaysOut]);

  const courseSnapshots = useMemo(() => {
    return courses.map((course) => {
      const courseItems = assignments.filter((a) => a.courseId === course.id);
      const gradeInfo = computeCourseGradeInfo(course, courseItems, cblByCourse.get(course.id));
      let openCount = 0;
      let missingCount = 0;
      let pastDueCount = 0;

      for (const item of courseItems) {
        const isCompleted =
          item.status === 'submitted' || item.status === 'graded' || localDoneIds.has(item.id);
        if (isCompleted) continue;
        openCount += 1;
        if (item.status === 'missing') missingCount += 1;
        else if (item.status === 'past_due') pastDueCount += 1;
      }

      return {
        course,
        gradeInfo,
        openCount,
        missingCount,
        pastDueCount,
      };
    });
  }, [courses, assignments, cblByCourse, localDoneIds]);

  const overallAverage = useMemo(() => {
    const scored = courseSnapshots
      .map((c) => c.gradeInfo.percent)
      .filter((p): p is number => p !== null && !Number.isNaN(p));
    if (scored.length === 0) return null;
    return Number((scored.reduce((sum, p) => sum + p, 0) / scored.length).toFixed(1));
  }, [courseSnapshots]);

  const attentionCount = useMemo(
    () =>
      courseSnapshots.filter(
        (c) =>
          (c.gradeInfo.percent !== null && c.gradeInfo.percent < 80) ||
          c.missingCount > 0 ||
          (connectionMode === 'ics' && c.pastDueCount > 0)
      ).length,
    [courseSnapshots, connectionMode]
  );

  function handleAddFocusTask(e: FormEvent) {
    e.preventDefault();
    const trimmed = newTaskText.trim();
    if (!trimmed) return;
    const next: FocusTask[] = [
      ...focusTasks,
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, text: trimmed, done: false },
    ];
    setFocusTasks(next);
    saveFocusTasks(next);
    setNewTaskText('');
  }

  function handleToggleFocusTask(id: string) {
    const next = focusTasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t));
    setFocusTasks(next);
    saveFocusTasks(next);
  }

  function handleDeleteFocusTask(id: string) {
    const next = focusTasks.filter((t) => t.id !== id);
    setFocusTasks(next);
    saveFocusTasks(next);
  }

  function handleClearDoneFocusTasks() {
    const next = focusTasks.filter((t) => !t.done);
    setFocusTasks(next);
    saveFocusTasks(next);
  }

  const todayFormatted = now.toLocaleDateString([], {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  const syncedTimeText = useMemo(() => {
    const d = new Date(syncedAt);
    if (Number.isNaN(d.getTime())) return 'Just now';
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }, [syncedAt]);

  const urgentActionItems =
    connectionMode === 'token' && missingItems.length > 0
      ? missingItems
      : [...missingItems, ...pastDueItems];

  const priorityQueue = dueNext7Days.slice(0, 6);
  const completedFocusCount = focusTasks.filter((t) => t.done).length;
  const displayName = customNickname.trim() || getFirstName(user.name);

  return (
    <div className="max-w-[1160px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Command Center Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--tarp-text)] [text-wrap:balance]">
            {getGreeting(now)}, {displayName}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--tarp-text-muted)] mt-1">
            <span className="font-medium text-[var(--tarp-text-secondary)]">Command Center</span>
            <span aria-hidden="true">·</span>
            <span>{todayFormatted}</span>
            <span aria-hidden="true">·</span>
            <span>{user.institutionHost}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Synced {syncedTimeText}</span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {selectedCourse && (
            <button
              type="button"
              onClick={onClearCourseFilter}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--tarp-accent-text)] bg-[var(--tarp-accent-soft)] transition-colors whitespace-nowrap"
            >
              Showing {selectedCourse.name} · Show all
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('upcoming', { statusTab: 'assigned' })}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-[var(--tarp-text-secondary)] bg-[var(--tarp-surface)] border border-[var(--tarp-border)] hover:bg-[var(--tarp-surface-muted)] transition-colors whitespace-nowrap"
          >
            <span>Open full stream</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 4-Column Home Base Snapshot Strip */}
      <div className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--tarp-border)]">
        <button
          type="button"
          onClick={() => onNavigate('upcoming', { statusTab: 'assigned' })}
          className="p-4 text-left hover:bg-[var(--tarp-surface-muted)] transition-colors rounded-tl-xl lg:rounded-l-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tarp-accent)]"
        >
          <p className="text-xs text-[var(--tarp-text-muted)]">Due today</p>
          <p
            className={`font-display text-2xl font-bold tabular-nums mt-1 ${
              dueToday.length > 0 ? 'text-[var(--tarp-accent-text)]' : 'text-[var(--tarp-text)]'
            }`}
          >
            {dueToday.length}
          </p>
          <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5 truncate">
            {dueToday.length > 0
              ? `First: ${formatDueLabel(dueToday[0].dueAt, now)}`
              : 'Nothing due before midnight'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('upcoming', { statusTab: 'assigned' })}
          className="p-4 text-left hover:bg-[var(--tarp-surface-muted)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tarp-accent)]"
        >
          <p className="text-xs text-[var(--tarp-text-muted)]">Next 7 days</p>
          <p className="font-display text-2xl font-bold text-[var(--tarp-text)] tabular-nums mt-1">
            {dueNext7Days.length}
          </p>
          <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5 tabular-nums">
            {dueTomorrowCount > 0 ? `${dueTomorrowCount} due tomorrow` : `${totalCompletedCount} completed`}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            onNavigate(
              connectionMode === 'token' && missingItems.length > 0 ? 'summary' : 'upcoming',
              { statusTab: connectionMode === 'token' ? 'missing' : 'past_due' }
            )
          }
          className="p-4 text-left hover:bg-[var(--tarp-surface-muted)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tarp-accent)]"
        >
          <p className="text-xs text-[var(--tarp-text-muted)]">
            {connectionMode === 'token' ? 'Missing work' : 'Past due'}
          </p>
          <p
            className={`font-display text-2xl font-bold tabular-nums mt-1 ${
              (connectionMode === 'token' ? missingItems.length : pastDueItems.length) > 0
                ? 'text-red-700 dark:text-red-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {connectionMode === 'token' ? missingItems.length : pastDueItems.length}
          </p>
          <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5 tabular-nums">
            {connectionMode === 'token'
              ? pastDueItems.length > 0
                ? `${pastDueItems.length} past due`
                : 'No overdue items'
              : 'From calendar feed'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('summary')}
          className="p-4 text-left hover:bg-[var(--tarp-surface-muted)] transition-colors rounded-br-xl lg:rounded-r-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tarp-accent)]"
        >
          <p className="text-xs text-[var(--tarp-text-muted)]">Overall average</p>
          <p
            className={`font-display text-2xl font-bold tabular-nums mt-1 ${
              overallAverage !== null && overallAverage < 80
                ? 'text-red-700 dark:text-red-400'
                : 'text-[var(--tarp-text)]'
            }`}
          >
            {overallAverage !== null ? `${overallAverage}%` : '—'}
          </p>
          <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5 tabular-nums">
            {connectionMode === 'ics'
              ? 'Token needed for grades'
              : attentionCount > 0
                ? `${attentionCount} ${attentionCount === 1 ? 'class' : 'classes'} need attention`
                : `${courses.length} classes on track`}
          </p>
        </button>
      </div>

      {connectionMode === 'ics' && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-lg bg-[var(--tarp-surface-strong)] border border-[var(--tarp-border)] text-xs text-[var(--tarp-text-secondary)]">
          <span>
            Calendar Feed (.ics) shows due dates only. Connect a Canvas Access Token to unlock live class averages, missing flags, CBL outcomes, and direct turn-in.
          </span>
          <button
            type="button"
            onClick={onSwitchAccount}
            className="font-semibold text-[var(--tarp-accent-text)] hover:underline whitespace-nowrap"
          >
            Connect Access Token
          </button>
        </div>
      )}

      {/* Main 2-Column Command Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Deadlines, Missing/Past-due & Recent Grades */}
        <div className="lg:col-span-7 space-y-6">
          {/* Priority Queue: Due Next 7 Days */}
          <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--tarp-border-subtle)] flex items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
                  Due this week
                </h2>
                <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                  Next deadlines in chronological order
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('upcoming', { statusTab: 'assigned' })}
                className="text-xs font-medium text-[var(--tarp-accent-text)] hover:underline whitespace-nowrap"
              >
                View all ({dueNext7Days.length})
              </button>
            </div>

            {priorityQueue.length === 0 ? (
              <div className="px-5 py-8 text-center">
                <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-[var(--tarp-text)]">
                  Nothing due in the next 7 days
                </p>
                <p className="text-xs text-[var(--tarp-text-muted)] mt-1">
                  All upcoming assignments for this week are turned in or checked off.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--tarp-border-subtle)]">
                {priorityQueue.map((item) => {
                  const isLocalDone = localDoneIds.has(item.id);
                  const canTurnInDirectly =
                    connectionMode === 'token' &&
                    !item.lockedForUser &&
                    item.submissionTypes.some(
                      (t) =>
                        t === 'online_upload' ||
                        t === 'online_text_entry' ||
                        t === 'online_url' ||
                        (t === 'discussion_topic' && Boolean(item.discussionTopicId))
                    );
                  const dueMs = item.dueAt ? Date.parse(item.dueAt) : NaN;
                  const isDueToday =
                    !Number.isNaN(dueMs) &&
                    dueMs >= todayStart.getTime() &&
                    dueMs < tomorrowStart.getTime();

                  return (
                    <li
                      key={item.id}
                      className="tarp-row px-4 sm:px-5 py-3 flex items-center gap-3 hover:bg-[var(--tarp-surface-muted)] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => onToggleLocalDone(item.id)}
                        aria-label={`Mark ${item.title} as done`}
                        title="Mark as done"
                        className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                          isLocalDone
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-[var(--tarp-border-strong)] text-transparent hover:border-[var(--tarp-accent)]'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      </button>

                      <span
                        aria-hidden="true"
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: item.courseColor }}
                      />

                      <button
                        type="button"
                        onClick={() => onOpenAssignment(item)}
                        className="flex-1 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tarp-accent)] rounded"
                      >
                        <p className="text-sm font-medium text-[var(--tarp-text)] truncate">
                          {item.title}
                        </p>
                        <p className="text-xs text-[var(--tarp-text-muted)] truncate mt-0.5">
                          <span>{item.courseName}</span>
                          {item.pointsPossible !== null && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="tabular-nums">{item.pointsPossible} pts</span>
                            </>
                          )}
                        </p>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-xs font-mono tabular-nums whitespace-nowrap ${
                            isDueToday
                              ? 'text-amber-700 dark:text-amber-400 font-semibold'
                              : 'text-[var(--tarp-text-muted)]'
                          }`}
                        >
                          {formatDueLabel(item.dueAt, now)}
                        </span>

                        {canTurnInDirectly && (
                          <button
                            type="button"
                            onClick={() => onOpenTurnIn(item)}
                            className="px-2.5 py-1 rounded-md text-xs font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] transition-colors whitespace-nowrap"
                          >
                            Turn in
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Missing & Overdue Radar */}
          <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--tarp-border-subtle)] flex items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
                  {connectionMode === 'token' ? 'Missing & past due' : 'Past due'}
                </h2>
                <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                  Unfinished assignments past their due date
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('summary')}
                className="text-xs font-medium text-[var(--tarp-accent-text)] hover:underline whitespace-nowrap"
              >
                Open summary
              </button>
            </div>

            {urgentActionItems.length === 0 ? (
              <div className="px-5 py-6 text-center">
                <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
                  No missing or overdue assignments
                </p>
                <p className="text-xs text-[var(--tarp-text-muted)] mt-1">
                  You have zero overdue items right now.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--tarp-border-subtle)]">
                {urgentActionItems.slice(0, 5).map((item) => {
                  const canTurnInDirectly =
                    connectionMode === 'token' &&
                    !item.lockedForUser &&
                    item.submissionTypes.some(
                      (t) =>
                        t === 'online_upload' ||
                        t === 'online_text_entry' ||
                        t === 'online_url' ||
                        (t === 'discussion_topic' && Boolean(item.discussionTopicId))
                    );

                  return (
                    <li
                      key={item.id}
                      className="tarp-row px-4 sm:px-5 py-3 flex items-center justify-between gap-3 hover:bg-[var(--tarp-surface-muted)] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenAssignment(item)}
                        className="flex items-start gap-2.5 flex-1 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tarp-accent)] rounded"
                      >
                        {item.status === 'missing' ? (
                          <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                        ) : (
                          <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[var(--tarp-text)] truncate">
                            {item.title}
                          </p>
                          <p className="text-xs text-[var(--tarp-text-muted)] truncate mt-0.5">
                            <span>{item.courseName}</span>
                            <span aria-hidden="true"> · </span>
                            <span className="font-mono tabular-nums text-red-700 dark:text-red-400">
                              {formatDueLabel(item.dueAt, now)}
                            </span>
                            {item.pointsPossible !== null && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span className="tabular-nums">{item.pointsPossible} pts</span>
                              </>
                            )}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        {canTurnInDirectly && (
                          <button
                            type="button"
                            onClick={() => onOpenTurnIn(item)}
                            className="px-2.5 py-1 rounded-md text-xs font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] transition-colors whitespace-nowrap"
                          >
                            Turn in
                          </button>
                        )}
                        {item.htmlUrl && (
                          <a
                            href={item.htmlUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Open ${item.title} in Canvas`}
                            className="p-1.5 text-[var(--tarp-text-muted)] hover:text-[var(--tarp-accent-text)] hover:bg-[var(--tarp-accent-soft)] rounded-lg transition-colors"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Recently Graded Results (Token Mode) */}
          {connectionMode === 'token' && recentGraded.length > 0 && (
            <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[var(--tarp-border-subtle)] flex items-center justify-between gap-4">
                <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
                  Recent grades
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('upcoming', { statusTab: 'done' })}
                  className="text-xs font-medium text-[var(--tarp-accent-text)] hover:underline whitespace-nowrap"
                >
                  All done ({totalCompletedCount})
                </button>
              </div>
              <ul className="divide-y divide-[var(--tarp-border-subtle)]">
                {recentGraded.slice(0, 4).map((item) => {
                  const pct =
                    item.score !== null && item.pointsPossible && item.pointsPossible > 0
                      ? Math.round((item.score / item.pointsPossible) * 100)
                      : null;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => onOpenAssignment(item)}
                        className="tarp-row w-full px-4 sm:px-5 py-3 flex items-center justify-between gap-4 text-left hover:bg-[var(--tarp-surface-muted)] transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            aria-hidden="true"
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: item.courseColor }}
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[var(--tarp-text)] truncate">
                              {item.title}
                            </p>
                            <p className="text-xs text-[var(--tarp-text-muted)] truncate mt-0.5">
                              {item.courseName}
                            </p>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p
                            className={`text-sm font-mono font-semibold tabular-nums ${
                              pct !== null && pct < 70
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {item.pointsPossible !== null
                              ? `${item.score}/${item.pointsPossible}`
                              : `${item.score}`}
                            {pct !== null ? ` (${pct}%)` : ''}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>

        {/* Right Column: Class Standing, Quick Study Checklist, Quick Jump */}
        <div className="lg:col-span-5 space-y-6">
          {/* Class Standing & Averages */}
          <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--tarp-border-subtle)] flex items-center justify-between gap-4">
              <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
                Class standing
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('classes')}
                className="text-xs font-medium text-[var(--tarp-accent-text)] hover:underline whitespace-nowrap"
              >
                All classes ({courses.length})
              </button>
            </div>

            {courseSnapshots.length === 0 ? (
              <p className="px-5 py-6 text-xs text-[var(--tarp-text-muted)] text-center">
                No active courses loaded.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--tarp-border-subtle)]">
                {courseSnapshots.map(({ course, gradeInfo, openCount, missingCount }) => {
                  const lowGrade = gradeInfo.percent !== null && gradeInfo.percent < 80;
                  return (
                    <li key={course.id}>
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate('upcoming', { courseId: course.id, statusTab: 'assigned' })
                        }
                        className="tarp-row w-full px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--tarp-surface-muted)] transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            aria-hidden="true"
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: course.color }}
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[var(--tarp-text)] truncate">
                              {course.name}
                            </p>
                            <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5 tabular-nums">
                              {openCount} open
                              {missingCount > 0 && (
                                <>
                                  <span aria-hidden="true"> · </span>
                                  <span className="text-red-700 dark:text-red-400 font-medium">
                                    {missingCount} missing
                                  </span>
                                </>
                              )}
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          {gradeInfo.percent !== null ? (
                            <span
                              className={`text-sm font-mono font-semibold tabular-nums ${
                                lowGrade
                                  ? 'text-red-700 dark:text-red-400'
                                  : 'text-[var(--tarp-text)]'
                              }`}
                            >
                              {gradeInfo.percent}%
                              {gradeInfo.letter ? ` (${gradeInfo.letter})` : ''}
                            </span>
                          ) : (
                            <span className="text-xs text-[var(--tarp-text-muted)]">—</span>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Personal Quick Focus Checklist */}
          <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--tarp-border-subtle)] flex items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
                  Today&apos;s focus list
                </h2>
                <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                  Personal study reminders saved on this device
                </p>
              </div>
              {completedFocusCount > 0 && (
                <button
                  type="button"
                  onClick={handleClearDoneFocusTasks}
                  className="text-xs font-medium text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)] whitespace-nowrap"
                >
                  Clear done
                </button>
              )}
            </div>

            <div className="p-4 space-y-3">
              <form onSubmit={handleAddFocusTask} className="flex items-center gap-2">
                <input
                  type="text"
                  value={newTaskText}
                  onChange={(e) => setNewTaskText(e.target.value)}
                  placeholder="Add a reminder (e.g. Email teacher about Lab 4)"
                  aria-label="Add focus reminder"
                  maxLength={140}
                  className="flex-1 min-w-0 px-3 py-2 text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] rounded-lg text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                />
                <button
                  type="submit"
                  disabled={!newTaskText.trim()}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </form>

              {focusTasks.length === 0 ? (
                <p className="text-xs text-[var(--tarp-text-muted)] py-2 text-center">
                  No personal reminders yet. Add study goals or questions for class above.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--tarp-border-subtle)]">
                  {focusTasks.map((task) => (
                    <li key={task.id} className="py-2 flex items-center justify-between gap-2.5">
                      <button
                        type="button"
                        onClick={() => handleToggleFocusTask(task.id)}
                        className="flex items-center gap-2.5 flex-1 min-w-0 text-left"
                      >
                        <span
                          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                            task.done
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'border-[var(--tarp-border-strong)] text-transparent'
                          }`}
                        >
                          <Check className="w-3 h-3 stroke-[2.5]" />
                        </span>
                        <span
                          className={`text-sm truncate ${
                            task.done
                              ? 'text-[var(--tarp-text-muted)] line-through'
                              : 'text-[var(--tarp-text)]'
                          }`}
                        >
                          {task.text}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteFocusTask(task.id)}
                        aria-label={`Delete ${task.text}`}
                        className="p-1 text-[var(--tarp-text-muted)] hover:text-red-600 dark:hover:text-red-400 rounded transition-colors shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* Quick Tools Navigation */}
          <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl p-4 space-y-3">
            <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)] px-1">
              Quick jump
            </h2>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('upcoming', { statusTab: 'assigned' })}
                className="p-3 rounded-lg border border-[var(--tarp-border)] hover:border-[var(--tarp-accent-border)] hover:bg-[var(--tarp-accent-soft)] text-left transition-colors"
              >
                <ClipboardList className="w-4 h-4 text-[var(--tarp-accent-text)] mb-1.5" />
                <p className="text-xs font-semibold text-[var(--tarp-text)]">Upcoming stream</p>
                <p className="text-[11px] text-[var(--tarp-text-muted)] mt-0.5 tabular-nums">
                  {scopedAssignments.length} total items
                </p>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('calendar')}
                className="p-3 rounded-lg border border-[var(--tarp-border)] hover:border-[var(--tarp-accent-border)] hover:bg-[var(--tarp-accent-soft)] text-left transition-colors"
              >
                <Calendar className="w-4 h-4 text-[var(--tarp-accent-text)] mb-1.5" />
                <p className="text-xs font-semibold text-[var(--tarp-text)]">Weekly calendar</p>
                <p className="text-[11px] text-[var(--tarp-text-muted)] mt-0.5 tabular-nums">
                  {dueNext7Days.length} due this week
                </p>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('summary')}
                className="p-3 rounded-lg border border-[var(--tarp-border)] hover:border-[var(--tarp-accent-border)] hover:bg-[var(--tarp-accent-soft)] text-left transition-colors"
              >
                <FolderKanban className="w-4 h-4 text-[var(--tarp-accent-text)] mb-1.5" />
                <p className="text-xs font-semibold text-[var(--tarp-text)]">Class summary</p>
                <p className="text-[11px] text-[var(--tarp-text-muted)] mt-0.5 tabular-nums">
                  {attentionCount > 0 ? `${attentionCount} need attention` : 'All on track'}
                </p>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('cbl')}
                className="p-3 rounded-lg border border-[var(--tarp-border)] hover:border-[var(--tarp-accent-border)] hover:bg-[var(--tarp-accent-soft)] text-left transition-colors"
              >
                <FileSpreadsheet className="w-4 h-4 text-[var(--tarp-accent-text)] mb-1.5" />
                <p className="text-xs font-semibold text-[var(--tarp-text)]">
                  CBL grading sheets
                </p>
                <p className="text-[11px] text-[var(--tarp-text-muted)] mt-0.5">
                  Mastery &amp; trackers
                </p>
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
