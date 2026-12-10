import { useMemo, useState } from 'react';
import {
  Award,
  Bell,
  Check,
  CheckCheck,
  ExternalLink,
  Mail,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type {
  CanvasAssignment,
  CanvasConnectionMode,
  CanvasCourse,
} from '../shared/types.ts';
import type { GmailAuthState, TeacherGmailMessage } from '../utils/gmailClient.ts';
import type { TeacherContact } from '../utils/teacherContacts.ts';
import {
  formatRelativePastTime,
  type GradedAssignmentEvent,
} from '../utils/notificationsStore.ts';
import { formatDueLabel } from '../utils/dateBuckets.ts';
import { useNowTick } from '../hooks/useNowTick.ts';
import { GoogleSignInButton } from './GoogleSignInButton.tsx';

export type NotificationFilterTab = 'all' | 'grades' | 'emails' | 'unread';

export interface UnifiedNotificationItem {
  id: string;
  kind: 'grade' | 'email';
  timestampIso: string;
  unread: boolean;
  gradeEvent?: GradedAssignmentEvent;
  emailMessage?: TeacherGmailMessage;
}

interface NotificationsViewProps {
  connectionMode: CanvasConnectionMode;
  courses: CanvasCourse[];
  assignments: CanvasAssignment[];
  gradedEvents: GradedAssignmentEvent[];
  teacherEmails: TeacherGmailMessage[];
  readIds: Set<string>;
  dismissedIds: Set<string>;
  onMarkRead: (id: string) => void;
  onMarkAllRead: (ids: string[]) => void;
  onDismiss: (id: string) => void;
  onOpenAssignment: (assignment: CanvasAssignment) => void;
  onOpenCourse: (courseId: string) => void;
  onCheckNow: () => Promise<void>;
  isChecking: boolean;
  lastCheckedAt: string | null;
  gmailAuth: GmailAuthState;
  isSigningInGmail: boolean;
  gmailError: string | null;
  onSignInGmail: () => Promise<void>;
  teacherContacts: Record<string, TeacherContact>;
  onOpenSettings: () => void;
  onSwitchCanvasAccount: () => void;
}

export function NotificationsView({
  connectionMode,
  courses,
  assignments,
  gradedEvents,
  teacherEmails,
  readIds,
  dismissedIds,
  onMarkRead,
  onMarkAllRead,
  onDismiss,
  onOpenAssignment,
  onOpenCourse,
  onCheckNow,
  isChecking,
  lastCheckedAt,
  gmailAuth,
  isSigningInGmail,
  gmailError,
  onSignInGmail,
  teacherContacts,
  onOpenSettings,
  onSwitchCanvasAccount,
}: NotificationsViewProps) {
  const now = useNowTick();
  const [filterTab, setFilterTab] = useState<NotificationFilterTab>('all');
  const [expandedEmailId, setExpandedEmailId] = useState<string | null>(null);

  const assignmentMap = useMemo(
    () => new Map(assignments.map((a) => [a.id, a])),
    [assignments]
  );

  const items = useMemo<UnifiedNotificationItem[]>(() => {
    const list: UnifiedNotificationItem[] = [];

    for (const ev of gradedEvents) {
      if (dismissedIds.has(ev.id)) continue;
      list.push({
        id: ev.id,
        kind: 'grade',
        timestampIso: ev.timestampIso,
        unread: !readIds.has(ev.id),
        gradeEvent: ev,
      });
    }

    for (const msg of teacherEmails) {
      const notifId = `email:${msg.id}`;
      if (dismissedIds.has(notifId)) continue;
      list.push({
        id: notifId,
        kind: 'email',
        timestampIso: msg.dateIso,
        unread: !readIds.has(notifId) && msg.isUnreadInGmail,
        emailMessage: msg,
      });
    }

    list.sort((a, b) => Date.parse(b.timestampIso) - Date.parse(a.timestampIso));
    return list;
  }, [gradedEvents, teacherEmails, readIds, dismissedIds]);

  const counts = useMemo(() => {
    let grades = 0;
    let emails = 0;
    let unread = 0;
    for (const item of items) {
      if (item.kind === 'grade') grades += 1;
      else emails += 1;
      if (item.unread) unread += 1;
    }
    return { all: items.length, grades, emails, unread };
  }, [items]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (filterTab === 'grades') return item.kind === 'grade';
      if (filterTab === 'emails') return item.kind === 'email';
      if (filterTab === 'unread') return item.unread;
      return true;
    });
  }, [items, filterTab]);

  const unreadIds = useMemo(
    () => items.filter((i) => i.unread).map((i) => i.id),
    [items]
  );

  const watchedTeacherCount = useMemo(() => {
    let count = 0;
    for (const course of courses) {
      if (teacherContacts[course.id]?.email?.trim() || course.teacherName?.trim()) {
        count += 1;
      }
    }
    return count;
  }, [courses, teacherContacts]);

  return (
    <div className="max-w-[960px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Bell className="w-5 h-5 text-[var(--tarp-accent-text)] shrink-0" />
            <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--tarp-text)]">
              Notifications
            </h1>
          </div>
          <p className="text-sm text-[var(--tarp-text-muted)] mt-0.5">
            Alerts when Canvas assignments are graded or when a teacher emails you.
            {lastCheckedAt && (
              <span className="font-mono tabular-nums">
                {' · '}Checked {formatRelativePastTime(lastCheckedAt, now)}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {unreadIds.length > 0 && (
            <button
              type="button"
              onClick={() => onMarkAllRead(unreadIds)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--tarp-surface)] border border-[var(--tarp-border)] text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-muted)] transition-colors whitespace-nowrap"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark all read ({unreadIds.length})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void onCheckNow()}
            disabled={isChecking}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
            <span>{isChecking ? 'Checking...' : 'Check now'}</span>
          </button>
        </div>
      </div>

      {/* Gmail Teacher Email Status Strip */}
      <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <Mail className="w-4 h-4 text-[var(--tarp-accent-text)] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-sm font-medium text-[var(--tarp-text)]">
              {gmailAuth.signedIn
                ? `Watching Gmail (${gmailAuth.email}) for teacher emails`
                : 'Connect Gmail to get teacher email alerts'}
            </p>
            <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
              {gmailAuth.signedIn
                ? watchedTeacherCount > 0
                  ? `Matching senders against ${watchedTeacherCount} ${
                      watchedTeacherCount === 1 ? 'class teacher' : 'class teachers'
                    } from your classes and saved emails.`
                  : 'Attach your teachers’ email addresses in Settings or Classes so Tarp knows which emails to surface.'
                : 'Sign in with Google so Tarp can check your inbox for replies or messages from your teachers.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 self-start sm:self-center">
          {gmailAuth.signedIn ? (
            <button
              type="button"
              onClick={onOpenSettings}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-strong)] transition-colors whitespace-nowrap"
            >
              Manage teacher emails
            </button>
          ) : (
            <GoogleSignInButton
              onClick={() => void onSignInGmail()}
              disabled={isSigningInGmail}
            />
          )}
        </div>
      </section>

      {gmailError && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-xs text-red-800 dark:text-red-300 flex items-center justify-between gap-3"
        >
          <span>{gmailError}</span>
          {!gmailAuth.signedIn && (
            <button
              type="button"
              onClick={() => void onSignInGmail()}
              className="font-semibold underline shrink-0"
            >
              Sign in again
            </button>
          )}
        </div>
      )}

      {connectionMode === 'ics' && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-lg bg-[var(--tarp-surface-strong)] border border-[var(--tarp-border)] text-xs text-[var(--tarp-text-secondary)]">
          <span>
            Calendar Feed (.ics) does not include assignment scores or graded timestamps. Connect a Canvas Access Token to receive grade notifications.
          </span>
          <button
            type="button"
            onClick={onSwitchCanvasAccount}
            className="font-semibold text-[var(--tarp-accent-text)] hover:underline whitespace-nowrap"
          >
            Connect Access Token
          </button>
        </div>
      )}

      {/* Filter Segmented Tabs */}
      <div
        role="tablist"
        aria-label="Notification filter"
        className="inline-flex items-center gap-1 p-1 bg-[var(--tarp-surface-track)] rounded-lg overflow-x-auto max-w-full"
      >
        {(
          [
            { id: 'all', label: 'All', count: counts.all },
            { id: 'grades', label: 'Grades', count: counts.grades },
            { id: 'emails', label: 'Teacher emails', count: counts.emails },
            { id: 'unread', label: 'Unread', count: counts.unread },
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
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                active
                  ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                  : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`text-xs font-mono tabular-nums ${
                  tab.id === 'unread' && tab.count > 0 && !active
                    ? 'text-[var(--tarp-accent-text)] font-semibold'
                    : 'text-[var(--tarp-text-muted)]'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Notifications List */}
      {filteredItems.length === 0 ? (
        <div className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl p-10 text-center">
          <Bell className="w-10 h-10 text-[var(--tarp-text-muted)] mx-auto mb-3 opacity-75" />
          <h2 className="font-display text-lg font-semibold text-[var(--tarp-text)]">
            {filterTab === 'unread'
              ? 'No unread notifications'
              : filterTab === 'emails'
                ? 'No teacher emails found'
                : filterTab === 'grades'
                  ? 'No graded assignment alerts yet'
                  : 'You are all caught up'}
          </h2>
          <p className="text-sm text-[var(--tarp-text-muted)] mt-1 max-w-md mx-auto">
            {filterTab === 'emails' && !gmailAuth.signedIn
              ? 'Connect your Google account above to watch for emails from your teachers.'
              : 'When a Canvas assignment gets graded or a teacher sends you an email, it will show up right here.'}
          </p>
        </div>
      ) : (
        <div className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
          <ul className="divide-y divide-[var(--tarp-border-subtle)]">
            {filteredItems.map((item) => {
              if (item.kind === 'grade' && item.gradeEvent) {
                const ev = item.gradeEvent;
                const liveAssignment = assignmentMap.get(ev.assignmentId);
                const pct =
                  ev.score !== null && ev.pointsPossible !== null && ev.pointsPossible > 0
                    ? Number(((ev.score / ev.pointsPossible) * 100).toFixed(1))
                    : null;

                return (
                  <li
                    key={item.id}
                    className={`tarp-row px-4 sm:px-5 py-4 flex items-start justify-between gap-3.5 transition-colors ${
                      item.unread
                        ? 'bg-[var(--tarp-accent-soft)]'
                        : 'hover:bg-[var(--tarp-surface-muted)]'
                    }`}
                  >
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                      <div
                        className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                        style={{ backgroundColor: `${ev.courseColor}22`, color: ev.courseColor }}
                        aria-hidden="true"
                      >
                        <Award className="w-4 h-4" />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--tarp-text-muted)]">
                          <span className="font-medium text-[var(--tarp-text-secondary)]">
                            {ev.courseName}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                            {ev.isScoreUpdate ? 'Grade updated' : 'Assignment graded'}
                          </span>
                          {item.unread && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-[var(--tarp-accent-text)]">
                                Unread
                              </span>
                            </>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            onMarkRead(item.id);
                            if (liveAssignment) {
                              onOpenAssignment(liveAssignment);
                            } else {
                              onOpenCourse(ev.courseId);
                            }
                          }}
                          className={`mt-0.5 text-left text-[15px] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tarp-accent)] rounded ${
                            item.unread
                              ? 'font-semibold text-[var(--tarp-text)]'
                              : 'font-medium text-[var(--tarp-text)]'
                          }`}
                        >
                          {ev.assignmentTitle}
                        </button>

                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-mono tabular-nums text-[var(--tarp-text-secondary)]">
                          <span>
                            {ev.score !== null && ev.pointsPossible !== null
                              ? `${ev.score} / ${ev.pointsPossible} pts`
                              : ev.score !== null
                                ? `${ev.score} pts`
                                : 'Score posted'}
                            {pct !== null ? ` (${pct}%)` : ''}
                            {ev.grade ? ` · ${ev.grade}` : ''}
                          </span>
                          {ev.isScoreUpdate && ev.previousScore !== null && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[var(--tarp-text-muted)]">
                                Prev: {ev.previousScore}
                                {ev.pointsPossible !== null ? `/${ev.pointsPossible}` : ''}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        title={formatDueLabel(ev.timestampIso, now)}
                        className="text-xs font-mono tabular-nums text-[var(--tarp-text-muted)] mr-1"
                      >
                        {formatRelativePastTime(ev.timestampIso, now)}
                      </span>

                      {item.unread && (
                        <button
                          type="button"
                          onClick={() => onMarkRead(item.id)}
                          aria-label={`Mark ${ev.assignmentTitle} notification as read`}
                          title="Mark as read"
                          className="p-1.5 text-[var(--tarp-text-muted)] hover:text-[var(--tarp-accent-text)] hover:bg-[var(--tarp-surface)] rounded-lg transition-colors"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                      )}

                      {ev.htmlUrl && (
                        <a
                          href={ev.htmlUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => onMarkRead(item.id)}
                          aria-label={`Open ${ev.assignmentTitle} in Canvas`}
                          title="Open in Canvas"
                          className="p-1.5 text-[var(--tarp-text-muted)] hover:text-[var(--tarp-accent-text)] hover:bg-[var(--tarp-surface)] rounded-lg transition-colors"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      )}

                      <button
                        type="button"
                        onClick={() => onDismiss(item.id)}
                        aria-label={`Dismiss ${ev.assignmentTitle} notification`}
                        title="Dismiss"
                        className="p-1.5 text-[var(--tarp-text-muted)] hover:text-red-600 dark:hover:text-red-400 hover:bg-[var(--tarp-surface)] rounded-lg transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </li>
                );
              }

              if (item.kind === 'email' && item.emailMessage) {
                const msg = item.emailMessage;
                const isExpanded = expandedEmailId === item.id;
                const iconColor = msg.matchedCourseColor || '#2563eb';

                return (
                  <li
                    key={item.id}
                    className={`tarp-row px-4 sm:px-5 py-4 flex items-start justify-between gap-3.5 transition-colors ${
                      item.unread
                        ? 'bg-[var(--tarp-accent-soft)]'
                        : 'hover:bg-[var(--tarp-surface-muted)]'
                    }`}
                  >
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                      <div
                        className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                        style={{ backgroundColor: `${iconColor}22`, color: iconColor }}
                        aria-hidden="true"
                      >
                        <Mail className="w-4 h-4" />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--tarp-text-muted)]">
                          <span className="font-medium text-[var(--tarp-text-secondary)]">
                            {msg.fromName}
                          </span>
                          <span className="font-mono">{msg.fromEmail}</span>
                          {msg.matchedCourseName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <button
                                type="button"
                                onClick={() => {
                                  if (msg.matchedCourseId) onOpenCourse(msg.matchedCourseId);
                                }}
                                className="hover:text-[var(--tarp-accent-text)] hover:underline"
                              >
                                {msg.matchedCourseName}
                              </button>
                            </>
                          )}
                          {item.unread && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-[var(--tarp-accent-text)]">
                                Unread
                              </span>
                            </>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            onMarkRead(item.id);
                            setExpandedEmailId((prev) => (prev === item.id ? null : item.id));
                          }}
                          className={`mt-0.5 text-left text-[15px] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tarp-accent)] rounded ${
                            item.unread
                              ? 'font-semibold text-[var(--tarp-text)]'
                              : 'font-medium text-[var(--tarp-text)]'
                          }`}
                        >
                          {msg.subject}
                        </button>

                        {msg.snippet && (
                          <p
                            className={`mt-1 text-xs text-[var(--tarp-text-muted)] ${
                              isExpanded ? 'whitespace-pre-line' : 'line-clamp-2'
                            }`}
                          >
                            {msg.snippet}
                          </p>
                        )}

                        {isExpanded && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs">
                            <a
                              href={msg.gmailUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-semibold text-[var(--tarp-accent-text)] hover:underline"
                            >
                              <span>Open in Gmail</span>
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                            {msg.matchedCourseId && (
                              <button
                                type="button"
                                onClick={() => onOpenCourse(msg.matchedCourseId!)}
                                className="font-medium text-[var(--tarp-text-secondary)] hover:text-[var(--tarp-text)] hover:underline"
                              >
                                Open {msg.matchedCourseName}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        title={formatDueLabel(msg.dateIso, now)}
                        className="text-xs font-mono tabular-nums text-[var(--tarp-text-muted)] mr-1"
                      >
                        {formatRelativePastTime(msg.dateIso, now)}
                      </span>

                      {item.unread && (
                        <button
                          type="button"
                          onClick={() => onMarkRead(item.id)}
                          aria-label={`Mark email ${msg.subject} as read`}
                          title="Mark as read"
                          className="p-1.5 text-[var(--tarp-text-muted)] hover:text-[var(--tarp-accent-text)] hover:bg-[var(--tarp-surface)] rounded-lg transition-colors"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                      )}

                      <a
                        href={msg.gmailUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => onMarkRead(item.id)}
                        aria-label={`Open ${msg.subject} in Gmail`}
                        title="Open in Gmail"
                        className="p-1.5 text-[var(--tarp-text-muted)] hover:text-[var(--tarp-accent-text)] hover:bg-[var(--tarp-surface)] rounded-lg transition-colors"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </a>

                      <button
                        type="button"
                        onClick={() => onDismiss(item.id)}
                        aria-label={`Dismiss ${msg.subject} notification`}
                        title="Dismiss"
                        className="p-1.5 text-[var(--tarp-text-muted)] hover:text-red-600 dark:hover:text-red-400 hover:bg-[var(--tarp-surface)] rounded-lg transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </li>
                );
              }

              return null;
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
