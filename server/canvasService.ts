import type {
  AssignmentKind,
  AssignmentStatus,
  CanvasAssignment,
  CanvasAssignmentGroup,
  CanvasCourse,
  CanvasWorkspaceData,
  CblDiscoveredLink,
  CblGradeSource,
  CblOutcomeRow,
  CblOutcomeStatus,
  CblSheetsResponse,
  CourseCblSheet,
  GradingSchemeEntry,
  SafeLink,
  SubmitAssignmentResult,
} from '../src/shared/types.ts';
import { sanitizeExternalUrl, validatePublicHttpsUrl } from './urlGuard.ts';

const CLASSROOM_COLORS = [
  '#1A73E8', // Classroom Blue
  '#0F9D58', // Emerald Green
  '#D93025', // Crimson Red
  '#E37400', // Warm Amber
  '#8430CE', // Royal Plum
  '#007B83', // Deep Teal
  '#3F51B5', // Indigo
  '#C2185B', // Berry
];

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

function pickCourseColor(seed: string): { color: string; patternIndex: number } {
  const h = hashString(seed);
  return {
    color: CLASSROOM_COLORS[h % CLASSROOM_COLORS.length],
    patternIndex: h % 4,
  };
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

export function extractSafeTextAndLinks(
  rawHtml: unknown,
  origin?: string
): { text: string; links: SafeLink[] } {
  if (typeof rawHtml !== 'string' || !rawHtml.trim()) {
    return { text: '', links: [] };
  }

  // Strip dangerous embedded tags and their bodies before reading links/text
  const cleaned = rawHtml
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(iframe|object|embed|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');

  const links: SafeLink[] = [];
  const seenUrls = new Set<string>();
  const anchorRegex = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;

  while ((match = anchorRegex.exec(cleaned)) !== null) {
    const rawHref = decodeHtmlEntities(match[1] ?? match[2] ?? match[3] ?? '').trim();
    const safeUrl = sanitizeExternalUrl(rawHref, origin);
    if (!safeUrl || seenUrls.has(safeUrl)) continue;
    const rawLabel = decodeHtmlEntities(match[4].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    seenUrls.add(safeUrl);
    links.push({
      label: rawLabel || safeUrl,
      url: safeUrl,
    });
    if (links.length >= 12) break;
  }

  const withBreaks = cleaned
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|tr|blockquote)>/gi, '\n\n')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<\/li>/gi, '');

  const stripped = decodeHtmlEntities(withBreaks.replace(/<[^>]+>/g, ''));
  const normalizedLines = stripped
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return {
    text: normalizedLines.slice(0, 4000),
    links,
  };
}

