import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
} from 'lucide-react';
import type {
  CanvasAssignment,
  CanvasConnectionMode,
  CanvasCourse,
  CblSheetsResponse,
} from '../shared/types.ts';
import {
  formatDueCountdown,
  formatDueLabel,
  formatSubmissionType,
} from '../utils/dateBuckets.ts';
import { estimateAssignmentTime } from '../utils/assignmentTimeEstimate.ts';
import { useNowTick } from '../hooks/useNowTick.ts';
import { computeCourseGradeInfo, type CourseGradeInfo } from '../utils/gradeMetrics.ts';

interface ClassSummaryViewProps {
  courses: CanvasCourse[];
  assignments: CanvasAssignment[];
  cblData: CblSheetsResponse | null;
  connectionMode: CanvasConnectionMode;
  localDoneIds: Set<string>;
  onOpenAssignment: (assignment: CanvasAssignment) => void;
  onOpenTurnIn: (assignment: CanvasAssignment) => void;
  onOpenCblForCourse: (courseId: string) => void;
  onOpenCourse?: (courseId: string) => void;
  onSwitchAccount: () => void;
}

interface CourseRiskSummary {
  course: CanvasCourse;
  gradeInfo: CourseGradeInfo;
  missingItems: CanvasAssignment[];
  pastDueItems: CanvasAssignment[];
  lowGradedItems: CanvasAssignment[];
  developingOutcomesCount: number;
  approachingOutcomesCount: number;
  missingPoints: number;
  needsAttention: boolean;
  reasons: string[];
  severityScore: number;
}

