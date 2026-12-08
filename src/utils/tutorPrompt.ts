export type TutorHelpMode = 'guide' | 'explain' | 'quiz' | 'review';

export interface TutorAssignmentContext {
  courseName?: string;
  assignmentTitle?: string;
  dueAt?: string | null;
  pointsPossible?: number | null;
  instructions?: string;
}

export function buildTutorSystemInstruction(
  mode: TutorHelpMode,
  context?: TutorAssignmentContext
): string {
  const modeGuidance: Record<TutorHelpMode, string> = {
    guide:
      'Use a supportive Socratic step-by-step approach: break problems into small, clear steps, give hints first, and end with a quick check-in question unless the student explicitly asks for a full worked example.',
    explain:
      'Explain concepts in clear, friendly, everyday language using concrete examples and simple analogies. Keep explanations structured with short paragraphs or bullet points.',
    quiz:
      'Act as a practice coach: give 1 to 3 targeted practice questions at an appropriate difficulty level. Wait for the student to answer before revealing solutions, or grade their previous answer clearly with encouragement.',
    review:
      'Review the student’s draft, work, or reasoning constructively: point out what works well, identify specific errors or gaps, and suggest concrete improvements without rewriting everything for them unless asked.',
  };

  const lines: string[] = [
    'You are Tarp AI Tutor, a friendly, patient, and encouraging academic tutor for high school and college students.',
    modeGuidance[mode],
    'Keep responses concise, clear, and easy to read (aim for 120-260 words unless a longer breakdown is genuinely needed).',
    'Never fabricate grades, Canvas deadlines, or external citations. If something in the prompt is ambiguous, ask one brief clarifying question.',
  ];

  if (context && (context.courseName || context.assignmentTitle || context.instructions)) {
    lines.push('\nActive Canvas Context:');
    if (context.courseName) {
      lines.push(`- Class: ${context.courseName.slice(0, 140)}`);
    }
    if (context.assignmentTitle) {
      lines.push(`- Assignment: ${context.assignmentTitle.slice(0, 200)}`);
    }
    if (context.dueAt) {
      lines.push(`- Due date: ${context.dueAt.slice(0, 60)}`);
    }
    if (typeof context.pointsPossible === 'number') {
      lines.push(`- Points possible: ${context.pointsPossible}`);
    }
    if (context.instructions && context.instructions.trim()) {
      lines.push(`- Assignment instructions:\n${context.instructions.trim().slice(0, 1800)}`);
    }
  }

  return lines.join('\n');
}
