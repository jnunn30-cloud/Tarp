import type {
  CanvasAssignment,
  DailyTodoPlan,
  DailyTodoPlanItem,
  ManualTodoTask,
} from '../shared/types.ts';
import { buildInstantLocalPlan } from './todoPlannerStore.ts';

export interface LocalTodoPromptPayload {
  systemPrompt: string;
  userPrompt: string;
  candidates: DailyTodoPlanItem[];
}

export function buildLocalTodoAiPrompt(params: {
  dateKey: string;
  targetMinutes: number;
  focusNote?: string;
  assignments: CanvasAssignment[];
  manualTasks: ManualTodoTask[];
  localDoneIds: Set<string>;
  now?: Date;
}): LocalTodoPromptPayload {
  const now = params.now ?? new Date();
  // Pre-rank the best candidates (up to 10) using deterministic urgency + manual tasks
  const baseline = buildInstantLocalPlan({
    dateKey: params.dateKey,
    targetMinutes: Math.max(params.targetMinutes, 240),
    assignments: params.assignments,
    manualTasks: params.manualTasks,
    localDoneIds: params.localDoneIds,
    now,
  });

  const candidates = baseline.items.slice(0, 10);

  const lines = candidates.map((item, idx) => {
    const num = idx + 1;
    const tag =
      item.source === 'manual'
        ? `Manual task (${item.totalEstimatedMinutes}m)`
        : `${item.dueLabel || 'Open'} | Est total: ${item.totalEstimatedMinutes}m`;
    return `${num}. ${item.title.slice(0, 70)} | ${item.courseName || 'Class'} | ${tag}`;
  });

  const systemPrompt = [
    'You are an academic study planner creating a realistic daily to-do list.',
    'Given numbered tasks, pick the best tasks for today within the student’s time budget and state how much of each assignment to complete today.',
    'For larger assignments (>= 50 min) not due immediately today, split the work into a smaller today portion (for example 25-45 min). Keep manual tasks at their full estimated minutes.',
    'Reply in this exact plain format:',
    'SUMMARY: <1-2 encouraging sentences about today’s focus>',
    'ITEM: <number> | <minutes today> | <what portion to do today> | <brief reason>',
  ].join('\n');

  const userPrompt = [
    `Date: ${params.dateKey}`,
    `Daily study budget: ${params.targetMinutes} minutes`,
    params.focusNote?.trim() ? `Student preference: ${params.focusNote.trim().slice(0, 220)}` : '',
    'Candidate tasks:',
    lines.join('\n'),
    'Output SUMMARY and ordered ITEM lines now:',
  ]
    .filter(Boolean)
    .join('\n');

  return { systemPrompt, userPrompt, candidates };
}

function clampCleanMinutes(raw: number, maxLimit: number): number {
  const clamped = Math.max(5, Math.min(maxLimit, Math.round(raw)));
  if (clamped < 60) {
    return Math.max(5, Math.round(clamped / 5) * 5);
  }
  return Math.round(clamped / 5) * 5;
}

