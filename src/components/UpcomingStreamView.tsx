import { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  FileQuestion,
  MessageSquare,
  Search,
  CheckCircle2,
  AlertCircle,
  Clock,
} from 'lucide-react';
import type { CanvasAssignment, CanvasConnectionMode, CanvasCourse } from '../shared/types.ts';
import {
  formatDueCountdown,
  formatDueLabel,
  formatSubmissionType,
  groupAssignedUpcoming,
  groupMissingWork,
  type AssignmentBucket,
} from '../utils/dateBuckets.ts';
import { estimateAssignmentTime } from '../utils/assignmentTimeEstimate.ts';
import { useNowTick } from '../hooks/useNowTick.ts';

export type TodoStatusTab = 'assigned' | 'past_due' | 'missing' | 'done';

interface UpcomingStreamViewProps {
  assignments: CanvasAssignment[];
  courses: CanvasCourse[];
  connectionMode: CanvasConnectionMode;
  selectedCourseId: string | null;
  onSelectCourse: (courseId: string | null) => void;
  statusTab: TodoStatusTab;
  onChangeStatusTab: (tab: TodoStatusTab) => void;
  localDoneIds: Set<string>;
  onToggleLocalDone: (id: string) => void;
  onOpenAssignment: (assignment: CanvasAssignment) => void;
  onOpenTurnIn: (assignment: CanvasAssignment) => void;
  onSwitchAccount: () => void;
  counts: {
    assigned: number;
    pastDue: number;
    missing: number;
    done: number;
  };
}

