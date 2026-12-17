import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  ExternalLink,
  ListTodo,
  Minus,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  CanvasAssignment,
  CanvasCourse,
  DailyTodoPlan,
  DailyTodoPlanItem,
  ManualTodoTask,
} from '../shared/types.ts';
import {
  buildInstantLocalPlan,
  formatDurationMinutes,
  getLocalDateKey,
  loadDailyTargetMinutes,
  loadDailyTodoPlan,
  loadManualTodoTasks,
  saveDailyTargetMinutes,
  saveDailyTodoPlan,
  saveManualTodoTasks,
} from '../utils/todoPlannerStore.ts';
import { buildLocalTodoAiPrompt, parseLocalTodoAiResponse } from '../utils/localTodoAi.ts';
import { useNowTick } from '../hooks/useNowTick.ts';

interface TodoPlannerViewProps {
  connected: boolean;
  courses: CanvasCourse[];
  assignments: CanvasAssignment[];
  localDoneIds: Set<string>;
  onToggleLocalDone: (assignmentId: string) => void;
  onOpenAssignment: (assignment: CanvasAssignment) => void;
  onAskTutor: (assignment: CanvasAssignment) => void;
}

const DAILY_BUDGET_PRESETS = [60, 90, 120, 180, 240];
const TASK_DURATION_PRESETS = [15, 30, 45, 60, 90];

