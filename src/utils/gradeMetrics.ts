import type {
  CanvasAssignment,
  CanvasAssignmentGroup,
  CanvasCourse,
  CblGradeSource,
  CblOutcomeRow,
  CblSheetsResponse,
  CourseCblSheet,
  GradingSchemeEntry,
} from '../shared/types.ts';

export function percentToLetterGrade(
  percent: number | null,
  scheme?: GradingSchemeEntry[]
): string | null {
  if (percent === null || Number.isNaN(percent)) return null;
  if (!scheme || scheme.length === 0) return null;

  const sorted = [...scheme].sort((a, b) => b.minPercent - a.minPercent);
  for (const entry of sorted) {
    if (percent >= entry.minPercent - 1e-6) {
      return entry.name;
    }
  }
  return sorted[sorted.length - 1]?.name ?? null;
}

export function getNextLetterThreshold(
  percent: number | null,
  currentLetter: string | null,
  scheme?: GradingSchemeEntry[]
): { nextLetter: string; minPercent: number; deltaPercent: number } | null {
  if (percent === null || Number.isNaN(percent) || !scheme || scheme.length === 0) {
    return null;
  }
  const sortedAsc = [...scheme].sort((a, b) => a.minPercent - b.minPercent);
  for (const entry of sortedAsc) {
    if (entry.minPercent > percent + 0.01 && entry.name !== currentLetter) {
      return {
        nextLetter: entry.name,
        minPercent: entry.minPercent,
        deltaPercent: Number((entry.minPercent - percent).toFixed(1)),
      };
    }
  }
  return null;
}

export function formatGradeSourceLabel(source?: CblGradeSource | null): string {
  switch (source) {
    case 'canvas_override':
      return 'Canvas Override';
    case 'current_grading_period':
      return 'Canvas Grading Period';
    case 'canvas_gradebook':
      return 'Canvas Gradebook';
    case 'unposted_gradebook':
      return 'Canvas Unposted';
    case 'cbl_outcomes':
      return 'Canvas Outcomes';
    case 'assignment_calc':
      return 'Graded Assignments';
    default:
      return 'Canvas Gradebook';
  }
}

export interface CourseGradeInfo {
  percent: number | null;
  letter: string | null;
  sourceLabel: string;
  cblScoreText: string | null;
}

export function computeCourseGradeInfo(
  course: CanvasCourse,
  courseAssignments: CanvasAssignment[],
  cblSheet: CblSheetsResponse['courses'][number] | undefined
): CourseGradeInfo {
  const officialScore = cblSheet?.currentScore ?? course.currentScore ?? null;
  const officialLetter =
    cblSheet?.overrideGrade ?? cblSheet?.currentGrade ?? course.currentGrade ?? null;

  // 1. Official Canvas gradebook letter grade and/or score directly from Canvas
  if (officialScore !== null || officialLetter !== null) {
    const pct = officialScore !== null ? Number(officialScore.toFixed(1)) : null;
    return {
      percent: pct,
      letter: officialLetter,
      sourceLabel: cblSheet?.gradeSource
        ? formatGradeSourceLabel(cblSheet.gradeSource)
        : 'Canvas Gradebook',
      cblScoreText: null,
    };
  }

  // 2. Computed numeric average from graded assignments (no fabricated letter grade)
  let earnedSum = 0;
  let possibleSum = 0;
  let gradedCount = 0;
  for (const item of courseAssignments) {
    if (
      (item.status === 'graded' || item.status === 'missing') &&
      !item.isExcused &&
      !item.omitFromFinalGrade &&
      item.score !== null &&
      item.pointsPossible !== null &&
      item.pointsPossible > 0
    ) {
      earnedSum += item.score;
      possibleSum += item.pointsPossible;
      gradedCount += 1;
    }
  }

  if (gradedCount > 0 && possibleSum > 0) {
    const pct = Number(((earnedSum / possibleSum) * 100).toFixed(1));
    return {
      percent: pct,
      letter: null,
      sourceLabel: `Avg across ${gradedCount} graded`,
      cblScoreText: null,
    };
  }

  // 3. CBL Outcome Mastery numeric average if available (no fabricated letter grade)
  const assessedOutcomes = (cblSheet?.outcomes ?? []).filter(
    (o) => o.score !== null && !Number.isNaN(o.score)
  );
  if (assessedOutcomes.length > 0) {
    const avgScore =
      assessedOutcomes.reduce((sum, o) => sum + (o.score ?? 0), 0) / assessedOutcomes.length;
    const withMax = assessedOutcomes.filter(
      (o) => o.pointsPossible !== null && o.pointsPossible > 0
    );
    const avgMax =
      withMax.length > 0
        ? withMax.reduce((sum, o) => sum + (o.pointsPossible ?? 4), 0) / withMax.length
        : 4;
    const pct = avgMax > 0 ? Number(((avgScore / avgMax) * 100).toFixed(1)) : null;

    return {
      percent: pct,
      letter: null,
      sourceLabel: `CBL avg (${assessedOutcomes.length} outcomes)`,
      cblScoreText: `${avgScore.toFixed(1)}/${avgMax.toFixed(1)}`,
    };
  }

  return {
    percent: null,
    letter: null,
    sourceLabel: 'Not posted in Canvas',
    cblScoreText: null,
  };
}

