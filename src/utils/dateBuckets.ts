import type { CanvasAssignment } from '../shared/types.ts';

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getTime());
  copy.setDate(copy.getDate() + days);
  return copy;
}

export function startOfWeekMonday(date: Date): Date {
  const dayStart = startOfDay(date);
  const day = dayStart.getDay(); // 0 = Sun, 1 = Mon, ...
  const diff = day === 0 ? -6 : 1 - day;
  return addDays(dayStart, diff);
}

export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function formatDueLabel(isoString: string | null, now = new Date()): string {
  if (!isoString) return 'No due date';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return 'No due date';

  const today = startOfDay(now);
  const tomorrow = addDays(today, 1);
  const yesterday = addDays(today, -1);

  const timeStr = date.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });

  if (isSameDay(date, today)) {
    return `Today, ${timeStr}`;
  }
  if (isSameDay(date, tomorrow)) {
    return `Tomorrow, ${timeStr}`;
  }
  if (isSameDay(date, yesterday)) {
    return `Yesterday, ${timeStr}`;
  }

  const sameYear = date.getFullYear() === now.getFullYear();
  const dateStr = date.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });

  return `${dateStr}, ${timeStr}`;
}

export function formatShortDueDate(isoString: string | null, now = new Date()): string {
  if (!isoString) return 'No due date';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return 'No due date';

  const today = startOfDay(now);
  const tomorrow = addDays(today, 1);

  if (isSameDay(date, today)) return 'Due today';
  if (isSameDay(date, tomorrow)) return 'Due tomorrow';

  return date.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export interface DueCountdown {
  text: string;
  unit: 'none' | 'minutes' | 'hours' | 'days';
  isOverdue: boolean;
}

export function formatDueCountdown(isoString: string | null, now = new Date()): DueCountdown {
  if (!isoString) {
    return { text: 'No due date', unit: 'none', isOverdue: false };
  }
  const dueMs = Date.parse(isoString);
  if (Number.isNaN(dueMs)) {
    return { text: 'No due date', unit: 'none', isOverdue: false };
  }

  const diffMs = dueMs - now.getTime();
  const HOUR_MS = 60 * 60 * 1000;
  const DAY_MS = 24 * HOUR_MS;

  if (diffMs >= 0) {
    if (diffMs < HOUR_MS) {
      const mins = Math.floor(diffMs / 60_000);
      if (mins < 1) {
        return { text: '< 1 min left', unit: 'minutes', isOverdue: false };
      }
      return {
        text: mins === 1 ? '1 min left' : `${mins} min left`,
        unit: 'minutes',
        isOverdue: false,
      };
    }
    if (diffMs < DAY_MS) {
      const hrs = Math.floor(diffMs / HOUR_MS);
      return {
        text: hrs === 1 ? '1 hr left' : `${hrs} hrs left`,
        unit: 'hours',
        isOverdue: false,
      };
    }
    const days = Math.floor(diffMs / DAY_MS);
    return {
      text: days === 1 ? '1 day left' : `${days} days left`,
      unit: 'days',
      isOverdue: false,
    };
  }

  const elapsedMs = Math.abs(diffMs);
  if (elapsedMs < HOUR_MS) {
    const mins = Math.max(1, Math.floor(elapsedMs / 60_000));
    return {
      text: `${mins} min overdue`,
      unit: 'minutes',
      isOverdue: true,
    };
  }
  if (elapsedMs < DAY_MS) {
    const hrs = Math.floor(elapsedMs / HOUR_MS);
    return {
      text: hrs === 1 ? '1 hr overdue' : `${hrs} hrs overdue`,
      unit: 'hours',
      isOverdue: true,
    };
  }
  const days = Math.floor(elapsedMs / DAY_MS);
  return {
    text: days === 1 ? '1 day overdue' : `${days} days overdue`,
    unit: 'days',
    isOverdue: true,
  };
}

export function formatSubmissionType(raw: string): string {
  switch (raw) {
    case 'online_upload':
      return 'File upload';
    case 'online_text_entry':
      return 'Text entry';
    case 'online_url':
      return 'Website URL';
    case 'online_quiz':
      return 'Canvas quiz';
    case 'discussion_topic':
      return 'Discussion';
    case 'external_tool':
      return 'External tool';
    case 'media_recording':
      return 'Media recording';
    case 'on_paper':
      return 'On paper';
    case 'none':
      return 'No submission';
    default:
      return raw.replace(/_/g, ' ');
  }
}

export interface AssignmentBucket {
  id: string;
  label: string;
  items: CanvasAssignment[];
  defaultOpen: boolean;
}

export function groupAssignedUpcoming(
  assignments: CanvasAssignment[],
  now = new Date()
): AssignmentBucket[] {
  const todayStart = startOfDay(now);
  const tomorrowStart = addDays(todayStart, 1);
  const thisWeekStart = startOfWeekMonday(now);
  const nextWeekStart = addDays(thisWeekStart, 7);
  const weekAfterNextStart = addDays(nextWeekStart, 7);

  const dueToday: CanvasAssignment[] = [];
  const thisWeek: CanvasAssignment[] = [];
  const nextWeek: CanvasAssignment[] = [];
  const later: CanvasAssignment[] = [];
  const noDueDate: CanvasAssignment[] = [];

  for (const item of assignments) {
    if (!item.dueAt) {
      noDueDate.push(item);
      continue;
    }
    const dueMs = Date.parse(item.dueAt);
    if (Number.isNaN(dueMs)) {
      noDueDate.push(item);
      continue;
    }

    if (dueMs >= todayStart.getTime() && dueMs < tomorrowStart.getTime()) {
      dueToday.push(item);
    } else if (dueMs >= tomorrowStart.getTime() && dueMs < nextWeekStart.getTime()) {
      thisWeek.push(item);
    } else if (dueMs >= nextWeekStart.getTime() && dueMs < weekAfterNextStart.getTime()) {
      nextWeek.push(item);
    } else if (dueMs >= weekAfterNextStart.getTime()) {
      later.push(item);
    }
  }

  return [
    { id: 'today', label: 'Due today', items: dueToday, defaultOpen: true },
    { id: 'this-week', label: 'This week', items: thisWeek, defaultOpen: true },
    { id: 'next-week', label: 'Next week', items: nextWeek, defaultOpen: true },
    { id: 'later', label: 'Later', items: later, defaultOpen: later.length > 0 && later.length <= 12 },
    { id: 'no-due', label: 'No due date', items: noDueDate, defaultOpen: false },
  ];
}

export function groupMissingWork(
  assignments: CanvasAssignment[],
  now = new Date()
): AssignmentBucket[] {
  const thisWeekStart = startOfWeekMonday(now);
  const lastWeekStart = addDays(thisWeekStart, -7);

  const thisWeek: CanvasAssignment[] = [];
  const lastWeek: CanvasAssignment[] = [];
  const earlier: CanvasAssignment[] = [];
  const noDueDate: CanvasAssignment[] = [];

  for (const item of assignments) {
    if (!item.dueAt) {
      noDueDate.push(item);
      continue;
    }
    const dueMs = Date.parse(item.dueAt);
    if (Number.isNaN(dueMs)) {
      noDueDate.push(item);
      continue;
    }

    if (dueMs >= thisWeekStart.getTime()) {
      thisWeek.push(item);
    } else if (dueMs >= lastWeekStart.getTime()) {
      lastWeek.push(item);
    } else {
      earlier.push(item);
    }
  }

  // Sort missing most recent first
  const desc = (a: CanvasAssignment, b: CanvasAssignment) =>
    (b.dueAt ? Date.parse(b.dueAt) : 0) - (a.dueAt ? Date.parse(a.dueAt) : 0);

  thisWeek.sort(desc);
  lastWeek.sort(desc);
  earlier.sort(desc);
  noDueDate.sort((a, b) => a.title.localeCompare(b.title));

  return [
    { id: 'missing-this-week', label: 'This week', items: thisWeek, defaultOpen: true },
    { id: 'missing-last-week', label: 'Last week', items: lastWeek, defaultOpen: true },
    { id: 'missing-earlier', label: 'Earlier', items: earlier, defaultOpen: earlier.length <= 10 },
    { id: 'missing-no-due', label: 'No due date', items: noDueDate, defaultOpen: true },
  ];
}
