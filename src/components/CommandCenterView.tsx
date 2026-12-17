import { useMemo } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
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
import {
  addDays,
  formatDueCountdown,
  formatDueLabel,
  startOfDay,
} from '../utils/dateBuckets.ts';
import { estimateAssignmentTime } from '../utils/assignmentTimeEstimate.ts';
import { useNowTick } from '../hooks/useNowTick.ts';
import { computeCourseGradeInfo } from '../utils/gradeMetrics.ts';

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
  onNavigate: (
    view: WorkspaceView,
    options?: { courseId?: string | null; statusTab?: TodoStatusTab }
  ) => void;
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
  const now = useNowTick();
  const todayStart = startOfDay(now);
  const tomorrowStart = addDays(todayStart, 1);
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

  const { dueToday, dueNext7Days, missingItems, pastDueItems } = useMemo(() => {
    const todayList: CanvasAssignment[] = [];
    const next7List: CanvasAssignment[] = [];
    const missingList: CanvasAssignment[] = [];
    const pastDueList: CanvasAssignment[] = [];

    for (const item of scopedAssignments) {
      const isCompleted =
        item.status === 'submitted' || item.status === 'graded' || localDoneIds.has(item.id);
      if (isCompleted) continue;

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

    return {
      dueToday: todayList,
      dueNext7Days: next7List,
      missingItems: missingList,
      pastDueItems: pastDueList,
    };
  }, [scopedAssignments, localDoneIds, todayStart, tomorrowStart, sevenDaysOut]);

  const courseSnapshots = useMemo(() => {
    return courses.map((course) => {
      const courseItems = assignments.filter((a) => a.courseId === course.id);
      const gradeInfo = computeCourseGradeInfo(course, courseItems, cblByCourse.get(course.id));
      let openCount = 0;
      let missingCount = 0;

      for (const item of courseItems) {
        const isCompleted =
          item.status === 'submitted' || item.status === 'graded' || localDoneIds.has(item.id);
        if (isCompleted) continue;
        openCount += 1;
        if (item.status === 'missing') missingCount += 1;
      }

      return {
        course,
        gradeInfo,
        openCount,
        missingCount,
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

  const todayFormatted = now.toLocaleDateString([], {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  const syncedTimeText = useMemo(() => {
    const d = new Date(syncedAt);
    if (Number.isNaN(d.getTime())) return 'Just now';
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }, [syncedAt]);

  const urgentItems =
    connectionMode === 'token' && missingItems.length > 0
      ? missingItems
      : [...missingItems, ...pastDueItems];

  const upNext = dueNext7Days.slice(0, 5);
  const displayName = customNickname.trim() || getFirstName(user.name);

  return (
    <div className="max-w-[1040px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Clean Greeting Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--tarp-text)] [text-wrap:balance]">
            {getGreeting(now)}, {displayName}
          </h1>
          <p className="text-xs text-[var(--tarp-text-muted)] mt-1">
            {todayFormatted}
            <span aria-hidden="true"> · </span>
            {user.institutionHost}
            <span aria-hidden="true"> · </span>
            <span className="tabular-nums">Synced {syncedTimeText}</span>
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {selectedCourse && (
            <button
              type="button"
              onClick={onClearCourseFilter}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--tarp-accent-text)] bg-[var(--tarp-accent-soft)] transition-colors whitespace-nowrap"
            >
              {selectedCourse.name} · Clear filter
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('todo')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-[var(--tarp-accent-text)] bg-[var(--tarp-accent-soft)] hover:opacity-90 transition-colors whitespace-nowrap"
          >
            <span>Today&apos;s To-Do</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('upcoming', { statusTab: 'assigned' })}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-[var(--tarp-text-secondary)] bg-[var(--tarp-surface)] border border-[var(--tarp-border)] hover:bg-[var(--tarp-surface-muted)] transition-colors whitespace-nowrap"
          >
            <span>All assignments</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Simple 4-Number Overview Strip */}
      <div className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--tarp-border)]">
        <button
          type="button"
          onClick={() => onNavigate('upcoming', { statusTab: 'assigned' })}
          className="p-4 text-left hover:bg-[var(--tarp-surface-muted)] transition-colors rounded-tl-xl sm:rounded-l-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tarp-accent)]"
        >
          <p className="text-xs text-[var(--tarp-text-muted)]">Due today</p>
          <p
            className={`font-display text-2xl font-bold tabular-nums mt-0.5 ${
              dueToday.length > 0 ? 'text-[var(--tarp-accent-text)]' : 'text-[var(--tarp-text)]'
            }`}
          >
            {dueToday.length}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('upcoming', { statusTab: 'assigned' })}
          className="p-4 text-left hover:bg-[var(--tarp-surface-muted)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tarp-accent)]"
        >
          <p className="text-xs text-[var(--tarp-text-muted)]">This week</p>
          <p className="font-display text-2xl font-bold text-[var(--tarp-text)] tabular-nums mt-0.5">
            {dueNext7Days.length}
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
            {connectionMode === 'token' ? 'Missing' : 'Past due'}
          </p>
          <p
            className={`font-display text-2xl font-bold tabular-nums mt-0.5 ${
              (connectionMode === 'token' ? missingItems.length : pastDueItems.length) > 0
                ? 'text-red-700 dark:text-red-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {connectionMode === 'token' ? missingItems.length : pastDueItems.length}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('summary')}
          className="p-4 text-left hover:bg-[var(--tarp-surface-muted)] transition-colors rounded-br-xl sm:rounded-r-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tarp-accent)]"
        >
          <p className="text-xs text-[var(--tarp-text-muted)]">Class average</p>
          <p
            className={`font-display text-2xl font-bold tabular-nums mt-0.5 ${
              overallAverage !== null && overallAverage < 80
                ? 'text-red-700 dark:text-red-400'
                : 'text-[var(--tarp-text)]'
            }`}
          >
            {overallAverage !== null ? `${overallAverage}%` : '—'}
          </p>
        </button>
      </div>

      {connectionMode === 'ics' && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-lg bg-[var(--tarp-surface-strong)] border border-[var(--tarp-border)] text-xs text-[var(--tarp-text-secondary)]">
          <span>
            Calendar Feed (.ics) shows due dates only. Connect an Access Token for class averages, missing flags, and direct turn-in.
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

      {/* Focused 2-Column Home Base */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Up Next (+ Missing if any) */}
        <div className="lg:col-span-7 space-y-6">
          <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--tarp-border-subtle)] flex items-center justify-between gap-4">
              <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
                Up next
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('upcoming', { statusTab: 'assigned' })}
                className="text-xs font-medium text-[var(--tarp-accent-text)] hover:underline whitespace-nowrap"
              >
                See all ({dueNext7Days.length})
              </button>
            </div>

            {upNext.length === 0 ? (
              <div className="px-5 py-8 text-center">
                <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-[var(--tarp-text)]">
                  Nothing due in the next 7 days
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--tarp-border-subtle)]">
                {upNext.map((item) => {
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

                  const countdown = formatDueCountdown(item.dueAt, now);
                  const exactDue = formatDueLabel(item.dueAt, now);
                  const estimate = estimateAssignmentTime(item);

                  return (
                    <li
                      key={item.id}
                      className="tarp-row px-4 sm:px-5 py-3 flex items-center gap-3 hover:bg-[var(--tarp-surface-muted)] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => onToggleLocalDone(item.id)}
                        aria-label={`Mark ${item.title} as done`}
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
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono tabular-nums">{estimate.label}</span>
                        </p>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          title={exactDue}
                          className={`text-xs font-mono tabular-nums whitespace-nowrap ${
                            countdown.isOverdue
                              ? 'text-red-700 dark:text-red-400 font-semibold'
                              : isDueToday
                                ? 'text-amber-700 dark:text-amber-400 font-semibold'
                                : 'text-[var(--tarp-text-muted)]'
                          }`}
                        >
                          {countdown.text}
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

          {urgentItems.length > 0 && (
            <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[var(--tarp-border-subtle)] flex items-center justify-between gap-4">
                <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
                  {connectionMode === 'token' ? 'Missing & past due' : 'Past due'}
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('summary')}
                  className="text-xs font-medium text-[var(--tarp-accent-text)] hover:underline whitespace-nowrap"
                >
                  Open summary
                </button>
              </div>

              <ul className="divide-y divide-[var(--tarp-border-subtle)]">
                {urgentItems.slice(0, 4).map((item) => {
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

                  const countdown = formatDueCountdown(item.dueAt, now);
                  const exactDue = formatDueLabel(item.dueAt, now);
                  const estimate = estimateAssignmentTime(item);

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
                            {item.status === 'missing' && (
                              <>
                                <span className="text-red-700 dark:text-red-400 font-medium">
                                  {item.isIncomplete ? 'Missing / Incomplete' : 'Missing'}
                                </span>
                                <span aria-hidden="true"> · </span>
                              </>
                            )}
                            <span>{item.courseName}</span>
                            <span aria-hidden="true"> · </span>
                            <span
                              title={exactDue}
                              className="font-mono tabular-nums text-red-700 dark:text-red-400"
                            >
                              {countdown.text}
                            </span>
                            <span aria-hidden="true"> · </span>
                            <span className="font-mono tabular-nums">{estimate.label}</span>
                          </p>
                        </div>
                      </button>

                      {canTurnInDirectly && (
                        <button
                          type="button"
                          onClick={() => onOpenTurnIn(item)}
                          className="px-2.5 py-1 rounded-md text-xs font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] transition-colors whitespace-nowrap shrink-0"
                        >
                          {item.isIncomplete ? 'Resubmit' : 'Turn in'}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>

        {/* Right: Classes & Averages */}
        <div className="lg:col-span-5">
          <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--tarp-border-subtle)] flex items-center justify-between gap-4">
              <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
                Your classes
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('summary')}
                className="text-xs font-medium text-[var(--tarp-accent-text)] hover:underline whitespace-nowrap"
              >
                Grades &amp; summary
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
                        onClick={() => onNavigate('course', { courseId: course.id })}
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
                          {gradeInfo.percent !== null || gradeInfo.letter !== null ? (
                            <span
                              className={`text-sm font-mono font-semibold tabular-nums ${
                                lowGrade
                                  ? 'text-red-700 dark:text-red-400'
                                  : 'text-[var(--tarp-text)]'
                              }`}
                            >
                              {gradeInfo.percent !== null
                                ? `${gradeInfo.percent}%${gradeInfo.letter ? ` (${gradeInfo.letter})` : ''}`
                                : gradeInfo.letter}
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
        </div>
      </div>
    </div>
  );
}