async function fetchJsonWithTimeout<T>(url: string, accessToken: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        'User-Agent': 'Tarp/1.0',
      },
      signal: controller.signal,
    });

    if (res.status === 401 || res.status === 403) {
      throw new Error('Canvas rejected the access token. Generate a fresh token in Canvas Settings and try again.');
    }
    if (!res.ok) {
      throw new Error(`Canvas returned status ${res.status}. Check your Canvas domain and try again.`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

interface RawCanvasUser {
  name?: string;
  short_name?: string;
  primary_email?: string;
  email?: string;
  avatar_url?: string;
}

interface RawEnrollmentGrades {
  current_score?: number | null;
  current_grade?: string | null;
  final_score?: number | null;
  final_grade?: string | null;
  unposted_current_score?: number | null;
  unposted_current_grade?: string | null;
  override_score?: number | null;
  override_grade?: string | null;
}

interface RawCourseEnrollment {
  type?: string;
  computed_current_score?: number | null;
  computed_current_grade?: string | null;
  computed_final_score?: number | null;
  computed_final_grade?: string | null;
  current_period_computed_current_score?: number | null;
  current_period_computed_current_grade?: string | null;
  current_period_computed_final_score?: number | null;
  current_period_computed_final_grade?: string | null;
  has_grading_periods?: boolean;
  grading_period_id?: number | string | null;
  grades?: RawEnrollmentGrades;
}

interface RawCanvasCourse {
  id: number | string;
  name?: string;
  course_code?: string;
  workflow_state?: string;
  access_restricted_by_date?: boolean;
  apply_assignment_group_weights?: boolean;
  grading_standard_id?: number | null;
  term?: { name?: string };
  teachers?: Array<{ display_name?: string }>;
  enrollments?: RawCourseEnrollment[];
}

interface RawUserEnrollment {
  course_id?: number | string;
  type?: string;
  computed_current_score?: number | null;
  computed_current_grade?: string | null;
  computed_final_score?: number | null;
  computed_final_grade?: string | null;
  current_period_computed_current_score?: number | null;
  current_period_computed_current_grade?: string | null;
  current_period_computed_final_score?: number | null;
  current_period_computed_final_grade?: string | null;
  grades?: RawEnrollmentGrades;
}

interface RawCanvasSubmission {
  workflow_state?: string;
  submitted_at?: string | null;
  graded_at?: string | null;
  score?: number | null;
  grade?: string | null;
  late?: boolean;
  missing?: boolean;
  excused?: boolean;
  attachments?: Array<{ id?: number | string }>;
  body?: string | null;
  url?: string | null;
  submission_type?: string | null;
  attempt?: number | null;
  media_comment?: unknown;
}

interface RawCanvasAssignment {
  id: number | string;
  name?: string;
  due_at?: string | null;
  unlock_at?: string | null;
  points_possible?: number | null;
  submission_types?: string[];
  allowed_extensions?: string[];
  locked_for_user?: boolean;
  lock_explanation?: string;
  assignment_group_id?: number | string;
  omit_from_final_grade?: boolean;
  html_url?: string;
  description?: string | null;
  published?: boolean;
  quiz_id?: number | null;
  discussion_topic?: { id?: number | string } | null;
  submission?: RawCanvasSubmission;
}

function cleanGradeText(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function cleanScoreNumber(val: unknown): number | null {
  return typeof val === 'number' && !Number.isNaN(val) ? val : null;
}

function resolveEnrollmentGrades(
  course: RawCanvasCourse,
  detailedEnrollment?: RawUserEnrollment
): {
  currentScore: number | null;
  currentGrade: string | null;
  overrideScore: number | null;
  overrideGrade: string | null;
  finalScore: number | null;
  finalGrade: string | null;
  gradeSource: CblGradeSource | null;
} {
  const studentEnrollment =
    course.enrollments?.find((e) => (e.type ?? '').toLowerCase().includes('student')) ??
    course.enrollments?.[0];

  const overrideGrade =
    cleanGradeText(detailedEnrollment?.grades?.override_grade) ??
    cleanGradeText(studentEnrollment?.grades?.override_grade);
  const overrideScore =
    cleanScoreNumber(detailedEnrollment?.grades?.override_score) ??
    cleanScoreNumber(studentEnrollment?.grades?.override_score);

  const periodGrade =
    cleanGradeText(studentEnrollment?.current_period_computed_current_grade) ??
    cleanGradeText(detailedEnrollment?.current_period_computed_current_grade);
  const periodScore =
    cleanScoreNumber(studentEnrollment?.current_period_computed_current_score) ??
    cleanScoreNumber(detailedEnrollment?.current_period_computed_current_score);

  const postedGrade =
    cleanGradeText(studentEnrollment?.computed_current_grade) ??
    cleanGradeText(studentEnrollment?.grades?.current_grade) ??
    cleanGradeText(detailedEnrollment?.grades?.current_grade) ??
    cleanGradeText(detailedEnrollment?.computed_current_grade);
  const postedScore =
    cleanScoreNumber(studentEnrollment?.computed_current_score) ??
    cleanScoreNumber(studentEnrollment?.grades?.current_score) ??
    cleanScoreNumber(detailedEnrollment?.grades?.current_score) ??
    cleanScoreNumber(detailedEnrollment?.computed_current_score);

  const unpostedGrade =
    cleanGradeText(detailedEnrollment?.grades?.unposted_current_grade) ??
    cleanGradeText(studentEnrollment?.grades?.unposted_current_grade);
  const unpostedScore =
    cleanScoreNumber(detailedEnrollment?.grades?.unposted_current_score) ??
    cleanScoreNumber(studentEnrollment?.grades?.unposted_current_score);

  const finalGrade =
    cleanGradeText(detailedEnrollment?.grades?.final_grade) ??
    cleanGradeText(studentEnrollment?.grades?.final_grade) ??
    cleanGradeText(studentEnrollment?.current_period_computed_final_grade) ??
    cleanGradeText(studentEnrollment?.computed_final_grade) ??
    cleanGradeText(detailedEnrollment?.computed_final_grade);
  const finalScore =
    cleanScoreNumber(detailedEnrollment?.grades?.final_score) ??
    cleanScoreNumber(studentEnrollment?.grades?.final_score) ??
    cleanScoreNumber(studentEnrollment?.current_period_computed_final_score) ??
    cleanScoreNumber(studentEnrollment?.computed_final_score) ??
    cleanScoreNumber(detailedEnrollment?.computed_final_score);

  const currentScore =
    overrideScore ?? periodScore ?? postedScore ?? unpostedScore ?? finalScore ?? null;
  const currentGrade =
    overrideGrade ?? periodGrade ?? postedGrade ?? unpostedGrade ?? finalGrade ?? null;

  let gradeSource: CblGradeSource | null = null;
  if (overrideGrade !== null || overrideScore !== null) {
    gradeSource = 'canvas_override';
  } else if (periodGrade !== null || periodScore !== null) {
    gradeSource = 'current_grading_period';
  } else if (postedGrade !== null || postedScore !== null) {
    gradeSource = 'canvas_gradebook';
  } else if (unpostedGrade !== null || unpostedScore !== null) {
    gradeSource = 'unposted_gradebook';
  }

  return {
    currentScore,
    currentGrade,
    overrideScore,
    overrideGrade,
    finalScore,
    finalGrade,
    gradeSource,
  };
}

function inferKind(raw: RawCanvasAssignment): AssignmentKind {
  if (raw.quiz_id || raw.submission_types?.includes('online_quiz')) return 'quiz';
  if (raw.discussion_topic || raw.submission_types?.includes('discussion_topic')) return 'discussion';
  return 'assignment';
}

function hasAttachedSubmission(sub?: RawCanvasSubmission): boolean {
  if (!sub) return false;
  if (Array.isArray(sub.attachments) && sub.attachments.length > 0) return true;
  if (typeof sub.submitted_at === 'string' && sub.submitted_at.trim().length > 0) return true;
  if (typeof sub.body === 'string' && sub.body.trim().length > 0) return true;
  if (typeof sub.url === 'string' && sub.url.trim().length > 0) return true;
  if (Boolean(sub.media_comment)) return true;
  if (
    typeof sub.attempt === 'number' &&
    sub.attempt > 0 &&
    sub.submission_type !== 'none' &&
    sub.submission_type !== 'not_graded' &&
    sub.submission_type !== 'on_paper'
  ) {
    return true;
  }
  return false;
}

function isLowGradedScore(raw: RawCanvasAssignment, sub?: RawCanvasSubmission): boolean {
  if (!sub || sub.excused) return false;
  const workflow = sub.workflow_state ?? 'unsubmitted';
  const hasScore = typeof sub.score === 'number' && !Number.isNaN(sub.score);
  if (workflow !== 'graded' && !hasScore) return false;

  if (
    hasScore &&
    typeof raw.points_possible === 'number' &&
    !Number.isNaN(raw.points_possible) &&
    raw.points_possible > 0
  ) {
    return ((sub.score as number) / raw.points_possible) * 100 <= 25;
  }

  if (typeof sub.grade === 'string') {
    const trimmed = sub.grade.trim();
    const pctMatch = /^(-?\d+(?:\.\d+)?)\s*%$/.exec(trimmed);
    if (pctMatch) {
      const pct = Number.parseFloat(pctMatch[1]);
      if (!Number.isNaN(pct)) return pct <= 25;
    }
    const ratioMatch = /^(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(trimmed);
    if (ratioMatch) {
      const num = Number.parseFloat(ratioMatch[1]);
      const den = Number.parseFloat(ratioMatch[2]);
      if (!Number.isNaN(num) && !Number.isNaN(den) && den > 0) {
        return (num / den) * 100 <= 25;
      }
    }
  }

  return false;
}

function computeStatus(
  raw: RawCanvasAssignment,
  missingIdSet: Set<string>
): AssignmentStatus {
  const sub = raw.submission;
  const workflow = sub?.workflow_state ?? 'unsubmitted';

  if (sub?.excused) return 'graded';

  const submittedMs = sub?.submitted_at ? Date.parse(sub.submitted_at) : Number.NaN;
  const gradedMs = sub?.graded_at ? Date.parse(sub.graded_at) : Number.NaN;
  const hasNewerPendingAttempt =
    (workflow === 'submitted' || workflow === 'pending_review') &&
    !sub?.missing &&
    (Number.isNaN(gradedMs) || (!Number.isNaN(submittedMs) && submittedMs > gradedMs));

  if (hasNewerPendingAttempt) {
    return 'submitted';
  }

  const hasNumericScore = typeof sub?.score === 'number' && !Number.isNaN(sub.score);
  if (workflow === 'graded' || hasNumericScore) {
    if (isLowGradedScore(raw, sub)) {
      return 'missing';
    }
    return 'graded';
  }

  if (sub?.missing === true || missingIdSet.has(String(raw.id))) {
    return 'missing';
  }

  if (workflow === 'submitted' || workflow === 'pending_review' || Boolean(sub?.submitted_at)) {
    return 'submitted';
  }

  if (raw.due_at) {
    const dueMs = Date.parse(raw.due_at);
    if (!Number.isNaN(dueMs) && dueMs < Date.now()) {
      return 'past_due';
    }
  }
  return 'assigned';
}

export async function fetchCanvasTokenData(
  baseUrl: string,
  accessToken: string
): Promise<CanvasWorkspaceData> {
  const host = new URL(baseUrl).hostname;

  const [userRaw, coursesRaw, missingRaw, enrollmentsRaw] = await Promise.all([
    fetchJsonWithTimeout<RawCanvasUser>(`${baseUrl}/api/v1/users/self`, accessToken),
    fetchJsonWithTimeout<RawCanvasCourse[]>(
      `${baseUrl}/api/v1/courses?enrollment_state=active&include[]=term&include[]=teachers&include[]=total_scores&include[]=current_grading_period_scores&per_page=50`,
      accessToken
    ),
    fetchJsonWithTimeout<Array<{ id?: number | string }>>(
      `${baseUrl}/api/v1/users/self/missing_submissions?per_page=100`,
      accessToken
    ).catch(() => []),
    fetchJsonWithTimeout<RawUserEnrollment[]>(
      `${baseUrl}/api/v1/users/self/enrollments?state[]=active&include[]=current_points&per_page=50`,
      accessToken
    ).catch(() => []),
  ]);

  const enrollmentByCourse = new Map<string, RawUserEnrollment>();
  for (const enr of Array.isArray(enrollmentsRaw) ? enrollmentsRaw : []) {
    if (enr?.course_id !== undefined) {
      const cid = String(enr.course_id);
      if (!enrollmentByCourse.has(cid) || (enr.type ?? '').toLowerCase().includes('student')) {
        enrollmentByCourse.set(cid, enr);
      }
    }
  }

  const missingIdSet = new Set<string>(
    (Array.isArray(missingRaw) ? missingRaw : [])
      .map((item) => (item?.id !== undefined ? String(item.id) : ''))
      .filter(Boolean)
  );

  const activeCourses = (Array.isArray(coursesRaw) ? coursesRaw : []).filter(
    (c) => c && c.id && c.name && !c.access_restricted_by_date && c.workflow_state !== 'deleted'
  );

  const courses: CanvasCourse[] = activeCourses.slice(0, 20).map((c) => {
    const id = String(c.id);
    const { color, patternIndex } = pickCourseColor(`${id}:${c.name ?? ''}`);
    const detailedEnrollment = enrollmentByCourse.get(id);
    const resolved = resolveEnrollmentGrades(c, detailedEnrollment);

    return {
      id,
      name: c.name ?? `Course ${id}`,
      courseCode: c.course_code ?? '',
      termName: c.term?.name,
      teacherName: c.teachers?.[0]?.display_name,
      color,
      bannerPatternIndex: patternIndex,
      htmlUrl: sanitizeExternalUrl(`${baseUrl}/courses/${id}`) ?? undefined,
      currentScore: resolved.currentScore,
      currentGrade: resolved.currentGrade,
    };
  });

  const courseMap = new Map(courses.map((c) => [c.id, c]));

  // Fetch assignments for each active course in parallel
  const assignmentBatches = await Promise.all(
    courses.map(async (course) => {
      try {
        const rawList = await fetchJsonWithTimeout<RawCanvasAssignment[]>(
          `${baseUrl}/api/v1/courses/${encodeURIComponent(course.id)}/assignments?include[]=submission&order_by=due_at&per_page=80`,
          accessToken
        );
        return { course, rawList: Array.isArray(rawList) ? rawList : [] };
      } catch {
        return { course, rawList: [] as RawCanvasAssignment[] };
      }
    })
  );

  const assignments: CanvasAssignment[] = [];
  for (const { course, rawList } of assignmentBatches) {
    for (const raw of rawList) {
      if (raw.published === false) continue;
      const { text, links } = extractSafeTextAndLinks(raw.description, baseUrl);
      const status = computeStatus(raw, missingIdSet);
      const sub = raw.submission;
      const c = courseMap.get(course.id) ?? course;

      const rawDiscussionId =
        raw.discussion_topic && typeof raw.discussion_topic === 'object' && raw.discussion_topic.id
          ? String(raw.discussion_topic.id)
          : undefined;

      assignments.push({
        id: `${course.id}-${String(raw.id)}`,
        rawAssignmentId: String(raw.id),
        discussionTopicId: rawDiscussionId,
        courseId: course.id,
        courseName: c.name,
        courseCode: c.courseCode,
        courseColor: c.color,
        title: (raw.name ?? 'Untitled Assignment').trim(),
        dueAt: raw.due_at ?? null,
        unlockAt: raw.unlock_at ?? null,
        pointsPossible: typeof raw.points_possible === 'number' ? raw.points_possible : null,
        score: typeof sub?.score === 'number' ? sub.score : null,
        grade: sub?.grade ?? null,
        status,
        kind: inferKind(raw),
        isLate: Boolean(sub?.late),
        isMissing: status === 'missing',
        isIncomplete: status === 'missing' && hasAttachedSubmission(sub),
        isExcused: Boolean(sub?.excused),
        submittedAt: sub?.submitted_at ?? null,
        gradedAt: sub?.graded_at ?? null,
        submissionTypes: Array.isArray(raw.submission_types) ? raw.submission_types : [],
        allowedExtensions: Array.isArray(raw.allowed_extensions) ? raw.allowed_extensions : undefined,
        lockedForUser: Boolean(raw.locked_for_user),
        lockExplanation:
          typeof raw.lock_explanation === 'string' && raw.lock_explanation.trim()
            ? extractSafeTextAndLinks(raw.lock_explanation, baseUrl).text
            : undefined,
        assignmentGroupId:
          raw.assignment_group_id !== undefined ? String(raw.assignment_group_id) : undefined,
        omitFromFinalGrade: Boolean(raw.omit_from_final_grade),
        htmlUrl: sanitizeExternalUrl(raw.html_url, baseUrl),
        descriptionText: text,
        links,
      });
    }
  }

  assignments.sort((a, b) => {
    if (!a.dueAt && !b.dueAt) return a.title.localeCompare(b.title);
    if (!a.dueAt) return 1;
    if (!b.dueAt) return -1;
    return Date.parse(a.dueAt) - Date.parse(b.dueAt);
  });

  const safeAvatar = sanitizeExternalUrl(userRaw?.avatar_url, baseUrl) ?? undefined;

  return {
    mode: 'token',
    syncedAt: new Date().toISOString(),
    user: {
      name: userRaw?.short_name || userRaw?.name || 'Canvas Student',
      email: userRaw?.primary_email || userRaw?.email,
      avatarUrl: safeAvatar,
      institutionHost: host,
    },
    courses,
    assignments,
  };
}

function unescapeIcsText(val: string): string {
  return val
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

function parseIcsDate(rawVal: string, params: string): string | null {
  const val = rawVal.trim();
  // Format: YYYYMMDD or YYYYMMDDTHHMMSS(Z)
  const basic = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/i.exec(val);
  if (!basic) return null;

  const year = Number(basic[1]);
  const month = Number(basic[2]) - 1;
  const day = Number(basic[3]);
  const hasTime = basic[4] !== undefined;
  const hour = hasTime ? Number(basic[4]) : 23;
  const min = hasTime ? Number(basic[5]) : 59;
  const sec = hasTime ? Number(basic[6]) : 0;
  const isUtc = Boolean(basic[7]);

  if (isUtc) {
    return new Date(Date.UTC(year, month, day, hour, min, sec)).toISOString();
  }
  // If TZID or floating date-only, treat date-only Canvas due dates as end of day local-ish ISO
  const tzMatch = /TZID=([^;:]+)/i.exec(params);
  if (!hasTime) {
    return new Date(year, month, day, 23, 59, 0).toISOString();
  }
  if (tzMatch) {
    // Best-effort conversion via Intl fallback: keep wall clock if UTC not specified
    return new Date(year, month, day, hour, min, sec).toISOString();
  }
  return new Date(year, month, day, hour, min, sec).toISOString();
}

function parseSummaryAndCourse(summary: string): { title: string; courseName: string } {
  const clean = summary.trim();
  // Canvas ICS format: "Assignment Title [Course Name]"
  const bracketMatch = /^(.*)\s+\[([^\[\]]+)\]$/.exec(clean);
  if (bracketMatch && bracketMatch[1].trim() && bracketMatch[2].trim()) {
    return {
      title: bracketMatch[1].trim(),
      courseName: bracketMatch[2].trim(),
    };
  }
  return {
    title: clean || 'Canvas Event',
    courseName: 'Canvas Calendar',
  };
}

export async function fetchCanvasIcsData(icsUrl: string): Promise<CanvasWorkspaceData> {
  const parsedUrl = new URL(icsUrl);
  const host = parsedUrl.hostname;
  const origin = parsedUrl.origin;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);

  let rawIcs = '';
  try {
    const res = await fetch(icsUrl, {
      method: 'GET',
      headers: {
        Accept: 'text/calendar, text/plain, */*',
        'User-Agent': 'Tarp/1.0',
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`Could not load Canvas calendar feed (status ${res.status}). Check that the link is active.`);
    }

    const buf = await res.arrayBuffer();
    if (buf.byteLength > 5 * 1024 * 1024) {
      throw new Error('Calendar feed exceeds the 5 MB limit.');
    }
    rawIcs = new TextDecoder('utf-8').decode(buf);
  } finally {
    clearTimeout(timer);
  }

  if (!rawIcs.includes('BEGIN:VCALENDAR')) {
    throw new Error('The provided link did not return a valid Canvas .ics calendar feed.');
  }

  // RFC 5545 line unfolding
  const unfolded = rawIcs.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
  const lines = unfolded.split(/\r\n|\n|\r/);

  let calendarName = 'Canvas Student';
  let inEvent = false;
  let current: Record<string, { value: string; params: string }> = {};
  const events: Array<Record<string, { value: string; params: string }>> = [];

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      inEvent = true;
      current = {};
      continue;
    }
    if (line === 'END:VEVENT') {
      if (inEvent) {
        events.push(current);
      }
      inEvent = false;
      current = {};
      continue;
    }

    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;
    const left = line.slice(0, colonIdx);
    const val = line.slice(colonIdx + 1);
    const semiIdx = left.indexOf(';');
    const key = (semiIdx >= 0 ? left.slice(0, semiIdx) : left).toUpperCase();
    const params = semiIdx >= 0 ? left.slice(semiIdx + 1) : '';

    if (!inEvent) {
      if (key === 'X-WR-CALNAME' && val.trim()) {
        calendarName = unescapeIcsText(val.trim());
      }
      continue;
    }
    current[key] = { value: val, params };
  }

  const nowMs = Date.now();
  const minWindowMs = nowMs - 1000 * 60 * 60 * 24 * 35; // 35 days back
  const maxWindowMs = nowMs + 1000 * 60 * 60 * 24 * 180; // 180 days ahead

  const courseMap = new Map<string, CanvasCourse>();
  const assignments: CanvasAssignment[] = [];

  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    const summaryRaw = ev.SUMMARY?.value ? unescapeIcsText(ev.SUMMARY.value) : '';
    if (!summaryRaw) continue;

    const dtStart = ev.DTSTART ? parseIcsDate(ev.DTSTART.value, ev.DTSTART.params) : null;
    const dtEnd = ev.DTEND ? parseIcsDate(ev.DTEND.value, ev.DTEND.params) : null;
    const dueAt = dtEnd || dtStart;
    if (dueAt) {
      const ms = Date.parse(dueAt);
      if (!Number.isNaN(ms) && (ms < minWindowMs || ms > maxWindowMs)) {
        continue;
      }
    }

    const { title, courseName } = parseSummaryAndCourse(summaryRaw);
    const courseId = `ics-${hashString(courseName).toString(36)}`;
    let course = courseMap.get(courseId);
    if (!course) {
      const { color, patternIndex } = pickCourseColor(courseName);
      course = {
        id: courseId,
        name: courseName,
        courseCode: '',
        color,
        bannerPatternIndex: patternIndex,
        htmlUrl: origin,
      };
      courseMap.set(courseId, course);
    }

    const rawDesc = ev.DESCRIPTION?.value ? unescapeIcsText(ev.DESCRIPTION.value) : '';
    const altHtml = ev['X-ALT-DESC']?.value ? unescapeIcsText(ev['X-ALT-DESC'].value) : '';
    const extracted = altHtml
      ? extractSafeTextAndLinks(altHtml, origin)
      : { text: rawDesc.trim().slice(0, 4000), links: [] as SafeLink[] };

    const rawUrl = ev.URL?.value ? unescapeIcsText(ev.URL.value).trim() : '';
    const urlFromDescMatch = /https:\/\/[^\s<>"]+\/courses\/\d+\/(?:assignments|quizzes|discussion_topics)\/\d+/.exec(
      rawDesc
    );
    const htmlUrl =
      sanitizeExternalUrl(rawUrl, origin) ||
      sanitizeExternalUrl(urlFromDescMatch?.[0], origin) ||
      extracted.links[0]?.url ||
      null;

    const uid = ev.UID?.value ? ev.UID.value.trim() : `ev-${i}`;
    const isQuiz = /quiz/i.test(title) || /\/quizzes\//i.test(htmlUrl ?? '');
    const isDiscussion = /discussion/i.test(title) || /\/discussion_topics\//i.test(htmlUrl ?? '');
    const isPast = dueAt ? Date.parse(dueAt) < nowMs : false;

    assignments.push({
      id: `${courseId}-${hashString(uid + title + (dueAt ?? '')).toString(36)}`,
      courseId,
      courseName: course.name,
      courseCode: course.courseCode,
      courseColor: course.color,
      title,
      dueAt,
      pointsPossible: null,
      score: null,
      grade: null,
      status: isPast ? 'past_due' : 'assigned',
      kind: isQuiz ? 'quiz' : isDiscussion ? 'discussion' : 'assignment',
      isLate: false,
      isMissing: false,
      isExcused: false,
      submittedAt: null,
      submissionTypes: [],
      htmlUrl,
      descriptionText: extracted.text,
      links: extracted.links,
    });
  }

  assignments.sort((a, b) => {
    if (!a.dueAt && !b.dueAt) return a.title.localeCompare(b.title);
    if (!a.dueAt) return 1;
    if (!b.dueAt) return -1;
    return Date.parse(a.dueAt) - Date.parse(b.dueAt);
  });

  const courses = Array.from(courseMap.values()).sort((a, b) => a.name.localeCompare(b.name));

  return {
    mode: 'ics',
    syncedAt: new Date().toISOString(),
    user: {
      name: calendarName,
      institutionHost: host,
    },
    courses,
    assignments,
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function plainTextToSafeHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

async function extractCanvasErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as {
      errors?: Array<{ message?: string }> | Record<string, unknown>;
      message?: string;
    };
    if (Array.isArray(data?.errors) && data.errors[0]?.message) {
      return data.errors[0].message;
    }
    if (typeof data?.message === 'string' && data.message.trim()) {
      return data.message;
    }
  } catch {
    // ignore json parse failure
  }
  return fallback;
}

export async function uploadCanvasAssignmentFile(params: {
  baseUrl: string;
  accessToken: string;
  courseId: string;
  assignmentId: string;
  fileName: string;
  mimeType: string;
  bytes: Buffer;
}): Promise<{ fileId: number; displayName: string; size: number }> {
  const { baseUrl, accessToken, courseId, assignmentId, fileName, mimeType, bytes } = params;
  if (!/^\d+$/.test(courseId) || !/^\d+$/.test(assignmentId)) {
    throw new Error('Invalid Canvas course or assignment ID.');
  }

  const step1Params = new URLSearchParams();
  step1Params.set('name', fileName);
  step1Params.set('size', String(bytes.byteLength));
  step1Params.set('content_type', mimeType || 'application/octet-stream');

  const step1Res = await fetch(
    `${baseUrl}/api/v1/courses/${courseId}/assignments/${assignmentId}/submissions/self/files`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'Tarp/1.0',
      },
      body: step1Params.toString(),
    }
  );

  if (!step1Res.ok) {
    const msg = await extractCanvasErrorMessage(
      step1Res,
      `Canvas declined the file upload request (status ${step1Res.status}).`
    );
    throw new Error(msg);
  }

  const initData = (await step1Res.json()) as {
    upload_url?: string;
    upload_params?: Record<string, string>;
    file_param?: string;
  };

  if (!initData.upload_url) {
    throw new Error('Canvas did not return a file upload destination.');
  }

  const safeUploadUrl = await validatePublicHttpsUrl(initData.upload_url);

  const form = new FormData();
  if (initData.upload_params && typeof initData.upload_params === 'object') {
    for (const [k, v] of Object.entries(initData.upload_params)) {
      if (v !== undefined && v !== null) {
        form.append(k, String(v));
      }
    }
  }
  const fileField = initData.file_param || 'file';
  const blob = new Blob([new Uint8Array(bytes)], { type: mimeType || 'application/octet-stream' });
  form.append(fileField, blob, fileName);

  const step2Res = await fetch(safeUploadUrl, {
    method: 'POST',
    body: form,
  });

  if (!step2Res.ok) {
    const msg = await extractCanvasErrorMessage(
      step2Res,
      `File transfer to Canvas failed (status ${step2Res.status}).`
    );
    throw new Error(msg);
  }

  const uploaded = (await step2Res.json()) as {
    id?: number;
    display_name?: string;
    filename?: string;
    size?: number;
  };

  if (typeof uploaded.id !== 'number') {
    throw new Error('Canvas did not return a valid file ID after upload.');
  }

  return {
    fileId: uploaded.id,
    displayName: uploaded.display_name || uploaded.filename || fileName,
    size: typeof uploaded.size === 'number' ? uploaded.size : bytes.byteLength,
  };
}

