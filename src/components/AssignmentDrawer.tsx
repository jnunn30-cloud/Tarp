import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  X,
  ExternalLink,
  Check,
  Calendar,
  Award,
  AlertCircle,
  CheckCircle2,
  Clock,
  Link as LinkIcon,
  Upload,
  FileText,
  Globe,
  Trash2,
  Send,
  Lock,
  MessageSquare,
  Sparkles,
  FileCheck2,
  Mail,
  UserPlus,
  BellOff,
  AlertTriangle,
} from 'lucide-react';
import type {
  CanvasAssignment,
  CanvasConnectionMode,
  SubmitAssignmentResult,
} from '../shared/types.ts';
import {
  formatDueCountdown,
  formatDueLabel,
  formatSubmissionType,
} from '../utils/dateBuckets.ts';
import { estimateAssignmentTime } from '../utils/assignmentTimeEstimate.ts';
import { useNowTick } from '../hooks/useNowTick.ts';
import { isValidEmailAddress, type TeacherContact } from '../utils/teacherContacts.ts';
import { hasGmailAccessToken, type GmailAuthState } from '../utils/gmailClient.ts';
import {
  extractGoogleDriveFiles,
  shareGoogleFilesAsEditorWithoutEmail,
  type DetectedGoogleDriveFile,
  type ShareDriveFileResult,
} from '../utils/googleDriveShare.ts';
import { GoogleSignInButton } from './GoogleSignInButton.tsx';

type DirectSubmissionType =
  | 'online_upload'
  | 'online_text_entry'
  | 'online_url'
  | 'discussion_topic';