export interface GroupSimulationSummary {
  id: string;
  name: string;
  weight: number;
  basePercent: number | null;
  projectedPercent: number | null;
  earned: number;
  possible: number;
}

export interface CourseSimulationResult {
  baselinePercent: number | null;
  baselineLetter: string | null;
  baselineSourceLabel: string;
  projectedPercent: number | null;
  projectedLetter: string | null;
  percentDelta: number | null;
  letterChanged: boolean;
  letterDirection: 'up' | 'down' | 'same';
  nextThreshold: { nextLetter: string; minPercent: number; deltaPercent: number } | null;
  hasOfficialScheme: boolean;
  activeScheme: GradingSchemeEntry[];
  schemeLabel: string;
  calculationMethod: 'weighted_groups' | 'total_points' | 'cbl_outcomes' | 'none';
  groupBreakdown: GroupSimulationSummary[];
  activeTestCount: number;
  outcomeSummary: {
    baseAvg: number | null;
    projectedAvg: number | null;
    maxScale: number;
  };
}

interface ScoredAssignmentItem {
  id: string;
  groupId: string;
  earned: number;
  possible: number;
}

function applyGroupDropRules(
  items: ScoredAssignmentItem[],
  group?: CanvasAssignmentGroup
): ScoredAssignmentItem[] {
  if (!group) return items;
  const dropLowest = Math.max(0, group.dropLowest ?? 0);
  const dropHighest = Math.max(0, group.dropHighest ?? 0);
  if (dropLowest + dropHighest === 0 || items.length <= dropLowest + dropHighest) {
    return items;
  }

  const neverDrop = new Set(group.neverDropIds ?? []);
  const droppable = items.filter((item) => !neverDrop.has(item.id));
  const protectedItems = items.filter((item) => neverDrop.has(item.id));

  const sortedByPct = [...droppable].sort(
    (a, b) => a.earned / a.possible - b.earned / b.possible
  );

  const dropLowCount = Math.min(dropLowest, sortedByPct.length);
  const afterLow = sortedByPct.slice(dropLowCount);
  const dropHighCount = Math.min(dropHighest, afterLow.length);
  const kept = afterLow.slice(0, afterLow.length - dropHighCount);

  return [...protectedItems, ...kept];
}

