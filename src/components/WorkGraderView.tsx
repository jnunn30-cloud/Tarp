import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Cpu,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Link as LinkIcon,
  Presentation,
  RotateCcw,
  Sparkles,
  Upload,
  XCircle,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type {
  CanvasAssignment,
  ExtractedWorkSummary,
  GraderCriterionStatus,
  GraderDocumentKind,
  GraderEvaluationReport,
} from '../shared/types.ts';
import { buildGraderPrompts, parseGraderEvaluationResponse } from '../utils/graderPrompt.ts';

type GraderSourceTab = 'upload' | 'google' | 'paste';

interface WorkGraderViewProps {
  assignments: CanvasAssignment[];
  selectedAssignmentId: string | null;
  onSelectAssignmentId: (id: string | null) => void;
  connected: boolean;
  defaultModelSize?: 'fast' | 'balanced';
  onAskTutor: (assignmentId: string | null) => void;
  onOpenAssignment?: (assignment: CanvasAssignment) => void;
}

function getKindIcon(kind: GraderDocumentKind) {
  if (kind === 'slides') return Presentation;
  if (kind === 'pdf' || kind === 'document') return FileText;
  return FileSpreadsheet;
}

function getStatusBadge(status: GraderCriterionStatus) {
  if (status === 'met') {
    return {
      label: 'Met',
      icon: CheckCircle2,
      textClass: 'text-emerald-700 dark:text-emerald-300',
      bgClass: 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70',
    };
  }
  if (status === 'partial') {
    return {
      label: 'Partial',
      icon: AlertCircle,
      textClass: 'text-amber-700 dark:text-amber-300',
      bgClass: 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/70',
    };
  }
  return {
    label: 'Missing',
    icon: XCircle,
    textClass: 'text-red-700 dark:text-red-300',
    bgClass: 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-900/70',
  };
}

