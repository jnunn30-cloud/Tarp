import type { CanvasAssignment } from '../shared/types.ts';

export interface AssignmentTimeEstimate {
  minutes: number;
  label: string;
}

export function formatMinutesEstimate(totalMinutes: number): string {
  const mins = Math.max(5, Math.round(totalMinutes));
  if (mins < 60) {
    return `~${mins} min`;
  }
  const hours = mins / 60;
  const roundedHalf = Math.round(hours * 2) / 2;
  if (roundedHalf === 1) {
    return '~1 hr';
  }
  if (Number.isInteger(roundedHalf)) {
    return `~${roundedHalf} hrs`;
  }
  return `~${roundedHalf} hrs`;
}

function roundToCleanMinutes(rawMinutes: number): number {
  const clamped = Math.max(5, Math.min(180, rawMinutes));
  if (clamped < 60) {
    return Math.max(5, Math.round(clamped / 5) * 5);
  }
  return Math.round(clamped / 15) * 15;
}

export function estimateAssignmentTime(assignment: CanvasAssignment): AssignmentTimeEstimate {
  const title = assignment.title.toLowerCase();
  const desc = (assignment.descriptionText || '').toLowerCase();
  const combined = `${title} ${desc}`;

  // Base effort by assignment kind
  let minutes =
    assignment.kind === 'quiz'
      ? 25
      : assignment.kind === 'discussion'
        ? 20
        : assignment.kind === 'event'
          ? 15
          : 30;

  // Keyword heuristics (highest signal from title first)
  if (/\b(final\s+project|capstone|research\s+paper|term\s+paper|portfolio)\b/.test(title)) {
    minutes = 120;
  } else if (/\b(midterm|final\s+exam|unit\s+test|unit\s+exam|chapter\s+test)\b/.test(title)) {
    minutes = 60;
  } else if (/\b(essay|paper|lab\s+report|presentation|slideshow|slide\s*deck|project|poster|brochure)\b/.test(title)) {
    minutes = 75;
  } else if (/\b(study\s+guide|review\s+packet|problem\s+set|lab|experiment|investigation)\b/.test(title)) {
    minutes = 45;
  } else if (/\b(worksheet|homework|practice|reading|chapter|notes|summary|annotate|annotation|outline|draft)\b/.test(title)) {
    minutes = 30;
  } else if (/\b(quiz|checkpoint|assessment|test)\b/.test(title)) {
    minutes = 25;
  } else if (/\b(discussion|forum|reflection|journal|reply|response|peer\s+review)\b/.test(title)) {
    minutes = 20;
  } else if (/\b(warm[-\s]?up|exit\s+ticket|bell\s*ringer|check[-\s]?in|survey|syllabus|attendance|sign|form|poll)\b/.test(title)) {
    minutes = 10;
  }

  // Quantitative cues inside instructions / title
  const wordsMatch = combined.match(/(\d{2,4})\s*(?:-|\sto\s)?\s*(\d{2,4})?\s*words?\b/);
  if (wordsMatch) {
    const wordTarget = Number(wordsMatch[2] || wordsMatch[1]);
    if (!Number.isNaN(wordTarget) && wordTarget > 0) {
      minutes = Math.max(minutes, Math.round(wordTarget / 14));
    }
  }

  const pagesMatch = combined.match(/(\d{1,2})\s*(?:-|\sto\s)?\s*(\d{1,2})?\s*pages?\b/);
  if (pagesMatch && !/\bcanvas\s+page\b/.test(combined)) {
    const pageCount = Number(pagesMatch[2] || pagesMatch[1]);
    if (!Number.isNaN(pageCount) && pageCount >= 1 && pageCount <= 20) {
      minutes = Math.max(minutes, pageCount * 22);
    }
  }

  const slidesMatch = combined.match(/(\d{1,2})\s*slides?\b/);
  if (slidesMatch) {
    const slideCount = Number(slidesMatch[1]);
    if (!Number.isNaN(slideCount) && slideCount >= 2 && slideCount <= 40) {
      minutes = Math.max(minutes, slideCount * 5);
    }
  }

  const questionsMatch = combined.match(/(\d{1,3})\s*(?:questions?|problems?|exercises?)\b/);
  if (questionsMatch) {
    const qCount = Number(questionsMatch[1]);
    if (!Number.isNaN(qCount) && qCount >= 2 && qCount <= 100) {
      minutes = Math.max(minutes, Math.round(qCount * 2.2));
    }
  }

  const explicitMinutesMatch = combined.match(/(\d{1,3})\s*(?:minutes?|mins?)\b/);
  if (explicitMinutesMatch) {
    const statedMins = Number(explicitMinutesMatch[1]);
    if (!Number.isNaN(statedMins) && statedMins >= 5 && statedMins <= 180) {
      minutes = Math.max(minutes, statedMins);
    }
  }

  // Adjust subtly for submission effort
  if (
    assignment.submissionTypes.includes('media_recording') ||
    assignment.submissionTypes.includes('online_upload')
  ) {
    minutes += 5;
  } else if (
    assignment.submissionTypes.length === 1 &&
    assignment.submissionTypes[0] === 'none'
  ) {
    minutes = Math.max(10, minutes - 5);
  }

  // Adjust subtly for instruction length and attached resources
  const descLen = assignment.descriptionText?.trim().length ?? 0;
  if (descLen > 1200) {
    minutes += 15;
  } else if (descLen > 500) {
    minutes += 10;
  }
  if (assignment.links.length >= 2) {
    minutes += 5;
  }

  // Adjust subtly for point weight when points are set
  if (assignment.pointsPossible !== null) {
    if (assignment.pointsPossible >= 100) {
      minutes = Math.max(minutes, 60) + 15;
    } else if (assignment.pointsPossible >= 50) {
      minutes = Math.max(minutes, 45);
    } else if (assignment.pointsPossible > 0 && assignment.pointsPossible <= 5) {
      minutes = Math.min(minutes, 20);
    }
  }

  const cleanMinutes = roundToCleanMinutes(minutes);
  return {
    minutes: cleanMinutes,
    label: formatMinutesEstimate(cleanMinutes),
  };
}
