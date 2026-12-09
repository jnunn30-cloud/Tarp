import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Mail,
  Send,
  X,
} from 'lucide-react';
import type { CanvasAssignment, CanvasCourse } from '../shared/types.ts';
import { formatDueLabel } from '../utils/dateBuckets.ts';
import {
  hasGmailAccessToken,
  sendGmailMessage,
  type GmailAuthState,
} from '../utils/gmailClient.ts';
import { isValidEmailAddress, type TeacherContact } from '../utils/teacherContacts.ts';
import { GoogleSignInButton } from './GoogleSignInButton.tsx';

interface ExtensionEmailModalProps {
  assignment: CanvasAssignment | null;
  course?: CanvasCourse;
  teacherContact?: TeacherContact;
  studentName: string;
  gmailAuth: GmailAuthState;
  isSigningInGmail: boolean;
  gmailAuthError: string | null;
  onSignInGmail: () => Promise<void>;
  onSaveTeacherContact: (courseId: string, contact: TeacherContact) => void;
  onClose: () => void;
}

const REASON_PRESETS = [
  {
    id: 'workload',
    label: 'Heavy exam week',
    sentence:
      'I have several overlapping exams and major deadlines this week, and I want to make sure I submit thorough, high-quality work rather than rushing.',
  },
  {
    id: 'health',
    label: 'Medical / family',
    sentence:
      'I have been dealing with an unexpected personal/health matter that cut into my study time.',
  },
  {
    id: 'review',
    label: 'Extra review needed',
    sentence:
      'I am currently working through a challenging part of the material and would benefit from a little extra time to review and polish my work.',
  },
  {
    id: 'tech',
    label: 'Technical issue',
    sentence:
      'I ran into unexpected technical trouble while preparing my files and want to make sure everything is formatted and uploaded cleanly.',
  },
] as const;

function toLocalDateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getDefaultProposedDate(dueAt: string | null, addDays = 2): string {
  const now = new Date();
  const base = dueAt ? new Date(dueAt) : now;
  const anchor = Number.isNaN(base.getTime()) || base.getTime() < now.getTime() ? now : base;
  const proposed = new Date(anchor.getTime() + addDays * 24 * 60 * 60 * 1000);
  return toLocalDateInputValue(proposed);
}

function formatReadableDateInput(yyyyMmDd: string): string {
  if (!yyyyMmDd) return 'a few days from now';
  const [y, m, d] = yyyyMmDd.split('-').map(Number);
  if (!y || !m || !d) return yyyyMmDd;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
}

function buildExtensionBody(params: {
  teacherName: string;
  courseName: string;
  assignmentTitle: string;
  currentDueLabel: string;
  proposedDateStr: string;
  reasonSentence: string;
  studentName: string;
}): string {
  const greetingName = params.teacherName.trim() ? params.teacherName.trim() : 'there';
  const proposedLabel = formatReadableDateInput(params.proposedDateStr);
  const signOffName = params.studentName.trim() || 'Your student';

  return [
    `Hi ${greetingName},`,
    '',
    `I hope you're doing well. I'm writing to respectfully ask if it might be possible to get a short extension on "${params.assignmentTitle}" for ${params.courseName} (currently due ${params.currentDueLabel}).`,
    '',
    `${params.reasonSentence}`,
    '',
    `If possible, I would be able to turn it in by ${proposedLabel}. Thank you very much for your time and consideration — please let me know if that works or if you prefer a different timeline.`,
    '',
    'Best regards,',
    signOffName,
  ].join('\n');
}

