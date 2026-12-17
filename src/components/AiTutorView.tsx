import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import {
  Sparkles,
  Send,
  RotateCcw,
  BookOpen,
  Lightbulb,
  HelpCircle,
  CheckCheck,
  AlertCircle,
  X,
  Square,
  Cpu,
  Bot,
} from 'lucide-react';
import type { CanvasAssignment, CanvasCourse } from '../shared/types.ts';
import { formatDueLabel } from '../utils/dateBuckets.ts';
import { buildTutorSystemInstruction, type TutorHelpMode } from '../utils/tutorPrompt.ts';
import type { DefaultTutorEngine } from '../utils/themeManager.ts';

type TutorEngine = DefaultTutorEngine;

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  mode?: TutorHelpMode;
}

interface AiTutorViewProps {
  courses: CanvasCourse[];
  assignments: CanvasAssignment[];
  selectedAssignmentId: string | null;
  onSelectAssignmentId: (id: string | null) => void;
  connected: boolean;
  defaultEngine?: TutorEngine;
  defaultModelSize?: 'fast' | 'balanced';
  defaultMode?: TutorHelpMode;
}

const HELP_MODES: Array<{
  id: TutorHelpMode;
  label: string;
  hint: string;
  icon: typeof Lightbulb;
}> = [
  {
    id: 'guide',
    label: 'Step-by-step',
    hint: 'Guides you with hints so you solve it yourself',
    icon: Lightbulb,
  },
  {
    id: 'explain',
    label: 'Explain',
    hint: 'Answers questions and explains concepts in plain language',
    icon: BookOpen,
  },
  {
    id: 'quiz',
    label: 'Practice quiz',
    hint: 'Tests your understanding with quick practice questions',
    icon: HelpCircle,
  },
  {
    id: 'review',
    label: 'Check work',
    hint: 'Reviews your own draft or attempt without rewriting it for you',
    icon: CheckCheck,
  },
];

function renderInlineFormatting(text: string, keyPrefix: string): ReactNode[] {
  const tokens: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${partIdx++}`;
    if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push(
        <strong key={key} className="font-semibold text-[var(--tarp-text)]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push(
        <code
          key={key}
          className="px-1.5 py-0.5 rounded bg-[var(--tarp-surface-strong)] border border-[var(--tarp-border-subtle)] font-mono text-[0.85em] text-[var(--tarp-text)]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      tokens.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    } else {
      tokens.push(token);
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }

  return tokens;
}

function renderTextSegment(segment: string, baseKey: string): ReactNode[] {
  const lines = segment.split('\n');
  const nodes: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (/^#{1,3}\s+/.test(trimmed)) {
      const content = trimmed.replace(/^#{1,3}\s+/, '');
      nodes.push(
        <h4
          key={`${baseKey}-h-${i}`}
          className="font-display font-semibold text-sm text-[var(--tarp-text)] pt-1"
        >
          {renderInlineFormatting(content, `${baseKey}-hi-${i}`)}
        </h4>
      );
      i += 1;
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      const start = i;
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
        i += 1;
      }
      nodes.push(
        <ul key={`${baseKey}-ul-${start}`} className="list-disc pl-5 space-y-1">
          {items.map((item, idx) => (
            <li key={`${baseKey}-uli-${start}-${idx}`}>
              {renderInlineFormatting(item, `${baseKey}-ulif-${start}-${idx}`)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      const start = i;
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
        i += 1;
      }
      nodes.push(
        <ol key={`${baseKey}-ol-${start}`} className="list-decimal pl-5 space-y-1">
          {items.map((item, idx) => (
            <li key={`${baseKey}-oli-${start}-${idx}`}>
              {renderInlineFormatting(item, `${baseKey}-olif-${start}-${idx}`)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    const paraLines: string[] = [];
    const start = i;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^#{1,3}\s+/.test(lines[i].trim()) &&
      !/^[-*]\s+/.test(lines[i].trim()) &&
      !/^\d+[.)]\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    nodes.push(
      <p key={`${baseKey}-p-${start}`} className="leading-relaxed whitespace-pre-wrap">
        {renderInlineFormatting(paraLines.join('\n'), `${baseKey}-pi-${start}`)}
      </p>
    );
  }

  return nodes;
}

function FormattedTutorMessage({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const fenceRegex = /```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = fenceRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const before = text.slice(lastIndex, match.index);
      blocks.push(...renderTextSegment(before, `seg-${idx++}`));
    }
    const lang = match[1]?.trim();
    const code = match[2].replace(/\n$/, '');
    blocks.push(
      <div
        key={`code-${idx++}`}
        className="rounded-lg border border-[var(--tarp-border)] bg-[var(--tarp-surface-strong)] overflow-x-auto"
      >
        {lang && (
          <div className="px-3 py-1 border-b border-[var(--tarp-border-subtle)] text-[11px] font-mono text-[var(--tarp-text-muted)]">
            {lang}
          </div>
        )}
        <pre className="p-3 text-xs font-mono text-[var(--tarp-text)] overflow-x-auto">
          <code>{code}</code>
        </pre>
      </div>
    );
    lastIndex = fenceRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    blocks.push(...renderTextSegment(text.slice(lastIndex), `seg-${idx++}`));
  }

  return <div className="space-y-2.5 text-sm text-[var(--tarp-text-secondary)]">{blocks}</div>;
}