export function ClassSummaryView({
  courses,
  assignments,
  cblData,
  connectionMode,
  localDoneIds,
  onOpenAssignment,
  onOpenTurnIn,
  onOpenCblForCourse,
  onOpenCourse,
  onSwitchAccount,
}: ClassSummaryViewProps) {
  const [gradeThreshold, setGradeThreshold] = useState<number>(80);
  const [filterMode, setFilterMode] = useState<'attention' | 'all'>('attention');
  const [expandedCourses, setExpandedCourses] = useState<Record<string, boolean>>({});
  const [showPastDueByCourse, setShowPastDueByCourse] = useState<Record<string, boolean>>({});

  const cblByCourse = useMemo(() => {
    const map = new Map<string, CblSheetsResponse['courses'][number]>();
    for (const c of cblData?.courses ?? []) {
      map.set(c.courseId, c);
    }
    return map;
  }, [cblData]);

  const summaries = useMemo<CourseRiskSummary[]>(() => {
    return courses
      .map((course) => {
        const courseAssignments = assignments.filter((a) => a.courseId === course.id);
        const missingItems: CanvasAssignment[] = [];
        const pastDueItems: CanvasAssignment[] = [];
        const lowGradedItems: CanvasAssignment[] = [];

        for (const item of courseAssignments) {
          const isLocalDone = localDoneIds.has(item.id);
          const isCompleted =
            item.status === 'submitted' || item.status === 'graded' || isLocalDone;

          if (!isCompleted && item.status === 'missing') {
            missingItems.push(item);
          } else if (!isCompleted && item.status === 'past_due') {
            pastDueItems.push(item);
          }

          if (
            item.status === 'graded' &&
            item.score !== null &&
            item.pointsPossible !== null &&
            item.pointsPossible > 0 &&
            (item.score / item.pointsPossible) * 100 < gradeThreshold
          ) {
            lowGradedItems.push(item);
          }
        }

        missingItems.sort((a, b) => {
          const aMs = a.dueAt ? Date.parse(a.dueAt) : 0;
          const bMs = b.dueAt ? Date.parse(b.dueAt) : 0;
          return bMs - aMs;
        });

        const cblSheet = cblByCourse.get(course.id);
        const gradeInfo = computeCourseGradeInfo(course, courseAssignments, cblSheet);

        const developingOutcomesCount =
          cblSheet?.outcomes.filter((o) => o.status === 'developing').length ?? 0;
        const approachingOutcomesCount =
          cblSheet?.outcomes.filter((o) => o.status === 'approaching').length ?? 0;

        const missingPoints = missingItems.reduce(
          (sum, item) => sum + (item.pointsPossible ?? 0),
          0
        );

        const isBelowGradeThreshold =
          gradeInfo.percent !== null && gradeInfo.percent < gradeThreshold;

        const reasons: string[] = [];
        if (isBelowGradeThreshold && gradeInfo.percent !== null) {
          reasons.push(`Average ${gradeInfo.percent}% (below ${gradeThreshold}%)`);
        }
        if (missingItems.length > 0) {
          reasons.push(
            `${missingItems.length} missing ${missingItems.length === 1 ? 'assignment' : 'assignments'}`
          );
        }
        if (developingOutcomesCount > 0) {
          reasons.push(
            `${developingOutcomesCount} developing CBL ${developingOutcomesCount === 1 ? 'outcome' : 'outcomes'}`
          );
        } else if (
          approachingOutcomesCount > 0 &&
          !isBelowGradeThreshold &&
          missingItems.length === 0
        ) {
          reasons.push(
            `${approachingOutcomesCount} approaching CBL ${approachingOutcomesCount === 1 ? 'outcome' : 'outcomes'}`
          );
        }
        if (
          gradeInfo.percent === null &&
          missingItems.length === 0 &&
          developingOutcomesCount === 0 &&
          lowGradedItems.length > 0
        ) {
          reasons.push(
            `${lowGradedItems.length} low-scored ${lowGradedItems.length === 1 ? 'assignment' : 'assignments'}`
          );
        }
        if (connectionMode === 'ics' && pastDueItems.length > 0 && missingItems.length === 0) {
          reasons.push(`${pastDueItems.length} past due`);
        }

        const needsAttention =
          isBelowGradeThreshold ||
          missingItems.length > 0 ||
          developingOutcomesCount > 0 ||
          (gradeInfo.percent === null && lowGradedItems.length > 0) ||
          (connectionMode === 'ics' && pastDueItems.length > 0);

        let severityScore = 0;
        if (isBelowGradeThreshold && gradeInfo.percent !== null) {
          severityScore += (gradeThreshold - gradeInfo.percent) * 2;
        }
        severityScore += missingItems.length * 15;
        severityScore += developingOutcomesCount * 10;
        severityScore += approachingOutcomesCount * 3;
        severityScore += pastDueItems.length * 4;

        return {
          course,
          gradeInfo,
          missingItems,
          pastDueItems,
          lowGradedItems,
          developingOutcomesCount,
          approachingOutcomesCount,
          missingPoints,
          needsAttention,
          reasons,
          severityScore,
        };
      })
      .sort((a, b) => b.severityScore - a.severityScore || a.course.name.localeCompare(b.course.name));
  }, [courses, assignments, localDoneIds, gradeThreshold, cblByCourse, connectionMode]);

  const attentionCourses = useMemo(
    () => summaries.filter((s) => s.needsAttention),
    [summaries]
  );

  const displayedSummaries = filterMode === 'attention' ? attentionCourses : summaries;

  const totalMissingCount = summaries.reduce((sum, s) => sum + s.missingItems.length, 0);
  const totalMissingPoints = summaries.reduce((sum, s) => sum + s.missingPoints, 0);

  const overallAverage = useMemo(() => {
    const scored = summaries
      .map((s) => s.gradeInfo.percent)
      .filter((p): p is number => p !== null && !Number.isNaN(p));
    if (scored.length === 0) return null;
    return Number((scored.reduce((a, b) => a + b, 0) / scored.length).toFixed(1));
  }, [summaries]);

  function isDropdownOpen(summary: CourseRiskSummary, index: number): boolean {
    if (summary.course.id in expandedCourses) {
      return expandedCourses[summary.course.id];
    }
    return (
      index === 0 &&
      summary.needsAttention &&
      (summary.missingItems.length > 0 || summary.pastDueItems.length > 0)
    );
  }

  function toggleDropdown(courseId: string, currentlyOpen: boolean) {
    setExpandedCourses((prev) => ({
      ...prev,
      [courseId]: !currentlyOpen,
    }));
  }

  function jumpToCourseMissing(courseId: string) {
    const summary = summaries.find((s) => s.course.id === courseId);
    if (summary && !summary.needsAttention) {
      setFilterMode('all');
    }
    setExpandedCourses((prev) => ({ ...prev, [courseId]: true }));
    requestAnimationFrame(() => {
      document.getElementById(`summary-course-${courseId}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    });
  }

  const now = useNowTick();

  return (
    <div className="max-w-[1040px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header & Filter Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-[var(--tarp-text)]">Class summary</h1>
          <p className="text-sm text-[var(--tarp-text-muted)] mt-0.5">
            Average grade per class, classes needing attention, and missing assignments.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="tablist"
            aria-label="Class summary filter"
            className="inline-flex items-center gap-1 p-1 bg-[var(--tarp-surface-track)] rounded-lg"
          >
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'attention'}
              onClick={() => setFilterMode('attention')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                filterMode === 'attention'
                  ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                  : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
              }`}
            >
              Needs attention ({attentionCourses.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'all'}
              onClick={() => setFilterMode('all')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                filterMode === 'all'
                  ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                  : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
              }`}
            >
              All classes ({summaries.length})
            </button>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-[var(--tarp-text-muted)]">
            <span className="whitespace-nowrap">Flag below</span>
            <select
              value={gradeThreshold}
              onChange={(e) => setGradeThreshold(Number(e.target.value))}
              aria-label="Flag classes below grade percentage"
              className="px-2.5 py-1.5 text-xs font-medium bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-lg text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
            >
              <option value={85}>85% (B)</option>
              <option value={80}>80% (B-)</option>
              <option value={75}>75% (C)</option>
              <option value={70}>70% (C-)</option>
            </select>
          </label>
        </div>
      </div>

      {/* 4-Column Summary Metric Strip */}
      <div className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--tarp-border)]">
        <div className="p-4">
          <p className="text-xs text-[var(--tarp-text-muted)]">Overall average</p>
          <p
            className={`font-display text-2xl font-bold tabular-nums mt-1 ${
              overallAverage !== null && overallAverage < gradeThreshold
                ? 'text-red-700 dark:text-red-400'
                : 'text-[var(--tarp-text)]'
            }`}
          >
            {overallAverage !== null ? `${overallAverage}%` : '—'}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[var(--tarp-text-muted)]">Classes needing attention</p>
          <p className="font-display text-2xl font-bold text-[var(--tarp-text)] tabular-nums mt-1">
            {attentionCourses.length}
            <span className="text-sm font-normal text-[var(--tarp-text-muted)]">
              {' '}
              / {summaries.length}
            </span>
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[var(--tarp-text-muted)]">Total missing assignments</p>
          <p
            className={`font-display text-2xl font-bold tabular-nums mt-1 ${
              totalMissingCount > 0
                ? 'text-red-700 dark:text-red-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {totalMissingCount}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[var(--tarp-text-muted)]">Missing points at stake</p>
          <p className="font-display text-2xl font-bold text-[var(--tarp-text)] tabular-nums mt-1">
            {totalMissingPoints > 0 ? `${totalMissingPoints} pts` : '0 pts'}
          </p>
        </div>
      </div>

      {connectionMode === 'ics' && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-lg bg-[var(--tarp-surface-strong)] border border-[var(--tarp-border)] text-xs text-[var(--tarp-text-secondary)]">
          <span>
            Calendar Feed (.ics) does not include course grades or official missing flags, so past-due items are shown below. Switch to an Access Token for exact averages and missing counts.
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

      {/* Average Grade Per Class Table */}
      {summaries.length > 0 && (
        <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[var(--tarp-border-subtle)] flex items-center justify-between gap-4">
            <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
              Average grade by class
            </h2>
            <span className="text-xs text-[var(--tarp-text-muted)] tabular-nums">
              {summaries.length} {summaries.length === 1 ? 'class' : 'classes'}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--tarp-border-subtle)] text-xs font-medium text-[var(--tarp-text-muted)]">
                  <th className="py-2.5 px-5">Class</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Average grade</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Missing</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Past due</th>
                  <th className="py-2.5 px-5 text-right whitespace-nowrap">Standing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--tarp-border-subtle)] text-sm">
                {summaries.map((s) => {
                  const gradeLow =
                    s.gradeInfo.percent !== null && s.gradeInfo.percent < gradeThreshold;
                  return (
                    <tr
                      key={s.course.id}
                      className="hover:bg-[var(--tarp-surface-muted)] transition-colors"
                    >
                      <td className="tarp-row py-2.5 px-5">
                        <button
                          type="button"
                          onClick={() => jumpToCourseMissing(s.course.id)}
                          className="flex items-center gap-2.5 text-left font-medium text-[var(--tarp-text)] hover:text-[var(--tarp-accent-text)]"
                        >
                          <span
                            aria-hidden="true"
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: s.course.color }}
                          />
                          <span className="truncate max-w-[280px] sm:max-w-[360px]">
                            {s.course.name}
                          </span>
                        </button>
                      </td>
                      <td className="tarp-row py-2.5 px-4 text-right whitespace-nowrap">
                        {s.gradeInfo.percent !== null || s.gradeInfo.letter !== null ? (
                          <div>
                            <span
                              className={`font-mono tabular-nums font-semibold ${
                                gradeLow
                                  ? 'text-red-700 dark:text-red-400'
                                  : 'text-[var(--tarp-text)]'
                              }`}
                            >
                              {s.gradeInfo.percent !== null
                                ? `${s.gradeInfo.percent}%${s.gradeInfo.letter ? ` (${s.gradeInfo.letter})` : ''}`
                                : s.gradeInfo.letter}
                            </span>
                            <p className="text-[11px] text-[var(--tarp-text-muted)]">
                              {s.gradeInfo.cblScoreText
                                ? `${s.gradeInfo.cblScoreText} · ${s.gradeInfo.sourceLabel}`
                                : s.gradeInfo.sourceLabel}
                            </p>
                          </div>
                        ) : (
                          <span className="text-xs text-[var(--tarp-text-muted)]">
                            Not posted
                          </span>
                        )}
                      </td>
                      <td className="tarp-row py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                        <span
                          className={
                            s.missingItems.length > 0
                              ? 'text-red-700 dark:text-red-400 font-semibold'
                              : 'text-[var(--tarp-text-muted)]'
                          }
                        >
                          {s.missingItems.length}
                        </span>
                      </td>
                      <td className="tarp-row py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                        <span
                          className={
                            s.pastDueItems.length > 0
                              ? 'text-amber-700 dark:text-amber-400 font-semibold'
                              : 'text-[var(--tarp-text-muted)]'
                          }
                        >
                          {s.pastDueItems.length}
                        </span>
                      </td>
                      <td className="tarp-row py-2.5 px-5 text-right text-xs whitespace-nowrap">
                        {s.needsAttention ? (
                          <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 font-medium">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>Needs attention</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>On track</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Empty State when all classes are doing well */}
      {displayedSummaries.length === 0 ? (
        <div className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl p-10 text-center">
          <CheckCircle2 className="w-10 h-10 text-emerald-600 dark:text-emerald-400 mx-auto mb-3" />
          <h2 className="font-display text-lg font-semibold text-[var(--tarp-text)]">
            All classes are in good standing
          </h2>
          <p className="text-sm text-[var(--tarp-text-muted)] mt-1 max-w-md mx-auto">
            None of your classes are below {gradeThreshold}% or have missing assignments right now.
          </p>
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className="mt-4 px-4 py-2 text-sm font-medium text-[var(--tarp-accent-text)] bg-[var(--tarp-accent-soft)] rounded-lg transition-colors"
          >
            View all {summaries.length} classes
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {displayedSummaries.map((summary, idx) => {
            const { course, gradeInfo, missingItems, pastDueItems } = summary;
            const open = isDropdownOpen(summary, idx);
            const showPastDueInstead =
              Boolean(showPastDueByCourse[course.id]) ||
              (missingItems.length === 0 && pastDueItems.length > 0);
            const dropdownItems = showPastDueInstead
              ? [...missingItems, ...pastDueItems]
              : missingItems;

            const gradeIsLow =
              gradeInfo.percent !== null && gradeInfo.percent < gradeThreshold;

            return (
              <section
                id={`summary-course-${course.id}`}
                key={course.id}
                className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden"
              >
                {/* Class Header + Average Grade + Missing Assignments Dropdown Trigger */}
                <div className="px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      aria-hidden="true"
                      className="w-3 h-3 rounded-xs shrink-0 mt-1.5"
                      style={{ backgroundColor: course.color }}
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-2.5">
                        {onOpenCourse ? (
                          <button
                            type="button"
                            onClick={() => onOpenCourse(course.id)}
                            className="font-display text-base font-bold text-[var(--tarp-text)] hover:text-[var(--tarp-accent-text)] hover:underline truncate text-left"
                          >
                            {course.name}
                          </button>
                        ) : (
                          <h2 className="font-display text-base font-bold text-[var(--tarp-text)] truncate">
                            {course.name}
                          </h2>
                        )}
                        <span
                          className={`text-sm font-mono font-semibold tabular-nums ${
                            gradeInfo.percent === null && gradeInfo.letter === null
                              ? 'text-[var(--tarp-text-muted)] font-normal'
                              : gradeIsLow
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {gradeInfo.percent !== null
                            ? `Avg: ${gradeInfo.percent}%${
                                gradeInfo.letter ? ` (${gradeInfo.letter})` : ''
                              }`
                            : gradeInfo.letter
                              ? `Grade: ${gradeInfo.letter}`
                              : 'Grade: Not posted'}
                        </span>
                      </div>

                      <p className="text-xs text-[var(--tarp-text-muted)] mt-1">
                        {summary.reasons.length > 0
                          ? `${summary.reasons.join(' · ')} · ${gradeInfo.sourceLabel}`
                          : [
                              course.teacherName,
                              gradeInfo.sourceLabel,
                              'No missing work',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                      </p>
                    </div>
                  </div>

                  {/* Dropdown Menu Toggle Button */}
                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    {onOpenCourse && (
                      <button
                        type="button"
                        onClick={() => onOpenCourse(course.id)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--tarp-accent-text)] hover:bg-[var(--tarp-accent-soft)] transition-colors whitespace-nowrap"
                      >
                        Open class
                      </button>
                    )}

                    {summary.developingOutcomesCount > 0 && (
                      <button
                        type="button"
                        onClick={() => onOpenCblForCourse(course.id)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 hover:opacity-90 transition-colors whitespace-nowrap"
                      >
                        {summary.developingOutcomesCount} CBL developing
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => toggleDropdown(course.id, open)}
                      aria-expanded={open}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                        missingItems.length > 0
                          ? 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-900/60 text-red-800 dark:text-red-300 hover:opacity-90'
                          : 'bg-[var(--tarp-surface-muted)] border-[var(--tarp-border)] text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-strong)]'
                      }`}
                    >
                      <span>
                        {missingItems.length > 0
                          ? `Missing assignments (${missingItems.length})`
                          : pastDueItems.length > 0
                            ? `Past due (${pastDueItems.length})`
                            : 'Missing assignments (0)'}
                      </span>
                      {open ? (
                        <ChevronDown className="w-4 h-4 shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 shrink-0" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Dropdown Body: Missing Assignments in this Class */}
                {open && (
                  <div className="border-t border-[var(--tarp-border)] bg-[var(--tarp-surface-muted)]">
                    {(missingItems.length > 0 || pastDueItems.length > 0) && (
                      <div className="px-5 py-2.5 border-b border-[var(--tarp-border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--tarp-text-muted)]">
                        <span className="font-medium">
                          {showPastDueInstead && missingItems.length > 0
                            ? `Showing ${missingItems.length} missing + ${pastDueItems.length} past due`
                            : missingItems.length > 0
                              ? `${missingItems.length} missing in ${course.name}${
                                  summary.missingPoints > 0
                                    ? ` · ${summary.missingPoints} pts total`
                                    : ''
                                }`
                              : `${pastDueItems.length} past-due items in ${course.name}`}
                        </span>

                        {missingItems.length > 0 && pastDueItems.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setShowPastDueByCourse((prev) => ({
                                ...prev,
                                [course.id]: !prev[course.id],
                              }))
                            }
                            className="font-medium text-[var(--tarp-accent-text)] hover:underline"
                          >
                            {showPastDueByCourse[course.id]
                              ? 'Hide past due'
                              : `Include past due (${pastDueItems.length})`}
                          </button>
                        )}
                      </div>
                    )}

                    {dropdownItems.length === 0 ? (
                      <div className="px-5 py-4 text-xs text-[var(--tarp-text-muted)] flex items-center justify-between gap-4">
                        <span>No missing assignments recorded for this class.</span>
                        {course.htmlUrl && (
                          <a
                            href={course.htmlUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-[var(--tarp-accent-text)] hover:underline"
                          >
                            <span>Open course</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    ) : (
                      <ul className="divide-y divide-[var(--tarp-border-subtle)] bg-[var(--tarp-surface)]">
                        {dropdownItems.map((item) => {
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
                          const subLabel = item.submissionTypes
                            .filter((t) => t !== 'none')
                            .slice(0, 1)
                            .map(formatSubmissionType)[0];
                          const countdown = formatDueCountdown(item.dueAt, now);
                          const exactDue = formatDueLabel(item.dueAt, now);
                          const estimate = estimateAssignmentTime(item);

                          return (
                            <li
                              key={item.id}
                              className="tarp-row px-5 py-3 flex items-center justify-between gap-4 hover:bg-[var(--tarp-surface-muted)] transition-colors"
                            >
                              <button
                                type="button"
                                onClick={() => onOpenAssignment(item)}
                                className="flex-1 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tarp-accent)] rounded"
                              >
                                <div className="flex items-center gap-2">
                                  {item.status === 'missing' ? (
                                    <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
                                  ) : (
                                    <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                                  )}
                                  <span className="text-sm font-medium text-[var(--tarp-text)] truncate">
                                    {item.title}
                                  </span>
                                </div>
                                <div className="pl-6 flex flex-wrap items-center gap-1.5 text-xs text-[var(--tarp-text-muted)] mt-0.5">
                                  {item.status === 'missing' && (
                                    <>
                                      <span className="text-red-700 dark:text-red-400 font-medium">
                                        {item.isIncomplete ? 'Missing / Incomplete' : 'Missing'}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                    </>
                                  )}
                                  <span
                                    title={exactDue}
                                    className="font-mono tabular-nums text-red-700 dark:text-red-400 font-medium"
                                  >
                                    {countdown.text}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums">{estimate.label} est.</span>
                                  {item.pointsPossible !== null && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="tabular-nums font-medium text-[var(--tarp-text-secondary)]">
                                        {item.score !== null
                                          ? `${item.score}/${item.pointsPossible} pts`
                                          : `${item.pointsPossible} pts`}
                                      </span>
                                    </>
                                  )}
                                  {subLabel && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>{subLabel}</span>
                                    </>
                                  )}
                                </div>
                              </button>

                              <div className="flex items-center gap-2 shrink-0">
                                {canTurnInDirectly && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenTurnIn(item)}
                                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] transition-colors whitespace-nowrap"
                                  >
                                    {item.isIncomplete ? 'Resubmit' : 'Turn in'}
                                  </button>
                                )}
                                {item.htmlUrl && (
                                  <a
                                    href={item.htmlUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`Open ${item.title} in Canvas`}
                                    title="Open in Canvas"
                                    className="p-1.5 text-[var(--tarp-text-muted)] hover:text-[var(--tarp-accent-text)] hover:bg-[var(--tarp-accent-soft)] rounded-lg transition-colors"
                                  >
                                    <ExternalLink className="w-4 h-4" />
                                  </a>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
