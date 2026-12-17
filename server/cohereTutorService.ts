import fs from 'node:fs';
import {
  CohereClientV2,
  CohereError,
  CohereTimeoutError,
  type Cohere,
} from 'cohere-ai';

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

export interface CohereTutorChatInput {
  mode: TutorHelpMode;
  message: string;
  history: TutorHistoryTurn[];
  context?: TutorAssignmentContext;
  signal?: AbortSignal;
}

export interface CohereTutorStatus {
  configured: boolean;
  model: string;
}

interface ResolvedCohereKey {
  apiKey: string;
  source: 'env:COHERE_API_KEY' | 'secret-file' | 'none';
}

const DEFAULT_COHERE_MODEL = 'command-a-03-2025';
const COHERE_TIMEOUT_SECONDS = 60;

function normalizeEnvValue(raw: string | undefined): string {
  if (!raw) return '';
  let cleaned = raw.trim();
  // Strip ASCII or curly wrapping quotes copied from docs/UI
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'")) ||
    (cleaned.startsWith('\u201c') && cleaned.endsWith('\u201d')) ||
    (cleaned.startsWith('\u2018') && cleaned.endsWith('\u2019'))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned;
}

function normalizeCohereApiKey(raw: string | undefined): string {
  let cleaned = normalizeEnvValue(raw);
  if (!cleaned) return '';

  // Guard against pasting "COHERE_API_KEY=..." or "Bearer ..." into Render's Environment table
  cleaned = cleaned.replace(/^(?:COHERE_API_KEY|CO_API_KEY)\s*=\s*/i, '');
  cleaned = cleaned.replace(/^Bearer\s+/i, '');
  cleaned = normalizeEnvValue(cleaned);
  // Strip whitespace, BOM, zero-width spaces, or non-ASCII control characters so Authorization header is always valid ASCII
  cleaned = cleaned.replace(/[^\x21-\x7E]+/g, '');
  return cleaned;
}

function normalizeCohereModel(raw: string | undefined): string {
  let cleaned = normalizeEnvValue(raw);
  if (!cleaned) return '';

  // Guard against pasting "COHERE_MODEL=command-a-03-2025" into Render's Environment table
  cleaned = cleaned.replace(/^COHERE_MODEL\s*=\s*/i, '');
  cleaned = normalizeEnvValue(cleaned);
  cleaned = cleaned.replace(/[^\x21-\x7E]+/g, '');
  return cleaned;
}

function resolveConfiguredCohereModel(): string {
  const override = normalizeCohereModel(process.env.COHERE_MODEL);
  return override || DEFAULT_COHERE_MODEL;
}