export function AiTutorView({
  courses,
  assignments,
  selectedAssignmentId,
  onSelectAssignmentId,
  connected,
  defaultEngine = 'cohere',
  defaultModelSize = 'fast',
  defaultMode = 'guide',
}: AiTutorViewProps) {
  const [engine, setEngine] = useState<TutorEngine>(defaultEngine);
  const [localModelSize, setLocalModelSize] = useState<'fast' | 'balanced'>(defaultModelSize);
  const [mode, setMode] = useState<TutorHelpMode>(defaultMode);

  useEffect(() => {
    setEngine(defaultEngine);
  }, [defaultEngine]);

  useEffect(() => {
    setLocalModelSize(defaultModelSize);
  }, [defaultModelSize]);

  useEffect(() => {
    setMode(defaultMode);
  }, [defaultMode]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<{
    text: string;
    mode: TutorHelpMode;
    userMsgId: string;
    modelMsgId: string;
  } | null>(null);

  const [cohereStatus, setCohereStatus] = useState<{ configured: boolean; model: string } | null>(
    null
  );
  const [localStatus, setLocalStatus] = useState<'idle' | 'loading' | 'ready'>('idle');
  const [localProgress, setLocalProgress] = useState<number>(0);
  const [localStatusText, setLocalStatusText] = useState<string>('');
  const [localDevice, setLocalDevice] = useState<'webgpu' | 'wasm' | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeLocalReqRef = useRef<{
    requestId: string;
    userMsgId: string;
    modelMsgId: string;
    promptText: string;
    mode: TutorHelpMode;
    aborted: boolean;
  } | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const selectedAssignment = useMemo(
    () => assignments.find((a) => a.id === selectedAssignmentId) ?? null,
    [assignments, selectedAssignmentId]
  );

  const assignmentGroups = useMemo(() => {
    const missing: CanvasAssignment[] = [];
    const upcoming: CanvasAssignment[] = [];
    const other: CanvasAssignment[] = [];

    for (const item of assignments) {
      if (item.status === 'missing') {
        missing.push(item);
      } else if (item.status === 'assigned' || item.status === 'past_due') {
        upcoming.push(item);
      } else {
        other.push(item);
      }
    }

    return {
      missing: missing.slice(0, 25),
      upcoming: upcoming.slice(0, 35),
      other: other.slice(0, 20),
    };
  }, [assignments]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, isStreaming, localStatus, localProgress]);

  useEffect(() => {
    let active = true;
    fetch('/api/tutor/cohere/status', { method: 'GET', credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { configured?: boolean; model?: string } | null) => {
        if (!active || !data) return;
        setCohereStatus({
          configured: Boolean(data.configured),
          model: typeof data.model === 'string' ? data.model : 'command-a-03-2025',
        });
      })
      .catch(() => {
        if (active) {
          setCohereStatus({ configured: false, model: 'command-a-03-2025' });
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  function getOrCreateWorker(): Worker {
    if (workerRef.current) return workerRef.current;

    const worker = new Worker(new URL('../workers/localTutorWorker.ts', import.meta.url), {
      type: 'module',
    });

    worker.addEventListener('message', (event: MessageEvent) => {
      const data = event.data as
        | {
            type: 'status';
            status: 'loading' | 'ready';
            message?: string;
            progress?: number;
            device?: 'webgpu' | 'wasm';
          }
        | { type: 'delta'; requestId: string; delta: string }
        | { type: 'done'; requestId: string }
        | { type: 'error'; requestId?: string; error: string };

      if (!data) return;

      if (data.type === 'status') {
        setLocalStatus(data.status);
        if (typeof data.progress === 'number') {
          setLocalProgress(data.progress);
        }
        if (data.message) {
          setLocalStatusText(data.message);
        }
        if (data.device) {
          setLocalDevice(data.device);
        }
        return;
      }

      const active = activeLocalReqRef.current;
      if (!active) {
        if (data.type === 'error') {
          setErrorMessage(data.error);
          setIsStreaming(false);
        }
        return;
      }

      if (data.requestId && data.requestId !== active.requestId) return;

      if (data.type === 'delta') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === active.modelMsgId ? { ...m, text: m.text + data.delta } : m
          )
        );
      } else if (data.type === 'done') {
        if (active.aborted) {
          setMessages((prev) =>
            prev.filter((m) => !(m.id === active.modelMsgId && m.text.trim() === ''))
          );
        }
        activeLocalReqRef.current = null;
        setIsStreaming(false);
      } else if (data.type === 'error') {
        setErrorMessage(data.error);
        setLastFailedPrompt({
          text: active.promptText,
          mode: active.mode,
          userMsgId: active.userMsgId,
          modelMsgId: active.modelMsgId,
        });
        setMessages((prev) =>
          prev.filter((m) => !(m.id === active.modelMsgId && m.text.trim() === ''))
        );
        activeLocalReqRef.current = null;
        setIsStreaming(false);
      }
    });

    const handleWorkerCrash = (reason?: string) => {
      const active = activeLocalReqRef.current;
      if (active) {
        setMessages((prev) =>
          prev.filter((m) => !(m.id === active.modelMsgId && m.text.trim() === ''))
        );
        setLastFailedPrompt({
          text: active.promptText,
          mode: active.mode,
          userMsgId: active.userMsgId,
          modelMsgId: active.modelMsgId,
        });
        activeLocalReqRef.current = null;
      }
      worker.terminate();
      if (workerRef.current === worker) {
        workerRef.current = null;
      }
      setErrorMessage(
        reason ||
          'The on-device AI stopped (likely low browser memory). Try closing extra tabs or using the Fast (130 MB) model.'
      );
      setLocalStatus('idle');
      setLocalProgress(0);
      setIsStreaming(false);
    };

    worker.addEventListener('error', (event) => {
      handleWorkerCrash(event.message || undefined);
    });

    worker.addEventListener('messageerror', () => {
      handleWorkerCrash();
    });

    workerRef.current = worker;
    return worker;
  }

  async function sendMessageWithCohere(
    trimmed: string,
    modeToUse: TutorHelpMode,
    historySnapshot: Array<{ role: 'user' | 'model'; text: string }>,
    userMsgId: string,
    modelMsgId: string
  ) {
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const res = await fetch('/api/tutor/cohere/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'include',
        signal: controller.signal,
        body: JSON.stringify({
          mode: modeToUse,
          message: trimmed,
          history: historySnapshot,
          context: selectedAssignment
            ? {
                courseName: selectedAssignment.courseName,
                assignmentTitle: selectedAssignment.title,
                dueAt: selectedAssignment.dueAt,
                pointsPossible: selectedAssignment.pointsPossible,
                instructions: selectedAssignment.descriptionText,
              }
            : undefined,
        }),
      });

      const contentType = res.headers.get('content-type') || '';
      if (!res.ok) {
        let serverError = `Cohere backend returned HTTP ${res.status}.`;
        if (contentType.includes('application/json')) {
          const payload = (await res.json().catch(() => null)) as { error?: string } | null;
          if (payload?.error) serverError = payload.error;
        } else {
          const rawText = (await res.text().catch(() => '')).replace(/<[^>]+>/g, ' ').trim();
          if (rawText) {
            serverError = `${serverError} ${rawText.slice(0, 180)}`;
          }
        }
        throw new Error(serverError);
      }

      if (!res.body) {
        throw new Error('No response stream received from the server.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let receivedAnyDelta = false;

      const processEventBlock = (evt: string) => {
        const lines = evt.split(/\r?\n/);
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const rawJson = line.slice(5).trim();
          if (!rawJson) continue;

          let parsed: { delta?: string; done?: boolean; error?: string } | null = null;
          try {
            parsed = JSON.parse(rawJson) as { delta?: string; done?: boolean; error?: string };
          } catch {
            continue;
          }

          if (parsed.error) {
            throw new Error(parsed.error);
          }
          if (typeof parsed.delta === 'string' && parsed.delta.length > 0) {
            receivedAnyDelta = true;
            const delta = parsed.delta;
            setMessages((prev) =>
              prev.map((m) => (m.id === modelMsgId ? { ...m, text: m.text + delta } : m))
            );
          }
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const events = buffer.split(/\r?\n\r?\n/);
        buffer = events.pop() ?? '';

        for (const evt of events) {
          processEventBlock(evt);
        }
      }

      if (buffer.trim()) {
        processEventBlock(buffer);
      }

      if (!receivedAnyDelta) {
        throw new Error(
          'Cohere returned an empty response. Check COHERE_API_KEY and COHERE_MODEL in Render Environment Variables.'
        );
      }

      setMessages((prev) => prev.filter((m) => !(m.id === modelMsgId && m.text.trim() === '')));
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        setMessages((prev) => prev.filter((m) => !(m.id === modelMsgId && m.text.trim() === '')));
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Unable to reach Cohere on the backend.';
      setErrorMessage(message);
      setLastFailedPrompt({ text: trimmed, mode: modeToUse, userMsgId, modelMsgId });
      setMessages((prev) => prev.filter((m) => !(m.id === modelMsgId && m.text.trim() === '')));
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsStreaming(false);
    }
  }

  async function sendMessage(
    textToSend: string,
    modeToUse: TutorHelpMode,
    options?: {
      engineOverride?: TutorEngine;
      replaceIds?: { userMsgId: string; modelMsgId: string };
    }
  ) {
    const trimmed = textToSend.trim();
    if (!trimmed || isStreaming) return;
    const activeEngine = options?.engineOverride ?? engine;
    const replaceIds = options?.replaceIds;

    setErrorMessage(null);
    setLastFailedPrompt(null);

    const historySnapshot = messages
      .filter(
        (m) =>
          m.text.trim().length > 0 &&
          m.id !== replaceIds?.userMsgId &&
          m.id !== replaceIds?.modelMsgId
      )
      .slice(-16)
      .map((m) => ({ role: m.role, text: m.text }));

    const userMsgId = `u-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const modelMsgId = `m-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    setMessages((prev) => [
      ...prev.filter(
        (m) => m.id !== replaceIds?.userMsgId && m.id !== replaceIds?.modelMsgId
      ),
      { id: userMsgId, role: 'user', text: trimmed, mode: modeToUse },
      { id: modelMsgId, role: 'model', text: '', mode: modeToUse },
    ]);
    setDraft('');
    setIsStreaming(true);

    if (activeEngine === 'cohere') {
      await sendMessageWithCohere(
        trimmed,
        modeToUse,
        historySnapshot,
        userMsgId,
        modelMsgId
      );
      return;
    }

    const requestId = `loc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    activeLocalReqRef.current = {
      requestId,
      userMsgId,
      modelMsgId,
      promptText: trimmed,
      mode: modeToUse,
      aborted: false,
    };

    const systemInstruction = buildTutorSystemInstruction(
      modeToUse,
      selectedAssignment
        ? {
            courseName: selectedAssignment.courseName,
            assignmentTitle: selectedAssignment.title,
            dueAt: selectedAssignment.dueAt,
            pointsPossible: selectedAssignment.pointsPossible,
            instructions: selectedAssignment.descriptionText,
          }
        : undefined
    );

    const workerMessages: Array<{
      role: 'system' | 'user' | 'assistant';
      content: string;
    }> = [
      { role: 'system', content: systemInstruction },
      ...historySnapshot.slice(-10).map((turn) => ({
        role: (turn.role === 'model' ? 'assistant' : 'user') as 'assistant' | 'user',
        content: turn.text.slice(0, 2000),
      })),
      { role: 'user', content: trimmed.slice(0, 2500) },
    ];

    const worker = getOrCreateWorker();
    worker.postMessage({
      type: 'generate',
      requestId,
      modelSize: localModelSize,
      messages: workerMessages,
    });
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendMessage(draft, mode);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (draft.trim() && !isStreaming) {
        void sendMessage(draft, mode);
      }
    }
  }

  function handleResetChat() {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    if (activeLocalReqRef.current) {
      activeLocalReqRef.current.aborted = true;
      workerRef.current?.postMessage({ type: 'abort' });
      activeLocalReqRef.current = null;
    }
    setIsStreaming(false);
    setMessages([]);
    setErrorMessage(null);
    setLastFailedPrompt(null);
    inputRef.current?.focus();
  }

  function handleStopStreaming() {
    abortControllerRef.current?.abort();
    if (activeLocalReqRef.current) {
      activeLocalReqRef.current.aborted = true;
      workerRef.current?.postMessage({ type: 'abort' });
    }
  }

  const activeModeObj = HELP_MODES.find((m) => m.id === mode) ?? HELP_MODES[0];

  return (
    <div className="max-w-[960px] mx-auto px-4 sm:px-6 py-6 sm:py-8 flex flex-col gap-5">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[var(--tarp-accent-text)] shrink-0" />
            <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--tarp-text)]">
              Robert
            </h1>
          </div>
          <p className="text-sm text-[var(--tarp-text-muted)] mt-0.5">
            Guided homework coaching, concept Q&amp;A, practice quizzes, and feedback on your own work.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <div
            role="radiogroup"
            aria-label="Robert AI engine"
            className="inline-flex items-center gap-1 p-1 bg-[var(--tarp-surface-strong)] border border-[var(--tarp-border)] rounded-lg"
          >
            <button
              type="button"
              role="radio"
              aria-checked={engine === 'local'}
              disabled={isStreaming}
              onClick={() => {
                setEngine('local');
                setErrorMessage(null);
                setLastFailedPrompt(null);
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-60 ${
                engine === 'local'
                  ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                  : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
              }`}
            >
              <Cpu className="w-3.5 h-3.5 shrink-0 text-[var(--tarp-accent-text)]" />
              <span>On-Device AI</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={engine === 'cohere'}
              disabled={isStreaming}
              onClick={() => {
                setEngine('cohere');
                setErrorMessage(null);
                setLastFailedPrompt(null);
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-60 ${
                engine === 'cohere'
                  ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                  : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
              }`}
            >
              <Bot className="w-3.5 h-3.5 shrink-0 text-[var(--tarp-accent-text)]" />
              <span>Cohere</span>
            </button>
          </div>

          {engine === 'local' && (
            <select
              aria-label="On-device model size"
              value={localModelSize}
              disabled={isStreaming}
              onChange={(e) => {
                const nextSize = e.target.value === 'balanced' ? 'balanced' : 'fast';
                setLocalModelSize(nextSize);
                setLocalStatus('idle');
                setLocalProgress(0);
                setLocalStatusText('');
              }}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--tarp-surface)] border border-[var(--tarp-border)] text-[var(--tarp-text-secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)] disabled:opacity-60"
            >
              <option value="fast">Fast model (~130 MB)</option>
              <option value="balanced">Balanced model (~350 MB)</option>
            </select>
          )}

          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleResetChat}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[var(--tarp-surface)] border border-[var(--tarp-border)] text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-strong)] transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>New chat</span>
            </button>
          )}
        </div>
      </div>

      {/* Mode & Context Bar */}
      <section
        aria-label="Robert settings"
        className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl p-4 space-y-3.5"
      >
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          {/* Help Style Selector */}
          <div className="space-y-1">
            <span className="block text-xs font-semibold uppercase tracking-wider text-[var(--tarp-text-muted)]">
              Help style
            </span>
            <div
              role="radiogroup"
              aria-label="Robert help style"
              className="inline-flex flex-wrap items-center gap-1 p-1 bg-[var(--tarp-surface-strong)] rounded-lg"
            >
              {HELP_MODES.map((item) => {
                const Icon = item.icon;
                const active = mode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setMode(item.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                        : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Assignment Context Selector */}
          {connected && (assignments.length > 0 || courses.length > 0) && (
            <div className="space-y-1 min-w-0 md:w-72">
              <label
                htmlFor="tutor-assignment-select"
                className="block text-xs font-semibold uppercase tracking-wider text-[var(--tarp-text-muted)]"
              >
                Assignment context
              </label>
              <select
                id="tutor-assignment-select"
                value={selectedAssignmentId ?? ''}
                onChange={(e) => onSelectAssignmentId(e.target.value || null)}
                className="w-full px-3 py-2 rounded-lg text-xs font-medium bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
              >
                <option value="">General homework help (no assignment)</option>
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
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--tarp-text-muted)]">
          <span>{activeModeObj.hint}</span>
          <span>
            {engine === 'cohere'
              ? cohereStatus === null
                ? 'Checking Cohere backend...'
                : cohereStatus.configured
                  ? `Powered by Cohere (${cohereStatus.model}) via backend server`
                  : 'Add COHERE_API_KEY in your Render Environment Variables to enable Cohere, or use On-Device AI'
              : localStatus === 'ready' && localDevice
                ? `Running free on your device (${localDevice.toUpperCase()})`
                : 'Runs 100% free in your browser — no API keys needed'}
          </span>
        </div>

        {engine === 'local' && localStatus === 'loading' && (
          <div className="pt-2 border-t border-[var(--tarp-border-subtle)] space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[var(--tarp-text-secondary)]">
              <span>{localStatusText || 'Loading free on-device AI model...'}</span>
              <span className="font-mono tabular-nums">{localProgress}%</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[var(--tarp-surface-track)] overflow-hidden">
              <div
                className="h-full bg-[var(--tarp-accent)] transition-all duration-200"
                style={{ width: `${Math.max(4, localProgress)}%` }}
              />
            </div>
            <p className="text-[11px] text-[var(--tarp-text-muted)]">
              First-time setup downloads the compact model to your browser cache so future chats start fast.
            </p>
          </div>
        )}

        {selectedAssignment && (
          <div className="pt-3 border-t border-[var(--tarp-border-subtle)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                aria-hidden="true"
                className="w-2.5 h-2.5 rounded-xs shrink-0"
                style={{ backgroundColor: selectedAssignment.courseColor }}
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--tarp-text)] truncate">
                  {selectedAssignment.title}
                </p>
                <p className="text-xs text-[var(--tarp-text-muted)] truncate">
                  {selectedAssignment.courseName} · {formatDueLabel(selectedAssignment.dueAt)}
                  {selectedAssignment.pointsPossible !== null
                    ? ` · ${selectedAssignment.pointsPossible} pts`
                    : ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectAssignmentId(null)}
              aria-label="Clear selected assignment context"
              className="p-1.5 rounded-md text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)] hover:bg-[var(--tarp-surface-strong)] shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </section>

      {/* Conversation Card */}
      <section
        aria-label="Conversation with Robert"
        className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl flex flex-col min-h-[420px] max-h-[64vh] overflow-hidden"
      >
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {messages.length === 0 ? (
            <div className="py-10 flex flex-col items-center justify-center text-center">
              <div className="space-y-2 max-w-md">
                <h2 className="font-display text-lg font-semibold text-[var(--tarp-text)]">
                  {selectedAssignment
                    ? `Ready to work on "${selectedAssignment.title}"`
                    : 'What are you working on today?'}
                </h2>
                <p className="text-sm text-[var(--tarp-text-muted)] leading-relaxed">
                  {selectedAssignment
                    ? 'The assignment instructions are loaded for context. Robert won’t do the assignment for you, but can explain concepts, give step-by-step hints, or review your attempt.'
                    : 'Ask any question, work through a concept, or share your own attempt below for Robert to review.'}
                </p>
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-xl px-4 py-3 ${
                      isUser
                        ? 'bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)]'
                        : 'bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] text-[var(--tarp-text)]'
                    }`}
                  >
                    {isUser ? (
                      <p className="text-sm whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                    ) : msg.text ? (
                      <FormattedTutorMessage text={msg.text} />
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-[var(--tarp-text-muted)] py-0.5">
                        <span className="w-2 h-2 rounded-full bg-[var(--tarp-accent)] animate-pulse" />
                        <span>
                          {engine === 'local' && localStatus === 'loading'
                            ? localStatusText || `Preparing model (${localProgress}%)...`
                            : 'Thinking...'}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {errorMessage && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-sm text-red-800 dark:text-red-300 flex flex-wrap items-start justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {engine === 'cohere' && (
                  <button
                    type="button"
                    onClick={() => {
                      setEngine('local');
                      setErrorMessage(null);
                      if (lastFailedPrompt) {
                        const retry = lastFailedPrompt;
                        void sendMessage(retry.text, retry.mode, {
                          engineOverride: 'local',
                          replaceIds: {
                            userMsgId: retry.userMsgId,
                            modelMsgId: retry.modelMsgId,
                          },
                        });
                      }
                    }}
                    className="text-xs font-semibold underline"
                  >
                    Use On-Device AI
                  </button>
                )}
                {lastFailedPrompt && (
                  <button
                    type="button"
                    onClick={() => {
                      const retry = lastFailedPrompt;
                      void sendMessage(retry.text, retry.mode, {
                        replaceIds: {
                          userMsgId: retry.userMsgId,
                          modelMsgId: retry.modelMsgId,
                        },
                      });
                    }}
                    className="text-xs font-semibold underline"
                  >
                    Retry
                  </button>
                )}
              </div>
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={handleSubmit}
          className="p-3 sm:p-4 border-t border-[var(--tarp-border)] bg-[var(--tarp-surface-muted)] space-y-2"
        >
          <div className="flex items-end gap-2.5">
            <textarea
              ref={inputRef}
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                selectedAssignment
                  ? `Ask a question or share your attempt for "${selectedAssignment.title}"...`
                  : 'Ask any question, share what you’ve tried so far, or ask for a practice quiz...'
              }
              aria-label="Message Robert"
              className="flex-1 resize-none px-3.5 py-2.5 rounded-lg text-sm bg-[var(--tarp-surface)] border border-[var(--tarp-border-strong)] text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
            />
            {isStreaming ? (
              <button
                type="button"
                onClick={handleStopStreaming}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-sm font-semibold bg-[var(--tarp-surface-strong)] border border-[var(--tarp-border-strong)] text-[var(--tarp-text)] hover:bg-[var(--tarp-border)] transition-colors shrink-0"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!draft.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-sm font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] disabled:opacity-50 transition-colors shrink-0"
              >
                <Send className="w-4 h-4" />
                <span>Send</span>
              </button>
            )}
          </div>
          <p className="text-[11px] text-[var(--tarp-text-muted)]">
            {engine === 'cohere'
              ? 'Cohere (backend API) · Press Enter to send, Shift+Enter for a new line.'
              : 'Free On-Device Robert (runs locally in your browser) · Press Enter to send, Shift+Enter for a new line.'}
          </p>
        </form>
      </section>
    </div>
  );
}