export function TodoPlannerView({
  connected,
  courses,
  assignments,
  localDoneIds,
  onToggleLocalDone,
  onOpenAssignment,
  onAskTutor,
}: TodoPlannerViewProps) {
  const now = useNowTick();
  const todayKey = getLocalDateKey(now);

  const [targetMinutes, setTargetMinutes] = useState<number>(() => loadDailyTargetMinutes());
  const [focusNote, setFocusNote] = useState('');
  const [manualTasks, setManualTasks] = useState<ManualTodoTask[]>(() => loadManualTodoTasks());
  const [plan, setPlan] = useState<DailyTodoPlan>(() => {
    const existing = loadDailyTodoPlan(getLocalDateKey());
    if (existing) return existing;
    return buildInstantLocalPlan({
      dateKey: getLocalDateKey(),
      targetMinutes: loadDailyTargetMinutes(),
      assignments,
      manualTasks: loadManualTodoTasks(),
      localDoneIds,
    });
  });

  const [isGenerating, setIsGenerating] = useState(false);
  const [localProgress, setLocalProgress] = useState(0);
  const [localStatusText, setLocalStatusText] = useState('');
  const [planWarning, setPlanWarning] = useState<string | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const workerRef = useRef<Worker | null>(null);

  // Manual task composer state
  const [taskTitle, setTaskTitle] = useState('');
  const [taskMinutes, setTaskMinutes] = useState<string>('30');
  const [taskCourseId, setTaskCourseId] = useState<string>('');
  const [taskDueDate, setTaskDueDate] = useState<string>(() => getLocalDateKey());
  const [taskNotes, setTaskNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const assignmentById = useMemo(
    () => new Map(assignments.map((a) => [a.id, a])),
    [assignments]
  );
  const courseById = useMemo(
    () => new Map(courses.map((c) => [c.id, c])),
    [courses]
  );

  // Persist manual tasks and daily target minutes
  useEffect(() => {
    saveManualTodoTasks(manualTasks);
  }, [manualTasks]);

  useEffect(() => {
    saveDailyTargetMinutes(targetMinutes);
  }, [targetMinutes]);

  useEffect(() => {
    saveDailyTodoPlan(plan);
  }, [plan]);

  // Roll over cleanly if the calendar date changes while open
  useEffect(() => {
    if (plan.dateKey !== todayKey) {
      const next = buildInstantLocalPlan({
        dateKey: todayKey,
        targetMinutes,
        assignments,
        manualTasks,
        localDoneIds,
        now,
      });
      setPlan(next);
    }
  }, [todayKey, plan.dateKey, targetMinutes, assignments, manualTasks, localDoneIds, now]);

  // If Canvas data loads after initial empty mount and current plan has 0 items, populate immediately
  useEffect(() => {
    if (plan.items.length === 0 && (assignments.length > 0 || manualTasks.some((m) => !m.completed))) {
      setPlan(
        buildInstantLocalPlan({
          dateKey: todayKey,
          targetMinutes,
          assignments,
          manualTasks,
          localDoneIds,
          now,
        })
      );
    }
  }, [assignments, manualTasks, plan.items.length, todayKey, targetMinutes, localDoneIds, now]);

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  function runLocalWorkerTodoPlan(params: {
    systemPrompt: string;
    userPrompt: string;
    candidates: DailyTodoPlanItem[];
    budget: number;
  }): Promise<DailyTodoPlan> {
    return new Promise((resolve, reject) => {
      if (!workerRef.current) {
        workerRef.current = new Worker(
          new URL('../workers/localTutorWorker.ts', import.meta.url),
          { type: 'module' }
        );
      }
      const worker = workerRef.current;
      const requestId = `todo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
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
          setLocalStatusText('Building today’s assignment breakdown...');
        } else if (data.type === 'done') {
          cleanup();
          resolve(
            parseLocalTodoAiResponse({
              rawOutput: accumulated,
              dateKey: todayKey,
              targetMinutes: params.budget,
              candidates: params.candidates,
            })
          );
        } else if (data.type === 'error') {
          cleanup();
          reject(new Error(data.error || 'On-device AI planner failed.'));
        }
      };

      const onError = () => {
        cleanup();
        worker.terminate();
        workerRef.current = null;
        reject(
          new Error(
            'The 130 MB on-device AI stopped (likely low browser memory). Try closing extra tabs or use the smart priority schedule.'
          )
        );
      };

      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      worker.postMessage({
        type: 'generate',
        requestId,
        modelSize: 'fast',
        maxNewTokens: 320,
        temperature: 0.35,
        messages: [
          { role: 'system', content: params.systemPrompt },
          { role: 'user', content: params.userPrompt },
        ],
      });
    });
  }

  async function handleGenerateAiPlan(customBudget?: number) {
    const budget = customBudget ?? targetMinutes;
    setIsGenerating(true);
    setPlanError(null);
    setPlanWarning(null);
    setLocalProgress(0);
    setLocalStatusText('Preparing 130 MB on-device AI...');

    const promptData = buildLocalTodoAiPrompt({
      dateKey: todayKey,
      targetMinutes: budget,
      focusNote: focusNote.trim() || undefined,
      assignments,
      manualTasks,
      localDoneIds,
      now,
    });

    if (promptData.candidates.length === 0) {
      setPlan({
        dateKey: todayKey,
        targetMinutes: budget,
        generatedBy: 'smart-fallback',
        summary:
          'You have no open Canvas assignments or custom tasks yet. Add your own task on the right to start planning today.',
        generatedAt: new Date().toISOString(),
        items: [],
      });
      setIsGenerating(false);
      setLocalStatusText('');
      return;
    }

    try {
      const nextPlan = await runLocalWorkerTodoPlan({
        systemPrompt: promptData.systemPrompt,
        userPrompt: promptData.userPrompt,
        candidates: promptData.candidates,
        budget,
      });

      const completedKeys = new Set(
        plan.items.filter((i) => i.completedToday).map((i) => i.id)
      );

      setPlan({
        ...nextPlan,
        items: nextPlan.items.map((item) => ({
          ...item,
          completedToday: completedKeys.has(item.id),
        })),
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to run the 130 MB on-device AI right now.';
      setPlanWarning(`${msg} Showing smart priority schedule instead.`);
      const fallback = buildInstantLocalPlan({
        dateKey: todayKey,
        targetMinutes: budget,
        assignments,
        manualTasks,
        localDoneIds,
        now,
      });
      const completedKeys = new Set(
        plan.items.filter((i) => i.completedToday).map((i) => i.id)
      );
      setPlan({
        ...fallback,
        items: fallback.items.map((item) => ({
          ...item,
          completedToday: completedKeys.has(item.id),
        })),
      });
    } finally {
      setIsGenerating(false);
      setLocalStatusText('');
    }
  }

  function handleAddManualTask(event: FormEvent) {
    event.preventDefault();
    const cleanTitle = taskTitle.trim();
    if (!cleanTitle) {
      setFormError('Enter a task name.');
      return;
    }

    const parsedMins = Number.parseInt(taskMinutes, 10);
    if (Number.isNaN(parsedMins) || parsedMins < 5 || parsedMins > 360) {
      setFormError('Enter how long the task will take (between 5 and 360 minutes).');
      return;
    }

    const selectedCourse = taskCourseId ? courseById.get(taskCourseId) : undefined;
    const newTask: ManualTodoTask = {
      id: `mt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: cleanTitle,
      estimatedMinutes: parsedMins,
      courseId: selectedCourse?.id ?? null,
      courseName: selectedCourse?.name ?? 'Personal task',
      courseColor: selectedCourse?.color,
      dueDate: taskDueDate || todayKey,
      notes: taskNotes.trim() || undefined,
      completed: false,
      completedAt: null,
      createdAt: new Date().toISOString(),
    };

    setManualTasks((prev) => [newTask, ...prev]);

    // Add directly into Today's Plan if scheduled for today or undated
    if (!newTask.dueDate || newTask.dueDate <= todayKey) {
      const planItem: DailyTodoPlanItem = {
        id: `manual:${newTask.id}`,
        source: 'manual',
        manualTaskId: newTask.id,
        title: newTask.title,
        courseName: newTask.courseName,
        courseColor: newTask.courseColor,
        dueLabel: newTask.dueDate === todayKey ? 'Today' : newTask.dueDate || 'Added by you',
        plannedMinutesToday: newTask.estimatedMinutes,
        totalEstimatedMinutes: newTask.estimatedMinutes,
        portionLabel: `Your task (${formatDurationMinutes(newTask.estimatedMinutes)})`,
        reason: newTask.notes || 'Added by you',
        priority: 'high',
        completedToday: false,
      };
      setPlan((prev) => ({
        ...prev,
        items: [planItem, ...prev.items],
      }));
    }

    setTaskTitle('');
    setTaskNotes('');
    setFormError(null);
  }

  function handleTogglePlanItem(item: DailyTodoPlanItem) {
    const nextDone = !item.completedToday;
    setPlan((prev) => ({
      ...prev,
      items: prev.items.map((entry) =>
        entry.id === item.id ? { ...entry, completedToday: nextDone } : entry
      ),
    }));

    if (item.source === 'manual' && item.manualTaskId) {
      setManualTasks((prev) =>
        prev.map((t) =>
          t.id === item.manualTaskId
            ? {
                ...t,
                completed: nextDone,
                completedAt: nextDone ? new Date().toISOString() : null,
              }
            : t
        )
      );
    }
  }

  function handleAdjustPlanItemMinutes(itemId: string, delta: number) {
    setPlan((prev) => ({
      ...prev,
      items: prev.items.map((entry) => {
        if (entry.id !== itemId) return entry;
        const nextMins = Math.max(5, Math.min(240, entry.plannedMinutesToday + delta));
        const ratioText =
          entry.source === 'canvas' && nextMins < entry.totalEstimatedMinutes
            ? `Work ~${nextMins} of ${entry.totalEstimatedMinutes} min today`
            : entry.source === 'canvas'
              ? `Finish assignment (~${nextMins} min)`
              : `Your task (${formatDurationMinutes(nextMins)})`;
        return {
          ...entry,
          plannedMinutesToday: nextMins,
          portionLabel: ratioText,
        };
      }),
    }));
  }

  function handleRemoveFromTodayPlan(itemId: string) {
    setPlan((prev) => ({
      ...prev,
      items: prev.items.filter((entry) => entry.id !== itemId),
    }));
  }

  function handleToggleManualTask(taskId: string) {
    setManualTasks((prev) =>
      prev.map((t) => {
        if (t.id !== taskId) return t;
        const nextDone = !t.completed;
        return {
          ...t,
          completed: nextDone,
          completedAt: nextDone ? new Date().toISOString() : null,
        };
      })
    );
    setPlan((prev) => ({
      ...prev,
      items: prev.items.map((entry) =>
        entry.manualTaskId === taskId ? { ...entry, completedToday: !entry.completedToday } : entry
      ),
    }));
  }

  function handleDeleteManualTask(taskId: string) {
    setManualTasks((prev) => prev.filter((t) => t.id !== taskId));
    setPlan((prev) => ({
      ...prev,
      items: prev.items.filter((entry) => entry.manualTaskId !== taskId),
    }));
  }

  function handleClearCompletedManualTasks() {
    setManualTasks((prev) => prev.filter((t) => !t.completed));
  }

  const planStats = useMemo(() => {
    let totalPlanned = 0;
    let completedMinutes = 0;
    let completedCount = 0;

    for (const item of plan.items) {
      totalPlanned += item.plannedMinutesToday;
      const canvasAssignment = item.assignmentId ? assignmentById.get(item.assignmentId) : undefined;
      const isWholeDone = Boolean(
        canvasAssignment &&
          (canvasAssignment.status === 'submitted' ||
            canvasAssignment.status === 'graded' ||
            localDoneIds.has(canvasAssignment.id))
      );
      if (item.completedToday || isWholeDone) {
        completedMinutes += item.plannedMinutesToday;
        completedCount += 1;
      }
    }

    const remainingMinutes = Math.max(0, totalPlanned - completedMinutes);
    const pct = totalPlanned > 0 ? Math.round((completedMinutes / totalPlanned) * 100) : 0;

    return {
      totalCount: plan.items.length,
      completedCount,
      totalPlanned,
      completedMinutes,
      remainingMinutes,
      pct,
    };
  }, [plan.items, assignmentById, localDoneIds]);

  const todayFormatted = now.toLocaleDateString([], {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  const pendingManualCount = manualTasks.filter((t) => !t.completed).length;
  const completedManualCount = manualTasks.filter((t) => t.completed).length;

  return (
    <div className="max-w-[1040px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Page Header & AI Plan Trigger */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--tarp-text)] [text-wrap:balance]">
            Daily To-Do List
          </h1>
          <p className="text-xs text-[var(--tarp-text-muted)] mt-1">
            <span>{todayFormatted}</span>
            <span aria-hidden="true"> · </span>
            <span>
              {plan.generatedBy === 'on-device'
                ? 'Planned with On-Device AI (~130 MB)'
                : 'Smart priority schedule (On-Device AI ~130 MB ready)'}
            </span>
            <span aria-hidden="true"> · </span>
            <span className="font-mono tabular-nums">
              {formatDurationMinutes(planStats.remainingMinutes)} remaining today
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-[var(--tarp-surface-track)] rounded-lg">
            {DAILY_BUDGET_PRESETS.map((mins) => {
              const active = targetMinutes === mins;
              return (
                <button
                  key={mins}
                  type="button"
                  onClick={() => setTargetMinutes(mins)}
                  className={`px-2.5 py-1 rounded-md text-xs font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] font-semibold shadow-xs'
                      : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
                  }`}
                >
                  {mins >= 60 ? `${mins / 60}h` : `${mins}m`}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => void handleGenerateAiPlan()}
            disabled={isGenerating}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            {isGenerating ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>{isGenerating ? 'Planning today...' : 'Generate AI Plan'}</span>
          </button>
        </div>
      </div>

      {/* Summary & Focus Prompt Strip */}
      <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl p-5 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-4 border-b border-[var(--tarp-border-subtle)]">
          <div>
            <p className="text-xs text-[var(--tarp-text-muted)]">Today&apos;s workload</p>
            <p className="font-display text-xl font-bold text-[var(--tarp-text)] font-mono tabular-nums mt-0.5">
              {formatDurationMinutes(planStats.totalPlanned)}
            </p>
          </div>
          <div>
            <p className="text-xs text-[var(--tarp-text-muted)]">Daily goal</p>
            <p className="font-display text-xl font-bold text-[var(--tarp-text)] font-mono tabular-nums mt-0.5">
              {formatDurationMinutes(targetMinutes)}
            </p>
          </div>
          <div>
            <p className="text-xs text-[var(--tarp-text-muted)]">Progress</p>
            <p className="font-display text-xl font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums mt-0.5">
              {planStats.completedCount}/{planStats.totalCount} done
            </p>
          </div>
          <div>
            <p className="text-xs text-[var(--tarp-text-muted)]">Time completed</p>
            <p className="font-display text-xl font-bold text-[var(--tarp-accent-text)] font-mono tabular-nums mt-0.5">
              {planStats.pct}%
            </p>
          </div>
        </div>

        {/* Clean Progress Track */}
        <div className="space-y-2">
          <div className="h-2 w-full rounded-full bg-[var(--tarp-surface-track)] overflow-hidden">
            <div
              className="h-full bg-[var(--tarp-accent)] transition-all duration-200"
              style={{ width: `${Math.min(100, Math.max(0, planStats.pct))}%` }}
            />
          </div>
          <p className="text-sm text-[var(--tarp-text-secondary)] leading-relaxed">
            {plan.summary}
          </p>
        </div>

        {/* Optional AI Focus Instruction */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
          <input
            type="text"
            value={focusNote}
            onChange={(e) => setFocusNote(e.target.value)}
            maxLength={300}
            placeholder="Optional focus for AI (e.g., Focus on missing work first, lighter load tonight)..."
            aria-label="Optional focus note for AI planner"
            className="flex-1 px-3.5 py-2 text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] rounded-lg text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
          />
          <button
            type="button"
            onClick={() => void handleGenerateAiPlan()}
            disabled={isGenerating}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--tarp-surface-strong)] text-[var(--tarp-text)] hover:opacity-90 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            Rebuild plan
          </button>
        </div>

        {isGenerating && (
          <div className="px-3.5 py-2.5 rounded-lg bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] space-y-1.5">
            <div className="flex items-center justify-between gap-3 text-xs text-[var(--tarp-text-secondary)]">
              <span className="inline-flex items-center gap-1.5 truncate">
                <Cpu className="w-3.5 h-3.5 text-[var(--tarp-accent-text)] shrink-0" />
                <span className="truncate">
                  {localStatusText || 'Running 130 MB on-device AI...'}
                </span>
              </span>
              {localProgress > 0 && localProgress < 100 && (
                <span className="font-mono tabular-nums shrink-0">{localProgress}%</span>
              )}
            </div>
            {localProgress > 0 && localProgress < 100 && (
              <div className="h-1.5 w-full rounded-full bg-[var(--tarp-surface-track)] overflow-hidden">
                <div
                  className="h-full bg-[var(--tarp-accent)] transition-all duration-150"
                  style={{ width: `${localProgress}%` }}
                />
              </div>
            )}
          </div>
        )}

        {planWarning && (
          <div
            role="status"
            className="px-3.5 py-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-800 dark:text-amber-300"
          >
            {planWarning}
          </div>
        )}

        {planError && (
          <div
            role="alert"
            className="px-3.5 py-2.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-xs text-red-800 dark:text-red-300"
          >
            {planError}
          </div>
        )}
      </section>

      {/* Main 2-Column Workspace: Today's AI Plan + Manual Task Composer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Today's AI & Scheduled To-Do List */}
        <div className="lg:col-span-7 space-y-4">
          <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--tarp-border-subtle)] flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <ListTodo className="w-4 h-4 text-[var(--tarp-accent-text)] shrink-0" />
                <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
                  Today&apos;s plan
                </h2>
              </div>
              <span className="text-xs font-mono tabular-nums text-[var(--tarp-text-muted)]">
                {plan.items.length} {plan.items.length === 1 ? 'item' : 'items'}
              </span>
            </div>

            {plan.items.length === 0 ? (
              <div className="px-6 py-10 text-center space-y-3">
                <CheckCircle2 className="w-9 h-9 text-emerald-600 dark:text-emerald-400 mx-auto" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[var(--tarp-text)]">
                    Nothing scheduled for today yet
                  </p>
                  <p className="text-xs text-[var(--tarp-text-muted)] max-w-sm mx-auto">
                    {connected
                      ? 'Add your own task on the right or click Generate AI Plan to build today’s assignment breakdown.'
                      : 'Add your own tasks with estimated minutes on the right, or connect Canvas to pull in assignments automatically.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleGenerateAiPlan()}
                  disabled={isGenerating}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Generate AI Plan</span>
                </button>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--tarp-border-subtle)]">
                {plan.items.map((item) => {
                  const linkedAssignment = item.assignmentId
                    ? assignmentById.get(item.assignmentId)
                    : undefined;
                  const isWholeAssignmentDone = Boolean(
                    linkedAssignment &&
                      (linkedAssignment.status === 'submitted' ||
                        linkedAssignment.status === 'graded' ||
                        localDoneIds.has(linkedAssignment.id))
                  );
                  const checked = item.completedToday || isWholeAssignmentDone;
                  const isPartialWork =
                    item.source === 'canvas' &&
                    item.plannedMinutesToday < item.totalEstimatedMinutes;

                  return (
                    <li
                      key={item.id}
                      className="px-4 sm:px-5 py-4 hover:bg-[var(--tarp-surface-muted)] transition-colors space-y-2.5"
                    >
                      <div className="flex items-start gap-3">
                        {/* Complete Today Checkbox */}
                        <button
                          type="button"
                          onClick={() => handleTogglePlanItem(item)}
                          aria-label={
                            checked
                              ? `Mark ${item.title} not done for today`
                              : `Mark ${item.title} done for today`
                          }
                          className={`mt-0.5 w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                            checked
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'border-[var(--tarp-border-strong)] text-transparent hover:border-[var(--tarp-accent)]'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                        </button>

                        {/* Main Task Body */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              {linkedAssignment ? (
                                <button
                                  type="button"
                                  onClick={() => onOpenAssignment(linkedAssignment)}
                                  className={`text-left text-[15px] font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tarp-accent)] rounded ${
                                    checked
                                      ? 'text-[var(--tarp-text-muted)] line-through'
                                      : 'text-[var(--tarp-text)]'
                                  }`}
                                >
                                  {item.title}
                                </button>
                              ) : (
                                <p
                                  className={`text-[15px] font-semibold ${
                                    checked
                                      ? 'text-[var(--tarp-text-muted)] line-through'
                                      : 'text-[var(--tarp-text)]'
                                  }`}
                                >
                                  {item.title}
                                </p>
                              )}

                              {item.assignmentTitle &&
                                item.assignmentTitle.toLowerCase() !== item.title.toLowerCase() && (
                                  <p className="text-xs text-[var(--tarp-text-muted)] truncate mt-0.5">
                                    Assignment: {item.assignmentTitle}
                                  </p>
                                )}
                            </div>

                            <div className="text-right shrink-0">
                              <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums font-semibold text-[var(--tarp-accent-text)]">
                                <Clock className="w-3.5 h-3.5 shrink-0" />
                                <span>{formatDurationMinutes(item.plannedMinutesToday)} today</span>
                              </span>
                            </div>
                          </div>

                          {/* Metadata Row (Zero-pill inline text with separators) */}
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--tarp-text-muted)] mt-1">
                            {item.courseColor && (
                              <span
                                aria-hidden="true"
                                className="w-2 h-2 rounded-xs shrink-0"
                                style={{ backgroundColor: item.courseColor }}
                              />
                            )}
                            <span className="font-medium text-[var(--tarp-text-secondary)]">
                              {item.courseName || (item.source === 'manual' ? 'Personal task' : 'Class')}
                            </span>
                            {item.dueLabel && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={
                                    item.dueLabel.includes('Missing') || item.dueLabel.includes('overdue')
                                      ? 'text-red-700 dark:text-red-400 font-medium inline-flex items-center gap-1'
                                      : undefined
                                  }
                                >
                                  {item.dueLabel.includes('Missing') && (
                                    <AlertCircle className="w-3 h-3 shrink-0" />
                                  )}
                                  {item.dueLabel}
                                </span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                item.priority === 'high'
                                  ? 'text-red-700 dark:text-red-400 font-medium'
                                  : item.priority === 'medium'
                                    ? 'text-amber-700 dark:text-amber-400 font-medium'
                                    : 'text-[var(--tarp-text-muted)]'
                              }
                            >
                              {item.priority === 'high'
                                ? 'High priority'
                                : item.priority === 'medium'
                                  ? 'Medium priority'
                                  : 'Light priority'}
                            </span>
                          </div>

                          {/* Concrete How-Much-To-Do-Today Guidance */}
                          <div className="mt-2 pt-2 border-t border-[var(--tarp-border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-xs font-medium text-[var(--tarp-text)]">
                                Today&apos;s target: {item.portionLabel}
                              </p>
                              <p className="text-xs text-[var(--tarp-text-muted)]">
                                {item.reason}
                                {isPartialWork && (
                                  <span className="font-mono tabular-nums">
                                    {' '}
                                    · {Math.round((item.plannedMinutesToday / item.totalEstimatedMinutes) * 100)}% of total assignment
                                  </span>
                                )}
                              </p>
                            </div>

                            {/* Quick Time Adjust & Actions */}
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleAdjustPlanItemMinutes(item.id, -15)}
                                aria-label={`Decrease planned time for ${item.title}`}
                                title="15 min less"
                                className="p-1.5 rounded-md text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)] hover:bg-[var(--tarp-surface-strong)] transition-colors"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAdjustPlanItemMinutes(item.id, 15)}
                                aria-label={`Increase planned time for ${item.title}`}
                                title="15 min more"
                                className="p-1.5 rounded-md text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)] hover:bg-[var(--tarp-surface-strong)] transition-colors"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>

                              {linkedAssignment && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => onAskTutor(linkedAssignment)}
                                    title="Ask Robert for help"
                                    className="px-2 py-1 rounded-md text-xs font-medium text-[var(--tarp-accent-text)] hover:bg-[var(--tarp-accent-soft)] transition-colors whitespace-nowrap"
                                  >
                                    Ask Robert
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onToggleLocalDone(linkedAssignment.id)}
                                    title={
                                      isWholeAssignmentDone
                                        ? 'Unmark full assignment done'
                                        : 'Mark entire assignment complete'
                                    }
                                    className="px-2 py-1 rounded-md text-xs font-medium text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-strong)] transition-colors whitespace-nowrap"
                                  >
                                    {isWholeAssignmentDone ? 'Done' : 'Finish all'}
                                  </button>
                                  {linkedAssignment.htmlUrl && (
                                    <a
                                      href={linkedAssignment.htmlUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      aria-label={`Open ${linkedAssignment.title} in Canvas`}
                                      title="Open in Canvas"
                                      className="p-1.5 rounded-md text-[var(--tarp-text-muted)] hover:text-[var(--tarp-accent-text)] hover:bg-[var(--tarp-accent-soft)] transition-colors"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                    </a>
                                  )}
                                </>
                              )}

                              <button
                                type="button"
                                onClick={() => handleRemoveFromTodayPlan(item.id)}
                                aria-label={`Remove ${item.title} from today's list`}
                                title="Remove from today"
                                className="p-1.5 rounded-md text-[var(--tarp-text-muted)] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        {/* Right: Manual Task Creator & Personal Tasks List */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--tarp-border-subtle)]">
              <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
                Add your own task
              </h2>
              <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                Add personal study items, chores, or reminders with how long they will take.
              </p>
            </div>

            <form onSubmit={handleAddManualTask} className="p-5 space-y-4">
              <div>
                <label
                  htmlFor="manual-task-title"
                  className="block text-xs font-medium text-[var(--tarp-text-secondary)] mb-1.5"
                >
                  Task name
                </label>
                <input
                  id="manual-task-title"
                  type="text"
                  value={taskTitle}
                  onChange={(e) => {
                    setTaskTitle(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  maxLength={160}
                  placeholder="e.g., Study biology flashcards"
                  className="w-full px-3.5 py-2 text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] rounded-lg text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="manual-task-minutes"
                    className="block text-xs font-medium text-[var(--tarp-text-secondary)]"
                  >
                    Estimated time (minutes)
                  </label>
                  <span className="text-xs font-mono tabular-nums text-[var(--tarp-text-muted)]">
                    {Number(taskMinutes) >= 5
                      ? formatDurationMinutes(Number(taskMinutes))
                      : ''}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    id="manual-task-minutes"
                    type="number"
                    min={5}
                    max={360}
                    step={5}
                    value={taskMinutes}
                    onChange={(e) => {
                      setTaskMinutes(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    className="w-24 px-3 py-2 text-sm font-mono tabular-nums bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] rounded-lg text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                  />
                  <div className="flex flex-wrap items-center gap-1">
                    {TASK_DURATION_PRESETS.map((preset) => {
                      const active = Number(taskMinutes) === preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setTaskMinutes(String(preset))}
                          className={`px-2.5 py-1.5 rounded-md text-xs font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-[var(--tarp-accent-soft)] text-[var(--tarp-accent-text)] font-semibold'
                              : 'bg-[var(--tarp-surface-muted)] text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
                          }`}
                        >
                          {preset >= 60 ? `${preset / 60}h` : `${preset}m`}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="manual-task-course"
                    className="block text-xs font-medium text-[var(--tarp-text-secondary)] mb-1.5"
                  >
                    Class (optional)
                  </label>
                  <select
                    id="manual-task-course"
                    value={taskCourseId}
                    onChange={(e) => setTaskCourseId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] rounded-lg text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                  >
                    <option value="">Personal / General</option>
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="manual-task-date"
                    className="block text-xs font-medium text-[var(--tarp-text-secondary)] mb-1.5"
                  >
                    Target day
                  </label>
                  <input
                    id="manual-task-date"
                    type="date"
                    value={taskDueDate}
                    onChange={(e) => setTaskDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] rounded-lg text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="manual-task-notes"
                  className="block text-xs font-medium text-[var(--tarp-text-secondary)] mb-1.5"
                >
                  Notes (optional)
                </label>
                <input
                  id="manual-task-notes"
                  type="text"
                  value={taskNotes}
                  onChange={(e) => setTaskNotes(e.target.value)}
                  maxLength={180}
                  placeholder="Pages, chapter, or quick reminder..."
                  className="w-full px-3.5 py-2 text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] rounded-lg text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                />
              </div>

              {formError && (
                <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                  {formError}
                </p>
              )}

              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-sm font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Add to to-do list</span>
              </button>
            </form>
          </section>

          {/* Saved Manual Tasks List */}
          <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--tarp-border-subtle)] flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
                  Your added tasks
                </h2>
                <p className="text-xs text-[var(--tarp-text-muted)] font-mono tabular-nums mt-0.5">
                  {pendingManualCount} pending · {completedManualCount} done
                </p>
              </div>
              {completedManualCount > 0 && (
                <button
                  type="button"
                  onClick={handleClearCompletedManualTasks}
                  className="text-xs font-medium text-[var(--tarp-accent-text)] hover:underline whitespace-nowrap"
                >
                  Clear done
                </button>
              )}
            </div>

            {manualTasks.length === 0 ? (
              <div className="px-5 py-7 text-center">
                <p className="text-xs text-[var(--tarp-text-muted)]">
                  No custom tasks added yet. Tasks you create above appear here and sync into your AI daily plan.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--tarp-border-subtle)]">
                {manualTasks.map((task) => (
                  <li
                    key={task.id}
                    className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[var(--tarp-surface-muted)] transition-colors"
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => handleToggleManualTask(task.id)}
                        aria-label={
                          task.completed
                            ? `Mark ${task.title} as incomplete`
                            : `Mark ${task.title} as complete`
                        }
                        className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                          task.completed
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-[var(--tarp-border-strong)] text-transparent hover:border-[var(--tarp-accent)]'
                        }`}
                      >
                        <Check className="w-3 h-3 stroke-[2.5]" />
                      </button>

                      <div className="min-w-0">
                        <p
                          className={`text-sm font-medium truncate ${
                            task.completed
                              ? 'text-[var(--tarp-text-muted)] line-through'
                              : 'text-[var(--tarp-text)]'
                          }`}
                        >
                          {task.title}
                        </p>
                        <p className="text-xs text-[var(--tarp-text-muted)] truncate mt-0.5">
                          <span className="font-mono tabular-nums font-medium text-[var(--tarp-text-secondary)]">
                            {formatDurationMinutes(task.estimatedMinutes)}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span>{task.courseName || 'Personal task'}</span>
                          {task.dueDate && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="font-mono tabular-nums">
                                {task.dueDate === todayKey ? 'Today' : task.dueDate}
                              </span>
                            </>
                          )}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDeleteManualTask(task.id)}
                      aria-label={`Delete ${task.title}`}
                      title="Delete task"
                      className="p-1.5 rounded-md text-[var(--tarp-text-muted)] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
