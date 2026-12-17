import type {
  CanvasAssignment,
  DailyTodoPlan,
  DailyTodoPlanItem,
  ManualTodoTask,
  TodoPlannerAssignmentInput,
  TodoPriority,
} from '../shared/types.ts';
import { estimateAssignmentTime } from './assignmentTimeEstimate.ts';
import { formatDueCountdown } from './dateBuckets.ts';

const MANUAL_TASKS_KEY = 'tarp_manual_todo_tasks_v1';
const DAILY_PLAN_KEY = 'tarp_daily_todo_plan_v1';
const TARGET_MINUTES_KEY = 'tarp_todo_target_minutes_v1';

export function getLocalDateKey(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatDurationMinutes(totalMinutes: number): string {
  const mins = Math.max(5, Math.round(totalMinutes));
  if (mins < 60) {
    return `${mins} min`;
  }
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  const hrUnit = hrs === 1 ? 'hr' : 'hrs';
  if (rem === 0) {
    return `${hrs} ${hrUnit}`;
  }
  return `${hrs} ${hrUnit} ${rem} min`;
}

export function loadManualTodoTasks(): ManualTodoTask[] {
  try {
    const raw = localStorage.getItem(MANUAL_TASKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (t): t is ManualTodoTask =>
        Boolean(t) &&
        typeof t === 'object' &&
        typeof (t as ManualTodoTask).id === 'string' &&
        typeof (t as ManualTodoTask).title === 'string' &&
        typeof (t as ManualTodoTask).estimatedMinutes === 'number'
    );
  } catch {
    return [];
  }
}

export function saveManualTodoTasks(tasks: ManualTodoTask[]): void {
  try {
    localStorage.setItem(MANUAL_TASKS_KEY, JSON.stringify(tasks.slice(0, 80)));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadDailyTargetMinutes(): number {
  try {
    const raw = localStorage.getItem(TARGET_MINUTES_KEY);
    if (!raw) return 120;
    const num = Number(raw);
    if (Number.isFinite(num) && num >= 15 && num <= 480) {
      return Math.round(num);
    }
    return 120;
  } catch {
    return 120;
  }
}

export function saveDailyTargetMinutes(minutes: number): void {
  try {
    localStorage.setItem(
      TARGET_MINUTES_KEY,
      String(Math.max(15, Math.min(480, Math.round(minutes))))
    );
  } catch {
    // Ignore storage errors
  }
}

export function loadDailyTodoPlan(dateKey: string): DailyTodoPlan | null {
  try {
    const raw = localStorage.getItem(DAILY_PLAN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DailyTodoPlan;
    if (!parsed || typeof parsed !== 'object' || parsed.dateKey !== dateKey) {
      return null;
    }
    if (!Array.isArray(parsed.items)) return null;
    return {
      ...parsed,
      generatedBy: parsed.generatedBy === 'on-device' ? 'on-device' : 'smart-fallback',
    };
  } catch {
    return null;
  }
}

export function saveDailyTodoPlan(plan: DailyTodoPlan | null): void {
  try {
    if (!plan) {
      localStorage.removeItem(DAILY_PLAN_KEY);
      return;
    }
    localStorage.setItem(DAILY_PLAN_KEY, JSON.stringify(plan));
  } catch {
    // Ignore storage errors
  }
}

export function buildAssignmentInputsForPlanner(
  assignments: CanvasAssignment[],
  localDoneIds: Set<string>,
  now = new Date()
): TodoPlannerAssignmentInput[] {
  const open = assignments.filter((item) => {
    const isCompleted =
      item.status === 'submitted' || item.status === 'graded' || localDoneIds.has(item.id);
    return !isCompleted;
  });

  const sorted = [...open].sort((a, b) => {
    const scorePriority = (item: CanvasAssignment): number => {
      if (item.status === 'missing') return item.isIncomplete ? 1 : 0;
      if (item.status === 'past_due') return 2;
      if (item.dueAt) return 3;
      return 4;
    };
    const pa = scorePriority(a);
    const pb = scorePriority(b);
    if (pa !== pb) return pa - pb;
    const aMs = a.dueAt ? Date.parse(a.dueAt) : Number.MAX_SAFE_INTEGER;
    const bMs = b.dueAt ? Date.parse(b.dueAt) : Number.MAX_SAFE_INTEGER;
    return (Number.isNaN(aMs) ? Number.MAX_SAFE_INTEGER : aMs) -
      (Number.isNaN(bMs) ? Number.MAX_SAFE_INTEGER : bMs);
  });

  return sorted.slice(0, 35).map((item) => {
    const estimate = estimateAssignmentTime(item);
    const countdown = formatDueCountdown(item.dueAt, now);
    return {
      id: item.id,
      title: item.title,
      courseName: item.courseName,
      courseColor: item.courseColor,
      status: item.status,
      isIncomplete: item.isIncomplete,
      dueAt: item.dueAt,
      countdownText: countdown.text,
      estimatedMinutes: estimate.minutes,
      pointsPossible: item.pointsPossible,
      kind: item.kind,
      instructionsSnippet: item.descriptionText
        ? item.descriptionText.replace(/\s+/g, ' ').trim().slice(0, 240)
        : undefined,
    };
  });
}

export function buildInstantLocalPlan(params: {
  dateKey: string;
  targetMinutes: number;
  assignments: CanvasAssignment[];
  manualTasks: ManualTodoTask[];
  localDoneIds: Set<string>;
  now?: Date;
}): DailyTodoPlan {
  const now = params.now ?? new Date();
  const nowMs = now.getTime();
  const targetMinutes = Math.max(15, Math.min(480, Math.round(params.targetMinutes)));
  const inputs = buildAssignmentInputsForPlanner(params.assignments, params.localDoneIds, now);

  interface Ranked {
    weight: number;
    item: DailyTodoPlanItem;
  }

  const candidates: Ranked[] = [];

  for (const a of inputs) {
    const totalMins = a.estimatedMinutes;
    const dueMs = a.dueAt ? Date.parse(a.dueAt) : Number.NaN;
    const daysAway = Number.isNaN(dueMs) ? null : (dueMs - nowMs) / (1000 * 60 * 60 * 24);

    let weight = 20;
    let priority: TodoPriority = 'medium';
    let plannedToday = totalMins;
    let portionLabel = `Complete assignment (~${totalMins} min)`;
    let reason = a.countdownText;

    if (a.status === 'missing') {
      weight = a.isIncomplete ? 110 : 120;
      priority = 'high';
      reason = a.isIncomplete
        ? 'Missing / Incomplete — finish & resubmit'
        : 'Missing in Canvas — high priority';
      if (totalMins > 50) {
        plannedToday = Math.min(45, Math.max(25, Math.round(totalMins / 2 / 5) * 5));
        portionLabel = `Do first half today (~${plannedToday} of ${totalMins} min)`;
      } else {
        plannedToday = totalMins;
        portionLabel = a.isIncomplete
          ? `Finish & resubmit (~${plannedToday} min)`
          : `Finish & turn in (~${plannedToday} min)`;
      }
    } else if (a.status === 'past_due') {
      weight = 105;
      priority = 'high';
      reason = `Past due (${a.countdownText})`;
      plannedToday = totalMins > 60 ? 45 : totalMins;
      portionLabel =
        plannedToday < totalMins
          ? `Complete main section (~${plannedToday} of ${totalMins} min)`
          : `Finish & submit (~${plannedToday} min)`;
    } else if (daysAway !== null && daysAway <= 1) {
      weight = 95;
      priority = 'high';
      reason = `Due soon (${a.countdownText})`;
      plannedToday = totalMins;
      portionLabel = `Finish before deadline (~${plannedToday} min)`;
    } else if (daysAway !== null && daysAway <= 3) {
      weight = 70;
      priority = totalMins >= 60 ? 'high' : 'medium';
      const spreadDays = Math.max(2, Math.min(3, Math.ceil(daysAway)));
      plannedToday =
        totalMins >= 45
          ? Math.max(15, Math.round(totalMins / spreadDays / 5) * 5)
          : totalMins;
      reason = `Due in ${Math.max(1, Math.ceil(daysAway))} days — pace ahead`;
      portionLabel =
        plannedToday < totalMins
          ? `Work ~${plannedToday} min today (of ${totalMins} min total)`
          : `Complete early (~${plannedToday} min)`;
    } else if (daysAway !== null && daysAway <= 7) {
      weight = 45;
      priority = 'low';
      plannedToday =
        totalMins >= 45
          ? Math.max(15, Math.min(30, Math.round(totalMins / 3 / 5) * 5))
          : totalMins;
      reason = `Due ${a.countdownText} — head start`;
      portionLabel =
        plannedToday < totalMins
          ? `Start early: ~${plannedToday} of ${totalMins} min`
          : `Quick win (~${plannedToday} min)`;
    } else {
      weight = 15;
      priority = 'low';
      plannedToday = Math.min(25, totalMins);
      reason = a.dueAt ? `Due ${a.countdownText}` : 'No due date — optional';
      portionLabel =
        plannedToday < totalMins
          ? `Light progress: ~${plannedToday} of ${totalMins} min`
          : `Quick finish (~${plannedToday} min)`;
    }

    candidates.push({
      weight,
      item: {
        id: `canvas:${a.id}`,
        source: 'canvas',
        assignmentId: a.id,
        title: a.title,
        assignmentTitle: a.title,
        courseName: a.courseName,
        courseColor: a.courseColor,
        dueLabel:
          a.status === 'missing'
            ? a.isIncomplete
              ? 'Missing / Incomplete'
              : 'Missing'
            : a.countdownText,
        plannedMinutesToday: plannedToday,
        totalEstimatedMinutes: totalMins,
        portionLabel,
        reason,
        priority,
        completedToday: false,
      },
    });
  }

  for (const m of params.manualTasks) {
    if (m.completed) continue;
    const dueTodayOrEarlier = Boolean(m.dueDate && m.dueDate <= params.dateKey);
    const isFuture = Boolean(m.dueDate && m.dueDate > params.dateKey);
    candidates.push({
      weight: dueTodayOrEarlier ? 98 : isFuture ? 55 : 85,
      item: {
        id: `manual:${m.id}`,
        source: 'manual',
        manualTaskId: m.id,
        title: m.title,
        courseName: m.courseName || 'Personal task',
        courseColor: m.courseColor,
        dueLabel: m.dueDate === params.dateKey ? 'Today' : m.dueDate || 'Added by you',
        plannedMinutesToday: m.estimatedMinutes,
        totalEstimatedMinutes: m.estimatedMinutes,
        portionLabel: `Your task (${m.estimatedMinutes} min)`,
        reason: dueTodayOrEarlier ? 'Scheduled for today' : 'Added to your to-do list',
        priority: dueTodayOrEarlier ? 'high' : 'medium',
        completedToday: false,
      },
    });
  }

  candidates.sort((a, b) => b.weight - a.weight);

  const selected: DailyTodoPlanItem[] = [];
  let runningMinutes = 0;

  for (const c of candidates) {
    const isManualToday =
      c.item.source === 'manual' &&
      (!c.item.dueLabel || c.item.dueLabel === 'Today' || c.item.dueLabel === 'Added by you');
    if (
      selected.length === 0 ||
      isManualToday ||
      runningMinutes + c.item.plannedMinutesToday <= targetMinutes ||
      (c.item.priority === 'high' && runningMinutes < targetMinutes * 1.25 && selected.length < 7)
    ) {
      selected.push(c.item);
      runningMinutes += c.item.plannedMinutesToday;
    }
    if (selected.length >= 10) break;
  }

  return {
    dateKey: params.dateKey,
    targetMinutes,
    generatedBy: 'smart-fallback',
    summary:
      selected.length === 0
        ? 'No open assignments or custom tasks yet. Add your own task above or sync Canvas to build your plan.'
        : `Planned ${selected.length} ${selected.length === 1 ? 'task' : 'tasks'} totaling ~${runningMinutes} min for today. Click Generate with AI for personalized Cohere pacing.`,
    generatedAt: now.toISOString(),
    items: selected,
  };
}