export async function submitCanvasAssignment(params: {
  baseUrl: string;
  accessToken: string;
  courseId: string;
  assignmentId: string;
  submissionType: 'online_upload' | 'online_text_entry' | 'online_url' | 'discussion_topic';
  discussionTopicId?: string;
  bodyText?: string;
  url?: string;
  fileIds?: number[];
  commentText?: string;
}): Promise<SubmitAssignmentResult> {
  const {
    baseUrl,
    accessToken,
    courseId,
    assignmentId,
    submissionType,
    discussionTopicId,
    bodyText,
    url,
    fileIds,
    commentText,
  } = params;

  if (!/^\d+$/.test(courseId) || !/^\d+$/.test(assignmentId)) {
    throw new Error('Invalid Canvas course or assignment ID.');
  }

  if (submissionType === 'discussion_topic') {
    if (!discussionTopicId || !/^\d+$/.test(discussionTopicId)) {
      throw new Error('This discussion cannot be replied to via API.');
    }
    const trimmed = (bodyText ?? '').trim();
    if (!trimmed) {
      throw new Error('Write your discussion reply before posting.');
    }
    const discForm = new URLSearchParams();
    discForm.set('message', plainTextToSafeHtml(trimmed));

    const discRes = await fetch(
      `${baseUrl}/api/v1/courses/${courseId}/discussion_topics/${discussionTopicId}/entries`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'Tarp/1.0',
        },
        body: discForm.toString(),
      }
    );

    if (!discRes.ok) {
      const msg = await extractCanvasErrorMessage(
        discRes,
        `Canvas could not post your discussion reply (status ${discRes.status}).`
      );
      throw new Error(msg);
    }

    return {
      assignmentId: `${courseId}-${assignmentId}`,
      courseId,
      status: 'submitted',
      submittedAt: new Date().toISOString(),
      isLate: false,
    };
  }

  const form = new URLSearchParams();
  form.set('submission[submission_type]', submissionType);

  if (submissionType === 'online_text_entry') {
    const trimmed = (bodyText ?? '').trim();
    if (!trimmed) {
      throw new Error('Enter your response text before turning in.');
    }
    form.set('submission[body]', plainTextToSafeHtml(trimmed));
  } else if (submissionType === 'online_url') {
    const safeUrl = sanitizeExternalUrl(url ?? '');
    if (!safeUrl) {
      throw new Error('Enter a valid http:// or https:// website link.');
    }
    form.set('submission[url]', safeUrl);
  } else if (submissionType === 'online_upload') {
    const validIds = (fileIds ?? []).filter((id) => Number.isInteger(id) && id > 0);
    if (validIds.length === 0) {
      throw new Error('Attach at least one file before turning in.');
    }
    for (const id of validIds) {
      form.append('submission[file_ids][]', String(id));
    }
  }

  if (commentText && commentText.trim()) {
    form.set('comment[text_comment]', commentText.trim().slice(0, 2000));
  }

  const res = await fetch(
    `${baseUrl}/api/v1/courses/${courseId}/assignments/${assignmentId}/submissions`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'Tarp/1.0',
      },
      body: form.toString(),
    }
  );

  if (!res.ok) {
    const msg = await extractCanvasErrorMessage(
      res,
      `Canvas could not accept this submission (status ${res.status}).`
    );
    throw new Error(msg);
  }

  const sub = (await res.json()) as RawCanvasSubmission;
  return {
    assignmentId: `${courseId}-${assignmentId}`,
    courseId,
    status: 'submitted',
    submittedAt: sub?.submitted_at ?? new Date().toISOString(),
    isLate: Boolean(sub?.late),
  };
}

