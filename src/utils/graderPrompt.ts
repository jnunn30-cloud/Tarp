import type {
  GraderCriterionResult,
  GraderCriterionStatus,
  GraderDocumentKind,
  GraderEvaluationReport,
} from '../shared/types.ts';

export interface GraderEvaluationInput {
  assignmentTitle?: string;
  courseName?: string;
  assignmentDescription: string;
  pointsPossible: number;
  workTitle?: string;
  workKind: GraderDocumentKind;
  extractedText: string;
}

export function buildGraderPrompts(input: GraderEvaluationInput): {
  systemPrompt: string;
  userPrompt: string;
} {
  const safePoints =
    Number.isFinite(input.pointsPossible) && input.pointsPossible > 0
      ? Math.round(input.pointsPossible * 10) / 10
      : 100;

  const workTypeLabel =
    input.workKind === 'slides'
      ? 'slide deck'
      : input.workKind === 'pdf'
        ? 'PDF document'
        : input.workKind === 'document'
          ? 'written document'
          : 'submission text';

  const systemPrompt = [
    'You are an objective, supportive academic rubric grader reviewing a student’s draft before they submit it.',
    `Evaluate the student’s ${workTypeLabel} strictly against the assignment description and requirements.`,
    `Score out of ${safePoints} total points. Split the ${safePoints} points across 3 to 6 concrete rubric criteria derived directly from the assignment description (so the sum of criterion pointsPossible equals ${safePoints}).`,
    'Cite specific slide numbers (e.g. "Slide 3") or document sections/quotes as evidence.',
    'Do not hallucinate missing requirements or invent content that is not in the extracted text.',
    'Respond ONLY with a single valid JSON object matching this exact schema (no markdown fences, no commentary outside JSON):',
    `{
  "overallSummary": "2-3 clear sentences summarizing how well the work meets the assignment.",
  "criteria": [
    {
      "criterion": "Short requirement name from description",
      "status": "met | partial | missing",
      "pointsEarned": number,
      "pointsPossible": number,
      "evidence": "What the student actually included (citing slide # or section)",
      "suggestion": "Concrete way to improve or confirm this requirement"
    }
  ],
  "strengths": ["2 to 4 specific strengths found in the work"],
  "priorityFixes": ["2 to 5 actionable edits to make before turning in"]
}`,
  ].join('\n');

  const headerLines: string[] = [];
  if (input.courseName) headerLines.push(`Class: ${input.courseName.slice(0, 140)}`);
  if (input.assignmentTitle) headerLines.push(`Assignment: ${input.assignmentTitle.slice(0, 200)}`);
  headerLines.push(`Points Possible: ${safePoints}`);
  if (input.workTitle) headerLines.push(`Student File: ${input.workTitle.slice(0, 160)}`);

  const userPrompt = [
    headerLines.join('\n'),
    '',
    '=== ASSIGNMENT DESCRIPTION & RUBRIC ===',
    input.assignmentDescription.trim().slice(0, 6000),
    '',
    `=== STUDENT ${workTypeLabel.toUpperCase()} CONTENT ===`,
    input.extractedText.trim().slice(0, 22000),
  ].join('\n');

  return { systemPrompt, userPrompt };
}

function getProficiencyLabel(percentage: number): string {
  if (percentage >= 90) return 'Exceeds Expectations';
  if (percentage >= 78) return 'Proficient';
  if (percentage >= 62) return 'Approaching';
  return 'Needs Revision';
}

