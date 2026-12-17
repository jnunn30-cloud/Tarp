import { useState, type FormEvent } from 'react';
import { ExternalLink, BookOpen, ArrowRight, Mail, Pencil, Check, X } from 'lucide-react';
import type { CanvasAssignment, CanvasCourse, CblSheetsResponse } from '../shared/types.ts';
import { formatDueCountdown, formatDueLabel } from '../utils/dateBuckets.ts';
import { estimateAssignmentTime } from '../utils/assignmentTimeEstimate.ts';
import { computeCourseGradeInfo } from '../utils/gradeMetrics.ts';
import { useNowTick } from '../hooks/useNowTick.ts';
import { isValidEmailAddress, type TeacherContact } from '../utils/teacherContacts.ts';

interface CourseGridViewProps {
  courses: CanvasCourse[];
  assignments: CanvasAssignment[];
  cblData?: CblSheetsResponse | null;
  localDoneIds: Set<string>;
  teacherContacts: Record<string, TeacherContact>;
  onSaveTeacherContact: (courseId: string, contact: TeacherContact) => void;
  onSelectCourseWork: (courseId: string) => void;
  onOpenAssignment: (assignment: CanvasAssignment) => void;
}

function CourseBannerPattern({ index }: { index: number }) {
  if (index % 4 === 0) {
    return (
      <svg
        aria-hidden="true"
        className="absolute inset-0 w-full h-full opacity-15 pointer-events-none"
        viewBox="0 0 400 120"
        preserveAspectRatio="none"
      >
        <circle cx="340" cy="20" r="65" fill="white" />
        <circle cx="380" cy="105" r="45" fill="white" />
      </svg>
    );
  }
  if (index % 4 === 1) {
    return (
      <svg
        aria-hidden="true"
        className="absolute inset-0 w-full h-full opacity-15 pointer-events-none"
        viewBox="0 0 400 120"
        preserveAspectRatio="none"
      >
        <polygon points="270,120 350,10 410,120" fill="white" />
        <polygon points="325,120 390,45 430,120" fill="white" />
      </svg>
    );
  }
  if (index % 4 === 2) {
    return (
      <svg
        aria-hidden="true"
        className="absolute inset-0 w-full h-full opacity-15 pointer-events-none"
        viewBox="0 0 400 120"
        preserveAspectRatio="none"
      >
        <rect x="290" y="-10" width="90" height="90" rx="18" transform="rotate(20 335 35)" fill="white" />
        <rect x="345" y="45" width="70" height="70" rx="14" transform="rotate(15 380 80)" fill="white" />
      </svg>
    );
  }
  return (
    <svg
      aria-hidden="true"
      className="absolute inset-0 w-full h-full opacity-15 pointer-events-none"
      viewBox="0 0 400 120"
      preserveAspectRatio="none"
    >
      <path d="M250 120 Q320 20 400 70 L400 120 Z" fill="white" />
      <circle cx="330" cy="25" r="24" fill="white" />
    </svg>
  );
}