interface RawCanvasUserWithId extends RawCanvasUser {
  id?: number | string;
}

interface RawOutcomeDefinition {
  id?: number | string;
  title?: string;
  display_name?: string;
  description?: string;
  mastery_points?: number;
  points_possible?: number;
  calculation_method?: string;
}

interface RawOutcomeRollupResponse {
  linked?: {
    outcomes?: RawOutcomeDefinition[];
  };
  rollups?: Array<{
    scores?: Array<{
      score?: number | null;
      count?: number;
      links?: {
        outcome?: number | string;
      };
    }>;
  }>;
}

interface RawCanvasModule {
  id?: number | string;
  name?: string;
  items?: Array<{
    id?: number | string;
    title?: string;
    type?: string;
    html_url?: string;
    external_url?: string;
  }>;
}

function classifyOutcomeStatus(
  score: number | null,
  masteryPoints: number | null,
  pointsPossible: number | null
): CblOutcomeStatus {
  if (score === null || Number.isNaN(score)) return 'unassessed';
  const target = masteryPoints ?? (pointsPossible ? pointsPossible * 0.75 : 3);
  if (pointsPossible !== null && score >= pointsPossible * 0.95 && score > target) {
    return 'exceeds';
  }
  if (score >= target) {
    return score > target * 1.12 ? 'exceeds' : 'mastered';
  }
  if (score >= target * 0.7) {
    return 'approaching';
  }
  return 'developing';
}

