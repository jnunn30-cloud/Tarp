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
} from 'lucide-react';
import type {
  CanvasAssignment,
  CanvasConnectionMode,
  SubmitAssignmentResult,
} from '../shared/types.ts';
import { formatDueLabel, formatSubmissionType } from '../utils/dateBuckets.ts';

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

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const yourWorkRef = useRef<HTMLElement | null>(null);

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
    if (focusSubmitSection) {
      requestAnimationFrame(() => {
        yourWorkRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    }
  }, [assignment?.id, supportedTypes, focusSubmitSection]);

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

  async function handleSubmitWork(e: FormEvent) {
    e.preventDefault();
    if (!assignment || !canDirectSubmit) return;

    setIsSubmitting(true);
    setSubmitError(null);
    setJustSubmitted(false);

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

      setSelectedFiles([]);
      setBodyText('');
      setUrlInput('');
      setCommentText('');
      setJustSubmitted(true);
      onSubmissionSuccess(submitJson.result);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to turn in assignment.');
    } finally {
      setIsSubmitting(false);
      setSubmitStepLabel('');
    }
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
        className="fixed inset-0 bg-slate-900/35 transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-over Panel */}
      <div className="relative z-10 w-full max-w-lg bg-white h-full border-l border-slate-200 flex flex-col shadow-xl">
        {/* Top Drawer Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              aria-hidden="true"
              className="w-3 h-3 rounded-xs shrink-0"
              style={{ backgroundColor: assignment.courseColor }}
            />
            <span className="text-sm font-medium text-slate-700 truncate">
              {assignment.courseName}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close assignment details"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
          <div>
            <h2
              id="drawer-assignment-title"
              className="font-display text-2xl font-bold text-slate-900 leading-snug"
            >
              {assignment.title}
            </h2>

            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                <Calendar className="w-4 h-4 text-slate-400" />
                <span>{formatDueLabel(assignment.dueAt)}</span>
              </span>

              {assignment.pointsPossible !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <Award className="w-4 h-4 text-slate-400" />
                    <span>
                      {assignment.score !== null
                        ? `${assignment.score} / ${assignment.pointsPossible} pts`
                        : `${assignment.pointsPossible} pts possible`}
                    </span>
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Status Row */}
          <div className="py-3.5 px-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              {isCompleted ? (
                <>
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-emerald-800">
                      {assignment.status === 'graded'
                        ? `Graded${assignment.grade ? ` — ${assignment.grade}` : ''}`
                        : assignment.status === 'submitted'
                          ? 'Turned in on Canvas'
                          : 'Marked as done'}
                    </p>
                    {assignment.submittedAt && (
                      <p className="text-xs text-slate-500 font-mono tabular-nums">
                        Submitted {formatDueLabel(assignment.submittedAt)}
                      </p>
                    )}
                  </div>
                </>
              ) : assignment.status === 'missing' ? (
                <>
                  <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-red-800">Missing in Canvas</p>
                    <p className="text-xs text-slate-600">
                      Flagged as missing with no submission recorded
                    </p>
                  </div>
                </>
              ) : assignment.status === 'past_due' ? (
                <>
                  <Clock className="w-5 h-5 text-amber-600 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-amber-800">Past due date</p>
                    <p className="text-xs text-slate-600">
                      {connectionMode === 'ics'
                        ? 'Due date passed · Calendar feeds do not include submission status'
                        : 'Due date passed · Not flagged missing in Canvas'}
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <Calendar className="w-5 h-5 text-blue-600 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900">Assigned</p>
                    {assignment.submissionTypes.length > 0 && (
                      <p className="text-xs text-slate-600">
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
                  : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Check className="w-3.5 h-3.5" />
              <span>{isLocalDone ? 'Done' : 'Mark done'}</span>
            </button>
          </div>

          {/* Your Work / Turn In Section */}
          <section
            ref={yourWorkRef}
            className="border border-slate-200 rounded-xl p-4 space-y-4 bg-white"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-slate-900">Your work</h3>
              {assignment.allowedExtensions && assignment.allowedExtensions.length > 0 && (
                <span className="text-xs font-mono text-slate-500">
                  Allowed: {assignment.allowedExtensions.map((ext) => `.${ext}`).join(', ')}
                </span>
              )}
            </div>

            {connectionMode === 'ics' ? (
              <div className="space-y-3 text-sm text-slate-600">
                <p>
                  Calendar Feed mode is read-only. Connect with a Canvas Access Token to turn in files, website links, or text entries directly from Tarp.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onSwitchAccount();
                  }}
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 transition-colors"
                >
                  Switch to Access Token
                </button>
              </div>
            ) : assignment.lockedForUser ? (
              <div className="flex items-start gap-2.5 text-sm text-slate-600">
                <Lock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <p>
                  {assignment.lockExplanation ||
                    'Submissions are currently locked for this assignment in Canvas.'}
                </p>
              </div>
            ) : !canDirectSubmit ? (
              <p className="text-sm text-slate-600">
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
                    className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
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
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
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
                      <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                        {selectedFiles.map((file, idx) => (
                          <li
                            key={`${file.name}-${idx}`}
                            className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-slate-800 truncate">{file.name}</p>
                              <p className="text-slate-500 font-mono tabular-nums">
                                {formatBytes(file.size)}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeFile(idx)}
                              aria-label={`Remove ${file.name}`}
                              className="p-1.5 text-slate-400 hover:text-red-700 rounded"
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
                      className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg border border-dashed border-slate-300 text-sm font-medium text-slate-700 hover:border-blue-500 hover:text-blue-700 hover:bg-blue-50/40 transition-colors"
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
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      {activeSubType === 'discussion_topic'
                        ? 'Discussion reply'
                        : 'Your response'}
                    </label>
                    <textarea
                      id="canvas-text-entry"
                      rows={5}
                      value={bodyText}
                      onChange={(e) => setBodyText(e.target.value)}
                      placeholder={
                        activeSubType === 'discussion_topic'
                          ? 'Write your reply to post to this Canvas discussion...'
                          : 'Write or paste your assignment response...'
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>
                )}

                {activeSubType === 'online_url' && (
                  <div>
                    <label
                      htmlFor="canvas-url-entry"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Website or shared document URL
                    </label>
                    <input
                      id="canvas-url-entry"
                      type="url"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      placeholder="https://docs.google.com/..."
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>
                )}

                {activeSubType !== 'discussion_topic' && (
                  <div>
                    <label
                      htmlFor="canvas-submission-comment"
                      className="block text-xs font-medium text-slate-600 mb-1"
                    >
                      Comment for teacher (optional)
                    </label>
                    <input
                      id="canvas-submission-comment"
                      type="text"
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder="Add a note with your submission..."
                      className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>
                )}

                {submitError && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
                  >
                    {submitError}
                  </div>
                )}

                {justSubmitted && (
                  <div
                    role="status"
                    className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium"
                  >
                    Turned in! Your submission has been recorded on Canvas.
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-sm font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 transition-colors"
                >
                  <Send className="w-4 h-4" />
                  <span>
                    {isSubmitting
                      ? submitStepLabel || 'Submitting...'
                      : assignment.status === 'submitted' || assignment.status === 'graded'
                        ? 'Resubmit on Canvas'
                        : 'Turn in'}
                  </span>
                </button>
              </form>
            )}
          </section>

          {/* Instructions */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Instructions
            </h3>
            {paragraphs.length > 0 ? (
              <div className="space-y-3 text-sm text-slate-700 leading-relaxed">
                {paragraphs.map((para, idx) => (
                  <p key={idx} className="whitespace-pre-line">
                    {para}
                  </p>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500">
                No written description was included with this assignment. Open it in Canvas to view full details or attached files.
              </p>
            )}
          </div>

          {/* Extracted Safe Links */}
          {assignment.links.length > 0 && (
            <div className="space-y-2.5 pt-2 border-t border-slate-100">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Resources &amp; links
              </h3>
              <ul className="space-y-1.5">
                {assignment.links.map((link) => (
                  <li key={link.url}>
                    <a
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 text-sm text-blue-700 hover:underline break-all"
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
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-200/70 transition-colors"
          >
            Close
          </button>

          {assignment.htmlUrl && (
            <a
              href={assignment.htmlUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-white border border-slate-300 text-slate-800 hover:bg-slate-100 transition-colors"
            >
              <span>Open in Canvas</span>
              <ExternalLink className="w-4 h-4" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
