import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  ExternalLink,
  FileQuestion,
  Mail,
  MessageSquare,
  Pencil,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  CanvasAssignment,
  CanvasConnectionMode,
  CanvasCourse,
  CblOutcomeStatus,
  CblSheetsResponse,
} from '../shared/types.ts';
import {
  formatDueCountdown,
  formatDueLabel,
  formatSubmissionType,
} from '../utils/dateBuckets.ts';
import {
  estimateAssignmentTime,
  formatMinutesEstimate,
} from '../utils/assignmentTimeEstimate.ts';
import { computeCourseGradeInfo } from '../utils/gradeMetrics.ts';
import { useNowTick } from '../hooks/useNowTick.ts';
import { isValidEmailAddress, type TeacherContact } from '../utils/teacherContacts.ts';

type CourseFilterTab = 'all' | 'open' | 'attention' | 'done';

interface CourseDetailViewProps {
  course: CanvasCourse;
  courses: CanvasCourse[];
  assignments: CanvasAssignment[];
  cblSheet?: CblSheetsResponse['courses'][number];
  connectionMode: CanvasConnectionMode;
  localDoneIds: Set<string>;
  teacherContact?: TeacherContact;
  onSaveTeacherContact: (courseId: string, contact: TeacherContact) => void;
  onSelectCourse: (courseId: string) => void;
  onBackToClasses: () => void;
  onToggleLocalDone: (assignmentId: string) => void;
  onOpenAssignment: (assignment: CanvasAssignment) => void;
  onOpenTurnIn: (assignment: CanvasAssignment) => void;
  onAskTutor: (assignment: CanvasAssignment) => void;
  onOpenCblSheet: (courseId: string) => void;
}

function AssignmentKindIcon({ kind, color }: { kind: CanvasAssignment['kind']; color: string }) {
  const Icon =
    kind === 'quiz' ? FileQuestion : kind === 'discussion' ? MessageSquare : ClipboardList;

  return (
    <div
      className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
      style={{ backgroundColor: `${color}22`, color }}
      aria-hidden="true"
    >
      <Icon className="w-4 h-4" />
    </div>
  );
}

function cblStatusText(status: CblOutcomeStatus): { label: string; className: string } {
  switch (status) {
    case 'exceeds':
      return { label: 'Exceeds', className: 'text-emerald-700 dark:text-emerald-400' };
    case 'mastered':
      return { label: 'Mastered', className: 'text-emerald-700 dark:text-emerald-400' };
    case 'approaching':
      return { label: 'Approaching', className: 'text-amber-700 dark:text-amber-400' };
    case 'developing':
      return { label: 'Developing', className: 'text-red-700 dark:text-red-400' };
    default:
      return { label: 'Unassessed', className: 'text-[var(--tarp-text-muted)]' };
  }
}

