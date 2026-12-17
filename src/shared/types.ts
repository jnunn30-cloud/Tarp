export type CanvasConnectionMode = 'token' | 'ics';

export type AssignmentStatus = 'assigned' | 'past_due' | 'missing' | 'submitted' | 'graded';

export type AssignmentKind = 'assignment' | 'quiz' | 'discussion' | 'event';

export interface SafeLink {
  label: string;
  url: string;
}

export interface CanvasCourse {
  id: string;
  name: string;
  courseCode: string;
  termName?: string;
  teacherName?: string;
  color: string;
  bannerPatternIndex: number;
  htmlUrl?: string;
  currentScore?: number | null;
  currentGrade?: string | null;
}

export interface CanvasAssignment {
  id: string;
  rawAssignmentId?: string;
  discussionTopicId?: string;
  courseId: string;
  courseName: string;
  courseCode: string;
  courseColor: string;
  title: string;
  dueAt: string | null;
  unlockAt?: string | null;
  pointsPossible: number | null;
  score: number | null;
  grade: string | null;
  status: AssignmentStatus;
  kind: AssignmentKind;
  isLate: boolean;
  isMissing: boolean;
  isIncomplete?: boolean;
  isExcused: boolean;
  submittedAt: string | null;
  gradedAt?: string | null;
  submissionTypes: string[];
  allowedExtensions?: string[];
  lockedForUser?: boolean;
  lockExplanation?: string;
  assignmentGroupId?: string;
  omitFromFinalGrade?: boolean;
  htmlUrl: string | null;
  descriptionText: string;
  links: SafeLink[];
}

export interface SubmitAssignmentResult {
  assignmentId: string;
  courseId: string;
  status: AssignmentStatus;
  submittedAt: string | null;
  isLate: boolean;
}

export interface CanvasUserProfile {
  name: string;
  email?: string;
  avatarUrl?: string;
  institutionHost: string;
}

export interface CanvasWorkspaceData {
  mode: CanvasConnectionMode;
  syncedAt: string;
  user: CanvasUserProfile;
  courses: CanvasCourse[];
  assignments: CanvasAssignment[];
}

export interface CanvasStatusResponse {
  connected: boolean;
  mode?: CanvasConnectionMode;
  institutionHost?: string;
  hasEnvConfig?: boolean;
}

export type CblOutcomeStatus = 'exceeds' | 'mastered' | 'approaching' | 'developing' | 'unassessed';

export interface CblOutcomeRow {
  id: string;
  title: string;
  description: string;
  score: number | null;
  masteryPoints: number | null;
  pointsPossible: number | null;
  calculationMethod: string | null;
  assessmentsCount: number;
  status: CblOutcomeStatus;
}

export interface CblDiscoveredLink {
  id: string;
  title: string;
  url: string;
  source: 'module' | 'tab';
}

export interface GradingSchemeEntry {
  name: string;
  minPercent: number;
}

export interface CanvasAssignmentGroup {
  id: string;
  name: string;
  weight: number;
  dropLowest?: number;
  dropHighest?: number;
  neverDropIds?: string[];
}

export type CblGradeSource =
  | 'canvas_override'
  | 'current_grading_period'
  | 'canvas_gradebook'
  | 'unposted_gradebook'
  | 'assignment_calc'
  | 'cbl_outcomes';

export interface CourseCblSheet {
  courseId: string;
  courseName: string;
  courseCode: string;
  courseColor: string;
  teacherName?: string;
  currentScore: number | null;
  currentGrade: string | null;
  overrideScore?: number | null;
  overrideGrade?: string | null;
  finalScore?: number | null;
  finalGrade?: string | null;
  gradeSource?: CblGradeSource | null;
  applyAssignmentGroupWeights?: boolean;
  assignmentGroups?: CanvasAssignmentGroup[];
  gradingScheme?: GradingSchemeEntry[];
  gradingSchemeTitle?: string | null;
  gradesUrl: string | null;
  outcomes: CblOutcomeRow[];
  discoveredLinks: CblDiscoveredLink[];
}

export interface CblSheetsResponse {
  mode: CanvasConnectionMode;
  syncedAt: string;
  courses: CourseCblSheet[];
}

export type GraderDocumentKind = 'slides' | 'document' | 'pdf' | 'text';

export interface ExtractedWorkSummary {
  fileName: string;
  kind: GraderDocumentKind;
  unitCount: number;
  unitLabel: 'slides' | 'pages' | 'sections';
  wordCount: number;
  extractedText: string;
  truncated: boolean;
}

export type GraderCriterionStatus = 'met' | 'partial' | 'missing';

export interface GraderCriterionResult {
  criterion: string;
  status: GraderCriterionStatus;
  pointsEarned: number;
  pointsPossible: number;
  evidence: string;
  suggestion: string;
}

export interface GraderEvaluationReport {
  estimatedScore: number;
  pointsPossible: number;
  percentage: number;
  proficiencyLabel: string;
  overallSummary: string;
  criteria: GraderCriterionResult[];
  strengths: string[];
  priorityFixes: string[];
}

export interface ManualTodoTask {
  id: string;
  title: string;
  estimatedMinutes: number;
  courseId?: string | null;
  courseName?: string;
  courseColor?: string;
  dueDate?: string | null;
  notes?: string;
  completed: boolean;
  completedAt?: string | null;
  createdAt: string;
}

export type TodoPriority = 'high' | 'medium' | 'low';

export interface DailyTodoPlanItem {
  id: string;
  source: 'canvas' | 'manual';
  assignmentId?: string;
  manualTaskId?: string;
  title: string;
  assignmentTitle?: string;
  courseName?: string;
  courseColor?: string;
  dueLabel?: string;
  plannedMinutesToday: number;
  totalEstimatedMinutes: number;
  portionLabel: string;
  reason: string;
  priority: TodoPriority;
  completedToday: boolean;
}

export interface DailyTodoPlan {
  dateKey: string;
  targetMinutes: number;
  generatedBy: 'on-device' | 'smart-fallback';
  summary: string;
  generatedAt: string;
  items: DailyTodoPlanItem[];
}

export interface TodoPlannerAssignmentInput {
  id: string;
  title: string;
  courseName: string;
  courseColor: string;
  status: AssignmentStatus;
  isIncomplete?: boolean;
  dueAt: string | null;
  countdownText: string;
  estimatedMinutes: number;
  pointsPossible: number | null;
  kind: AssignmentKind;
  instructionsSnippet?: string;
}

export interface TodoPlannerManualInput {
  id: string;
  title: string;
  estimatedMinutes: number;
  courseName?: string;
  dueDate?: string | null;
  notes?: string;
}

export interface TodoPlanApiRequest {
  dateKey: string;
  nowIso: string;
  targetMinutes: number;
  focusNote?: string;
  assignments: TodoPlannerAssignmentInput[];
  manualTasks: TodoPlannerManualInput[];
}

export interface TodoPlanApiResponse {
  plan: DailyTodoPlan;
  warning?: string;
}