function AssignmentTypeIcon({ kind, color }: { kind: CanvasAssignment['kind']; color: string }) {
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

export function UpcomingStreamView({
  assignments,
  courses,
  connectionMode,
  selectedCourseId,
  onSelectCourse,
  statusTab,
  onChangeStatusTab,
  localDoneIds,
  onToggleLocalDone,
  onOpenAssignment,
  onOpenTurnIn,
  onSwitchAccount,
  counts,
}: UpcomingStreamViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedBuckets, setCollapsedBuckets] = useState<Record<string, boolean>>({});

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assignments.filter((item) => {
      if (selectedCourseId && item.courseId !== selectedCourseId) return false;
      if (q) {
        const hay = `${item.title} ${item.courseName} ${item.courseCode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      const isDone =
        item.status === 'submitted' || item.status === 'graded' || localDoneIds.has(item.id);
      if (statusTab === 'done') return isDone;
      if (statusTab === 'missing') return !isDone && item.status === 'missing';
      if (statusTab === 'past_due') return !isDone && item.status === 'past_due';
      return !isDone && item.status === 'assigned';
    });
  }, [assignments, selectedCourseId, searchQuery, statusTab, localDoneIds]);

  const buckets: AssignmentBucket[] = useMemo(() => {
    if (statusTab === 'assigned') {
      return groupAssignedUpcoming(filtered);
    }
    if (statusTab === 'missing' || statusTab === 'past_due') {
      return groupMissingWork(filtered);
    }
    const sortedDone = [...filtered].sort((a, b) => {
      const aTime = a.dueAt ? Date.parse(a.dueAt) : 0;
      const bTime = b.dueAt ? Date.parse(b.dueAt) : 0;
      return bTime - aTime;
    });
    return [{ id: 'done-all', label: 'Completed & turned in', items: sortedDone, defaultOpen: true }];
  }, [filtered, statusTab]);

  function isBucketOpen(bucket: AssignmentBucket): boolean {
    if (bucket.id in collapsedBuckets) {
      return !collapsedBuckets[bucket.id];
    }
    return bucket.defaultOpen;
  }

  function toggleBucket(bucket: AssignmentBucket) {
    const currentlyOpen = isBucketOpen(bucket);
    setCollapsedBuckets((prev) => ({
      ...prev,
      [bucket.id]: currentlyOpen,
    }));
  }

  const now = useNowTick();
  const visibleBuckets = buckets.filter((b) => b.items.length > 0);

  return (
    <div className="max-w-[960px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Workspace Toolbar: Status Segmented Tabs + Search + Course Filter */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        {/* Segmented Filter Tabs */}
        <div
          role="tablist"
          aria-label="Assignment status filter"
          className="inline-flex items-center gap-1 p-1 bg-[var(--tarp-surface-track)] rounded-lg self-start overflow-x-auto max-w-full"
        >
          {(
            [
              { id: 'assigned', label: 'Assigned', count: counts.assigned },
              { id: 'past_due', label: 'Past due', count: counts.pastDue },
              { id: 'missing', label: 'Missing', count: counts.missing },
              { id: 'done', label: 'Done', count: counts.done },
            ] as const
          ).map((tab) => {
            const active = statusTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangeStatusTab(tab.id)}
                className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                  active
                    ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                    : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`text-xs font-mono tabular-nums ${
                    tab.id === 'missing' && tab.count > 0 && !active
                      ? 'text-red-600 dark:text-red-400 font-semibold'
                      : tab.id === 'past_due' && tab.count > 0 && !active
                        ? 'text-amber-700 dark:text-amber-400 font-semibold'
                        : 'text-[var(--tarp-text-muted)]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search + Course Dropdown */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--tarp-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search assignments..."
              aria-label="Search assignments"
              className="w-full sm:w-52 pl-9 pr-3 py-1.5 text-sm bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-lg text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)] focus:border-[var(--tarp-accent)]"
            />
          </div>

          <select
            aria-label="Filter by course"
            value={selectedCourseId ?? ''}
            onChange={(e) => onSelectCourse(e.target.value || null)}
            className="px-3 py-1.5 text-sm bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-lg text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)] focus:border-[var(--tarp-accent)] max-w-full sm:max-w-[200px]"
          >
            <option value="">All classes</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {connectionMode === 'ics' && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-lg bg-[var(--tarp-surface-strong)] border border-[var(--tarp-border)] text-xs text-[var(--tarp-text-secondary)]">
          <span>
            Calendar Feed (.ics) is read-only. Connect with a Canvas Access Token to turn in assignments directly here.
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

      {/* Empty State */}
      {visibleBuckets.length === 0 && (
        <div className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl p-10 text-center">
          <CheckCircle2 className="w-10 h-10 text-emerald-600 dark:text-emerald-400 mx-auto mb-3" />
          <h2 className="font-display text-lg font-semibold text-[var(--tarp-text)]">
            {statusTab === 'missing'
              ? connectionMode === 'ics'
                ? 'Submission status unavailable in Calendar Feed'
                : 'No missing assignments'
              : statusTab === 'past_due'
                ? 'No past-due assignments'
                : statusTab === 'done'
                  ? 'No completed assignments yet'
                  : 'You are all caught up'}
          </h2>
          <p className="text-sm text-[var(--tarp-text-muted)] mt-1 max-w-md mx-auto">
            {searchQuery || selectedCourseId
              ? 'No assignments match your current course or search filter.'
              : statusTab === 'missing'
                ? connectionMode === 'ics'
                  ? 'Canvas .ics calendar feeds include due dates only, so items whose due date passed are listed under Past due. Connect with a Canvas Access Token to track official missing flags.'
                  : 'Canvas has not flagged any of your assignments as missing.'
                : statusTab === 'past_due'
                  ? 'No assignments have passed their due date without being turned in or marked done.'
                  : statusTab === 'assigned'
                    ? 'No upcoming assignments are currently scheduled in Canvas.'
                    : 'Submitted, graded, or checked-off Canvas work will appear here.'}
          </p>
          <div className="mt-4 flex items-center justify-center gap-3">
            {(searchQuery || selectedCourseId) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  onSelectCourse(null);
                }}
                className="px-4 py-2 text-sm font-medium text-[var(--tarp-accent-text)] bg-[var(--tarp-accent-soft)] rounded-lg transition-colors"
              >
                Clear filters
              </button>
            )}
            {statusTab === 'missing' && connectionMode === 'ics' && !searchQuery && !selectedCourseId && (
              <>
                <button
                  type="button"
                  onClick={() => onChangeStatusTab('past_due')}
                  className="px-4 py-2 text-sm font-medium text-[var(--tarp-text-secondary)] bg-[var(--tarp-surface-strong)] rounded-lg transition-colors"
                >
                  View past due ({counts.pastDue})
                </button>
                <button
                  type="button"
                  onClick={onSwitchAccount}
                  className="px-4 py-2 text-sm font-medium bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] rounded-lg transition-colors"
                >
                  Connect Access Token
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Time-Horizon Accordion Sections */}
      <div className="space-y-4">
        {visibleBuckets.map((bucket) => {
          const open = isBucketOpen(bucket);
          return (
            <section
              key={bucket.id}
              className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden"
            >
              <button
                type="button"
                onClick={() => toggleBucket(bucket)}
                aria-expanded={open}
                className="w-full px-5 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-[var(--tarp-surface-muted)] transition-colors"
              >
                <span className="flex items-center gap-2.5">
                  {open ? (
                    <ChevronDown className="w-4 h-4 text-[var(--tarp-text-muted)] shrink-0" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-[var(--tarp-text-muted)] shrink-0" />
                  )}
                  <span className="font-display text-sm font-semibold text-[var(--tarp-text)]">
                    {bucket.label}
                  </span>
                </span>
                <span className="text-xs font-mono tabular-nums text-[var(--tarp-text-muted)]">
                  {bucket.items.length}
                </span>
              </button>

              {open && (
                <ul className="divide-y divide-[var(--tarp-border-subtle)] border-t border-[var(--tarp-border-subtle)]">
                  {bucket.items.map((item) => {
                    const isLocalDone = localDoneIds.has(item.id);
                    const isCompleted =
                      item.status === 'submitted' || item.status === 'graded' || isLocalDone;
                    const dueMs = item.dueAt ? Date.parse(item.dueAt) : NaN;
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

                    const countdown = formatDueCountdown(item.dueAt, now);
                    const exactDue = formatDueLabel(item.dueAt, now);
                    const estimate = estimateAssignmentTime(item);

                    return (
                      <li
                        key={item.id}
                        className="tarp-row px-4 sm:px-5 py-3.5 flex items-center gap-3.5 hover:bg-[var(--tarp-surface-muted)] transition-colors"
                      >
                        {/* Quick Complete Toggle */}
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

                        {/* Course Icon */}
                        <AssignmentTypeIcon kind={item.kind} color={item.courseColor} />

                        {/* Main Clickable Details */}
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
                          <div className="flex items-center gap-1.5 text-xs text-[var(--tarp-text-muted)] mt-0.5 truncate">
                            <span className="truncate font-medium text-[var(--tarp-text-secondary)]">
                              {item.courseName}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums shrink-0">
                              {estimate.label} est.
                            </span>
                            {item.pointsPossible !== null && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums shrink-0">
                                  {item.score !== null
                                    ? `${item.score}/${item.pointsPossible} pts`
                                    : `${item.pointsPossible} pts`}
                                </span>
                              </>
                            )}
                            {submissionLabel && (
                              <>
                                <span aria-hidden="true" className="hidden sm:inline">
                                  ·
                                </span>
                                <span className="hidden sm:inline shrink-0">{submissionLabel}</span>
                              </>
                            )}
                          </div>
                        </button>

                        {/* Right Side: Due Countdown + Semantic Status Text + Turn In */}
                        <div className="flex items-center gap-2.5 shrink-0">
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
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