function isCblRelatedLink(title: string, url: string): boolean {
  const hay = `${title} ${url}`.toLowerCase();
  return (
    /\bcbl\b/.test(hay) ||
    hay.includes('grading sheet') ||
    hay.includes('mastery') ||
    hay.includes('competenc') ||
    hay.includes('rubric') ||
    hay.includes('docs.google.com/spreadsheets') ||
    hay.includes('tracker')
  );
}

interface RawCanvasGradingStandard {
  id?: number | string;
  title?: string;
  points_based?: boolean;
  scaling_factor?: number;
  grading_scheme?: Array<{
    name?: string;
    value?: number;
    calculated_value?: number;
  }>;
}

interface RawCanvasAssignmentGroup {
  id?: number | string;
  name?: string;
  group_weight?: number;
  rules?: {
    drop_lowest?: number;
    drop_highest?: number;
    never_drop?: Array<number | string>;
  };
}

function parseCanvasGradingStandard(
  standards: RawCanvasGradingStandard[],
  preferredId?: number | null
): { scheme: GradingSchemeEntry[]; title: string | null } {
  if (!Array.isArray(standards) || standards.length === 0) {
    return { scheme: [], title: null };
  }
  const selected =
    (preferredId !== undefined && preferredId !== null
      ? standards.find((s) => String(s.id) === String(preferredId))
      : undefined) ?? standards.find((s) => Array.isArray(s.grading_scheme) && s.grading_scheme.length > 0);

  if (!selected || !Array.isArray(selected.grading_scheme)) {
    return { scheme: [], title: null };
  }

  const scalingFactor =
    typeof selected.scaling_factor === 'number' && selected.scaling_factor > 0
      ? selected.scaling_factor
      : 1;
  const isPointsBased = Boolean(selected.points_based);

  const parsed: GradingSchemeEntry[] = [];
  for (const entry of selected.grading_scheme) {
    const name = cleanGradeText(entry?.name);
    const rawVal =
      typeof entry?.value === 'number' && !Number.isNaN(entry.value) ? entry.value : null;
    const calcVal =
      typeof entry?.calculated_value === 'number' && !Number.isNaN(entry.calculated_value)
        ? entry.calculated_value
        : null;
    if (!name || (rawVal === null && calcVal === null)) continue;

    let minPercent: number;
    if (isPointsBased && scalingFactor > 0 && calcVal !== null) {
      minPercent = Number(((calcVal / scalingFactor) * 100).toFixed(2));
    } else if (calcVal !== null && !isPointsBased) {
      minPercent = Number(calcVal.toFixed(2));
    } else {
      const v = rawVal ?? 0;
      minPercent = v <= 1.5 ? Number((v * 100).toFixed(2)) : Number(v.toFixed(2));
    }
    parsed.push({ name, minPercent });
  }

  parsed.sort((a, b) => b.minPercent - a.minPercent);
  return {
    scheme: parsed,
    title: cleanGradeText(selected.title),
  };
}

