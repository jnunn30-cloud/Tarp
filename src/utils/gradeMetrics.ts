import type { CanvasAssignment, CanvasCourse, CblSheetsResponse } from '../shared/types.ts';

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
  // 1. Official Canvas course grade if exposed
  if (course.currentScore !== null && course.currentScore !== undefined) {
    return {
      percent: Number(course.currentScore.toFixed(1)),
      letter: course.currentGrade ?? null,
      sourceLabel: 'Canvas grade',
      cblScoreText: null,
    };
  }

  // 2. Computed average from graded assignments
  let earnedSum = 0;
  let possibleSum = 0;
  let gradedCount = 0;
  for (const item of courseAssignments) {
    if (
      item.status === 'graded' &&
      !item.isExcused &&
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

  // 3. CBL Outcome Mastery average if available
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
    letter: course.currentGrade ?? null,
    sourceLabel: 'No grades posted',
    cblScoreText: null,
  };
}