interface AssignmentDrawerProps {
  assignment: CanvasAssignment | null;
  connectionMode?: CanvasConnectionMode;
  isLocalDone: boolean;
  onToggleLocalDone: (id: string) => void;
  onClose: () => void;
  getAuthHeaders: () => HeadersInit;
  onSubmissionSuccess: (result: SubmitAssignmentResult) => void;
  onSwitchAccount: () => void;
  focusSubmitSection?: boolean;
  onAskTutor?: (assignment: CanvasAssignment) => void;
  onGradeWork?: (assignment: CanvasAssignment) => void;
  teacherContact?: TeacherContact;
  courseTeacherName?: string;
  onSaveTeacherContact?: (courseId: string, contact: TeacherContact) => void;
  gmailAuth?: GmailAuthState;
  isSigningInGmail?: boolean;
  gmailAuthError?: string | null;
  onSignInGmail?: () => Promise<void>;
  onRequestExtension?: (assignment: CanvasAssignment) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AssignmentDrawer({
  assignment,
  connectionMode = 'token',
  isLocalDone,
  onToggleLocalDone,
  onClose,
  getAuthHeaders,
  onSubmissionSuccess,
  onSwitchAccount,
  focusSubmitSection = false,
  onAskTutor,
  onGradeWork,
  teacherContact,
  courseTeacherName,
  onSaveTeacherContact,
  gmailAuth,
  isSigningInGmail = false,
  gmailAuthError,
  onSignInGmail,
  onRequestExtension,
}: AssignmentDrawerProps) {
  const supportedTypes = useMemo<DirectSubmissionType[]>(() => {
    if (!assignment) return [];
    return assignment.submissionTypes.filter((t): t is DirectSubmissionType => {
      if (t === 'online_upload' || t === 'online_text_entry' || t === 'online_url') {
        return true;
      }
      if (t === 'discussion_topic' && assignment.discussionTopicId) {
        return true;
      }
      return false;
    });
  }, [assignment]);

  const [activeSubType, setActiveSubType] = useState<DirectSubmissionType>('online_upload');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [bodyText, setBodyText] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [commentText, setCommentText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitStepLabel, setSubmitStepLabel] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [justSubmitted, setJustSubmitted] = useState(false);

  const [autoShareTeacher, setAutoShareTeacher] = useState(true);
  const [shareTeacherEmail, setShareTeacherEmail] = useState('');
  const [saveTeacherEmailToClass, setSaveTeacherEmailToClass] = useState(true);
  const [confirmingDriveShare, setConfirmingDriveShare] = useState(false);
  const [driveShareOutcome, setDriveShareOutcome] = useState<{
    teacherEmail: string;
    results: ShareDriveFileResult[];
  } | null>(null);
  const [driveShareError, setDriveShareError] = useState<string | null>(null);
  const [pendingRetryShare, setPendingRetryShare] = useState<{
    files: DetectedGoogleDriveFile[];
    teacherEmail: string;
  } | null>(null);
  const [isRetryingShare, setIsRetryingShare] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const yourWorkRef = useRef<HTMLElement | null>(null);
  const now = useNowTick();

  const detectedGoogleFiles = useMemo(() => {
    const chunks: string[] = [];
    if (activeSubType === 'online_url') {
      chunks.push(urlInput);
    } else if (activeSubType === 'online_text_entry' || activeSubType === 'discussion_topic') {
      chunks.push(bodyText);
    }
    if (activeSubType !== 'discussion_topic' && commentText.trim()) {
      chunks.push(commentText);
    }
    return extractGoogleDriveFiles(chunks.join('\n'));
  }, [activeSubType, urlInput, bodyText, commentText]);

  useEffect(() => {
    if (!assignment) return;
    setActiveSubType(supportedTypes[0] ?? 'online_upload');
    setSelectedFiles([]);
    setBodyText('');
    setUrlInput('');
    setCommentText('');
    setSubmitError(null);
    setSubmitStepLabel('');
    setJustSubmitted(false);
    setAutoShareTeacher(true);
    setShareTeacherEmail(teacherContact?.email ?? '');
    setSaveTeacherEmailToClass(true);
    setConfirmingDriveShare(false);
    setDriveShareOutcome(null);
    setDriveShareError(null);
    setPendingRetryShare(null);
    setIsRetryingShare(false);
    if (focusSubmitSection) {
      requestAnimationFrame(() => {
        yourWorkRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    }
  }, [assignment?.id, supportedTypes, focusSubmitSection]);

  useEffect(() => {
    if (teacherContact?.email && !shareTeacherEmail) {
      setShareTeacherEmail(teacherContact.email);
    }
  }, [teacherContact?.email]);

  useEffect(() => {
    if (!assignment) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [assignment, onClose]);

  if (!assignment) return null;

  const isCompleted =
    assignment.status === 'submitted' || assignment.status === 'graded' || isLocalDone;

  const paragraphs = assignment.descriptionText
    ? assignment.descriptionText.split(/\n{2,}/).filter((p) => p.trim().length > 0)
    : [];

  const rawAssignmentId =
    assignment.rawAssignmentId ||
    (assignment.id.startsWith(`${assignment.courseId}-`)
      ? assignment.id.slice(assignment.courseId.length + 1)
      : '');

  const canDirectSubmit =
    connectionMode === 'token' &&
    !assignment.lockedForUser &&
    supportedTypes.length > 0 &&
    /^\d+$/.test(assignment.courseId) &&
    /^\d+$/.test(rawAssignmentId);

  function handleFilesPicked(e: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files ?? []);
    if (picked.length > 0) {
      setSelectedFiles((prev) => [...prev, ...picked]);
      setSubmitError(null);
    }
    e.target.value = '';
  }

  function removeFile(index: number) {
    setSelectedFiles((prev) => prev.filter((_, idx) => idx !== index));
  }

  const googleReady = Boolean(gmailAuth?.signedIn && hasGmailAccessToken());
  const trimmedTeacherEmail = shareTeacherEmail.trim();
  const teacherEmailValid = isValidEmailAddress(trimmedTeacherEmail);
  const teacherEmailDiffers =
    teacherEmailValid && trimmedTeacherEmail !== (teacherContact?.email ?? '');

  async function executeSubmission(options: { shouldShareWithTeacher: boolean }) {
    if (!assignment || !canDirectSubmit) return;

    const filesToShare = options.shouldShareWithTeacher ? [...detectedGoogleFiles] : [];
    const targetEmail = trimmedTeacherEmail;

    setIsSubmitting(true);
    setSubmitError(null);
    setJustSubmitted(false);
    setDriveShareOutcome(null);
    setDriveShareError(null);
    setPendingRetryShare(null);
    setConfirmingDriveShare(false);

    try {
      let uploadedFileIds: number[] | undefined;

      if (activeSubType === 'online_upload') {
        if (selectedFiles.length === 0) {
          throw new Error('Attach at least one file before turning in.');
        }

        uploadedFileIds = [];
        for (let i = 0; i < selectedFiles.length; i += 1) {
          const file = selectedFiles[i];
          setSubmitStepLabel(
            selectedFiles.length > 1
              ? `Uploading file ${i + 1} of ${selectedFiles.length}...`
              : `Uploading ${file.name}...`
          );

          const uploadRes = await fetch(
            `/api/canvas/upload-file?courseId=${encodeURIComponent(assignment.courseId)}&assignmentId=${encodeURIComponent(rawAssignmentId)}`,
            {
              method: 'POST',
              headers: {
                ...getAuthHeaders(),
                'Content-Type': 'application/octet-stream',
                'X-File-Name': encodeURIComponent(file.name),
                'X-File-Type': file.type || 'application/octet-stream',
              },
              credentials: 'include',
              body: file,
            }
          );

          const uploadJson = (await uploadRes.json()) as { fileId?: number; error?: string };
          if (!uploadRes.ok || typeof uploadJson.fileId !== 'number') {
            throw new Error(uploadJson.error || `Could not upload ${file.name}.`);
          }
          uploadedFileIds.push(uploadJson.fileId);
        }
      }

      setSubmitStepLabel('Turning in to Canvas...');

      const submitRes = await fetch('/api/canvas/submit', {
        method: 'POST',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({
          courseId: assignment.courseId,
          assignmentId: rawAssignmentId,
          submissionType: activeSubType,
          discussionTopicId:
            activeSubType === 'discussion_topic' ? assignment.discussionTopicId : undefined,
          bodyText:
            activeSubType === 'online_text_entry' || activeSubType === 'discussion_topic'
              ? bodyText
              : undefined,
          url: activeSubType === 'online_url' ? urlInput : undefined,
          fileIds: activeSubType === 'online_upload' ? uploadedFileIds : undefined,
          commentText:
            activeSubType !== 'discussion_topic' && commentText.trim()
              ? commentText.trim()
              : undefined,
        }),
      });

      const submitJson = (await submitRes.json()) as {
        result?: SubmitAssignmentResult;
        error?: string;
      };
      if (!submitRes.ok || !submitJson.result) {
        throw new Error(submitJson.error || 'Could not submit assignment to Canvas.');
      }

      if (
        options.shouldShareWithTeacher &&
        saveTeacherEmailToClass &&
        teacherEmailDiffers &&
        onSaveTeacherContact
      ) {
        onSaveTeacherContact(assignment.courseId, {
          teacherName: teacherContact?.teacherName || courseTeacherName || '',
          email: targetEmail,
        });
      }

      setSelectedFiles([]);
      setBodyText('');
      setUrlInput('');
      setCommentText('');
      setJustSubmitted(true);
      onSubmissionSuccess(submitJson.result);

      if (options.shouldShareWithTeacher && filesToShare.length > 0) {
        setSubmitStepLabel('Adding teacher as Editor (no Gmail alert)...');
        try {
          const results = await shareGoogleFilesAsEditorWithoutEmail({
            files: filesToShare,
            teacherEmail: targetEmail,
          });
          setDriveShareOutcome({
            teacherEmail: targetEmail,
            results,
          });
        } catch (shareErr) {
          setDriveShareError(
            shareErr instanceof Error
              ? shareErr.message
              : 'Turned in on Canvas, but failed to add your teacher as an editor.'
          );
          setPendingRetryShare({
            files: filesToShare,
            teacherEmail: targetEmail,
          });
        }
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to turn in assignment.');
    } finally {
      setIsSubmitting(false);
      setSubmitStepLabel('');
    }
  }

  async function handleRetryDriveShare() {
    if (!pendingRetryShare) return;
    setIsRetryingShare(true);
    setDriveShareError(null);
    try {
      const results = await shareGoogleFilesAsEditorWithoutEmail({
        files: pendingRetryShare.files,
        teacherEmail: pendingRetryShare.teacherEmail,
      });
      setDriveShareOutcome({
        teacherEmail: pendingRetryShare.teacherEmail,
        results,
      });
      setPendingRetryShare(null);
    } catch (err) {
      setDriveShareError(
        err instanceof Error
          ? err.message
          : 'Could not add teacher as Editor on Google Drive.'
      );
    } finally {
      setIsRetryingShare(false);
    }
  }

  async function handleSubmitWork(e: FormEvent) {
    e.preventDefault();
    if (!assignment || !canDirectSubmit) return;

    setSubmitError(null);
    setDriveShareError(null);

    if (activeSubType === 'online_upload' && selectedFiles.length === 0) {
      setSubmitError('Attach at least one file before turning in.');
      return;
    }
    if (activeSubType === 'online_url' && !urlInput.trim()) {
      setSubmitError('Paste a URL before turning in.');
      return;
    }
    if (
      (activeSubType === 'online_text_entry' || activeSubType === 'discussion_topic') &&
      !bodyText.trim()
    ) {
      setSubmitError('Write or paste your response before turning in.');
      return;
    }

    if (autoShareTeacher && detectedGoogleFiles.length > 0) {
      if (!teacherEmailValid) {
        setSubmitError(
          'Enter a valid teacher email address to add them as an Editor, or uncheck auto-share.'
        );
        return;
      }
      if (!googleReady) {
        setSubmitError(
          'Sign in with Google above to add your teacher as an Editor, or uncheck auto-share.'
        );
        return;
      }
      setConfirmingDriveShare(true);
      return;
    }

    await executeSubmission({ shouldShareWithTeacher: false });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-assignment-title"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/45 transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-over Panel */}
      <div className="relative z-10 w-full max-w-lg bg-[var(--tarp-surface)] h-full border-l border-[var(--tarp-border)] flex flex-col shadow-xl">
        {/* Top Drawer Header */}
        <div className="px-6 py-4 border-b border-[var(--tarp-border)] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              aria-hidden="true"
              className="w-3 h-3 rounded-xs shrink-0"
              style={{ backgroundColor: assignment.courseColor }}
            />
            <span className="text-sm font-medium text-[var(--tarp-text-secondary)] truncate">
              {assignment.courseName}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close assignment details"
            className="p-2 text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)] hover:bg-[var(--tarp-surface-strong)] rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
          <div>
            <h2
              id="drawer-assignment-title"
              className="font-display text-2xl font-bold text-[var(--tarp-text)] leading-snug"
            >
              {assignment.title}
            </h2>

            {(() => {
              const countdown = formatDueCountdown(assignment.dueAt, now);
              const exactDue = formatDueLabel(assignment.dueAt, now);
              const estimate = estimateAssignmentTime(assignment);
              return (
                <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-[var(--tarp-text-muted)]">
                  <span
                    title={exactDue}
                    className={`inline-flex items-center gap-1.5 font-mono tabular-nums ${
                      countdown.isOverdue && !isCompleted
                        ? 'text-red-700 dark:text-red-400 font-semibold'
                        : 'text-[var(--tarp-text-secondary)]'
                    }`}
                  >
                    <Calendar className="w-4 h-4 shrink-0" />
                    <span>
                      {countdown.text}
                      {assignment.dueAt ? ` (${exactDue})` : ''}
                    </span>
                  </span>

                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                    <Clock className="w-4 h-4 shrink-0" />
                    <span>{estimate.label} est.</span>
                  </span>

                  {assignment.pointsPossible !== null && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1.5 tabular-nums">
                        <Award className="w-4 h-4 shrink-0" />
                        <span>
                          {assignment.score !== null
                            ? `${assignment.score} / ${assignment.pointsPossible} pts`
                            : `${assignment.pointsPossible} pts possible`}
                        </span>
                      </span>
                    </>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Status Row */}
          <div className="py-3.5 px-4 rounded-xl bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              {isCompleted ? (
                <>
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                      {assignment.status === 'graded'
                        ? `Graded${assignment.grade ? ` — ${assignment.grade}` : ''}`
                        : assignment.status === 'submitted'
                          ? 'Turned in on Canvas'
                          : 'Marked as done'}
                    </p>
                    {assignment.submittedAt && (
                      <p className="text-xs text-[var(--tarp-text-muted)] font-mono tabular-nums">
                        Submitted {formatDueLabel(assignment.submittedAt)}
                      </p>
                    )}
                  </div>
                </>
              ) : assignment.status === 'missing' ? (
                <>
                  <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-red-800 dark:text-red-300">
                      {assignment.isIncomplete ? 'Missing / Incomplete' : 'Missing in Canvas'}
                    </p>
                    <p className="text-xs text-[var(--tarp-text-muted)]">
                      {assignment.isIncomplete
                        ? assignment.score !== null
                          ? `Submission attached, graded 25% or lower${assignment.grade ? ` (${assignment.grade})` : ''}`
                          : 'Flagged as missing with a submission or attachment on file'
                        : assignment.score !== null
                          ? `Graded 25% or lower${assignment.grade ? ` (${assignment.grade})` : ''} · Classified as missing`
                          : 'Flagged as missing with no submission recorded'}
                    </p>
                  </div>
                </>
              ) : assignment.status === 'past_due' ? (
                <>
                  <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
                      Past due date
                    </p>
                    <p className="text-xs text-[var(--tarp-text-muted)]">
                      {connectionMode === 'ics'
                        ? 'Due date passed · Calendar feeds do not include submission status'
                        : 'Due date passed · Not flagged missing in Canvas'}
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <Calendar className="w-5 h-5 text-[var(--tarp-accent-text)] shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-[var(--tarp-text)]">Assigned</p>
                    {assignment.submissionTypes.length > 0 && (
                      <p className="text-xs text-[var(--tarp-text-muted)]">
                        {assignment.submissionTypes.map(formatSubmissionType).join(', ')}
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => onToggleLocalDone(assignment.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                isLocalDone
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-[var(--tarp-surface)] border border-[var(--tarp-border-strong)] text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-strong)]'
              }`}
            >
              <Check className="w-3.5 h-3.5" />
              <span>{isLocalDone ? 'Done' : 'Mark done'}</span>
            </button>
          </div>

          {onRequestExtension && (
            <div className="px-4 py-3 rounded-xl bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Mail className="w-4 h-4 text-[var(--tarp-accent-text)] shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--tarp-text)]">
                    Need an extension?
                  </p>
                  <p className="text-xs text-[var(--tarp-text-muted)] truncate">
                    {teacherContact?.email
                      ? `To: ${teacherContact.email}`
                      : 'Add teacher email in composer'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onRequestExtension(assignment)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--tarp-surface)] border border-[var(--tarp-border-strong)] text-[var(--tarp-text)] hover:bg-[var(--tarp-surface-strong)] transition-colors shrink-0 whitespace-nowrap"
              >
                <Mail className="w-3.5 h-3.5 text-[var(--tarp-accent-text)]" />
                <span>Request extension</span>
              </button>
            </div>
          )}

          {/* Your Work / Turn In Section */}
          <section
            ref={yourWorkRef}
            className="border border-[var(--tarp-border)] rounded-xl p-4 space-y-4 bg-[var(--tarp-surface)]"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
                Your work
              </h3>
              {assignment.allowedExtensions && assignment.allowedExtensions.length > 0 && (
                <span className="text-xs font-mono text-[var(--tarp-text-muted)]">
                  Allowed: {assignment.allowedExtensions.map((ext) => `.${ext}`).join(', ')}
                </span>
              )}
            </div>

            {connectionMode === 'ics' ? (
              <div className="space-y-3 text-sm text-[var(--tarp-text-muted)]">
                <p>
                  Calendar Feed mode is read-only. Connect with a Canvas Access Token to turn in files, website links, or text entries directly from Tarp.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onSwitchAccount();
                  }}
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] transition-colors"
                >
                  Switch to Access Token
                </button>
              </div>
            ) : assignment.lockedForUser ? (
              <div className="flex items-start gap-2.5 text-sm text-[var(--tarp-text-muted)]">
                <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                <p>
                  {assignment.lockExplanation ||
                    'Submissions are currently locked for this assignment in Canvas.'}
                </p>
              </div>
            ) : !canDirectSubmit ? (
              <p className="text-sm text-[var(--tarp-text-muted)]">
                {assignment.kind === 'quiz'
                  ? 'Canvas quizzes must be taken directly in Canvas.'
                  : assignment.submissionTypes.includes('external_tool')
                    ? 'External tool assignments (such as Google Docs or LTI tools) must be submitted in Canvas.'
                    : assignment.kind === 'discussion'
                      ? 'Discussion replies are posted directly in Canvas.'
                      : 'This assignment does not accept online file, link, or text submissions through the API.'}
              </p>
            ) : (
              <form onSubmit={handleSubmitWork} className="space-y-4">
                {supportedTypes.length > 1 && (
                  <div
                    role="tablist"
                    aria-label="Submission type"
                    className="flex items-center gap-1 p-1 bg-[var(--tarp-surface-strong)] rounded-lg"
                  >
                    {supportedTypes.map((type) => {
                      const active = activeSubType === type;
                      const Icon =
                        type === 'online_upload'
                          ? Upload
                          : type === 'online_text_entry'
                            ? FileText
                            : type === 'discussion_topic'
                              ? MessageSquare
                              : Globe;
                      return (
                        <button
                          key={type}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => {
                            setActiveSubType(type);
                            setSubmitError(null);
                          }}
                          className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                              : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{formatSubmissionType(type)}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {activeSubType === 'online_upload' && (
                  <div className="space-y-3">
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept={
                        assignment.allowedExtensions?.length
                          ? assignment.allowedExtensions.map((e) => `.${e}`).join(',')
                          : undefined
                      }
                      onChange={handleFilesPicked}
                      className="hidden"
                    />

                    {selectedFiles.length > 0 && (
                      <ul className="divide-y divide-[var(--tarp-border-subtle)] border border-[var(--tarp-border)] rounded-lg">
                        {selectedFiles.map((file, idx) => (
                          <li
                            key={`${file.name}-${idx}`}
                            className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-[var(--tarp-text)] truncate">
                                {file.name}
                              </p>
                              <p className="text-[var(--tarp-text-muted)] font-mono tabular-nums">
                                {formatBytes(file.size)}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeFile(idx)}
                              aria-label={`Remove ${file.name}`}
                              className="p-1.5 text-[var(--tarp-text-muted)] hover:text-red-600 dark:hover:text-red-400 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isSubmitting}
                      className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg border border-dashed border-[var(--tarp-border-strong)] text-sm font-medium text-[var(--tarp-text-secondary)] hover:border-[var(--tarp-accent)] hover:text-[var(--tarp-accent-text)] hover:bg-[var(--tarp-accent-soft)] transition-colors"
                    >
                      <Upload className="w-4 h-4" />
                      <span>{selectedFiles.length > 0 ? 'Add another file' : 'Add file'}</span>
                    </button>
                  </div>
                )}

                {(activeSubType === 'online_text_entry' || activeSubType === 'discussion_topic') && (
                  <div>
                    <label
                      htmlFor="canvas-text-entry"
                      className="block text-xs font-medium text-[var(--tarp-text-secondary)] mb-1.5"
                    >
                      {activeSubType === 'discussion_topic'
                        ? 'Discussion reply'
                        : 'Your response'}
                    </label>
                    <textarea
                      id="canvas-text-entry"
                      rows={5}
                      value={bodyText}
                      onChange={(e) => {
                        setBodyText(e.target.value);
                        setConfirmingDriveShare(false);
                        setSubmitError(null);
                      }}
                      placeholder={
                        activeSubType === 'discussion_topic'
                          ? 'Write your reply to post to this Canvas discussion...'
                          : 'Write or paste your assignment response...'
                      }
                      className="w-full px-3 py-2 text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] rounded-lg text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                    />
                  </div>
                )}

                {activeSubType === 'online_url' && (
                  <div>
                    <label
                      htmlFor="canvas-url-entry"
                      className="block text-xs font-medium text-[var(--tarp-text-secondary)] mb-1.5"
                    >
                      Website or Google Docs / Slides URL
                    </label>
                    <input
                      id="canvas-url-entry"
                      type="url"
                      value={urlInput}
                      onChange={(e) => {
                        setUrlInput(e.target.value);
                        setConfirmingDriveShare(false);
                        setSubmitError(null);
                      }}
                      placeholder="https://docs.google.com/..."
                      className="w-full px-3 py-2 text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] rounded-lg text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                    />
                  </div>
                )}

                {activeSubType !== 'discussion_topic' && (
                  <div>
                    <label
                      htmlFor="canvas-submission-comment"
                      className="block text-xs font-medium text-[var(--tarp-text-muted)] mb-1"
                    >
                      Comment for teacher (optional)
                    </label>
                    <input
                      id="canvas-submission-comment"
                      type="text"
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder="Add a note with your submission..."
                      className="w-full px-3 py-1.5 text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] rounded-lg text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                    />
                  </div>
                )}

                {/* Automatic Google Docs / Slides Teacher Editor Sharing */}
                {detectedGoogleFiles.length > 0 && (
                  <div className="p-3.5 rounded-xl bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] space-y-3">
                    <div className="flex items-start justify-between gap-2.5">
                      <label className="flex items-start gap-2.5 cursor-pointer select-none min-w-0">
                        <input
                          type="checkbox"
                          checked={autoShareTeacher}
                          onChange={(e) => {
                            setAutoShareTeacher(e.target.checked);
                            setConfirmingDriveShare(false);
                            setSubmitError(null);
                          }}
                          className="mt-0.5 h-4 w-4 rounded accent-[var(--tarp-accent)] shrink-0"
                        />
                        <div className="min-w-0">
                          <span className="text-xs font-semibold text-[var(--tarp-text)] flex items-center gap-1.5">
                            <UserPlus className="w-3.5 h-3.5 text-[var(--tarp-accent-text)] shrink-0" />
                            <span>Add teacher as Editor automatically</span>
                          </span>
                          <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5 flex items-center gap-1">
                            <BellOff className="w-3 h-3 shrink-0" />
                            <span>Grants Editor access silently without sending a Gmail alert</span>
                          </p>
                        </div>
                      </label>
                    </div>

                    <div className="text-xs text-[var(--tarp-text-secondary)] space-y-1">
                      {detectedGoogleFiles.map((file) => (
                        <div
                          key={file.fileId}
                          className="px-2.5 py-1.5 rounded-md bg-[var(--tarp-surface)] border border-[var(--tarp-border)] flex items-center justify-between gap-2"
                        >
                          <span className="font-medium text-[var(--tarp-text)] shrink-0">
                            {file.kind}
                          </span>
                          <span className="font-mono text-[var(--tarp-text-muted)] truncate">
                            {file.fileId}
                          </span>
                        </div>
                      ))}
                    </div>

                    {autoShareTeacher && (
                      <div className="space-y-2.5 pt-1 border-t border-[var(--tarp-border-subtle)]">
                        <div>
                          <label
                            htmlFor="drawer-share-teacher-email"
                            className="block text-xs font-medium text-[var(--tarp-text-secondary)] mb-1"
                          >
                            Teacher Google email
                          </label>
                          <input
                            id="drawer-share-teacher-email"
                            type="email"
                            value={shareTeacherEmail}
                            onChange={(e) => {
                              setShareTeacherEmail(e.target.value);
                              setConfirmingDriveShare(false);
                              setSubmitError(null);
                            }}
                            placeholder="teacher@school.edu"
                            className="w-full px-3 py-1.5 text-sm bg-[var(--tarp-surface)] border border-[var(--tarp-border-strong)] rounded-lg text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                          />
                        </div>

                        {teacherEmailDiffers && onSaveTeacherContact && (
                          <label className="inline-flex items-center gap-2 text-xs text-[var(--tarp-text-secondary)] cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={saveTeacherEmailToClass}
                              onChange={(e) => setSaveTeacherEmailToClass(e.target.checked)}
                              className="h-3.5 w-3.5 rounded accent-[var(--tarp-accent)]"
                            />
                            <span>Save teacher email for {assignment.courseName}</span>
                          </label>
                        )}

                        {!googleReady && onSignInGmail && (
                          <div className="pt-1 space-y-2">
                            <p className="text-xs text-[var(--tarp-text-muted)]">
                              Connect your Google account so Tarp can add your teacher as an Editor.
                            </p>
                            <GoogleSignInButton
                              onClick={() => void onSignInGmail()}
                              disabled={isSigningInGmail}
                            />
                            {gmailAuthError && (
                              <p className="text-xs text-red-700 dark:text-red-400">
                                {gmailAuthError}
                              </p>
                            )}
                          </div>
                        )}

                        {googleReady && gmailAuth?.email && (
                          <p className="text-xs text-emerald-700 dark:text-emerald-400">
                            Google connected as {gmailAuth.email}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Explicit Confirmation Before Mutating Drive Permissions */}
                {confirmingDriveShare && detectedGoogleFiles.length > 0 && (
                  <div
                    role="region"
                    aria-label="Confirm Google Drive permission change"
                    className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 space-y-3"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                      <div className="text-xs text-amber-950 dark:text-amber-100 space-y-1">
                        <p className="font-semibold">
                          Confirm adding {trimmedTeacherEmail} as Editor
                        </p>
                        <p className="text-amber-800 dark:text-amber-300 leading-relaxed">
                          Turning in will update sharing on{' '}
                          {detectedGoogleFiles.map((f) => f.kind).join(', ')} to grant Editor access to{' '}
                          <span className="font-semibold">{trimmedTeacherEmail}</span>. No Gmail notification email will be sent.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => void executeSubmission({ shouldShareWithTeacher: true })}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] disabled:opacity-60 transition-colors"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>
                          {isSubmitting ? submitStepLabel || 'Submitting...' : 'Confirm, Turn In & Share'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => void executeSubmission({ shouldShareWithTeacher: false })}
                        className="px-3 py-2 rounded-lg text-xs font-medium bg-[var(--tarp-surface)] border border-[var(--tarp-border-strong)] text-[var(--tarp-text)] hover:bg-[var(--tarp-surface-strong)] disabled:opacity-60 transition-colors"
                      >
                        Turn in without sharing
                      </button>

                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => setConfirmingDriveShare(false)}
                        className="px-2.5 py-2 rounded-lg text-xs font-medium text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)] disabled:opacity-60"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {submitError && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-xs text-red-800 dark:text-red-300"
                  >
                    {submitError}
                  </div>
                )}

                {justSubmitted && (
                  <div
                    role="status"
                    className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-800 dark:text-emerald-300 font-medium space-y-1"
                  >
                    <p>Turned in! Your submission has been recorded on Canvas.</p>
                    {driveShareOutcome && (
                      <p className="font-normal">
                        {driveShareOutcome.results.every((r) => r.status === 'already_editor')
                          ? `${driveShareOutcome.teacherEmail} already has Editor access on your ${driveShareOutcome.results.map((r) => r.kind).join(', ')}.`
                          : `Added ${driveShareOutcome.teacherEmail} as Editor on your ${driveShareOutcome.results.map((r) => r.kind).join(', ')} with no Gmail notification sent.`}
                      </p>
                    )}
                  </div>
                )}

                {driveShareError && pendingRetryShare && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200 space-y-2.5"
                  >
                    <p>{driveShareError}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      {!googleReady && onSignInGmail ? (
                        <GoogleSignInButton
                          onClick={() => void onSignInGmail()}
                          disabled={isSigningInGmail}
                        />
                      ) : null}
                      <button
                        type="button"
                        disabled={isRetryingShare || !googleReady}
                        onClick={() => void handleRetryDriveShare()}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--tarp-surface)] border border-[var(--tarp-border-strong)] text-[var(--tarp-text)] hover:bg-[var(--tarp-surface-strong)] disabled:opacity-50 transition-colors"
                      >
                        {isRetryingShare ? 'Sharing...' : 'Retry adding editor'}
                      </button>
                    </div>
                  </div>
                )}

                {!confirmingDriveShare && (
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-sm font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] disabled:opacity-60 transition-colors"
                  >
                    <Send className="w-4 h-4" />
                    <span>
                      {isSubmitting
                        ? submitStepLabel || 'Submitting...'
                        : assignment.status === 'submitted' ||
                            assignment.status === 'graded' ||
                            assignment.isIncomplete
                          ? 'Resubmit on Canvas'
                          : 'Turn in'}
                    </span>
                  </button>
                )}
              </form>
            )}
          </section>

          {/* Instructions */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--tarp-text-muted)]">
              Instructions
            </h3>
            {paragraphs.length > 0 ? (
              <div className="space-y-3 text-sm text-[var(--tarp-text-secondary)] leading-relaxed">
                {paragraphs.map((para, idx) => (
                  <p key={idx} className="whitespace-pre-line">
                    {para}
                  </p>
                ))}
              </div>
            ) : (
              <p className="text-sm text-[var(--tarp-text-muted)]">
                No written description was included with this assignment. Open it in Canvas to view full details or attached files.
              </p>
            )}
          </div>

          {/* Extracted Safe Links */}
          {assignment.links.length > 0 && (
            <div className="space-y-2.5 pt-2 border-t border-[var(--tarp-border-subtle)]">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--tarp-text-muted)]">
                Resources &amp; links
              </h3>
              <ul className="space-y-1.5">
                {assignment.links.map((link) => (
                  <li key={link.url}>
                    <a
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 text-sm text-[var(--tarp-accent-text)] hover:underline break-all"
                    >
                      <LinkIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>{link.label}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Footer CTA */}
        <div className="px-6 py-4 border-t border-[var(--tarp-border)] bg-[var(--tarp-surface-muted)] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm font-medium text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-strong)] transition-colors"
          >
            Close
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {onGradeWork && (
              <button
                type="button"
                onClick={() => onGradeWork(assignment)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-semibold bg-[var(--tarp-surface)] border border-[var(--tarp-border-strong)] text-[var(--tarp-text)] hover:bg-[var(--tarp-surface-strong)] transition-colors"
              >
                <FileCheck2 className="w-4 h-4 text-[var(--tarp-accent-text)]" />
                <span>Grade draft</span>
              </button>
            )}

            {onAskTutor && (
              <button
                type="button"
                onClick={() => onAskTutor(assignment)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold bg-[var(--tarp-accent-soft)] border border-[var(--tarp-accent-border)] text-[var(--tarp-accent-text)] hover:opacity-90 transition-opacity"
              >
                <Sparkles className="w-4 h-4" />
                <span>Ask Robert</span>
              </button>
            )}

            {assignment.htmlUrl && (
              <a
                href={assignment.htmlUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-[var(--tarp-surface)] border border-[var(--tarp-border-strong)] text-[var(--tarp-text)] hover:bg-[var(--tarp-surface-strong)] transition-colors"
              >
                <span>Open in Canvas</span>
                <ExternalLink className="w-4 h-4" />
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
