import fs from 'node:fs';
import { GoogleGenAI, type Content } from '@google/genai';

export type TutorHelpMode = 'guide' | 'explain' | 'quiz' | 'review';

export interface TutorHistoryTurn {
  role: 'user' | 'model';
  text: string;
}

export interface TutorAssignmentContext {
  courseName?: string;
  assignmentTitle?: string;
  dueAt?: string | null;
  pointsPossible?: number | null;
  instructions?: string;
}

export interface GeminiTutorChatInput {
  mode: TutorHelpMode;
  message: string;
  history: TutorHistoryTurn[];
  context?: TutorAssignmentContext;
}

export interface GeminiTutorStatus {
  configured: boolean;
  model: string;
}

const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';

function normalizeEnvValue(raw: string | undefined): string {
  if (!raw) return '';
  let cleaned = raw.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned;
}

function resolveConfiguredModel(): string {
  const override = normalizeEnvValue(process.env.GEMINI_MODEL);
  return override || DEFAULT_GEMINI_MODEL;
}

function readGeminiApiKey(): string {
  const fromEnv =
    normalizeEnvValue(process.env.GEMINI_API_KEY) ||
    normalizeEnvValue(process.env.GOOGLE_API_KEY);
  if (fromEnv) return fromEnv;

  for (const secretPath of ['/etc/secrets/GEMINI_API_KEY', '/etc/secrets/gemini_api_key']) {
    try {
      if (fs.existsSync(secretPath)) {
        const fromFile = normalizeEnvValue(fs.readFileSync(secretPath, 'utf8'));
        if (fromFile) return fromFile;
      }
    } catch {
      // Ignore unreadable secret paths
    }
  }

  return '';
}

export function getGeminiTutorStatus(): GeminiTutorStatus {
  return {
    configured: Boolean(readGeminiApiKey()),
    model: resolveConfiguredModel(),
  };
}

function buildSystemInstruction(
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
    'You are Robert, a friendly, patient, and encouraging academic tutor for high school and college students.',
    modeGuidance[mode],
    'Keep responses concise, clear, and easy to read (aim for 120-260 words unless a longer breakdown is genuinely needed).',
    'Format math clearly with plain readable expressions or Unicode symbols (like x = 6, 2^2, sqrt(x)) instead of raw LaTeX delimiters like \\[ \\] or \\( \\).',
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
      lines.push(`- Assignment instructions:\n${context.instructions.trim().slice(0, 2500)}`);
    }
  }

  return lines.join('\n');
}

function formatGeminiApiError(err: unknown): { statusCode: number; message: string } {
  const anyErr = err as { status?: number; statusCode?: number; message?: string; name?: string };
  const status = anyErr?.statusCode || anyErr?.status || 502;
  const rawMessage = typeof anyErr?.message === 'string' ? anyErr.message : '';
  const upper = rawMessage.toUpperCase();

  if (anyErr?.name === 'AbortError' || anyErr?.name === 'TimeoutError' || status === 408) {
    return {
      statusCode: 504,
      message: 'Gemini took too long to respond. Try again or switch to On-Device AI.',
    };
  }
  if (
    status === 400 ||
    status === 401 ||
    status === 403 ||
    upper.includes('API_KEY_INVALID') ||
    upper.includes('PERMISSION_DENIED')
  ) {
    return {
      statusCode: status === 400 ? 400 : 403,
      message:
        'Gemini rejected the server GEMINI_API_KEY. Verify your key in Render Environment Variables or Settings > Secrets.',
    };
  }
  if (status === 404 || upper.includes('NOT_FOUND')) {
    return {
      statusCode: 502,
      message:
        'The configured Gemini model was not found. Try again or verify GEMINI_MODEL on the backend.',
    };
  }
  if (status === 429 || upper.includes('RESOURCE_EXHAUSTED')) {
    return {
      statusCode: 429,
      message:
        'Gemini rate limit or quota reached right now. Wait a moment and retry, or switch to On-Device AI.',
    };
  }
  return {
    statusCode: status >= 400 && status < 600 ? status : 502,
    message:
      'Gemini is temporarily unavailable. Try again in a moment or switch to On-Device AI.',
  };
}

function isRetryableStatus(err: unknown): boolean {
  const anyErr = err as { status?: number; statusCode?: number };
  const status = anyErr?.statusCode || anyErr?.status;
  return status === 429 || (typeof status === 'number' && status >= 500);
}

export async function* streamGeminiTutorReply(
  input: GeminiTutorChatInput
): AsyncGenerator<string, void, unknown> {
  const apiKey = readGeminiApiKey();
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY is not configured on the backend server yet. Add GEMINI_API_KEY in Render Environment Variables (or Settings > Secrets), or switch to On-Device AI.'
    );
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const model = resolveConfiguredModel();
  const systemInstruction = buildSystemInstruction(input.mode, input.context);

  const contents: Content[] = [
    ...input.history.slice(-14).map((turn) => ({
      role: turn.role,
      parts: [{ text: turn.text.slice(0, 3000) }],
    })),
    {
      role: 'user',
      parts: [{ text: input.message.slice(0, 4000) }],
    },
  ];

  const maxAttempts = 2;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    let yielded = false;
    try {
      const stream = await ai.models.generateContentStream({
        model,
        contents,
        config: {
          systemInstruction,
        },
      });

      for await (const chunk of stream) {
        const text = chunk.text;
        if (typeof text === 'string' && text.length > 0) {
          yielded = true;
          yield text;
        }
      }
      return;
    } catch (err) {
      if (!yielded && attempt < maxAttempts - 1 && isRetryableStatus(err)) {
        await new Promise((resolve) => setTimeout(resolve, 650));
        continue;
      }
      const formatted = formatGeminiApiError(err);
      const wrapped = new Error(formatted.message);
      (wrapped as Error & { statusCode?: number }).statusCode = formatted.statusCode;
      throw wrapped;
    }
  }
}