export function CourseGridView({
  courses,
  assignments,
  cblData = null,
  localDoneIds,
  teacherContacts,
  onSaveTeacherContact,
  onSelectCourseWork,
  onOpenAssignment,
}: CourseGridViewProps) {
  const now = useNowTick();
  const nowMs = now.getTime();
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [draftTeacherName, setDraftTeacherName] = useState('');
  const [draftTeacherEmail, setDraftTeacherEmail] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  function startEditing(course: CanvasCourse) {
    const existing = teacherContacts[course.id];
    setEditingCourseId(course.id);
    setDraftTeacherName(existing?.teacherName || course.teacherName || '');
    setDraftTeacherEmail(existing?.email || '');
    setEditError(null);
  }

  function cancelEditing() {
    setEditingCourseId(null);
    setEditError(null);
  }

  function handleSaveCourseEmail(e: FormEvent, courseId: string) {
    e.preventDefault();
    const cleanedEmail = draftTeacherEmail.trim();
    if (cleanedEmail && !isValidEmailAddress(cleanedEmail)) {
      setEditError('Enter a valid email address.');
      return;
    }
    onSaveTeacherContact(courseId, {
      teacherName: draftTeacherName.trim(),
      email: cleanedEmail,
    });
    setEditingCourseId(null);
    setEditError(null);
  }

  function handleClearCourseEmail(courseId: string) {
    onSaveTeacherContact(courseId, {
      teacherName: '',
      email: '',
    });
    setEditingCourseId(null);
    setEditError(null);
  }

  if (courses.length === 0) {
    return (
      <div className="max-w-[960px] mx-auto px-4 sm:px-6 py-10">
        <div className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl p-10 text-center">
          <BookOpen className="w-10 h-10 text-[var(--tarp-text-muted)] mx-auto mb-3" />
          <h2 className="font-display text-lg font-semibold text-[var(--tarp-text)]">
            No active courses found
          </h2>
          <p className="text-sm text-[var(--tarp-text-muted)] mt-1">
            Try syncing Canvas or checking that your courses have upcoming deadlines.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-6">
      <div className="mb-5 flex items-baseline justify-between gap-4">
        <h1 className="font-display text-xl font-bold text-[var(--tarp-text)]">Your classes</h1>
        <span className="text-sm text-[var(--tarp-text-muted)] tabular-nums">
          {courses.length} {courses.length === 1 ? 'course' : 'courses'}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
        {courses.map((course) => {
          const allCourseItems = assignments.filter((a) => a.courseId === course.id);
          const courseItems = allCourseItems.filter((a) => {
            const isDone =
              a.status === 'submitted' || a.status === 'graded' || localDoneIds.has(a.id);
            return !isDone;
          });

          const upcomingItems = courseItems
            .filter(
              (a) =>
                a.status === 'assigned' &&
                (!a.dueAt || Date.parse(a.dueAt) >= nowMs - 1000 * 60 * 60 * 12)
            )
            .slice(0, 3);

          const missingCount = courseItems.filter((a) => a.status === 'missing').length;
          const pastDueCount = courseItems.filter((a) => a.status === 'past_due').length;

          const cblSheet = cblData?.courses.find((c) => c.courseId === course.id);
          const gradeInfo = computeCourseGradeInfo(course, allCourseItems, cblSheet);
          const contact = teacherContacts[course.id];
          const isEditing = editingCourseId === course.id;

          return (
            <article
              key={course.id}
              className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden flex flex-col hover:border-[var(--tarp-border-strong)] transition-colors"
            >
              {/* Course Header Banner */}
              <div
                className="relative h-28 p-5 flex flex-col justify-between overflow-hidden"
                style={{ backgroundColor: course.color }}
              >
                <CourseBannerPattern index={course.bannerPatternIndex} />
                <div className="relative z-10 min-w-0">
                  <button
                    type="button"
                    onClick={() => onSelectCourseWork(course.id)}
                    className="text-left w-full group focus-visible:outline-none"
                  >
                    <h2 className="font-display text-lg font-bold text-white truncate group-hover:underline">
                      {course.name}
                    </h2>
                  </button>
                  {(course.courseCode || course.termName) && (
                    <p className="text-xs text-white/90 truncate mt-0.5">
                      {[course.courseCode, course.termName].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>

                {(contact?.teacherName || course.teacherName) && (
                  <p className="relative z-10 text-xs font-medium text-white/95 truncate">
                    {contact?.teacherName || course.teacherName}
                  </p>
                )}
              </div>

              {/* Upcoming Work Preview Body */}
              <div className="p-4 flex-1 flex flex-col justify-between min-h-[124px]">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <span className="text-xs font-medium text-[var(--tarp-text-muted)]">
                      Upcoming work
                    </span>
                    {missingCount > 0 ? (
                      <span className="text-xs font-medium text-red-700 dark:text-red-400 tabular-nums">
                        {missingCount} missing
                      </span>
                    ) : pastDueCount > 0 ? (
                      <span className="text-xs font-medium text-amber-700 dark:text-amber-400 tabular-nums">
                        {pastDueCount} past due
                      </span>
                    ) : null}
                  </div>

                  {upcomingItems.length === 0 ? (
                    <p className="text-sm text-[var(--tarp-text-muted)] py-2">
                      No upcoming work due soon.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {upcomingItems.map((item) => {
                        const countdown = formatDueCountdown(item.dueAt, now);
                        const exactDue = formatDueLabel(item.dueAt, now);
                        const estimate = estimateAssignmentTime(item);
                        return (
                          <li key={item.id}>
                            <button
                              type="button"
                              onClick={() => onOpenAssignment(item)}
                              title={exactDue}
                              className="w-full text-left group rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tarp-accent)]"
                            >
                              <p className="text-xs font-mono tabular-nums text-[var(--tarp-text-muted)] truncate">
                                <span
                                  className={
                                    countdown.isOverdue
                                      ? 'text-red-700 dark:text-red-400 font-semibold'
                                      : undefined
                                  }
                                >
                                  {countdown.text}
                                </span>
                                <span aria-hidden="true"> · </span>
                                <span>{estimate.label}</span>
                              </p>
                              <p className="text-sm font-medium text-[var(--tarp-text)] truncate group-hover:text-[var(--tarp-accent-text)] group-hover:underline">
                                {item.title}
                              </p>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>

              {/* Teacher Email Attachment Strip */}
              <div className="px-4 py-2.5 border-t border-[var(--tarp-border-subtle)] bg-[var(--tarp-surface)]">
                {isEditing ? (
                  <form
                    onSubmit={(e) => handleSaveCourseEmail(e, course.id)}
                    className="space-y-2"
                  >
                    <input
                      type="text"
                      value={draftTeacherName}
                      onChange={(e) => setDraftTeacherName(e.target.value)}
                      placeholder="Teacher name (optional)"
                      aria-label={`Teacher name for ${course.name}`}
                      className="w-full px-2.5 py-1.5 text-xs bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] rounded-md text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                    />
                    <input
                      type="email"
                      value={draftTeacherEmail}
                      onChange={(e) => {
                        setDraftTeacherEmail(e.target.value);
                        setEditError(null);
                      }}
                      placeholder="teacher@school.edu"
                      aria-label={`Teacher email for ${course.name}`}
                      className="w-full px-2.5 py-1.5 text-xs bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] rounded-md text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                    />
                    {editError && (
                      <p className="text-xs text-red-600 dark:text-red-400">{editError}</p>
                    )}
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      {contact?.email ? (
                        <button
                          type="button"
                          onClick={() => handleClearCourseEmail(course.id)}
                          className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline"
                        >
                          Remove
                        </button>
                      ) : (
                        <span />
                      )}
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={cancelEditing}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]"
                        >
                          <X className="w-3 h-3" />
                          <span>Cancel</span>
                        </button>
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)]"
                        >
                          <Check className="w-3 h-3" />
                          <span>Save</span>
                        </button>
                      </div>
                    </div>
                  </form>
                ) : contact?.email ? (
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Mail className="w-3.5 h-3.5 text-[var(--tarp-accent-text)] shrink-0" />
                      <span
                        className="text-xs text-[var(--tarp-text-secondary)] truncate"
                        title={contact.email}
                      >
                        {contact.email}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => startEditing(course)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--tarp-accent-text)] hover:underline shrink-0 whitespace-nowrap"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => startEditing(course)}
                    className="w-full flex items-center justify-between gap-2 text-xs font-medium text-[var(--tarp-text-muted)] hover:text-[var(--tarp-accent-text)] transition-colors"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 shrink-0" />
                      <span>Attach teacher email</span>
                    </span>
                    <span className="text-[var(--tarp-accent-text)]">+ Add</span>
                  </button>
                )}
              </div>

              {/* Footer Actions */}
              <div className="px-4 py-3 border-t border-[var(--tarp-border-subtle)] flex items-center justify-between gap-3 bg-[var(--tarp-surface-muted)]">
                <div className="text-xs text-[var(--tarp-text-muted)] tabular-nums truncate">
                  {gradeInfo.percent !== null
                    ? `Grade: ${gradeInfo.percent}%${gradeInfo.letter ? ` (${gradeInfo.letter})` : ''}`
                    : gradeInfo.letter
                      ? `Grade: ${gradeInfo.letter}`
                      : `${courseItems.length} open`}
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  {course.htmlUrl && (
                    <a
                      href={course.htmlUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]"
                      title="Open course in Canvas"
                    >
                      <span>Canvas</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => onSelectCourseWork(course.id)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--tarp-accent-text)] hover:underline"
                  >
                    <span>Open class</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