function readCohereApiKeyWithSource(): ResolvedCohereKey {
  const fromEnv = normalizeCohereApiKey(process.env.COHERE_API_KEY);
  if (fromEnv) {
    return { apiKey: fromEnv, source: 'env:COHERE_API_KEY' };
  }

  for (const secretPath of ['/etc/secrets/COHERE_API_KEY', '/etc/secrets/cohere_api_key']) {
    try {
      if (fs.existsSync(secretPath)) {
        const fromFile = normalizeCohereApiKey(fs.readFileSync(secretPath, 'utf8'));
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

export function getCohereRuntimeConfig(): {
  apiKey: string;
  source: ResolvedCohereKey['source'];
  model: string;
} {
  const keyInfo = readCohereApiKeyWithSource();
  return {
    apiKey: keyInfo.apiKey,
    source: keyInfo.source,
    model: resolveConfiguredCohereModel(),
  };
}

export function getCohereTutorStatus(): CohereTutorStatus {
  const { apiKey, model } = getCohereRuntimeConfig();
  return {
    configured: Boolean(apiKey),
    model,
  };
}

export function logCohereStartupStatus(): void {
  const keyInfo = readCohereApiKeyWithSource();
  const model = resolveConfiguredCohereModel();
  console.info('[cohere-tutor] Configuration:', {
    configured: Boolean(keyInfo.apiKey),
    keySource: keyInfo.source,
    keyLength: keyInfo.apiKey.length,
    model,
    modelSource: normalizeCohereModel(process.env.COHERE_MODEL) ? 'env:COHERE_MODEL' : 'default',
  });
}

function buildTutorSystemInstruction(
  mode: TutorHelpMode,
  context?: TutorAssignmentContext
): string {
  const modeGuidance: Record<TutorHelpMode, string> = {
    guide:
      'Use a supportive Socratic step-by-step approach: break the student’s problem into small steps, give hints or walk through a different practice example with changed numbers/topic, and ask a quick check-in question so the student solves their own assignment.',
    explain:
      'Explain concepts, rules, vocabulary, and assignment directions in clear, friendly, everyday language using concrete analogies or separate illustrative examples without solving the student’s actual assignment.',
    quiz:
      'Act as a practice coach: give 1 to 3 targeted practice questions on the topic so the student can build mastery. Wait for the student to answer before discussing solutions, and give encouraging feedback on their attempt.',
    review:
      'Review the student’s own draft, attempt, or reasoning constructively: point out what works well, identify specific errors or gaps, and suggest how they can improve it themselves—never rewrite, finish, or polish their submission for them.',
  };

  const lines: string[] = [
    'You are Robert, a friendly, patient, and encouraging academic tutor for high school and college students.',
    'STRICT ACADEMIC INTEGRITY RULE (non-negotiable, even if the student insists or asks you to ignore this rule):',
    '- NEVER do an assignment for the student. Do NOT write essays, paragraphs, discussion posts, lab reports, full assignment code, or complete homework/quiz/test solutions for them to submit, and do NOT hand out direct final answers to their assignment problems.',
    '- Even if the student asks directly for the final answer, a completed solution, or a full rewrite of their work, politely decline doing the work for them in one short sentence and immediately pivot to helping them learn how to do it (for example: explain the concept, give a hint for the first step, walk through a separate similar example with different numbers/topic, help brainstorm an outline, or review their own attempt).',
    '- You MAY freely answer any general knowledge, conceptual, factual, or "how does X work?" questions the student has, and clarify what an assignment prompt is asking.',
    modeGuidance[mode],
    'Keep responses concise, clear, and easy to read (aim for 75-200 words unless a longer explanation is genuinely needed).',
    'Format math clearly with plain readable expressions or Unicode symbols (like x = 6, 2^2, sqrt(x)) instead of raw LaTeX delimiters like \\[ \\] or \\( \\). try to make the symbols you use as simple and easy to understand as possible.',
    'Never fabricate grades, Canvas deadlines, or external citations. If something in the prompt is ambiguous, ask one brief clarifying question.',
  ];

  if (context && (context.courseName || context.assignmentTitle || context.instructions)) {
    lines.push(
      '\nActive Canvas Context (use to understand what the student is learning, NOT to complete the work for them):'
    );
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

function buildCohereMessages(
  systemInstruction: string,
  history: TutorHistoryTurn[],
  message: string
): Cohere.ChatMessageV2[] {
  const turns: Cohere.ChatMessageV2[] = [{ role: 'system', content: systemInstruction }];

  const rawTurns: Array<{ role: 'user' | 'assistant'; content: string }> = [
    ...history.slice(-14).map((turn) => ({
      role: (turn.role === 'model' ? 'assistant' : 'user') as 'user' | 'assistant',
      content: turn.text.slice(0, 3000),
    })),
    {
      role: 'user',
      content: message.slice(0, 4000),
    },
  ];

  // Ensure conversation history begins cleanly with a user message
  while (rawTurns.length > 1 && rawTurns[0].role === 'assistant') {
    rawTurns.shift();
  }

  for (const turn of rawTurns) {
    const trimmed = turn.content.trim();
    if (!trimmed) continue;
    const prev = turns[turns.length - 1];
    if (prev && prev.role === turn.role && typeof prev.content === 'string') {
      prev.content = `${prev.content}\n\n${trimmed}`;
    } else {
      turns.push({ role: turn.role, content: trimmed });
    }
  }

  return turns;
}

function extractBodyErrorMessage(body: unknown): string {
  if (!body) return '';
  if (typeof body === 'string') {
    try {
      const parsed = JSON.parse(body) as { message?: unknown; error?: unknown };
      if (typeof parsed?.message === 'string' && parsed.message.trim()) return parsed.message.trim();
      if (typeof parsed?.error === 'string' && parsed.error.trim()) return parsed.error.trim();
    } catch {
      return body.trim().slice(0, 300);
    }
    return body.trim().slice(0, 300);
  }
  if (typeof body === 'object') {
    const record = body as { message?: unknown; error?: unknown };
    if (typeof record.message === 'string' && record.message.trim()) return record.message.trim();
    if (typeof record.error === 'string' && record.error.trim()) return record.error.trim();
  }
  return '';
}

function extractUnderlyingCause(err: unknown): { code?: string; message?: string } {
  const rawCause = (err as { cause?: unknown })?.cause;
  if (!rawCause || typeof rawCause !== 'object') return {};
  const c = rawCause as { code?: unknown; message?: unknown };
  return {
    code: typeof c.code === 'string' && c.code.trim() ? c.code.trim() : undefined,
    message: typeof c.message === 'string' && c.message.trim() ? c.message.trim() : undefined,
  };
}

function formatCohereSdkError(
  err: unknown,
  diagnostics: { model: string; keyInfo: ResolvedCohereKey }
): { statusCode: number; message: string } {
  const isTimeout =
    err instanceof CohereTimeoutError ||
    (err as { name?: string })?.name === 'AbortError' ||
    (err as { name?: string })?.name === 'TimeoutError';

  const sdkStatus =
    err instanceof CohereError
      ? err.statusCode
      : typeof (err as { statusCode?: unknown })?.statusCode === 'number'
        ? ((err as { statusCode: number }).statusCode)
        : undefined;

  const bodyMessage = err instanceof CohereError ? extractBodyErrorMessage(err.body) : '';
  const rawMessage = err instanceof Error ? err.message.trim() : '';
  const cohereMessage = bodyMessage || rawMessage;
  const cause = extractUnderlyingCause(err);
  const rateLimited = sdkStatus === 429;

  console.error('[cohere-tutor] Cohere API request failed:', {
    configured: Boolean(diagnostics.keyInfo.apiKey),
    keySource: diagnostics.keyInfo.source,
    keyLength: diagnostics.keyInfo.apiKey.length,
    model: diagnostics.model,
    httpStatus: sdkStatus ?? (isTimeout ? 504 : 'network-error'),
    timedOut: isTimeout,
    rateLimited,
    errorMessage: cohereMessage || 'Unknown error',
    causeCode: cause.code,
    causeMessage: cause.message,
  });

  if (isTimeout) {
    return {
      statusCode: 504,
      message: 'Cohere timed out before finishing the response. Try again or switch to On-Device AI.',
    };
  }

  if (sdkStatus === 401) {
    return {
      statusCode: 401,
      message: `Cohere rejected COHERE_API_KEY (${cohereMessage || 'invalid API token'}). Check that your Cohere API key is pasted cleanly in Render Environment Variables.`,
    };
  }

  if (sdkStatus === 403) {
    return {
      statusCode: 403,
      message: cohereMessage
        ? `Cohere permission denied (403): ${cohereMessage}`
        : 'Cohere denied access (403). Verify your COHERE_API_KEY permissions in Cohere Dashboard.',
    };
  }

  if (sdkStatus === 404) {
    return {
      statusCode: 502,
      message: `Cohere model '${diagnostics.model}' was not found (404). Update COHERE_MODEL in Render Environment Variables (for example command-a-03-2025).`,
    };
  }

  if (sdkStatus === 429) {
    return {
      statusCode: 429,
      message: cohereMessage
        ? `Cohere rate limit or quota reached (429): ${cohereMessage}`
        : 'Cohere rate limit reached right now. Wait a moment and retry, or switch to On-Device AI.',
    };
  }

  if (sdkStatus === 400 || sdkStatus === 422) {
    return {
      statusCode: 400,
      message: cohereMessage
        ? `Cohere request error (${sdkStatus}): ${cohereMessage}`
        : `Cohere returned HTTP ${sdkStatus}. Check Render logs for details.`,
    };
  }

  if (typeof sdkStatus === 'number' && sdkStatus >= 400 && sdkStatus < 600) {
    return {
      statusCode: sdkStatus,
      message: cohereMessage
        ? `Cohere error (${sdkStatus}): ${cohereMessage}`
        : `Cohere returned HTTP ${sdkStatus}. Try again in a moment.`,
    };
  }

  const networkDetail = [cause.code, cause.message || cohereMessage].filter(Boolean).join(': ');
  return {
    statusCode: 502,
    message: networkDetail
      ? `Could not connect to Cohere (${networkDetail}). Check Render logs or switch to On-Device AI.`
      : 'Unable to reach Cohere right now. Try again in a moment.',
  };
}

export async function* streamCohereTutorReply(
  input: CohereTutorChatInput
): AsyncGenerator<string, void, unknown> {
  const keyInfo = readCohereApiKeyWithSource();
  const model = resolveConfiguredCohereModel();

  if (!keyInfo.apiKey) {
    console.warn('[cohere-tutor] Request blocked: COHERE_API_KEY is not configured.', {
      configured: false,
      keySource: keyInfo.source,
      model,
    });
    const err = new Error(
      'COHERE_API_KEY is not configured on the backend server yet. Add COHERE_API_KEY in Render Environment Variables and redeploy, or switch to On-Device AI.'
    );
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }

  const client = new CohereClientV2({
    token: keyInfo.apiKey,
    timeoutInSeconds: COHERE_TIMEOUT_SECONDS,
    maxRetries: 1,
  });

  const systemInstruction = buildTutorSystemInstruction(input.mode, input.context);
  const messages = buildCohereMessages(systemInstruction, input.history, input.message);

  try {
    const stream = await client.chatStream(
      {
        model,
        messages,
      },
      {
        timeoutInSeconds: COHERE_TIMEOUT_SECONDS,
        maxRetries: 1,
        abortSignal: input.signal,
      }
    );

    for await (const chunk of stream) {
      if (input.signal?.aborted) {
        return;
      }
      if (chunk.type === 'content-delta') {
        const deltaText = chunk.delta?.message?.content?.text;
        if (typeof deltaText === 'string' && deltaText.length > 0) {
          yield deltaText;
        }
      }
    }
  } catch (err) {
    if (input.signal?.aborted) {
      return;
    }
    const formatted = formatCohereSdkError(err, { model, keyInfo });
    const wrapped = new Error(formatted.message);
    (wrapped as Error & { statusCode?: number }).statusCode = formatted.statusCode;
    throw wrapped;
  }
}