export function CourseDetailView({
  course,
  courses,
  assignments,
  cblSheet,
  connectionMode,
  localDoneIds,
  teacherContact,
  onSaveTeacherContact,
  onSelectCourse,
  onBackToClasses,
  onToggleLocalDone,
  onOpenAssignment,
  onOpenTurnIn,
  onAskTutor,
  onOpenCblSheet,
}: CourseDetailViewProps) {
  const now = useNowTick();
  const [filterTab, setFilterTab] = useState<CourseFilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isEditingTeacher, setIsEditingTeacher] = useState(false);
  const [draftTeacherName, setDraftTeacherName] = useState('');
  const [draftTeacherEmail, setDraftTeacherEmail] = useState('');
  const [teacherError, setTeacherError] = useState<string | null>(null);
  const [showOutcomes, setShowOutcomes] = useState(false);

  const courseAssignments = useMemo(
    () => assignments.filter((a) => a.courseId === course.id),
    [assignments, course.id]
  );

  const gradeInfo = useMemo(
    () => computeCourseGradeInfo(course, courseAssignments, cblSheet),
    [course, courseAssignments, cblSheet]
  );

  const stats = useMemo(() => {
    let openCount = 0;
    let missingCount = 0;
    let pastDueCount = 0;
    let doneCount = 0;
    let openEstimatedMinutes = 0;
    let earnedPoints = 0;
    let possiblePoints = 0;

    for (const item of courseAssignments) {
      const isDone =
        item.status === 'submitted' || item.status === 'graded' || localDoneIds.has(item.id);
      if (isDone) {
        doneCount += 1;
      } else {
        openCount += 1;
        openEstimatedMinutes += estimateAssignmentTime(item).minutes;
        if (item.status === 'missing') missingCount += 1;
        else if (item.status === 'past_due') pastDueCount += 1;
      }

      if (
        (item.status === 'graded' || item.status === 'missing') &&
        !item.isExcused &&
        item.score !== null &&
        item.pointsPossible !== null &&
        item.pointsPossible > 0
      ) {
        earnedPoints += item.score;
        possiblePoints += item.pointsPossible;
      }
    }

    return {
      totalCount: courseAssignments.length,
      openCount,
      missingCount,
      pastDueCount,
      attentionCount: missingCount + pastDueCount,
      doneCount,
      openEstimatedMinutes,
      earnedPoints: Number(earnedPoints.toFixed(1)),
      possiblePoints: Number(possiblePoints.toFixed(1)),
    };
  }, [courseAssignments, localDoneIds]);

  const filteredAssignments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = courseAssignments.filter((item) => {
      if (q) {
        const hay = `${item.title} ${item.descriptionText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const isDone =
        item.status === 'submitted' || item.status === 'graded' || localDoneIds.has(item.id);
      if (filterTab === 'open') return !isDone;
      if (filterTab === 'attention') {
        return !isDone && (item.status === 'missing' || item.status === 'past_due');
      }
      if (filterTab === 'done') return isDone;
      return true;
    });

    const getPriority = (item: CanvasAssignment): number => {
      const isDone =
        item.status === 'submitted' || item.status === 'graded' || localDoneIds.has(item.id);
      if (isDone) return 3;
      if (item.status === 'missing' || item.status === 'past_due') return 0;
      if (item.dueAt) return 1;
      return 2;
    };

    return [...list].sort((a, b) => {
      const pa = getPriority(a);
      const pb = getPriority(b);
      if (pa !== pb) return pa - pb;
      const aMs = a.dueAt ? Date.parse(a.dueAt) : Number.NaN;
      const bMs = b.dueAt ? Date.parse(b.dueAt) : Number.NaN;
      if (pa === 3) {
        // Done: most recent first
        return (Number.isNaN(bMs) ? 0 : bMs) - (Number.isNaN(aMs) ? 0 : aMs);
      }
      if (pa === 0) {
        // Missing/past due: most recent first
        return (Number.isNaN(bMs) ? 0 : bMs) - (Number.isNaN(aMs) ? 0 : aMs);
      }
      // Open upcoming: soonest due first
      return (
        (Number.isNaN(aMs) ? Number.MAX_SAFE_INTEGER : aMs) -
        (Number.isNaN(bMs) ? Number.MAX_SAFE_INTEGER : bMs)
      );
    });
  }, [courseAssignments, filterTab, searchQuery, localDoneIds]);

  function startEditTeacher() {
    setDraftTeacherName(teacherContact?.teacherName || course.teacherName || '');
    setDraftTeacherEmail(teacherContact?.email || '');
    setTeacherError(null);
    setIsEditingTeacher(true);
  }

  function handleSaveTeacher(e: FormEvent) {
    e.preventDefault();
    const cleaned = draftTeacherEmail.trim();
    if (cleaned && !isValidEmailAddress(cleaned)) {
      setTeacherError('Enter a valid email address.');
      return;
    }
    onSaveTeacherContact(course.id, {
      teacherName: draftTeacherName.trim(),
      email: cleaned,
    });
    setIsEditingTeacher(false);
    setTeacherError(null);
  }

  const displayTeacher = teacherContact?.teacherName || course.teacherName;
  const lowGrade = gradeInfo.percent !== null && gradeInfo.percent < 80;

  return (
    <div className="max-w-[1040px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Top Breadcrumb + Class Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToClasses}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--tarp-text-secondary)] hover:text-[var(--tarp-text)] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>All classes</span>
        </button>

        {courses.length > 1 && (
          <div className="flex items-center gap-2">
            <label htmlFor="course-detail-switcher" className="text-xs text-[var(--tarp-text-muted)]">
              Switch class
            </label>
            <select
              id="course-detail-switcher"
              value={course.id}
              onChange={(e) => {
                setIsEditingTeacher(false);
                onSelectCourse(e.target.value);
              }}
              className="px-3 py-1.5 text-sm bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-lg text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)] max-w-[240px]"
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Class Header Card */}
      <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
        <div className="h-3 w-full" style={{ backgroundColor: course.color }} aria-hidden="true" />
        <div className="p-5 sm:p-6 flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="w-3 h-3 rounded-xs shrink-0"
                style={{ backgroundColor: course.color }}
              />
              <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--tarp-text)] [text-wrap:balance]">
                {course.name}
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--tarp-text-muted)]">
              {course.courseCode && <span>{course.courseCode}</span>}
              {course.courseCode && course.termName && <span aria-hidden="true">·</span>}
              {course.termName && <span>{course.termName}</span>}
              {(course.courseCode || course.termName) && displayTeacher && (
                <span aria-hidden="true">·</span>
              )}
              {displayTeacher && (
                <span className="text-[var(--tarp-text-secondary)] font-medium">
                  {displayTeacher}
                </span>
              )}
              {teacherContact?.email && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-[var(--tarp-text-secondary)]">
                    <Mail className="w-3 h-3 text-[var(--tarp-accent-text)]" />
                    <span>{teacherContact.email}</span>
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={startEditTeacher}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-strong)] transition-colors"
            >
              {teacherContact?.email ? (
                <>
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit teacher email</span>
                </>
              ) : (
                <>
                  <Mail className="w-3.5 h-3.5" />
                  <span>Add teacher email</span>
                </>
              )}
            </button>

            {connectionMode === 'token' && (
              <button
                type="button"
                onClick={() => onOpenCblSheet(course.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-strong)] transition-colors"
              >
                <ClipboardCheck className="w-3.5 h-3.5 text-[var(--tarp-accent-text)]" />
                <span>CBL sheet</span>
              </button>
            )}

            {course.htmlUrl && (
              <a
                href={course.htmlUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] transition-colors"
              >
                <span>Open in Canvas</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>

        {isEditingTeacher && (
          <form
            onSubmit={handleSaveTeacher}
            className="px-5 sm:px-6 pb-5 pt-3 border-t border-[var(--tarp-border-subtle)] bg-[var(--tarp-surface-muted)] flex flex-col sm:flex-row sm:items-end gap-3"
          >
            <div className="flex-1 min-w-0">
              <label
                htmlFor="course-teacher-name"
                className="block text-xs font-medium text-[var(--tarp-text-secondary)] mb-1"
              >
                Teacher name
              </label>
              <input
                id="course-teacher-name"
                type="text"
                value={draftTeacherName}
                onChange={(e) => setDraftTeacherName(e.target.value)}
                placeholder="Teacher name"
                className="w-full px-3 py-1.5 text-sm bg-[var(--tarp-surface)] border border-[var(--tarp-border-strong)] rounded-lg text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
              />
            </div>
            <div className="flex-1 min-w-0">
              <label
                htmlFor="course-teacher-email"
                className="block text-xs font-medium text-[var(--tarp-text-secondary)] mb-1"
              >
                Teacher email (for extension requests)
              </label>
              <input
                id="course-teacher-email"
                type="email"
                value={draftTeacherEmail}
                onChange={(e) => {
                  setDraftTeacherEmail(e.target.value);
                  setTeacherError(null);
                }}
                placeholder="teacher@school.edu"
                className="w-full px-3 py-1.5 text-sm bg-[var(--tarp-surface)] border border-[var(--tarp-border-strong)] rounded-lg text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
              />
              {teacherError && (
                <p className="text-xs text-red-600 dark:text-red-400 mt-1">{teacherError}</p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setIsEditingTeacher(false);
                  setTeacherError(null);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)]"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
            </div>
          </form>
        )}
      </section>

      {/* 4-Column Class Grade & Workload Strip */}
      <div className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--tarp-border)]">
        <div className="p-4">
          <p className="text-xs text-[var(--tarp-text-muted)]">Class grade</p>
          <p
            className={`font-display text-2xl font-bold tabular-nums mt-1 ${
              gradeInfo.percent === null
                ? 'text-[var(--tarp-text)]'
                : lowGrade
                  ? 'text-red-700 dark:text-red-400'
                  : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {gradeInfo.percent !== null
              ? `${gradeInfo.percent}%${gradeInfo.letter ? ` (${gradeInfo.letter})` : ''}`
              : gradeInfo.letter ?? '—'}
          </p>
          <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5 truncate">
            {gradeInfo.cblScoreText
              ? `${gradeInfo.cblScoreText} · ${gradeInfo.sourceLabel}`
              : gradeInfo.sourceLabel}
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs text-[var(--tarp-text-muted)]">Open assignments</p>
          <p className="font-display text-2xl font-bold text-[var(--tarp-text)] tabular-nums mt-1">
            {stats.openCount}
          </p>
          <p className="text-xs text-[var(--tarp-text-muted)] font-mono tabular-nums mt-0.5">
            {stats.openCount > 0
              ? `${formatMinutesEstimate(stats.openEstimatedMinutes)} est. total`
              : 'All caught up'}
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs text-[var(--tarp-text-muted)]">
            {connectionMode === 'token' ? 'Missing & past due' : 'Past due'}
          </p>
          <p
            className={`font-display text-2xl font-bold tabular-nums mt-1 ${
              stats.attentionCount > 0
                ? 'text-red-700 dark:text-red-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {stats.attentionCount}
          </p>
          <p className="text-xs text-[var(--tarp-text-muted)] tabular-nums mt-0.5">
            {stats.missingCount > 0 || stats.pastDueCount > 0
              ? [
                  stats.missingCount > 0 ? `${stats.missingCount} missing` : null,
                  stats.pastDueCount > 0 ? `${stats.pastDueCount} past due` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')
              : 'None overdue'}
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs text-[var(--tarp-text-muted)]">Completed</p>
          <p className="font-display text-2xl font-bold text-[var(--tarp-text)] tabular-nums mt-1">
            {stats.doneCount}
            <span className="text-sm font-normal text-[var(--tarp-text-muted)]">
              {' '}
              / {stats.totalCount}
            </span>
          </p>
          <p className="text-xs text-[var(--tarp-text-muted)] font-mono tabular-nums mt-0.5">
            {stats.possiblePoints > 0
              ? `${stats.earnedPoints} / ${stats.possiblePoints} pts graded`
              : 'No scored points yet'}
          </p>
        </div>
      </div>

      {/* Optional CBL Outcomes Snapshot */}
      {cblSheet && cblSheet.outcomes.length > 0 && (
        <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => setShowOutcomes((prev) => !prev)}
              aria-expanded={showOutcomes}
              className="text-left flex items-center gap-2.5 min-w-0"
            >
              <ClipboardCheck className="w-4 h-4 text-[var(--tarp-accent-text)] shrink-0" />
              <span className="font-display text-sm font-semibold text-[var(--tarp-text)]">
                CBL Mastery Outcomes
              </span>
              <span className="text-xs font-mono tabular-nums text-[var(--tarp-text-muted)]">
                ({cblSheet.outcomes.length})
              </span>
            </button>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setShowOutcomes((prev) => !prev)}
                className="text-xs font-medium text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]"
              >
                {showOutcomes ? 'Hide' : 'Show'}
              </button>
              <button
                type="button"
                onClick={() => onOpenCblSheet(course.id)}
                className="text-xs font-medium text-[var(--tarp-accent-text)] hover:underline"
              >
                Full sheet
              </button>
            </div>
          </div>

          {showOutcomes && (
            <div className="border-t border-[var(--tarp-border-subtle)] divide-y divide-[var(--tarp-border-subtle)]">
              {cblSheet.outcomes.map((outcome) => {
                const st = cblStatusText(outcome.status);
                return (
                  <div
                    key={outcome.id}
                    className="px-5 py-3 flex items-center justify-between gap-4 text-sm"
                  >
                    <span className="text-[var(--tarp-text)] truncate">{outcome.title}</span>
                    <div className="flex items-center gap-3 shrink-0 text-xs font-mono tabular-nums">
                      <span className={`font-sans font-medium ${st.className}`}>{st.label}</span>
                      <span className="text-[var(--tarp-text-secondary)]">
                        {outcome.score !== null
                          ? `${outcome.score}${outcome.pointsPossible ? ` / ${outcome.pointsPossible}` : ''}`
                          : '—'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Assignments List for This Class */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Class assignment filter"
            className="inline-flex items-center gap-1 p-1 bg-[var(--tarp-surface-track)] rounded-lg self-start overflow-x-auto max-w-full"
          >
            {(
              [
                { id: 'all', label: 'All', count: stats.totalCount },
                { id: 'open', label: 'Open', count: stats.openCount },
                {
                  id: 'attention',
                  label: connectionMode === 'token' ? 'Missing & past due' : 'Past due',
                  count: stats.attentionCount,
                },
                { id: 'done', label: 'Graded & done', count: stats.doneCount },
              ] as const
            ).map((tab) => {
              const active = filterTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilterTab(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                    active
                      ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                      : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      tab.id === 'attention' && tab.count > 0 && !active
                        ? 'text-red-600 dark:text-red-400 font-semibold'
                        : 'text-[var(--tarp-text-muted)]'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[var(--tarp-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search this class..."
              aria-label={`Search assignments in ${course.name}`}
              className="w-full sm:w-56 pl-9 pr-3 py-1.5 text-sm bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-lg text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
            />
          </div>
        </div>

        {filteredAssignments.length === 0 ? (
          <div className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl p-10 text-center">
            <CheckCircle2 className="w-10 h-10 text-emerald-600 dark:text-emerald-400 mx-auto mb-3" />
            <h2 className="font-display text-lg font-semibold text-[var(--tarp-text)]">
              {searchQuery ? 'No matching assignments' : 'No assignments in this view'}
            </h2>
            <p className="text-sm text-[var(--tarp-text-muted)] mt-1">
              {searchQuery
                ? 'Try clearing your search term or switching filter tabs.'
                : 'Synced assignments for this class will appear here.'}
            </p>
            {(searchQuery || filterTab !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setFilterTab('all');
                }}
                className="mt-4 px-4 py-2 text-sm font-medium text-[var(--tarp-accent-text)] bg-[var(--tarp-accent-soft)] rounded-lg transition-colors"
              >
                Show all assignments
              </button>
            )}
          </div>
        ) : (
          <div className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
            <ul className="divide-y divide-[var(--tarp-border-subtle)]">
              {filteredAssignments.map((item) => {
                const isLocalDone = localDoneIds.has(item.id);
                const isCompleted =
                  item.status === 'submitted' || item.status === 'graded' || isLocalDone;
                const countdown = formatDueCountdown(item.dueAt, now);
                const exactDue = formatDueLabel(item.dueAt, now);
                const estimate = estimateAssignmentTime(item);
                const dueMs = item.dueAt ? Date.parse(item.dueAt) : Number.NaN;
                const isUrgent =
                  !isCompleted &&
                  item.status === 'assigned' &&
                  !Number.isNaN(dueMs) &&
                  dueMs >= now.getTime() &&
                  dueMs - now.getTime() <= 1000 * 60 * 60 * 24;

                const submissionLabel = item.submissionTypes
                  .filter((t) => t !== 'none')
                  .slice(0, 1)
                  .map(formatSubmissionType)[0];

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

                const itemPercent =
                  item.score !== null && item.pointsPossible !== null && item.pointsPossible > 0
                    ? Number(((item.score / item.pointsPossible) * 100).toFixed(0))
                    : null;

                return (
                  <li
                    key={item.id}
                    className="tarp-row px-4 sm:px-5 py-3.5 flex items-center gap-3.5 hover:bg-[var(--tarp-surface-muted)] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onToggleLocalDone(item.id)}
                      aria-label={
                        isCompleted
                          ? `Mark ${item.title} as not done`
                          : `Mark ${item.title} as done`
                      }
                      title={isCompleted ? 'Marked done' : 'Mark as done'}
                      className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                        isCompleted
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'border-[var(--tarp-border-strong)] text-transparent hover:border-[var(--tarp-accent)]'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                    </button>

                    <AssignmentKindIcon kind={item.kind} color={course.color} />

                    <button
                      type="button"
                      onClick={() => onOpenAssignment(item)}
                      className="flex-1 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tarp-accent)] rounded"
                    >
                      <p
                        className={`text-[15px] font-medium truncate ${
                          isCompleted
                            ? 'text-[var(--tarp-text-muted)] line-through'
                            : 'text-[var(--tarp-text)]'
                        }`}
                      >
                        {item.title}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[var(--tarp-text-muted)] mt-0.5">
                        <span className="font-mono tabular-nums text-[var(--tarp-text-secondary)]">
                          {estimate.label} est.
                        </span>
                        {item.pointsPossible !== null && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {item.score !== null
                                ? `${item.score}/${item.pointsPossible} pts${
                                    itemPercent !== null ? ` (${itemPercent}%)` : ''
                                  }`
                                : `${item.pointsPossible} pts`}
                            </span>
                          </>
                        )}
                        {submissionLabel && (
                          <>
                            <span aria-hidden="true" className="hidden sm:inline">
                              ·
                            </span>
                            <span className="hidden sm:inline">{submissionLabel}</span>
                          </>
                        )}
                      </div>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right" title={exactDue}>
                        <p
                          className={`text-xs font-mono tabular-nums ${
                            (item.status === 'missing' || countdown.isOverdue) && !isCompleted
                              ? 'text-red-700 dark:text-red-400 font-semibold'
                              : (item.status === 'past_due' && !isCompleted) || isUrgent
                                ? 'text-amber-700 dark:text-amber-400 font-semibold'
                                : 'text-[var(--tarp-text-muted)]'
                          }`}
                        >
                          {countdown.text}
                        </p>
                        <p className="text-xs mt-0.5 flex items-center justify-end gap-1">
                          {item.status === 'graded' ? (
                            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                              Graded{item.grade ? ` (${item.grade})` : ''}
                            </span>
                          ) : item.status === 'submitted' ? (
                            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                              Turned in
                            </span>
                          ) : isLocalDone ? (
                            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                              Done
                            </span>
                          ) : item.status === 'missing' ? (
                            <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 font-medium">
                              <AlertCircle className="w-3 h-3 shrink-0" />
                              <span>{item.isIncomplete ? 'Missing / Incomplete' : 'Missing'}</span>
                            </span>
                          ) : item.status === 'past_due' ? (
                            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
                              <Clock className="w-3 h-3" />
                              <span>Past due</span>
                            </span>
                          ) : isUrgent ? (
                            <span className="text-amber-700 dark:text-amber-400 font-medium">
                              Due soon
                            </span>
                          ) : (
                            <span className="text-[var(--tarp-text-muted)]">Assigned</span>
                          )}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => onAskTutor(item)}
                        aria-label={`Ask Robert about ${item.title}`}
                        title="Ask Robert"
                        className="hidden sm:inline-flex p-2 text-[var(--tarp-text-muted)] hover:text-[var(--tarp-accent-text)] hover:bg-[var(--tarp-accent-soft)] rounded-lg transition-colors"
                      >
                        <Sparkles className="w-4 h-4" />
                      </button>

                      {canTurnInDirectly && (
                        <button
                          type="button"
                          onClick={() => onOpenTurnIn(item)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            item.status === 'submitted' || item.status === 'graded'
                              ? 'bg-[var(--tarp-surface-strong)] text-[var(--tarp-text-secondary)] hover:opacity-90'
                              : 'bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)]'
                          }`}
                        >
                          {item.status === 'submitted' ||
                          item.status === 'graded' ||
                          item.isIncomplete
                            ? 'Resubmit'
                            : 'Turn in'}
                        </button>
                      )}

                      {item.htmlUrl && (
                        <a
                          href={item.htmlUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open ${item.title} in Canvas`}
                          title="Open in Canvas"
                          className="p-2 text-[var(--tarp-text-muted)] hover:text-[var(--tarp-accent-text)] hover:bg-[var(--tarp-accent-soft)] rounded-lg transition-colors"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