export function WorkGraderView({
  assignments,
  selectedAssignmentId,
  onSelectAssignmentId,
  connected,
  defaultModelSize = 'fast',
  onAskTutor,
  onOpenAssignment,
}: WorkGraderViewProps) {
  const selectedAssignment = useMemo(
    () => assignments.find((a) => a.id === selectedAssignmentId) ?? null,
    [assignments, selectedAssignmentId]
  );

  const assignmentGroups = useMemo(() => {
    const missing: CanvasAssignment[] = [];
    const upcoming: CanvasAssignment[] = [];
    const other: CanvasAssignment[] = [];

    for (const item of assignments) {
      if (item.status === 'missing') missing.push(item);
      else if (item.status === 'assigned' || item.status === 'past_due') upcoming.push(item);
      else other.push(item);
    }

    return {
      missing: missing.slice(0, 25),
      upcoming: upcoming.slice(0, 35),
      other: other.slice(0, 20),
    };
  }, [assignments]);

  const [assignmentTitle, setAssignmentTitle] = useState('');
  const [assignmentDescription, setAssignmentDescription] = useState('');
  const [pointsPossible, setPointsPossible] = useState<string>('100');

  const [sourceTab, setSourceTab] = useState<GraderSourceTab>('upload');
  const [googleUrlInput, setGoogleUrlInput] = useState('');
  const [pastedText, setPastedText] = useState('');
  const [pasteKind, setPasteKind] = useState<GraderDocumentKind>('slides');
  const [extractedWork, setExtractedWork] = useState<ExtractedWorkSummary | null>(null);
  const [showExtractedPreview, setShowExtractedPreview] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);

  const [isGrading, setIsGrading] = useState(false);
  const [gradeError, setGradeError] = useState<string | null>(null);
  const [report, setReport] = useState<GraderEvaluationReport | null>(null);
  const [copiedFeedback, setCopiedFeedback] = useState(false);

  const [localProgress, setLocalProgress] = useState<number>(0);
  const [localStatusText, setLocalStatusText] = useState<string>('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const reportRef = useRef<HTMLElement | null>(null);

  // Sync assignment metadata when user picks a Canvas assignment
  useEffect(() => {
    if (selectedAssignment) {
      setAssignmentTitle(selectedAssignment.title);
      setAssignmentDescription(selectedAssignment.descriptionText || '');
      setPointsPossible(
        selectedAssignment.pointsPossible && selectedAssignment.pointsPossible > 0
          ? String(selectedAssignment.pointsPossible)
          : '100'
      );
      setReport(null);
      setGradeError(null);
    }
  }, [selectedAssignment?.id]);

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  async function handleFileUpload(file: File | null | undefined) {
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      setExtractError('File is larger than 15 MB. Please upload a smaller slide deck or document.');
      return;
    }

    setIsExtracting(true);
    setExtractError(null);
    setGradeError(null);
    setReport(null);

    try {
      const res = await fetch('/api/grader/extract-file', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-Requested-With': 'XMLHttpRequest',
          'X-File-Name': encodeURIComponent(file.name),
        },
        credentials: 'include',
        body: file,
      });

      const json = (await res.json()) as {
        extracted?: ExtractedWorkSummary;
        error?: string;
      };
      if (!res.ok || !json.extracted) {
        throw new Error(json.error || `Could not read ${file.name}.`);
      }

      setExtractedWork(json.extracted);
      setShowExtractedPreview(false);
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : 'Could not extract text from file.');
    } finally {
      setIsExtracting(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }

  async function handleGoogleUrlExtract() {
    const trimmed = googleUrlInput.trim();
    if (!trimmed) {
      setExtractError('Paste a Google Docs or Google Slides link first.');
      return;
    }

    setIsExtracting(true);
    setExtractError(null);
    setGradeError(null);
    setReport(null);

    try {
      const res = await fetch('/api/grader/extract-url', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'include',
        body: JSON.stringify({ url: trimmed }),
      });

      const json = (await res.json()) as {
        extracted?: ExtractedWorkSummary;
        error?: string;
      };
      if (!res.ok || !json.extracted) {
        throw new Error(json.error || 'Could not import that Google Slides or Google Docs link.');
      }

      setExtractedWork(json.extracted);
      setShowExtractedPreview(false);
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : 'Failed to load Google link.');
    } finally {
      setIsExtracting(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDraggingFile(false);
    const file = event.dataTransfer.files?.[0];
    void handleFileUpload(file);
  }

  function runLocalWorkerGrading(
    systemPrompt: string,
    userPrompt: string,
    maxPoints: number
  ): Promise<GraderEvaluationReport> {
    return new Promise((resolve, reject) => {
      if (!workerRef.current) {
        workerRef.current = new Worker(new URL('../workers/localTutorWorker.ts', import.meta.url), {
          type: 'module',
        });
      }
      const worker = workerRef.current;
      const requestId = `grade-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      let accumulated = '';

      const cleanup = () => {
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
      };

      const onMessage = (event: MessageEvent) => {
        const data = event.data as
          | { type: 'status'; status: 'loading' | 'ready'; message?: string; progress?: number }
          | { type: 'delta'; requestId: string; delta: string }
          | { type: 'done'; requestId: string }
          | { type: 'error'; requestId?: string; error: string };
        if (!data) return;

        if (data.type === 'status') {
          if (typeof data.progress === 'number') setLocalProgress(data.progress);
          if (data.message) setLocalStatusText(data.message);
          return;
        }
        if (data.requestId && data.requestId !== requestId) return;

        if (data.type === 'delta') {
          accumulated += data.delta;
        } else if (data.type === 'done') {
          cleanup();
          resolve(parseGraderEvaluationResponse(accumulated, maxPoints));
        } else if (data.type === 'error') {
          cleanup();
          reject(new Error(data.error || 'On-device AI grading failed.'));
        }
      };

      const onError = () => {
        cleanup();
        worker.terminate();
        workerRef.current = null;
        reject(new Error('On-device AI stopped while grading. Try closing extra tabs or switching to the Fast model.'));
      };

      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      worker.postMessage({
        type: 'generate',
        requestId,
        modelSize: defaultModelSize,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt.slice(0, 6500) },
        ],
      });
    });
  }

  async function handleRunGrading() {
    const desc = assignmentDescription.trim();
    if (!desc) {
      setGradeError(
        'Enter or select an assignment description so the grader knows what requirements to check.'
      );
      return;
    }

    const activeContent =
      sourceTab === 'paste' ? pastedText.trim() : extractedWork?.extractedText.trim() ?? '';

    if (!activeContent) {
      setGradeError(
        sourceTab === 'paste'
          ? 'Paste your slide deck text or document draft before grading.'
          : 'Upload a slide deck / document or import a Google link first.'
      );
      return;
    }

    const parsedMax = Number(pointsPossible);
    const safeMaxPoints = Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : 100;
    const workKind: GraderDocumentKind =
      sourceTab === 'paste' ? pasteKind : extractedWork?.kind ?? 'document';
    const workTitle =
      sourceTab === 'paste'
        ? pasteKind === 'slides'
          ? 'Pasted Slide Outline'
          : 'Pasted Document Draft'
        : extractedWork?.fileName;

    setIsGrading(true);
    setGradeError(null);
    setReport(null);
    setLocalProgress(0);
    setLocalStatusText('');

    try {
      const { systemPrompt, userPrompt } = buildGraderPrompts({
        assignmentTitle: assignmentTitle.trim() || undefined,
        courseName: selectedAssignment?.courseName,
        assignmentDescription: desc,
        pointsPossible: safeMaxPoints,
        workTitle,
        workKind,
        extractedText: activeContent,
      });
      const evaluated = await runLocalWorkerGrading(systemPrompt, userPrompt, safeMaxPoints);

      setReport(evaluated);
      requestAnimationFrame(() => {
        reportRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    } catch (err) {
      setGradeError(err instanceof Error ? err.message : 'Unable to complete grading.');
    } finally {
      setIsGrading(false);
    }
  }

  async function handleCopyReport() {
    if (!report) return;
    const lines = [
      `Estimated Score: ${report.estimatedScore} / ${report.pointsPossible} pts (${report.percentage}% — ${report.proficiencyLabel})`,
      '',
      report.overallSummary,
      '',
      ...(report.criteria.length > 0
        ? [
            'Rubric Breakdown:',
            ...report.criteria.map(
              (c) =>
                `- [${c.status.toUpperCase()}] ${c.criterion} (${c.pointsEarned}/${c.pointsPossible} pts): ${c.evidence} | Suggestion: ${c.suggestion}`
            ),
            '',
          ]
        : []),
      ...(report.priorityFixes.length > 0
        ? ['Priority Fixes:', ...report.priorityFixes.map((f) => `- ${f}`)]
        : []),
    ];

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedFeedback(true);
      setTimeout(() => setCopiedFeedback(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  }

  const readyToGrade =
    assignmentDescription.trim().length > 0 &&
    (sourceTab === 'paste'
      ? pastedText.trim().length > 0
      : Boolean(extractedWork?.extractedText.trim()));

  return (
    <div className="max-w-[1040px] mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-[var(--tarp-accent-text)] shrink-0" />
            <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--tarp-text)]">
              Work Grader
            </h1>
          </div>
          <p className="text-sm text-[var(--tarp-text-muted)] mt-0.5">
            Check a slide deck or document against your assignment description before turning it in.
          </p>
        </div>

        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--tarp-surface-strong)] border border-[var(--tarp-border)] text-[var(--tarp-text-secondary)] self-start sm:self-auto">
          <Cpu className="w-3.5 h-3.5 shrink-0 text-[var(--tarp-accent-text)]" />
          <span>Free On-Device AI</span>
        </div>
      </div>

      {/* Two-Column Input Setup */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Step 1: Assignment Description & Rubric */}
        <section className="lg:col-span-6 bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
              1. Assignment description
            </h2>
            {selectedAssignment && onOpenAssignment && (
              <button
                type="button"
                onClick={() => onOpenAssignment(selectedAssignment)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--tarp-accent-text)] hover:underline whitespace-nowrap"
              >
                <span>Open assignment</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            )}
          </div>

          {connected && assignments.length > 0 && (
            <div className="space-y-1">
              <label
                htmlFor="grader-assignment-select"
                className="block text-xs font-medium text-[var(--tarp-text-muted)]"
              >
                Load from Canvas assignment
              </label>
              <select
                id="grader-assignment-select"
                value={selectedAssignmentId ?? ''}
                onChange={(e) => {
                  const id = e.target.value || null;
                  onSelectAssignmentId(id);
                  if (!id) {
                    setAssignmentTitle('');
                    setAssignmentDescription('');
                    setPointsPossible('100');
                  }
                }}
                className="w-full px-3 py-2 rounded-lg text-xs font-medium bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
              >
                <option value="">Custom assignment description...</option>
                {assignmentGroups.missing.length > 0 && (
                  <optgroup label="Missing assignments">
                    {assignmentGroups.missing.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.courseName}: {item.title}
                      </option>
                    ))}
                  </optgroup>
                )}
                {assignmentGroups.upcoming.length > 0 && (
                  <optgroup label="Upcoming &amp; open">
                    {assignmentGroups.upcoming.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.courseName}: {item.title}
                      </option>
                    ))}
                  </optgroup>
                )}
                {assignmentGroups.other.length > 0 && (
                  <optgroup label="Completed / other">
                    {assignmentGroups.other.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.courseName}: {item.title}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1">
              <label
                htmlFor="grader-title-input"
                className="block text-xs font-medium text-[var(--tarp-text-muted)]"
              >
                Assignment title (optional)
              </label>
              <input
                id="grader-title-input"
                type="text"
                value={assignmentTitle}
                onChange={(e) => setAssignmentTitle(e.target.value)}
                placeholder="e.g. Climate Change Presentation"
                className="w-full px-3 py-1.5 rounded-lg text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="grader-points-input"
                className="block text-xs font-medium text-[var(--tarp-text-muted)]"
              >
                Points possible
              </label>
              <input
                id="grader-points-input"
                type="number"
                min={1}
                max={10000}
                value={pointsPossible}
                onChange={(e) => setPointsPossible(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg text-sm font-mono tabular-nums bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
              />
            </div>
          </div>

          <div className="flex-1 flex flex-col space-y-1">
            <label
              htmlFor="grader-description-textarea"
              className="block text-xs font-medium text-[var(--tarp-text-muted)]"
            >
              Instructions &amp; rubric requirements
            </label>
            <textarea
              id="grader-description-textarea"
              rows={8}
              value={assignmentDescription}
              onChange={(e) => setAssignmentDescription(e.target.value)}
              placeholder="Paste the assignment prompt, slide requirements, or grading rubric here (or pick a Canvas assignment above)..."
              className="flex-1 w-full px-3 py-2.5 rounded-lg text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)] leading-relaxed"
            />
          </div>
        </section>

        {/* Step 2: Slide Deck or Document */}
        <section className="lg:col-span-6 bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
              2. Slide deck or document
            </h2>
            {extractedWork && sourceTab !== 'paste' && (
              <button
                type="button"
                onClick={() => {
                  setExtractedWork(null);
                  setExtractError(null);
                  setReport(null);
                }}
                className="text-xs font-medium text-[var(--tarp-text-muted)] hover:text-red-600 dark:hover:text-red-400"
              >
                Clear file
              </button>
            )}
          </div>

          {/* Source Mode Switch */}
          <div
            role="tablist"
            aria-label="Work input method"
            className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[var(--tarp-surface-track)]"
          >
            {(
              [
                { id: 'upload', label: 'Upload file' },
                { id: 'google', label: 'Google link' },
                { id: 'paste', label: 'Paste text' },
              ] as Array<{ id: GraderSourceTab; label: string }>
            ).map((tab) => {
              const active = sourceTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setSourceTab(tab.id);
                    setExtractError(null);
                  }}
                  className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                      : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {extractError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-xs text-red-800 dark:text-red-300"
            >
              {extractError}
            </div>
          )}

          {sourceTab === 'upload' && (
            <div className="flex-1 flex flex-col justify-between gap-3">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pptx,.docx,.pdf,.txt,.md"
                className="hidden"
                onChange={(e) => void handleFileUpload(e.target.files?.[0])}
              />

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingFile(true);
                }}
                onDragLeave={() => setIsDraggingFile(false)}
                onDrop={handleDrop}
                className={`flex-1 rounded-xl border-2 border-dashed p-6 flex flex-col items-center justify-center text-center transition-colors ${
                  isDraggingFile
                    ? 'border-[var(--tarp-accent)] bg-[var(--tarp-accent-soft)]'
                    : 'border-[var(--tarp-border)] bg-[var(--tarp-surface-muted)]'
                }`}
              >
                <Upload className="w-6 h-6 text-[var(--tarp-accent-text)] mb-2" />
                <p className="text-sm font-medium text-[var(--tarp-text)]">
                  Drop your slide deck or document here
                </p>
                <p className="text-xs text-[var(--tarp-text-muted)] mt-1 max-w-xs">
                  Supports PowerPoint (.pptx), Word (.docx), PDF (.pdf), and text/markdown files up to 15 MB.
                </p>
                <button
                  type="button"
                  disabled={isExtracting}
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--tarp-surface)] border border-[var(--tarp-border-strong)] text-[var(--tarp-text)] hover:bg-[var(--tarp-surface-strong)] disabled:opacity-60 transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isExtracting ? 'Reading file...' : 'Choose file'}</span>
                </button>
              </div>
            </div>
          )}

          {sourceTab === 'google' && (
            <div className="flex-1 flex flex-col justify-between gap-3">
              <div className="p-4 rounded-xl bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] space-y-3">
                <div className="space-y-1">
                  <label
                    htmlFor="grader-google-url"
                    className="block text-xs font-medium text-[var(--tarp-text)]"
                  >
                    Google Slides or Google Docs link
                  </label>
                  <input
                    id="grader-google-url"
                    type="url"
                    value={googleUrlInput}
                    onChange={(e) => setGoogleUrlInput(e.target.value)}
                    placeholder="https://docs.google.com/presentation/d/..."
                    className="w-full px-3 py-2 rounded-lg text-sm bg-[var(--tarp-surface)] border border-[var(--tarp-border-strong)] text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                  />
                </div>
                <p className="text-xs text-[var(--tarp-text-muted)] leading-relaxed">
                  Set sharing to <strong>Anyone with the link can view</strong>, or download from Google Slides/Docs as <strong>.pptx</strong> / <strong>.docx</strong> and upload in the Upload file tab.
                </p>
                <button
                  type="button"
                  disabled={isExtracting}
                  onClick={() => void handleGoogleUrlExtract()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--tarp-surface)] border border-[var(--tarp-border-strong)] text-[var(--tarp-text)] hover:bg-[var(--tarp-surface-strong)] disabled:opacity-60 transition-colors"
                >
                  <LinkIcon className="w-3.5 h-3.5" />
                  <span>{isExtracting ? 'Importing...' : 'Load slides or doc'}</span>
                </button>
              </div>
            </div>
          )}

          {sourceTab === 'paste' && (
            <div className="flex-1 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--tarp-text-muted)]">
                  Format
                </span>
                <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-[var(--tarp-surface-track)]">
                  <button
                    type="button"
                    onClick={() => setPasteKind('slides')}
                    className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                      pasteKind === 'slides'
                        ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                        : 'text-[var(--tarp-text-muted)]'
                    }`}
                  >
                    Slide deck
                  </button>
                  <button
                    type="button"
                    onClick={() => setPasteKind('document')}
                    className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                      pasteKind === 'document'
                        ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                        : 'text-[var(--tarp-text-muted)]'
                    }`}
                  >
                    Document / essay
                  </button>
                </div>
              </div>
              <textarea
                rows={7}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder="Paste your slide text, speaker notes, or essay paragraphs here..."
                className="flex-1 w-full px-3 py-2.5 rounded-lg text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)] leading-relaxed"
              />
            </div>
          )}

          {/* Loaded File / Extracted Preview Strip */}
          {sourceTab !== 'paste' && extractedWork && (
            <div className="rounded-lg border border-[var(--tarp-border)] bg-[var(--tarp-surface-muted)] overflow-hidden">
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  {(() => {
                    const KindIcon = getKindIcon(extractedWork.kind);
                    return <KindIcon className="w-4 h-4 text-[var(--tarp-accent-text)] shrink-0" />;
                  })()}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--tarp-text)] truncate">
                      {extractedWork.fileName}
                    </p>
                    <p className="text-[11px] text-[var(--tarp-text-muted)] font-mono tabular-nums">
                      {extractedWork.unitCount} {extractedWork.unitLabel} · {extractedWork.wordCount} words
                      {extractedWork.truncated ? ' (trimmed for grading)' : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowExtractedPreview((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--tarp-accent-text)] hover:underline shrink-0"
                >
                  <span>{showExtractedPreview ? 'Hide text' : 'Preview'}</span>
                  {showExtractedPreview ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
              {showExtractedPreview && (
                <pre className="px-3.5 py-2.5 max-h-48 overflow-y-auto border-t border-[var(--tarp-border-subtle)] text-xs font-mono whitespace-pre-wrap text-[var(--tarp-text-secondary)] bg-[var(--tarp-surface)]">
                  {extractedWork.extractedText}
                </pre>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Primary Evaluate Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl px-5 py-4">
        <div className="text-xs text-[var(--tarp-text-muted)]">
          {isGrading && localStatusText
            ? `${localStatusText}${localProgress > 0 ? ` (${localProgress}%)` : ''}`
            : 'Grades your slides or document strictly against the assignment requirements above.'}
        </div>

        <button
          type="button"
          disabled={!readyToGrade || isGrading || isExtracting}
          onClick={() => void handleRunGrading()}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
        >
          <Sparkles className="w-4 h-4" />
          <span>{isGrading ? 'Grading work...' : 'Grade against assignment'}</span>
        </button>
      </div>

      {gradeError && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-sm text-red-800 dark:text-red-300 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{gradeError}</span>
          </div>
        </div>
      )}

      {/* Structured Grading Report */}
      {report && (
        <section
          ref={reportRef}
          aria-label="Grading evaluation report"
          className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden"
        >
          {/* Score Header */}
          <div className="px-5 py-5 border-b border-[var(--tarp-border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-display text-2xl font-bold font-mono tabular-nums text-[var(--tarp-text)]">
                  {report.estimatedScore} / {report.pointsPossible} pts
                </span>
                <span className="text-sm font-mono tabular-nums text-[var(--tarp-text-muted)]">
                  · {report.percentage}% · {report.proficiencyLabel}
                </span>
              </div>
              <p className="text-sm text-[var(--tarp-text-secondary)] leading-relaxed max-w-2xl">
                {report.overallSummary}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleCopyReport()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-strong)] transition-colors"
              >
                {copiedFeedback ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedFeedback ? 'Copied' : 'Copy feedback'}</span>
              </button>

              <button
                type="button"
                onClick={() => onAskTutor(selectedAssignmentId)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[var(--tarp-accent-soft)] border border-[var(--tarp-accent-border)] text-[var(--tarp-accent-text)] hover:opacity-90 transition-opacity"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Revise with Robert</span>
              </button>

              <button
                type="button"
                onClick={() => void handleRunGrading()}
                disabled={isGrading}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[var(--tarp-surface)] border border-[var(--tarp-border)] text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-muted)] transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Re-grade</span>
              </button>
            </div>
          </div>

          {/* Rubric Criteria Matrix */}
          {report.criteria.length > 0 && (
            <div className="divide-y divide-[var(--tarp-border-subtle)]">
              <div className="px-5 py-2.5 bg-[var(--tarp-surface-muted)] text-xs font-medium text-[var(--tarp-text-muted)]">
                Requirement-by-requirement rubric check
              </div>
              {report.criteria.map((row, index) => {
                const badge = getStatusBadge(row.status);
                const StatusIcon = badge.icon;
                return (
                  <div key={`${row.criterion}-${index}`} className="px-5 py-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs font-semibold shrink-0 ${badge.bgClass} ${badge.textClass}`}
                        >
                          <StatusIcon className="w-3.5 h-3.5" />
                          <span>{badge.label}</span>
                        </span>
                        <h3 className="text-sm font-semibold text-[var(--tarp-text)]">
                          {row.criterion}
                        </h3>
                      </div>
                      <span className="text-xs font-mono tabular-nums font-semibold text-[var(--tarp-text-secondary)] shrink-0">
                        {row.pointsEarned} / {row.pointsPossible} pts
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs leading-relaxed">
                      <div>
                        <span className="font-semibold text-[var(--tarp-text-muted)]">
                          Found in your work:{' '}
                        </span>
                        <span className="text-[var(--tarp-text-secondary)]">{row.evidence}</span>
                      </div>
                      <div>
                        <span className="font-semibold text-[var(--tarp-text-muted)]">
                          Next step:{' '}
                        </span>
                        <span className="text-[var(--tarp-text-secondary)]">{row.suggestion}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Strengths & Priority Fixes */}
          {(report.strengths.length > 0 || report.priorityFixes.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--tarp-border-subtle)] border-t border-[var(--tarp-border-subtle)] bg-[var(--tarp-surface-muted)]">
              <div className="p-5 space-y-2">
                <h3 className="font-display text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  What is working well
                </h3>
                {report.strengths.length > 0 ? (
                  <ul className="space-y-1.5 text-xs text-[var(--tarp-text-secondary)] list-disc pl-4 leading-relaxed">
                    {report.strengths.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-[var(--tarp-text-muted)]">
                    No additional strengths listed.
                  </p>
                )}
              </div>

              <div className="p-5 space-y-2">
                <h3 className="font-display text-xs font-semibold text-[var(--tarp-text)]">
                  Priority fixes before turning in
                </h3>
                {report.priorityFixes.length > 0 ? (
                  <ul className="space-y-1.5 text-xs text-[var(--tarp-text-secondary)] list-disc pl-4 leading-relaxed">
                    {report.priorityFixes.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-[var(--tarp-text-muted)]">
                    No major revisions needed before submitting.
                  </p>
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