function computePointsAggregate(
  assignments: CanvasAssignment[],
  whatIfScores: Record<string, number>,
  groups: CanvasAssignmentGroup[] | undefined,
  applyGroupWeights: boolean
): {
  overallPercent: number | null;
  method: 'weighted_groups' | 'total_points' | 'none';
  groupStats: Map<string, { earned: number; possible: number; pct: number | null }>;
} {
  const scored: ScoredAssignmentItem[] = [];

  for (const a of assignments) {
    if (a.isExcused || a.omitFromFinalGrade) continue;
    if (a.pointsPossible === null || a.pointsPossible <= 0) continue;

    const hasTest = Object.prototype.hasOwnProperty.call(whatIfScores, a.id);
    const rawScore = hasTest
      ? whatIfScores[a.id]
      : a.status === 'graded' || a.status === 'missing'
        ? a.score
        : null;

    if (rawScore === null || rawScore === undefined || Number.isNaN(rawScore)) {
      continue;
    }

    scored.push({
      id: a.id,
      groupId: a.assignmentGroupId ?? 'default',
      earned: Math.max(0, rawScore),
      possible: a.pointsPossible,
    });
  }

  const groupStats = new Map<string, { earned: number; possible: number; pct: number | null }>();
  if (scored.length === 0) {
    return { overallPercent: null, method: 'none', groupStats };
  }

  const weightedGroups = (groups ?? []).filter((g) => g.weight > 0);
  if (applyGroupWeights && weightedGroups.length > 0) {
    const itemsByGroup = new Map<string, ScoredAssignmentItem[]>();
    for (const item of scored) {
      const list = itemsByGroup.get(item.groupId) ?? [];
      list.push(item);
      itemsByGroup.set(item.groupId, list);
    }

    let weightedSum = 0;
    let totalWeightUsed = 0;

    for (const grp of weightedGroups) {
      const rawItems = itemsByGroup.get(grp.id) ?? [];
      const keptItems = applyGroupDropRules(rawItems, grp);
      const earned = keptItems.reduce((sum, item) => sum + item.earned, 0);
      const possible = keptItems.reduce((sum, item) => sum + item.possible, 0);
      const pct = possible > 0 ? Number(((earned / possible) * 100).toFixed(2)) : null;

      groupStats.set(grp.id, { earned, possible, pct });

      if (pct !== null && grp.weight > 0) {
        weightedSum += pct * grp.weight;
        totalWeightUsed += grp.weight;
      }
    }

    if (totalWeightUsed > 0) {
      const overallPercent = Number((weightedSum / totalWeightUsed).toFixed(1));
      return { overallPercent, method: 'weighted_groups', groupStats };
    }
  }

  const totalEarned = scored.reduce((sum, item) => sum + item.earned, 0);
  const totalPossible = scored.reduce((sum, item) => sum + item.possible, 0);
  const overallPercent =
    totalPossible > 0 ? Number(((totalEarned / totalPossible) * 100).toFixed(1)) : null;

  return { overallPercent, method: overallPercent !== null ? 'total_points' : 'none', groupStats };
}

function computeOutcomesAggregate(
  outcomes: CblOutcomeRow[],
  whatIfOutcomeScores: Record<string, number>
): { percent: number | null; avgScore: number | null; maxScale: number } {
  const scored: Array<{ score: number; max: number }> = [];
  for (const o of outcomes) {
    const hasTest = Object.prototype.hasOwnProperty.call(whatIfOutcomeScores, o.id);
    const val = hasTest ? whatIfOutcomeScores[o.id] : o.score;
    if (val === null || val === undefined || Number.isNaN(val)) continue;
    const max = o.pointsPossible && o.pointsPossible > 0 ? o.pointsPossible : 4;
    scored.push({ score: Math.max(0, val), max });
  }
  if (scored.length === 0) {
    return { percent: null, avgScore: null, maxScale: 4 };
  }
  const avgScore = scored.reduce((s, r) => s + r.score, 0) / scored.length;
  const maxScale = scored.reduce((s, r) => s + r.max, 0) / scored.length;
  const percent = maxScale > 0 ? Number(((avgScore / maxScale) * 100).toFixed(1)) : null;
  return {
    percent,
    avgScore: Number(avgScore.toFixed(2)),
    maxScale: Number(maxScale.toFixed(1)),
  };
}