export function parseGraderEvaluationResponse(
  rawText: string,
  requestedPointsPossible: number
): GraderEvaluationReport {
  const safeMax =
    Number.isFinite(requestedPointsPossible) && requestedPointsPossible > 0
      ? Math.round(requestedPointsPossible * 10) / 10
      : 100;

  let jsonCandidate = rawText.trim();
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(jsonCandidate);
  if (fenceMatch && fenceMatch[1]) {
    jsonCandidate = fenceMatch[1].trim();
  }
  const firstBrace = jsonCandidate.indexOf('{');
  const lastBrace = jsonCandidate.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    jsonCandidate = jsonCandidate.slice(firstBrace, lastBrace + 1);
  }

  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(jsonCandidate) as Record<string, unknown>;
  } catch {
    parsed = null;
  }

  if (!parsed) {
    const cleanFallback = rawText.trim().slice(0, 1400);
    return {
      estimatedScore: 0,
      pointsPossible: safeMax,
      percentage: 0,
      proficiencyLabel: 'Review Complete',
      overallSummary:
        cleanFallback ||
        'Could not format a structured rubric breakdown from this run. Try again or switch AI engine.',
      criteria: [],
      strengths: [],
      priorityFixes: [],
    };
  }

  const rawCriteria = Array.isArray(parsed.criteria) ? parsed.criteria : [];
  const criteria: GraderCriterionResult[] = [];

  for (const item of rawCriteria.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const criterion =
      typeof obj.criterion === 'string' && obj.criterion.trim()
        ? obj.criterion.trim().slice(0, 180)
        : `Requirement ${criteria.length + 1}`;
    const rawStatus = typeof obj.status === 'string' ? obj.status.trim().toLowerCase() : '';
    const status: GraderCriterionStatus =
      rawStatus === 'met' || rawStatus === 'partial' || rawStatus === 'missing'
        ? rawStatus
        : 'partial';

    const rawPossible = Number(obj.pointsPossible);
    const pointsPossible =
      Number.isFinite(rawPossible) && rawPossible > 0 ? Math.round(rawPossible * 10) / 10 : 10;
    const rawEarned = Number(obj.pointsEarned);
    const pointsEarned = Number.isFinite(rawEarned)
      ? Math.max(0, Math.min(pointsPossible, Math.round(rawEarned * 10) / 10))
      : status === 'met'
        ? pointsPossible
        : status === 'partial'
          ? Math.round(pointsPossible * 0.6 * 10) / 10
          : 0;

    criteria.push({
      criterion,
      status,
      pointsEarned,
      pointsPossible,
      evidence:
        typeof obj.evidence === 'string' && obj.evidence.trim()
          ? obj.evidence.trim().slice(0, 500)
          : 'No specific evidence cited.',
      suggestion:
        typeof obj.suggestion === 'string' && obj.suggestion.trim()
          ? obj.suggestion.trim().slice(0, 500)
          : 'Review this requirement against the prompt.',
    });
  }

  let estimatedScore = 0;
  let pointsPossible = safeMax;

  if (criteria.length > 0) {
    const rawSumPossible = criteria.reduce((acc, c) => acc + c.pointsPossible, 0);
    const rawSumEarned = criteria.reduce((acc, c) => acc + c.pointsEarned, 0);

    if (rawSumPossible > 0 && Math.abs(rawSumPossible - safeMax) > 0.5) {
      const scale = safeMax / rawSumPossible;
      let scaledTotal = 0;
      for (let i = 0; i < criteria.length; i += 1) {
        const scaledMax = Math.round(criteria[i].pointsPossible * scale * 10) / 10;
        const scaledEarned = Math.min(
          scaledMax,
          Math.round(criteria[i].pointsEarned * scale * 10) / 10
        );
        criteria[i] = {
          ...criteria[i],
          pointsPossible: scaledMax,
          pointsEarned: scaledEarned,
        };
        scaledTotal += scaledEarned;
      }
      estimatedScore = Math.min(safeMax, Math.round(scaledTotal * 10) / 10);
    } else {
      pointsPossible = rawSumPossible > 0 ? Math.round(rawSumPossible * 10) / 10 : safeMax;
      estimatedScore = Math.min(pointsPossible, Math.round(rawSumEarned * 10) / 10);
    }
  } else {
    const modelScore = Number(parsed.estimatedScore);
    if (Number.isFinite(modelScore)) {
      estimatedScore = Math.max(0, Math.min(safeMax, Math.round(modelScore * 10) / 10));
    }
  }

  const percentage =
    pointsPossible > 0 ? Math.max(0, Math.min(100, Math.round((estimatedScore / pointsPossible) * 100))) : 0;

  const strengths = Array.isArray(parsed.strengths)
    ? parsed.strengths
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim().slice(0, 320))
        .slice(0, 6)
    : [];

  const priorityFixes = Array.isArray(parsed.priorityFixes)
    ? parsed.priorityFixes
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim().slice(0, 320))
        .slice(0, 6)
    : [];

  const overallSummary =
    typeof parsed.overallSummary === 'string' && parsed.overallSummary.trim()
      ? parsed.overallSummary.trim().slice(0, 1000)
      : `Scored ${estimatedScore} out of ${pointsPossible} (${percentage}%).`;

  return {
    estimatedScore,
    pointsPossible,
    percentage,
    proficiencyLabel: getProficiencyLabel(percentage),
    overallSummary,
    criteria,
    strengths,
    priorityFixes,
  };
}