export function parseLocalTodoAiResponse(params: {
  rawOutput: string;
  dateKey: string;
  targetMinutes: number;
  candidates: DailyTodoPlanItem[];
}): DailyTodoPlan {
  const raw = params.rawOutput.trim();
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let aiSummary = '';
  const selectedByIndex = new Map<
    number,
    { minutes?: number; portion?: string; reason?: string }
  >();
  const orderedIndices: number[] = [];

  for (const line of lines) {
    const summaryMatch = /^summary\s*:\s*(.+)$/i.exec(line);
    if (summaryMatch?.[1]) {
      aiSummary = summaryMatch[1].trim().slice(0, 280);
      continue;
    }

    // Match formats like:
    // ITEM: 1 | 30 | Draft outline + intro | Missing work
    // 1. 30 min | Finish first half | Due tomorrow
    // 1 | 30 | Finish first half | Due tomorrow
    const pipeMatch = /^(?:item\s*:\s*)?#?(\d{1,2})\s*\|\s*(\d{1,3})\s*(?:m|min|mins|minutes)?\s*\|\s*([^|]+?)(?:\|\s*(.+))?$/i.exec(
      line
    );
    if (pipeMatch) {
      const idx = Number.parseInt(pipeMatch[1], 10) - 1;
      if (idx >= 0 && idx < params.candidates.length && !selectedByIndex.has(idx)) {
        const mins = Number.parseInt(pipeMatch[2], 10);
        const portion = pipeMatch[3]?.trim().slice(0, 140);
        const reason = pipeMatch[4]?.trim().slice(0, 110);
        selectedByIndex.set(idx, {
          minutes: Number.isFinite(mins) ? mins : undefined,
          portion: portion || undefined,
          reason: reason || undefined,
        });
        orderedIndices.push(idx);
      }
      continue;
    }

    // Also tolerate "ITEM: 1 | ..." without strict pipe count
    const looseMatch = /^(?:item\s*:\s*)(\d{1,2})\b[:.\-–\s]+(.+)$/i.exec(line);
    if (looseMatch) {
      const idx = Number.parseInt(looseMatch[1], 10) - 1;
      if (idx >= 0 && idx < params.candidates.length && !selectedByIndex.has(idx)) {
        const rest = looseMatch[2].trim();
        const minsMatch = /(\d{1,3})\s*(?:m|min|mins|minutes)\b/i.exec(rest);
        const parsedMins = minsMatch ? Number.parseInt(minsMatch[1], 10) : undefined;
        selectedByIndex.set(idx, {
          minutes: parsedMins,
          portion: rest.slice(0, 140),
        });
        orderedIndices.push(idx);
      }
    }
  }

  const finalItems: DailyTodoPlanItem[] = [];
  const usedIds = new Set<string>();

  for (const idx of orderedIndices) {
    const base = params.candidates[idx];
    if (!base || usedIds.has(base.id)) continue;
    usedIds.add(base.id);

    const aiMeta = selectedByIndex.get(idx);
    const maxMins =
      base.source === 'manual'
        ? base.totalEstimatedMinutes
        : Math.max(base.totalEstimatedMinutes, 45);
    const plannedMinutesToday =
      base.source === 'manual'
        ? base.totalEstimatedMinutes
        : aiMeta?.minutes
          ? clampCleanMinutes(aiMeta.minutes, maxMins)
          : base.plannedMinutesToday;

    finalItems.push({
      ...base,
      plannedMinutesToday,
      portionLabel: aiMeta?.portion || base.portionLabel,
      reason: aiMeta?.reason || base.reason,
    });
  }

  // Ensure any high-priority or today's manual candidates aren't lost if the 130 MB model stopped early
  let runningMinutes = finalItems.reduce((sum, item) => sum + item.plannedMinutesToday, 0);
  for (const base of params.candidates) {
    if (usedIds.has(base.id)) continue;
    const isManualToday =
      base.source === 'manual' &&
      (!base.dueLabel || base.dueLabel === 'Today' || base.dueLabel === 'Added by you');

    if (
      isManualToday ||
      finalItems.length === 0 ||
      runningMinutes + base.plannedMinutesToday <= params.targetMinutes
    ) {
      usedIds.add(base.id);
      finalItems.push(base);
      runningMinutes += base.plannedMinutesToday;
    }
    if (finalItems.length >= 10) break;
  }

  const totalPlanned = finalItems.reduce((sum, item) => sum + item.plannedMinutesToday, 0);
  const cleanSummary =
    aiSummary && aiSummary.length >= 15
      ? aiSummary
      : `Planned ${finalItems.length} ${finalItems.length === 1 ? 'task' : 'tasks'} totaling ~${totalPlanned} min for today on your device.`;

  return {
    dateKey: params.dateKey,
    targetMinutes: params.targetMinutes,
    generatedBy: 'on-device',
    summary: cleanSummary,
    generatedAt: new Date().toISOString(),
    items: finalItems.slice(0, 10),
  };
}