export function simulateCourseGrade(params: {
  course?: CanvasCourse;
  cblSheet?: CourseCblSheet;
  courseAssignments: CanvasAssignment[];
  whatIfScores: Record<string, number>;
  whatIfOutcomeScores?: Record<string, number>;
}): CourseSimulationResult {
  const {
    course,
    cblSheet,
    courseAssignments,
    whatIfScores,
    whatIfOutcomeScores = {},
  } = params;

  const activeScheme = cblSheet?.gradingScheme ?? [];
  const hasOfficialScheme = activeScheme.length > 0;
  const schemeLabel = hasOfficialScheme
    ? cblSheet?.gradingSchemeTitle
      ? `Canvas scheme: ${cblSheet.gradingSchemeTitle}`
      : 'Canvas course grading scheme'
    : 'No Canvas grading scheme shared';

  const officialScore = cblSheet?.currentScore ?? course?.currentScore ?? null;
  const officialLetter =
    cblSheet?.overrideGrade ?? cblSheet?.currentGrade ?? course?.currentGrade ?? null;

  const groups = cblSheet?.assignmentGroups ?? [];
  const applyGroupWeights = Boolean(cblSheet?.applyAssignmentGroupWeights);

  const basePoints = computePointsAggregate(courseAssignments, {}, groups, applyGroupWeights);
  const projPoints = computePointsAggregate(
    courseAssignments,
    whatIfScores,
    groups,
    applyGroupWeights
  );

  const baseOutcomes = computeOutcomesAggregate(cblSheet?.outcomes ?? [], {});
  const projOutcomes = computeOutcomesAggregate(
    cblSheet?.outcomes ?? [],
    whatIfOutcomeScores
  );

  const activeTestCount =
    Object.keys(whatIfScores).length + Object.keys(whatIfOutcomeScores).length;

  let calculationMethod: CourseSimulationResult['calculationMethod'] = 'none';
  if (projPoints.method !== 'none') {
    calculationMethod = projPoints.method;
  } else if (projOutcomes.percent !== null) {
    calculationMethod = 'cbl_outcomes';
  }

  const baselinePercent: number | null =
    officialScore !== null
      ? Number(officialScore.toFixed(1))
      : basePoints.overallPercent ?? baseOutcomes.percent ?? null;

  let projectedPercent: number | null = baselinePercent;

  if (activeTestCount > 0) {
    const hasAssignmentTests = Object.keys(whatIfScores).length > 0;
    if (hasAssignmentTests && projPoints.overallPercent !== null) {
      if (officialScore !== null && basePoints.overallPercent !== null) {
        const delta = projPoints.overallPercent - basePoints.overallPercent;
        if (Math.abs(officialScore - basePoints.overallPercent) <= 5) {
          projectedPercent = Math.max(0, Number((officialScore + delta).toFixed(1)));
        } else {
          projectedPercent = projPoints.overallPercent;
        }
      } else {
        projectedPercent = projPoints.overallPercent;
      }
    } else if (Object.keys(whatIfOutcomeScores).length > 0 && projOutcomes.percent !== null) {
      if (officialScore !== null && baseOutcomes.percent !== null) {
        const delta = projOutcomes.percent - baseOutcomes.percent;
        projectedPercent = Math.max(0, Number((officialScore + delta).toFixed(1)));
      } else {
        projectedPercent = projOutcomes.percent;
      }
    }
  }

  // Strictly use Canvas's official letter grade verbatim (never fabricate from numeric percent)
  const baselineLetter = officialLetter;

  let projectedLetter: string | null = null;
  if (activeTestCount === 0) {
    projectedLetter = baselineLetter;
  } else if (hasOfficialScheme) {
    projectedLetter = percentToLetterGrade(projectedPercent, activeScheme);
  } else {
    projectedLetter = null;
  }

  const percentDelta =
    baselinePercent !== null && projectedPercent !== null
      ? Number((projectedPercent - baselinePercent).toFixed(1))
      : null;

  const letterChanged =
    activeTestCount > 0 &&
    hasOfficialScheme &&
    projectedLetter !== null &&
    baselineLetter !== null &&
    projectedLetter !== baselineLetter;

  let letterDirection: 'up' | 'down' | 'same' = 'same';
  if (letterChanged && percentDelta !== null) {
    letterDirection = percentDelta >= 0 ? 'up' : 'down';
  }

  const baselineSourceLabel =
    officialLetter !== null || officialScore !== null
      ? formatGradeSourceLabel(cblSheet?.gradeSource)
      : basePoints.overallPercent !== null
        ? 'Calculated from graded assignments'
        : baseOutcomes.percent !== null
          ? 'Calculated from CBL outcomes'
          : 'Not posted in Canvas';

  const groupBreakdown: GroupSimulationSummary[] = groups
    .filter((g) => g.weight > 0 || projPoints.groupStats.has(g.id))
    .map((g) => {
      const baseStat = basePoints.groupStats.get(g.id);
      const projStat = projPoints.groupStats.get(g.id);
      return {
        id: g.id,
        name: g.name,
        weight: g.weight,
        basePercent: baseStat?.pct ?? null,
        projectedPercent: projStat?.pct ?? null,
        earned: projStat?.earned ?? 0,
        possible: projStat?.possible ?? 0,
      };
    });

  const targetPercentForThreshold = projectedPercent ?? baselinePercent;
  const targetLetterForThreshold = projectedLetter ?? baselineLetter;

  return {
    baselinePercent,
    baselineLetter,
    baselineSourceLabel,
    projectedPercent,
    projectedLetter,
    percentDelta,
    letterChanged,
    letterDirection,
    nextThreshold: hasOfficialScheme
      ? getNextLetterThreshold(targetPercentForThreshold, targetLetterForThreshold, activeScheme)
      : null,
    hasOfficialScheme,
    activeScheme,
    schemeLabel,
    calculationMethod,
    groupBreakdown,
    activeTestCount,
    outcomeSummary: {
      baseAvg: baseOutcomes.avgScore,
      projectedAvg: projOutcomes.avgScore,
      maxScale: projOutcomes.maxScale,
    },
  };
}