export function ExtensionEmailModal({
  assignment,
  course,
  teacherContact,
  studentName,
  gmailAuth,
  isSigningInGmail,
  gmailAuthError,
  onSignInGmail,
  onSaveTeacherContact,
  onClose,
}: ExtensionEmailModalProps) {
  const [toEmail, setToEmail] = useState('');
  const [teacherName, setTeacherName] = useState('');
  const [saveContactToClass, setSaveContactToClass] = useState(true);
  const [proposedDate, setProposedDate] = useState('');
  const [selectedReasonId, setSelectedReasonId] = useState<string>('workload');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [confirmingSend, setConfirmingSend] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sentInfo, setSentInfo] = useState<{ to: string; sentAt: string } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!assignment) return;
    const initialTeacherName = teacherContact?.teacherName || course?.teacherName || '';
    const initialEmail = teacherContact?.email || '';
    const initialDate = getDefaultProposedDate(assignment.dueAt, 2);
    const defaultReason = REASON_PRESETS[0];
    const resolvedStudentName = studentName || gmailAuth.displayName || '';
    const currentDueLabel = assignment.dueAt ? formatDueLabel(assignment.dueAt) : 'soon';

    setTeacherName(initialTeacherName);
    setToEmail(initialEmail);
    setSaveContactToClass(true);
    setProposedDate(initialDate);
    setSelectedReasonId(defaultReason.id);
    setSubject(`Extension Request: ${assignment.title} (${assignment.courseCode || assignment.courseName})`);
    setBody(
      buildExtensionBody({
        teacherName: initialTeacherName,
        courseName: assignment.courseName,
        assignmentTitle: assignment.title,
        currentDueLabel,
        proposedDateStr: initialDate,
        reasonSentence: defaultReason.sentence,
        studentName: resolvedStudentName,
      })
    );
    setConfirmingSend(false);
    setIsSending(false);
    setSendError(null);
    setSentInfo(null);
    setCopied(false);
  }, [assignment?.id]);

  useEffect(() => {
    if (!assignment) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !isSending) {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [assignment, isSending, onClose]);

  if (!assignment) return null;

  const trimmedEmail = toEmail.trim();
  const emailValid = isValidEmailAddress(trimmedEmail);
  const currentDueLabel = assignment.dueAt ? formatDueLabel(assignment.dueAt) : 'the current due date';
  const contactDiffers =
    emailValid &&
    (trimmedEmail !== (teacherContact?.email ?? '') ||
      teacherName.trim() !== (teacherContact?.teacherName ?? ''));

  function regenerateBody(nextDate: string, reasonId: string, nextTeacherName = teacherName) {
    if (!assignment) return;
    const preset = REASON_PRESETS.find((r) => r.id === reasonId) ?? REASON_PRESETS[0];
    setBody(
      buildExtensionBody({
        teacherName: nextTeacherName,
        courseName: assignment.courseName,
        assignmentTitle: assignment.title,
        currentDueLabel,
        proposedDateStr: nextDate,
        reasonSentence: preset.sentence,
        studentName: studentName || gmailAuth.displayName || '',
      })
    );
  }

  function handleApplyDayOffset(days: number) {
    if (!assignment) return;
    const nextDate = getDefaultProposedDate(assignment.dueAt, days);
    setProposedDate(nextDate);
    regenerateBody(nextDate, selectedReasonId);
  }

  function handleSelectReason(reasonId: string) {
    setSelectedReasonId(reasonId);
    regenerateBody(proposedDate, reasonId);
  }

  function handleSaveClassContact() {
    if (!assignment || !emailValid) return;
    onSaveTeacherContact(assignment.courseId, {
      teacherName: teacherName.trim(),
      email: trimmedEmail,
    });
  }

  function handleReviewBeforeSend() {
    setSendError(null);
    if (!emailValid) {
      setSendError('Enter a valid teacher email address before sending.');
      return;
    }
    if (!subject.trim()) {
      setSendError('Enter an email subject line.');
      return;
    }
    if (!body.trim()) {
      setSendError('Write a message before sending.');
      return;
    }
    if (!gmailAuth.signedIn || !hasGmailAccessToken()) {
      setSendError('Sign in with Google above so Tarp can send this email from your Gmail account.');
      return;
    }
    setConfirmingSend(true);
  }

  async function handleConfirmSend() {
    if (!assignment) return;
    setIsSending(true);
    setSendError(null);
    try {
      if (saveContactToClass && contactDiffers) {
        onSaveTeacherContact(assignment.courseId, {
          teacherName: teacherName.trim(),
          email: trimmedEmail,
        });
      }

      await sendGmailMessage({
        to: trimmedEmail,
        subject: subject.trim(),
        body: body.trim(),
      });

      setSentInfo({
        to: trimmedEmail,
        sentAt: new Date().toLocaleTimeString('en-US', {
          hour: 'numeric',
          minute: '2-digit',
        }),
      });
      setConfirmingSend(false);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Failed to send email via Gmail.');
      setConfirmingSend(false);
    } finally {
      setIsSending(false);
    }
  }

  async function handleCopyDraft() {
    const fullText = `To: ${trimmedEmail || '(teacher email)'}\nSubject: ${subject}\n\n${body}`;
    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="extension-modal-title"
    >
      <div
        className="fixed inset-0 bg-slate-950/55"
        onClick={() => {
          if (!isSending) onClose();
        }}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-2xl max-h-[90vh] bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[var(--tarp-border)] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[var(--tarp-accent-soft)] border border-[var(--tarp-accent-border)] flex items-center justify-center shrink-0">
              <Mail className="w-4 h-4 text-[var(--tarp-accent-text)]" />
            </div>
            <div className="min-w-0">
              <h2
                id="extension-modal-title"
                className="font-display text-base font-bold text-[var(--tarp-text)] truncate"
              >
                Request assignment extension
              </h2>
              <p className="text-xs text-[var(--tarp-text-muted)] truncate">
                {assignment.courseName} · {assignment.title}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSending}
            aria-label="Close extension request"
            className="p-1.5 rounded-lg text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)] hover:bg-[var(--tarp-surface-strong)] disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {sentInfo ? (
            <div className="py-8 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h3 className="font-display text-lg font-bold text-[var(--tarp-text)]">
                Extension request sent
              </h3>
              <p className="text-sm text-[var(--tarp-text-secondary)] max-w-md mx-auto">
                Your email to <span className="font-semibold">{sentInfo.to}</span> was sent via Gmail at {sentInfo.sentAt}.
              </p>
              <div className="pt-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2 rounded-lg text-sm font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] transition-colors"
                >
                  Done
                </button>
              </div>
            </div>
          ) : confirmingSend ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="text-sm text-amber-900 dark:text-amber-200">
                  <p className="font-semibold">Confirm before sending email</p>
                  <p className="text-xs mt-1 text-amber-800 dark:text-amber-300 leading-relaxed">
                    This will immediately send an email from your connected Gmail account. Please double-check the recipient and message below — sending cannot be undone.
                  </p>
                </div>
              </div>

              <div className="border border-[var(--tarp-border)] rounded-xl divide-y divide-[var(--tarp-border-subtle)] bg-[var(--tarp-surface-muted)] text-sm">
                <div className="px-4 py-2.5 flex items-baseline gap-3">
                  <span className="w-16 text-xs font-medium text-[var(--tarp-text-muted)] shrink-0">
                    From
                  </span>
                  <span className="text-[var(--tarp-text)] font-medium truncate">
                    {gmailAuth.email || 'Your Gmail account'}
                  </span>
                </div>
                <div className="px-4 py-2.5 flex items-baseline gap-3">
                  <span className="w-16 text-xs font-medium text-[var(--tarp-text-muted)] shrink-0">
                    To
                  </span>
                  <span className="text-[var(--tarp-text)] font-semibold truncate">
                    {teacherName.trim() ? `${teacherName.trim()} <${trimmedEmail}>` : trimmedEmail}
                  </span>
                </div>
                <div className="px-4 py-2.5 flex items-baseline gap-3">
                  <span className="w-16 text-xs font-medium text-[var(--tarp-text-muted)] shrink-0">
                    Subject
                  </span>
                  <span className="text-[var(--tarp-text)] font-medium">
                    {subject.trim()}
                  </span>
                </div>
                <div className="p-4">
                  <p className="text-xs font-medium text-[var(--tarp-text-muted)] mb-2">Message</p>
                  <pre className="text-sm font-sans whitespace-pre-wrap text-[var(--tarp-text-secondary)] leading-relaxed">
                    {body.trim()}
                  </pre>
                </div>
              </div>

              {sendError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-xs text-red-800 dark:text-red-300"
                >
                  {sendError}
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Gmail Connection Box */}
              <div className="p-4 rounded-xl bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                {gmailAuth.signedIn ? (
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[var(--tarp-text)]">
                        Gmail ready to send
                      </p>
                      <p className="text-xs text-[var(--tarp-text-muted)] truncate">
                        Signed in as {gmailAuth.email}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--tarp-text)]">
                      Connect Google to send directly via Gmail
                    </p>
                    <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                      Or copy the drafted email below to paste into any mail client.
                    </p>
                  </div>
                )}

                {!gmailAuth.signedIn && (
                  <div className="shrink-0">
                    <GoogleSignInButton
                      onClick={() => void onSignInGmail()}
                      disabled={isSigningInGmail}
                    />
                  </div>
                )}
              </div>

              {gmailAuthError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-xs text-red-800 dark:text-red-300"
                >
                  {gmailAuthError}
                </div>
              )}

              {/* Teacher Recipient Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="ext-teacher-name"
                    className="block text-xs font-medium text-[var(--tarp-text-secondary)] mb-1"
                  >
                    Teacher name
                  </label>
                  <input
                    id="ext-teacher-name"
                    type="text"
                    value={teacherName}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      setTeacherName(nextName);
                    }}
                    placeholder="e.g. Ms. Rivera"
                    className="w-full px-3 py-2 text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] rounded-lg text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="ext-teacher-email"
                    className="block text-xs font-medium text-[var(--tarp-text-secondary)] mb-1"
                  >
                    Teacher email
                  </label>
                  <input
                    id="ext-teacher-email"
                    type="email"
                    value={toEmail}
                    onChange={(e) => {
                      setToEmail(e.target.value);
                      setSendError(null);
                    }}
                    placeholder="teacher@school.edu"
                    className="w-full px-3 py-2 text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] rounded-lg text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                  />
                </div>
              </div>

              {contactDiffers && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-[var(--tarp-accent-soft)] border border-[var(--tarp-accent-border)]">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--tarp-text)] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={saveContactToClass}
                      onChange={(e) => setSaveContactToClass(e.target.checked)}
                      className="h-4 w-4 rounded accent-[var(--tarp-accent)]"
                    />
                    <span>Attach this teacher email to {assignment.courseName}</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleSaveClassContact}
                    className="text-xs font-semibold text-[var(--tarp-accent-text)] hover:underline whitespace-nowrap"
                  >
                    Save now
                  </button>
                </div>
              )}

              {/* Proposed Date & Quick Reasons */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="ext-proposed-date"
                    className="block text-xs font-medium text-[var(--tarp-text-secondary)] mb-1"
                  >
                    Requested new due date
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Calendar className="w-4 h-4 text-[var(--tarp-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="ext-proposed-date"
                        type="date"
                        value={proposedDate}
                        onChange={(e) => {
                          setProposedDate(e.target.value);
                          regenerateBody(e.target.value, selectedReasonId);
                        }}
                        className="w-full pl-9 pr-3 py-1.5 text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] rounded-lg text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                      />
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {[
                      { label: '+2 days', days: 2 },
                      { label: '+3 days', days: 3 },
                      { label: '+1 week', days: 7 },
                    ].map((opt) => (
                      <button
                        key={opt.days}
                        type="button"
                        onClick={() => handleApplyDayOffset(opt.days)}
                        className="px-2.5 py-1 rounded-md text-xs font-medium bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-strong)] transition-colors whitespace-nowrap"
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-[var(--tarp-text-secondary)] mb-1">
                    Reason template
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {REASON_PRESETS.map((preset) => {
                      const active = selectedReasonId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleSelectReason(preset.id)}
                          className={`px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[var(--tarp-accent-soft)] border-[var(--tarp-accent-border)] text-[var(--tarp-accent-text)]'
                              : 'bg-[var(--tarp-surface-muted)] border-[var(--tarp-border)] text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-strong)]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Subject & Message */}
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="ext-email-subject"
                    className="block text-xs font-medium text-[var(--tarp-text-secondary)] mb-1"
                  >
                    Subject
                  </label>
                  <input
                    id="ext-email-subject"
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] rounded-lg text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="ext-email-body"
                    className="block text-xs font-medium text-[var(--tarp-text-secondary)] mb-1"
                  >
                    Email message
                  </label>
                  <textarea
                    id="ext-email-body"
                    rows={8}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm leading-relaxed bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] rounded-lg text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                  />
                </div>
              </div>

              {sendError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-xs text-red-800 dark:text-red-300"
                >
                  {sendError}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        {!sentInfo && (
          <div className="px-6 py-4 border-t border-[var(--tarp-border)] bg-[var(--tarp-surface-muted)] flex flex-wrap items-center justify-between gap-3">
            {confirmingSend ? (
              <>
                <button
                  type="button"
                  onClick={() => setConfirmingSend(false)}
                  disabled={isSending}
                  className="px-4 py-2 rounded-lg text-sm font-medium text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-strong)] disabled:opacity-50 transition-colors"
                >
                  Back to edit
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmSend()}
                  disabled={isSending}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  <Send className="w-4 h-4" />
                  <span>{isSending ? 'Sending...' : 'Confirm & Send Email'}</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void handleCopyDraft()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--tarp-surface)] border border-[var(--tarp-border-strong)] text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-strong)] transition-colors whitespace-nowrap"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>Copied email</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy draft</span>
                    </>
                  )}
                </button>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-lg text-sm font-medium text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-strong)] transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleReviewBeforeSend}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] transition-colors whitespace-nowrap"
                  >
                    <Mail className="w-4 h-4" />
                    <span>Review &amp; Send via Gmail</span>
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
