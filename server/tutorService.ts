import { GoogleGenAI, ThinkingLevel, type Content } from '@google/genai';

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

export interface TutorChatInput {
  mode: TutorHelpMode;
  message: string;
  history: TutorHistoryTurn[];
  context?: TutorAssignmentContext;
}

const TUTOR_MODEL = 'gemini-4-hydrogen';
const TUTOR_FALLBACK_MODEL = 'gemini-3.1-flash-lite';

let cachedAiClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    const err = new Error(
      'AI Tutor is not configured yet because GEMINI_API_KEY is missing. Add your Gemini API key in Settings > Secrets.'
    );
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }
  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAiClient;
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
      lines.push(`- Assignment instructions:\n${context.instructions.trim().slice(0, 2500)}`);
    }
  }

  return lines.join('\n');
}

function extractReadableErrorMessage(raw: string): string {
  let current = raw.trim();
  for (let depth = 0; depth < 3; depth += 1) {
    if (!current.startsWith('{')) break;
    try {
      const parsed = JSON.parse(current) as { error?: { message?: string }; message?: string };
      const next = parsed?.error?.message ?? parsed?.message;
      if (typeof next === 'string' && next.trim()) {
        current = next.trim();
      } else {
        break;
      }
    } catch {
      break;
    }
  }
  return current.replace(/\s+/g, ' ').trim();
}

function formatGeminiError(err: unknown): { statusCode: number; message: string } {
  const anyErr = err as { status?: number; statusCode?: number; message?: string };
  const status = anyErr?.statusCode || anyErr?.status || 500;
  const rawMessage = extractReadableErrorMessage(anyErr?.message || '');

  if (status === 400 && /api[_ ]?key/i.test(rawMessage)) {
    return {
      statusCode: 400,
      message: 'Your Gemini API key appears invalid. Check your key in the Settings > Secrets panel.',
    };
  }
  if (status === 403 || /PERMISSION_DENIED/i.test(rawMessage)) {
    if (/free tier is not available/i.test(rawMessage)) {
      return {
        statusCode: 403,
        message:
          'The Gemini API free tier is disabled on this project’s API key. Set a valid Gemini API key in Settings > Secrets (or enable billing on the AI Studio project).',
      };
    }
    return {
      statusCode: 403,
      message: rawMessage
        ? `Gemini API access was denied: ${rawMessage}`
        : 'Gemini API access was denied. Verify that GEMINI_API_KEY is set and valid in Settings > Secrets.',
    };
  }
  if (status === 429 || /RESOURCE_EXHAUSTED/i.test(rawMessage)) {
    return {
      statusCode: 429,
      message:
        'Free-tier rate limit reached for a moment. Wait a few seconds and try sending your question again.',
    };
  }
  if (status === 404 || /NOT_FOUND/i.test(rawMessage)) {
    return {
      statusCode: 502,
      message: 'The tutor model is currently unavailable. Please try again in a moment.',
    };
  }
  if (status === 503 && rawMessage.includes('Settings > Secrets')) {
    return { statusCode: 503, message: rawMessage };
  }

  return {
    statusCode: status >= 400 && status < 600 ? status : 502,
    message: rawMessage || 'Could not reach the AI Tutor right now. Please try again.',
  };
}

function isRetryableError(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  return status === 500 || status === 502 || status === 503 || status === 504;
}

