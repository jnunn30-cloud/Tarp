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

interface ResolvedApiKey {
  apiKey: string;
  source: 'env:GEMINI_API_KEY' | 'env:GOOGLE_API_KEY' | 'secret-file' | 'none';
}

interface ParsedGoogleApiError {
  httpStatus: number;
  googleStatus: string;
  googleMessage: string;
  reasons: string[];
  errorName: string;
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

function normalizeApiKeyValue(raw: string | undefined): string {
  let cleaned = normalizeEnvValue(raw);
  if (!cleaned) return '';

  // Guard against pasting "GEMINI_API_KEY=AIza..." or "Bearer AIza..." into Render's value field
  cleaned = cleaned.replace(/^(?:GEMINI_API_KEY|GOOGLE_API_KEY)\s*=\s*/i, '');
  cleaned = cleaned.replace(/^Bearer\s+/i, '');
  cleaned = normalizeEnvValue(cleaned);

  // Google AI Studio keys never contain whitespace or line breaks
  cleaned = cleaned.replace(/[\r\n\s]+/g, '');
  return cleaned;
}

function resolveConfiguredModel(): string {
  const override = normalizeEnvValue(process.env.GEMINI_MODEL);
  return override || DEFAULT_GEMINI_MODEL;
}

function readGeminiApiKeyWithSource(): ResolvedApiKey {
  const fromGeminiEnv = normalizeApiKeyValue(process.env.GEMINI_API_KEY);
  if (fromGeminiEnv) {
    return { apiKey: fromGeminiEnv, source: 'env:GEMINI_API_KEY' };
  }

  const fromGoogleEnv = normalizeApiKeyValue(process.env.GOOGLE_API_KEY);
  if (fromGoogleEnv) {
    return { apiKey: fromGoogleEnv, source: 'env:GOOGLE_API_KEY' };
  }

  for (const secretPath of ['/etc/secrets/GEMINI_API_KEY', '/etc/secrets/gemini_api_key']) {
    try {
      if (fs.existsSync(secretPath)) {
        const fromFile = normalizeApiKeyValue(fs.readFileSync(secretPath, 'utf8'));
        if (fromFile) {
          return { apiKey: fromFile, source: 'secret-file' };
        }
      }
    } catch {
      // Ignore unreadable secret paths
    }
  }

  return { apiKey: '', source: 'none' };
}

export function getGeminiTutorStatus(): GeminiTutorStatus {
  const { apiKey } = readGeminiApiKeyWithSource();
  return {
    configured: Boolean(apiKey),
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

function buildAlternatingContents(history: TutorHistoryTurn[], message: string): Content[] {
  const turns: Array<{ role: 'user' | 'model'; text: string }> = [
    ...history.slice(-14).map((turn) => ({
      role: turn.role,
      text: turn.text.slice(0, 3000),
    })),
    {
      role: 'user',
      text: message.slice(0, 4000),
    },
  ];

  // Ensure Gemini Developer API receives a conversation starting with 'user' and alternating roles
  while (turns.length > 1 && turns[0].role === 'model') {
    turns.shift();
  }

  const normalized: Content[] = [];
  for (const turn of turns) {
    const trimmed = turn.text.trim();
    if (!trimmed) continue;
    const prev = normalized[normalized.length - 1];
    if (prev && prev.role === turn.role && prev.parts?.[0] && 'text' in prev.parts[0]) {
      prev.parts[0].text = `${prev.parts[0].text}\n\n${trimmed}`;
    } else {
      normalized.push({
        role: turn.role,
        parts: [{ text: trimmed }],
      });
    }
  }

  return normalized;
}

function extractGoogleErrorFields(
  raw: string,
  state: { httpStatus: number; googleStatus: string; googleMessage: string; reasons: string[] },
  depth = 0
): void {
  if (!raw || depth > 3) return;
  const jsonStart = raw.indexOf('{');
  if (jsonStart === -1) return;

  try {
    const parsed = JSON.parse(raw.slice(jsonStart)) as {
      error?: {
        code?: unknown;
        status?: unknown;
        message?: unknown;
        details?: Array<{ reason?: unknown }>;
      };
    };
    const errObj = parsed?.error;
    if (!errObj) return;

    if (typeof errObj.code === 'number') {
      state.httpStatus = errObj.code;
    }
    if (typeof errObj.status === 'string' && errObj.status.trim()) {
      state.googleStatus = errObj.status.trim();
    }
    if (Array.isArray(errObj.details)) {
      for (const detail of errObj.details) {
        if (detail && typeof detail.reason === 'string' && detail.reason.trim()) {
          state.reasons.push(detail.reason.trim());
        }
      }
    }
    if (typeof errObj.message === 'string' && errObj.message.trim()) {
      const innerMsg = errObj.message.trim();
      state.googleMessage = innerMsg;
      if (innerMsg.includes('{')) {
        extractGoogleErrorFields(innerMsg, state, depth + 1);
      }
    }
  } catch {
    // Keep existing fallback values
  }
}

function parseGoogleApiError(err: unknown): ParsedGoogleApiError {
  const anyErr = err as {
    status?: unknown;
    statusCode?: unknown;
    message?: unknown;
    name?: unknown;
  };

  const errorName = typeof anyErr?.name === 'string' ? anyErr.name : 'Error';
  const rawMessage = typeof anyErr?.message === 'string' ? anyErr.message.trim() : '';

  const state = {
    httpStatus:
      typeof anyErr?.statusCode === 'number'
        ? anyErr.statusCode
        : typeof anyErr?.status === 'number'
          ? anyErr.status
          : 502,
    googleStatus: '',
    googleMessage: rawMessage,
    reasons: [] as string[],
  };

  if (rawMessage) {
    extractGoogleErrorFields(rawMessage, state);
  }

  return {
    httpStatus: state.httpStatus,
    googleStatus: state.googleStatus,
    googleMessage: state.googleMessage,
    reasons: Array.from(new Set(state.reasons)),
    errorName,
  };
}

function formatGeminiApiError(
  err: unknown,
  diagnostics: { model: string; keyInfo: ResolvedApiKey }
): { statusCode: number; message: string } {
  const parsed = parseGoogleApiError(err);
  const { httpStatus, googleStatus, googleMessage, reasons, errorName } = parsed;

  console.error('[gemini-tutor] Gemini Developer API error:', {
    model: diagnostics.model,
    apiMode: 'gemini-developer-api',
    keySource: diagnostics.keyInfo.source,
    keyLength: diagnostics.keyInfo.apiKey.length,
    startsWithAIza: diagnostics.keyInfo.apiKey.startsWith('AIza'),
    httpStatus,
    googleStatus: googleStatus || undefined,
    reasons: reasons.length > 0 ? reasons : undefined,
    message: googleMessage || errorName,
  });

  const combinedUpper = `${googleStatus} ${reasons.join(' ')} ${googleMessage}`.toUpperCase();

  if (errorName === 'AbortError' || errorName === 'TimeoutError' || httpStatus === 408) {
    return {
      statusCode: 504,
      message: 'Gemini took too long to respond. Try again or switch to On-Device AI.',
    };
  }

  if (
    reasons.includes('API_KEY_HTTP_REFERRER_BLOCKED') ||
    reasons.includes('API_KEY_IP_ADDRESS_BLOCKED') ||
    reasons.includes('API_KEY_SERVICE_BLOCKED') ||
    combinedUpper.includes('HTTP_REFERRER_BLOCKED') ||
    combinedUpper.includes('REFERER <EMPTY>') ||
    combinedUpper.includes('IP_ADDRESS_BLOCKED') ||
    combinedUpper.includes('API_KEY_SERVICE_BLOCKED')
  ) {
    return {
      statusCode: 403,
      message:
        'Your Gemini API key has referrer, IP, or API restrictions that block requests from Render. In Google Cloud / AI Studio key settings, set Application restrictions to None (or allow the Generative Language API).',
    };
  }

  if (
    reasons.includes('SERVICE_DISABLED') ||
    combinedUpper.includes('SERVICE_DISABLED') ||
    combinedUpper.includes('HAS NOT BEEN USED IN PROJECT') ||
    combinedUpper.includes('IT IS DISABLED')
  ) {
    return {
      statusCode: 403,
      message:
        'The Generative Language API is disabled on the Google project for this key. Enable generativelanguage.googleapis.com or create an API key in Google AI Studio with the Gemini API enabled.',
    };
  }

  if (
    combinedUpper.includes('FREE TIER IS NOT AVAILABLE') ||
    (httpStatus === 403 && combinedUpper.includes('BILLING'))
  ) {
    return {
      statusCode: 403,
      message: `Google denied this Gemini request: ${googleMessage}`,
    };
  }

  if (
    reasons.includes('API_KEY_INVALID') ||
    combinedUpper.includes('API_KEY_INVALID') ||
    combinedUpper.includes('API KEY NOT VALID') ||
    combinedUpper.includes('API KEYS ARE NOT SUPPORTED') ||
    httpStatus === 401 ||
    googleStatus === 'UNAUTHENTICATED'
  ) {
    return {
      statusCode: httpStatus === 401 ? 401 : 400,
      message:
        `Google rejected GEMINI_API_KEY (${googleMessage || 'API key not valid'}). Check that the full AIza... key from Google AI Studio is pasted cleanly in Render's Environment Variables.`,
    };
  }

  if (httpStatus === 403 || googleStatus === 'PERMISSION_DENIED') {
    return {
      statusCode: 403,
      message: googleMessage
        ? `Gemini permission denied (403): ${googleMessage}`
        : 'Gemini denied access (403). Check your Render logs for Google’s error details.',
    };
  }

  if (httpStatus === 404 || googleStatus === 'NOT_FOUND') {
    return {
      statusCode: 502,
      message: `Gemini model '${diagnostics.model}' was not found (404). Update GEMINI_MODEL in Render Environment Variables (for example gemini-2.5-flash or gemini-4-hydrogen).`,
    };
  }

  if (httpStatus === 429 || googleStatus === 'RESOURCE_EXHAUSTED') {
    return {
      statusCode: 429,
      message: googleMessage
        ? `Gemini rate limit or quota reached (429): ${googleMessage}`
        : 'Gemini rate limit or quota reached right now. Wait a moment and retry, or switch to On-Device AI.',
    };
  }

  if (httpStatus === 400 || googleStatus === 'INVALID_ARGUMENT') {
    return {
      statusCode: 400,
      message: googleMessage
        ? `Gemini request error (400): ${googleMessage}`
        : 'Gemini returned 400 Invalid Argument. Check Render logs for details.',
    };
  }

  return {
    statusCode: httpStatus >= 400 && httpStatus < 600 ? httpStatus : 502,
    message: googleMessage
      ? `Gemini error (${httpStatus}): ${googleMessage}`
      : 'Gemini is temporarily unavailable. Try again in a moment or switch to On-Device AI.',
  };
}

function isRetryableStatus(err: unknown): boolean {
  const parsed = parseGoogleApiError(err);
  return parsed.httpStatus === 429 || parsed.httpStatus >= 500;
}

export async function* streamGeminiTutorReply(
  input: GeminiTutorChatInput
): AsyncGenerator<string, void, unknown> {
  const keyInfo = readGeminiApiKeyWithSource();
  if (!keyInfo.apiKey) {
    console.warn('[gemini-tutor] GEMINI_API_KEY is missing from environment variables.');
    const err = new Error(
      'GEMINI_API_KEY is not configured on the backend server yet. Add GEMINI_API_KEY in Render Environment Variables and redeploy, or switch to On-Device AI.'
    );
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }

  // Explicitly target the Gemini Developer API (generativelanguage.googleapis.com)
  // so GOOGLE_GENAI_USE_VERTEXAI cannot accidentally divert AI Studio API keys to Vertex AI.
  const ai = new GoogleGenAI({
    apiKey: keyInfo.apiKey,
    vertexai: false,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const model = resolveConfiguredModel();
  const systemInstruction = buildSystemInstruction(input.mode, input.context);
  const contents = buildAlternatingContents(input.history, input.message);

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
      const formatted = formatGeminiApiError(err, { model, keyInfo });
      const wrapped = new Error(formatted.message);
      (wrapped as Error & { statusCode?: number }).statusCode = formatted.statusCode;
      throw wrapped;
    }
  }
}
