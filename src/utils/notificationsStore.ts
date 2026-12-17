import type { CanvasAssignment } from '../shared/types.ts';

const SNAPSHOT_KEY = 'tarp_grade_snapshot_v1';
const GRADED_EVENTS_KEY = 'tarp_graded_events_v1';
const READ_IDS_KEY = 'tarp_notification_read_ids_v1';
const DISMISSED_IDS_KEY = 'tarp_notification_dismissed_ids_v1';

interface AssignmentGradeSnapshot {
  status: CanvasAssignment['status'];
  score: number | null;
  grade: string | null;
  gradedAt: string | null;
}

export interface GradedAssignmentEvent {
  id: string;
  assignmentId: string;
  courseId: string;
  courseName: string;
  courseColor: string;
  assignmentTitle: string;
  score: number | null;
  pointsPossible: number | null;
  grade: string | null;
  previousScore: number | null;
  previousGrade: string | null;
  isScoreUpdate: boolean;
  timestampIso: string;
  htmlUrl: string | null;
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadReadNotificationIds(): Set<string> {
  const arr = loadJson<unknown[]>(READ_IDS_KEY, []);
  return Array.isArray(arr)
    ? new Set(arr.filter((v): v is string => typeof v === 'string'))
    : new Set();
}

export function saveReadNotificationIds(ids: Set<string>): void {
  saveJson(READ_IDS_KEY, Array.from(ids).slice(-400));
}

export function loadDismissedNotificationIds(): Set<string> {
  const arr = loadJson<unknown[]>(DISMISSED_IDS_KEY, []);
  return Array.isArray(arr)
    ? new Set(arr.filter((v): v is string => typeof v === 'string'))
    : new Set();
}

export function saveDismissedNotificationIds(ids: Set<string>): void {
  saveJson(DISMISSED_IDS_KEY, Array.from(ids).slice(-400));
}

export function loadGradedEvents(): GradedAssignmentEvent[] {
  const raw = loadJson<unknown[]>(GRADED_EVENTS_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is GradedAssignmentEvent =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as GradedAssignmentEvent).id === 'string' &&
      typeof (item as GradedAssignmentEvent).assignmentId === 'string'
  );
}

export function clearNotificationStorage(): void {
  try {
    localStorage.removeItem(SNAPSHOT_KEY);
    localStorage.removeItem(GRADED_EVENTS_KEY);
    localStorage.removeItem(READ_IDS_KEY);
    localStorage.removeItem(DISMISSED_IDS_KEY);
  } catch {
    // Ignore storage errors
  }
}

function buildEventId(assignmentId: string, score: number | null, grade: string | null, gradedAt: string | null): string {
  return `grade:${assignmentId}:${gradedAt ?? 'none'}:${score ?? 'null'}:${grade ?? 'null'}`;
}

export function reconcileGradedNotifications(
  assignments: CanvasAssignment[]
): GradedAssignmentEvent[] {
  const prevSnapshot = loadJson<Record<string, AssignmentGradeSnapshot> | null>(SNAPSHOT_KEY, null);
  const existingEvents = loadGradedEvents();
  const eventById = new Map<string, GradedAssignmentEvent>(existingEvents.map((e) => [e.id, e]));

  const nextSnapshot: Record<string, AssignmentGradeSnapshot> = {};
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const fourteenDaysMs = 1000 * 60 * 60 * 24 * 14;

  const isFirstSnapshot = !prevSnapshot || Object.keys(prevSnapshot).length === 0;

  for (const item of assignments) {
    nextSnapshot[item.id] = {
      status: item.status,
      score: item.score,
      grade: item.grade,
      gradedAt: item.gradedAt ?? null,
    };

    const isGraded =
      item.status === 'graded' ||
      (item.score !== null && !Number.isNaN(item.score)) ||
      Boolean(item.gradedAt);

    if (!isGraded) continue;

    if (isFirstSnapshot) {
      // Seed recently graded assignments on first sync so recent activity is immediately visible
      const gradedMs = item.gradedAt ? Date.parse(item.gradedAt) : Number.NaN;
      const isRecent = !Number.isNaN(gradedMs) && nowMs - gradedMs <= fourteenDaysMs;
      if (!isRecent) continue;

      const eventId = buildEventId(item.id, item.score, item.grade, item.gradedAt ?? null);
      if (!eventById.has(eventId)) {
        eventById.set(eventId, {
          id: eventId,
          assignmentId: item.id,
          courseId: item.courseId,
          courseName: item.courseName,
          courseColor: item.courseColor,
          assignmentTitle: item.title,
          score: item.score,
          pointsPossible: item.pointsPossible,
          grade: item.grade,
          previousScore: null,
          previousGrade: null,
          isScoreUpdate: false,
          timestampIso: item.gradedAt ?? nowIso,
          htmlUrl: item.htmlUrl,
        });
      }
      continue;
    }

    const prev = prevSnapshot[item.id];
    if (!prev) {
      // Newly discovered assignment that is already graded recently
      const gradedMs = item.gradedAt ? Date.parse(item.gradedAt) : Number.NaN;
      if (!Number.isNaN(gradedMs) && nowMs - gradedMs <= fourteenDaysMs) {
        const eventId = buildEventId(item.id, item.score, item.grade, item.gradedAt ?? null);
        if (!eventById.has(eventId)) {
          eventById.set(eventId, {
            id: eventId,
            assignmentId: item.id,
            courseId: item.courseId,
            courseName: item.courseName,
            courseColor: item.courseColor,
            assignmentTitle: item.title,
            score: item.score,
            pointsPossible: item.pointsPossible,
            grade: item.grade,
            previousScore: null,
            previousGrade: null,
            isScoreUpdate: false,
            timestampIso: item.gradedAt ?? nowIso,
            htmlUrl: item.htmlUrl,
          });
        }
      }
      continue;
    }

    const becameGraded = prev.status !== 'graded' && item.status === 'graded';
    const scoreChanged = prev.score !== item.score || prev.grade !== item.grade;
    const gradedTimestampChanged =
      Boolean(item.gradedAt) && item.gradedAt !== prev.gradedAt;

    if (becameGraded || scoreChanged || gradedTimestampChanged) {
      const eventId = buildEventId(item.id, item.score, item.grade, item.gradedAt ?? null);
      if (!eventById.has(eventId)) {
        eventById.set(eventId, {
          id: eventId,
          assignmentId: item.id,
          courseId: item.courseId,
          courseName: item.courseName,
          courseColor: item.courseColor,
          assignmentTitle: item.title,
          score: item.score,
          pointsPossible: item.pointsPossible,
          grade: item.grade,
          previousScore: prev.score,
          previousGrade: prev.grade,
          isScoreUpdate: (prev.status === 'graded' || prev.score !== null) && scoreChanged,
          timestampIso: item.gradedAt ?? nowIso,
          htmlUrl: item.htmlUrl,
        });
      }
    }
  }

  const merged = Array.from(eventById.values())
    .sort((a, b) => Date.parse(b.timestampIso) - Date.parse(a.timestampIso))
    .slice(0, 120);

  saveJson(SNAPSHOT_KEY, nextSnapshot);
  saveJson(GRADED_EVENTS_KEY, merged);
  return merged;
}

export function formatRelativePastTime(isoString: string, now = new Date()): string {
  const ms = Date.parse(isoString);
  if (Number.isNaN(ms)) return 'Recently';
  const diffMs = Math.max(0, now.getTime() - ms);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(diffMs / 3_600_000);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(diffMs / 86_400_000);
  if (days < 14) return `${days}d ago`;
  return new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' });
}
