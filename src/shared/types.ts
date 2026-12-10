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
  isExcused: boolean;
  submittedAt: string | null;
  gradedAt?: string | null;
  submissionTypes: string[];
  allowedExtensions?: string[];
  lockedForUser?: boolean;
  lockExplanation?: string;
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

export interface CourseCblSheet {
  courseId: string;
  courseName: string;
  courseCode: string;
  courseColor: string;
  teacherName?: string;
  currentScore: number | null;
  currentGrade: string | null;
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