export async function fetchCanvasCblSheets(
  baseUrl: string,
  accessToken: string
): Promise<CblSheetsResponse> {
  const [userRaw, coursesRaw, enrollmentsRaw] = await Promise.all([
    fetchJsonWithTimeout<RawCanvasUserWithId>(`${baseUrl}/api/v1/users/self`, accessToken),
    fetchJsonWithTimeout<RawCanvasCourse[]>(
      `${baseUrl}/api/v1/courses?enrollment_state=active&include[]=teachers&include[]=total_scores&include[]=current_grading_period_scores&per_page=50`,
      accessToken
    ),
    fetchJsonWithTimeout<RawUserEnrollment[]>(
      `${baseUrl}/api/v1/users/self/enrollments?state[]=active&include[]=current_points&per_page=50`,
      accessToken
    ).catch(() => []),
  ]);

  const enrollmentByCourse = new Map<string, RawUserEnrollment>();
  for (const enr of Array.isArray(enrollmentsRaw) ? enrollmentsRaw : []) {
    if (enr?.course_id !== undefined) {
      const cid = String(enr.course_id);
      if (
        !enrollmentByCourse.has(cid) ||
        (enr.type ?? '').toLowerCase().includes('student')
      ) {
        enrollmentByCourse.set(cid, enr);
      }
    }
  }

  const userId = userRaw?.id ? String(userRaw.id) : 'self';
  const activeCourses = (Array.isArray(coursesRaw) ? coursesRaw : []).filter(
    (c) => c && c.id && c.name && !c.access_restricted_by_date && c.workflow_state !== 'deleted'
  );

  const courseSheets: CourseCblSheet[] = await Promise.all(
    activeCourses.slice(0, 20).map(async (c) => {
      const courseId = String(c.id);
      const { color } = pickCourseColor(`${courseId}:${c.name ?? ''}`);
      let detailedEnrollment = enrollmentByCourse.get(courseId);
      let resolvedGrades = resolveEnrollmentGrades(c, detailedEnrollment);

      // If summary endpoints lacked a direct letter grade, also probe the course enrollments endpoint directly
      const courseEnrollmentFallbackPromise =
        resolvedGrades.currentGrade === null
          ? fetchJsonWithTimeout<RawUserEnrollment[]>(
              `${baseUrl}/api/v1/courses/${encodeURIComponent(courseId)}/enrollments?user_id=self&state[]=active&include[]=current_points`,
              accessToken
            ).catch(() => [])
          : Promise.resolve<RawUserEnrollment[]>([]);

      const [
        rollupData,
        modulesData,
        gradingStandardsRaw,
        assignmentGroupsRaw,
        courseEnrollmentsFallback,
      ] = await Promise.all([
        fetchJsonWithTimeout<RawOutcomeRollupResponse>(
          `${baseUrl}/api/v1/courses/${encodeURIComponent(courseId)}/outcome_rollups?user_ids[]=${encodeURIComponent(userId)}&include[]=outcomes`,
          accessToken
        ).catch(() => null),
        fetchJsonWithTimeout<RawCanvasModule[]>(
          `${baseUrl}/api/v1/courses/${encodeURIComponent(courseId)}/modules?include[]=items&per_page=30`,
          accessToken
        ).catch(() => []),
        fetchJsonWithTimeout<RawCanvasGradingStandard[]>(
          `${baseUrl}/api/v1/courses/${encodeURIComponent(courseId)}/grading_standards`,
          accessToken
        ).catch(() => []),
        fetchJsonWithTimeout<RawCanvasAssignmentGroup[]>(
          `${baseUrl}/api/v1/courses/${encodeURIComponent(courseId)}/assignment_groups`,
          accessToken
        ).catch(() => []),
        courseEnrollmentFallbackPromise,
      ]);

      if (Array.isArray(courseEnrollmentsFallback) && courseEnrollmentsFallback.length > 0) {
        const directStudentEnr =
          courseEnrollmentsFallback.find((e) =>
            (e.type ?? '').toLowerCase().includes('student')
          ) ?? courseEnrollmentsFallback[0];
        if (directStudentEnr) {
          detailedEnrollment = directStudentEnr;
          resolvedGrades = resolveEnrollmentGrades(c, detailedEnrollment);
        }
      }

      let standardsList = Array.isArray(gradingStandardsRaw) ? gradingStandardsRaw : [];
      if (standardsList.length === 0 && c.grading_standard_id) {
        const singleStandard = await fetchJsonWithTimeout<RawCanvasGradingStandard>(
          `${baseUrl}/api/v1/courses/${encodeURIComponent(courseId)}/grading_standards/${encodeURIComponent(String(c.grading_standard_id))}`,
          accessToken
        ).catch(() => null);
        if (singleStandard && Array.isArray(singleStandard.grading_scheme)) {
          standardsList = [singleStandard];
        }
      }

      const { scheme: gradingScheme, title: gradingSchemeTitle } = parseCanvasGradingStandard(
        standardsList,
        c.grading_standard_id
      );

      const assignmentGroups: CanvasAssignmentGroup[] = (
        Array.isArray(assignmentGroupsRaw) ? assignmentGroupsRaw : []
      )
        .filter((g) => g && g.id !== undefined)
        .map((g) => ({
          id: String(g.id),
          name: (g.name ?? 'Assignments').trim(),
          weight: typeof g.group_weight === 'number' && !Number.isNaN(g.group_weight) ? g.group_weight : 0,
          dropLowest:
            typeof g.rules?.drop_lowest === 'number' ? g.rules.drop_lowest : undefined,
          dropHighest:
            typeof g.rules?.drop_highest === 'number' ? g.rules.drop_highest : undefined,
          neverDropIds: Array.isArray(g.rules?.never_drop)
            ? g.rules.never_drop.map((id) => `${courseId}-${String(id)}`)
            : undefined,
        }));

      const outcomes: CblOutcomeRow[] = [];
      if (rollupData?.linked?.outcomes && Array.isArray(rollupData.linked.outcomes)) {
        const scoreByOutcome = new Map<string, { score: number | null; count: number }>();
        for (const rollup of rollupData.rollups ?? []) {
          for (const entry of rollup.scores ?? []) {
            const oid = entry.links?.outcome !== undefined ? String(entry.links.outcome) : '';
            if (!oid) continue;
            scoreByOutcome.set(oid, {
              score: typeof entry.score === 'number' ? entry.score : null,
              count: typeof entry.count === 'number' ? entry.count : 0,
            });
          }
        }

        for (const def of rollupData.linked.outcomes) {
          if (def.id === undefined) continue;
          const oid = String(def.id);
          const stats = scoreByOutcome.get(oid);
          const score = stats?.score ?? null;
          const masteryPoints =
            typeof def.mastery_points === 'number' ? def.mastery_points : null;
          const pointsPossible =
            typeof def.points_possible === 'number' ? def.points_possible : null;

          outcomes.push({
            id: oid,
            title: (def.display_name || def.title || `Outcome ${oid}`).trim(),
            description: extractSafeTextAndLinks(def.description, baseUrl).text,
            score,
            masteryPoints,
            pointsPossible,
            calculationMethod: def.calculation_method ?? null,
            assessmentsCount: stats?.count ?? 0,
            status: classifyOutcomeStatus(score, masteryPoints, pointsPossible),
          });
        }
      }

      const discoveredLinks: CblDiscoveredLink[] = [];
      const seenUrls = new Set<string>();
      for (const mod of Array.isArray(modulesData) ? modulesData : []) {
        for (const item of mod.items ?? []) {
          const title = (item.title ?? '').trim();
          const candidateUrl = item.external_url || item.html_url || '';
          const safeUrl = sanitizeExternalUrl(candidateUrl, baseUrl);
          if (!safeUrl || seenUrls.has(safeUrl)) continue;
          if (isCblRelatedLink(title, safeUrl)) {
            seenUrls.add(safeUrl);
            discoveredLinks.push({
              id: `${courseId}-${String(item.id ?? discoveredLinks.length)}`,
              title: title || 'Course CBL Resource',
              url: safeUrl,
              source: 'module',
            });
          }
        }
      }

      return {
        courseId,
        courseName: c.name ?? `Course ${courseId}`,
        courseCode: c.course_code ?? '',
        courseColor: color,
        teacherName: c.teachers?.[0]?.display_name,
        currentScore: resolvedGrades.currentScore,
        currentGrade: resolvedGrades.currentGrade,
        overrideScore: resolvedGrades.overrideScore,
        overrideGrade: resolvedGrades.overrideGrade,
        finalScore: resolvedGrades.finalScore,
        finalGrade: resolvedGrades.finalGrade,
        gradeSource: resolvedGrades.gradeSource,
        applyAssignmentGroupWeights: Boolean(c.apply_assignment_group_weights),
        assignmentGroups: assignmentGroups.length > 0 ? assignmentGroups : undefined,
        gradingScheme: gradingScheme.length > 0 ? gradingScheme : undefined,
        gradingSchemeTitle,
        gradesUrl: sanitizeExternalUrl(`${baseUrl}/courses/${courseId}/grades`),
        outcomes,
        discoveredLinks,
      };
    })
  );

  return {
    mode: 'token',
    syncedAt: new Date().toISOString(),
    courses: courseSheets,
  };
}