async function* streamOpenAiCompatible(params: {
  url: string;
  apiKey: string;
  model: string;
  systemInstruction: string;
  history: TutorHistoryTurn[];
  message: string;
  extraHeaders?: Record<string, string>;
}): AsyncGenerator<string, void, unknown> {
  const messages = [
    { role: 'system', content: params.systemInstruction },
    ...params.history
      .slice(-16)
      .filter((t) => (t.role === 'user' || t.role === 'model') && t.text.trim().length > 0)
      .map((t) => ({
        role: t.role === 'model' ? 'assistant' : 'user',
        content: t.text.slice(0, 4000),
      })),
    { role: 'user', content: params.message.trim().slice(0, 4000) },
  ];

  const response = await fetch(params.url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.apiKey}`,
      ...(params.extraHeaders ?? {}),
    },
    body: JSON.stringify({
      model: params.model,
      messages,
      stream: true,
    }),
  });

  if (!response.ok || !response.body) {
    const errText = await response.text().catch(() => '');
    const err = new Error(extractReadableErrorMessage(errText) || `Upstream error (${response.status})`);
    (err as Error & { statusCode?: number }).statusCode = response.status;
    throw err;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const parsed = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: string } }>;
        };
        const delta = parsed.choices?.[0]?.delta?.content;
        if (typeof delta === 'string' && delta.length > 0) {
          yield delta;
        }
      } catch {
        // Ignore malformed SSE fragment
      }
    }
  }
}

export async function* streamTutorReply(input: TutorChatInput): AsyncGenerator<string, void, unknown> {
  const systemInstruction = buildSystemInstruction(input.mode, input.context);
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();

  const tryAlternativeCloudProviders = async function* (): AsyncGenerator<string, boolean, unknown> {
    if (groqKey) {
      yield* streamOpenAiCompatible({
        url: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: groqKey,
        model: 'llama-3.3-70b-versatile',
        systemInstruction,
        history: input.history,
        message: input.message,
      });
      return true;
    }
    if (openRouterKey) {
      yield* streamOpenAiCompatible({
        url: 'https://openrouter.ai/api/v1/chat/completions',
        apiKey: openRouterKey,
        model: 'meta-llama/llama-3.3-70b-instruct:free',
        systemInstruction,
        history: input.history,
        message: input.message,
        extraHeaders: {
          'X-Title': 'Tarp AI Tutor',
        },
      });
      return true;
    }
    return false;
  };

  let ai: GoogleGenAI;
  try {
    ai = getAiClient();
  } catch (err) {
    if (groqKey || openRouterKey) {
      yield* tryAlternativeCloudProviders();
      return;
    }
    throw err;
  }

  const contents: Content[] = input.history
    .slice(-16)
    .filter((turn) => (turn.role === 'user' || turn.role === 'model') && turn.text.trim().length > 0)
    .map((turn) => ({
      role: turn.role,
      parts: [{ text: turn.text.slice(0, 4000) }],
    }));

  contents.push({
    role: 'user',
    parts: [{ text: input.message.trim().slice(0, 4000) }],
  });

  const modelsToTry = [TUTOR_MODEL, TUTOR_FALLBACK_MODEL];
  let lastError: unknown;

  for (let mIdx = 0; mIdx < modelsToTry.length; mIdx += 1) {
    const model = modelsToTry[mIdx];
    const isLastModel = mIdx === modelsToTry.length - 1;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      let yieldedAny = false;
      try {
        const stream = await ai.models.generateContentStream({
          model,
          contents,
          config: {
            systemInstruction,
            ...(model === TUTOR_MODEL
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
          },
        });

        for await (const chunk of stream) {
          if (chunk.text) {
            yieldedAny = true;
            yield chunk.text;
          }
        }
        return;
      } catch (err) {
        lastError = err;
        const status = (err as { status?: number })?.status;
        if (!yieldedAny && attempt < 2 && isRetryableError(err)) {
          await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
          continue;
        }
        if (!yieldedAny && !isLastModel && (status === 403 || status === 404)) {
          break;
        }
        if (!yieldedAny && (groqKey || openRouterKey)) {
          yield* tryAlternativeCloudProviders();
          return;
        }
        const formatted = formatGeminiError(err);
        const wrapped = new Error(formatted.message);
        (wrapped as Error & { statusCode?: number }).statusCode = formatted.statusCode;
        throw wrapped;
      }
    }
  }

  if (groqKey || openRouterKey) {
    yield* tryAlternativeCloudProviders();
    return;
  }

  const formatted = formatGeminiError(lastError);
  const wrapped = new Error(formatted.message);
  (wrapped as Error & { statusCode?: number }).statusCode = formatted.statusCode;
  throw wrapped;
}
