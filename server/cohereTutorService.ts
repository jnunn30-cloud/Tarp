import fs from 'node:fs';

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

function buildTutorSystemInstruction(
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
    'Keep responses concise, clear, and easy to read (aim for 75-200 words unless a longer breakdown is genuinely needed).',
    'Format math clearly with plain readable expressions or Unicode symbols (like x = 6, 2^2, sqrt(x)) instead of raw LaTeX delimiters like \\[ \\] or \\( \\). try to make the symbols you use as simple and easy to understand as possible',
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

interface CohereMessageItem {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

const COHERE_CHAT_URL = 'https://api.cohere.com/v2/chat';
const DEFAULT_COHERE_MODEL = 'command-a-03-2025';
const COHERE_REQUEST_TIMEOUT_MS = 60_000;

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

function normalizeCohereApiKey(raw: string | undefined): string {
  let cleaned = normalizeEnvValue(raw);
  if (!cleaned) return '';

  // Guard against pasting "COHERE_API_KEY=..." or "Bearer ..." into Render's Environment table
  cleaned = cleaned.replace(/^COHERE_API_KEY\s*=\s*/i, '');
  cleaned = cleaned.replace(/^Bearer\s+/i, '');
  cleaned = normalizeEnvValue(cleaned);
  cleaned = cleaned.replace(/[\r\n\s]+/g, '');
  return cleaned;
}

function resolveConfiguredCohereModel(): string {
  const override = normalizeEnvValue(process.env.COHERE_MODEL);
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

export function getCohereTutorStatus(): CohereTutorStatus {
  const { apiKey } = readCohereApiKeyWithSource();
  return {
    configured: Boolean(apiKey),
    model: resolveConfiguredCohereModel(),
  };
}

function buildCohereMessages(
  systemInstruction: string,
  history: TutorHistoryTurn[],
  message: string
): CohereMessageItem[] {
  const turns: CohereMessageItem[] = [{ role: 'system', content: systemInstruction }];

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

  // Drop leading assistant turns if any so conversation turns begin cleanly with user
  while (rawTurns.length > 1 && rawTurns[0].role === 'assistant') {
    rawTurns.shift();
  }

  for (const turn of rawTurns) {
    const trimmed = turn.content.trim();
    if (!trimmed) continue;
    const prev = turns[turns.length - 1];
    if (prev && prev.role === turn.role) {
      prev.content = `${prev.content}\n\n${trimmed}`;
    } else {
      turns.push({ role: turn.role, content: trimmed });
    }
  }

  return turns;
}

function parseCohereErrorMessage(rawText: string): string {
  if (!rawText) return '';
  try {
    const parsed = JSON.parse(rawText) as { message?: unknown; error?: unknown };
    if (typeof parsed?.message === 'string' && parsed.message.trim()) {
      return parsed.message.trim();
    }
    if (typeof parsed?.error === 'string' && parsed.error.trim()) {
      return parsed.error.trim();
    }
  } catch {
    // Plain-text body fallback
  }
  return rawText.trim().slice(0, 300);
}

function formatCohereHttpError(
  status: number,
  rawBody: string,
  diagnostics: { model: string; keyInfo: ResolvedCohereKey }
): { statusCode: number; message: string } {
  const cohereMessage = parseCohereErrorMessage(rawBody);
  console.error('[cohere-tutor] Cohere API error:', {
    model: diagnostics.model,
    keySource: diagnostics.keyInfo.source,
    keyLength: diagnostics.keyInfo.apiKey.length,
    httpStatus: status,
    message: cohereMessage || `HTTP ${status}`,
  });

  if (status === 401) {
    return {
      statusCode: 401,
      message: `Cohere rejected COHERE_API_KEY (${cohereMessage || 'invalid API key'}). Check that your Cohere API key is pasted cleanly in Render's Environment Variables.`,
    };
  }

  if (status === 403) {
    return {
      statusCode: 403,
      message: cohereMessage
        ? `Cohere permission denied (403): ${cohereMessage}`
        : 'Cohere denied access (403). Verify your COHERE_API_KEY permissions in Cohere Dashboard.',
    };
  }

  if (status === 404) {
    return {
      statusCode: 502,
      message: `Cohere model '${diagnostics.model}' was not found (404). Update COHERE_MODEL in Render Environment Variables if needed.`,
    };
  }

  if (status === 429) {
    return {
      statusCode: 429,
      message: cohereMessage
        ? `Cohere rate limit or quota reached (429): ${cohereMessage}`
        : 'Cohere rate limit reached right now. Wait a moment and retry, or switch engines.',
    };
  }

  if (status === 400 || status === 422) {
    return {
      statusCode: 400,
      message: cohereMessage
        ? `Cohere request error (${status}): ${cohereMessage}`
        : `Cohere returned HTTP ${status}. Check Render logs for details.`,
    };
  }

  return {
    statusCode: status >= 400 && status < 600 ? status : 502,
    message: cohereMessage
      ? `Cohere error (${status}): ${cohereMessage}`
      : 'Cohere is temporarily unavailable. Try again in a moment or switch engines.',
  };
}

export async function* streamCohereTutorReply(
  input: CohereTutorChatInput
): AsyncGenerator<string, void, unknown> {
  const keyInfo = readCohereApiKeyWithSource();
  if (!keyInfo.apiKey) {
    console.warn('[cohere-tutor] COHERE_API_KEY is missing from environment variables.');
    const err = new Error(
      'COHERE_API_KEY is not configured on the backend server yet. Add COHERE_API_KEY in Render Environment Variables and redeploy, or switch to On-Device AI.'
    );
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }

  const model = resolveConfiguredCohereModel();
  const systemInstruction = buildTutorSystemInstruction(input.mode, input.context);
  const messages = buildCohereMessages(systemInstruction, input.history, input.message);

  const maxAttempts = 2;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(new Error('Cohere timeout')), COHERE_REQUEST_TIMEOUT_MS);

    const onExternalAbort = () => controller.abort();
    if (input.signal) {
      if (input.signal.aborted) {
        clearTimeout(timeoutId);
        return;
      }
      input.signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    let yielded = false;
    try {
      const response = await fetch(COHERE_CHAT_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${keyInfo.apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          stream: true,
          messages,
        }),
      });

      if (!response.ok) {
        const errorBody = await response.text().catch(() => '');
        if ((response.status === 429 || response.status >= 500) && attempt < maxAttempts - 1) {
          await new Promise((resolve) => setTimeout(resolve, 650));
          continue;
        }
        const formatted = formatCohereHttpError(response.status, errorBody, { model, keyInfo });
        const wrapped = new Error(formatted.message);
        (wrapped as Error & { statusCode?: number }).statusCode = formatted.statusCode;
        throw wrapped;
      }

      if (!response.body) {
        throw new Error('No response stream received from Cohere.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const blocks = buffer.split(/\r?\n\r?\n/);
        buffer = blocks.pop() ?? '';

        for (const block of blocks) {
          const lines = block.split(/\r?\n/);
          for (const line of lines) {
            if (!line.startsWith('data:')) continue;
            const rawJson = line.slice(5).trim();
            if (!rawJson || rawJson === '[DONE]') continue;

            let event: {
              type?: string;
              delta?: {
                message?: {
                  content?: {
                    text?: string;
                  };
                };
              };
              message?: string;
            } | null = null;

            try {
              event = JSON.parse(rawJson);
            } catch {
              continue;
            }

            if (event?.type === 'content-delta') {
              const deltaText = event.delta?.message?.content?.text;
              if (typeof deltaText === 'string' && deltaText.length > 0) {
                yielded = true;
                yield deltaText;
              }
            }
          }
        }
      }

      return;
    } catch (err) {
      if (input.signal?.aborted) {
        return;
      }
      const isAbortOrTimeout =
        (err as { name?: string })?.name === 'AbortError' ||
        (err as Error)?.message === 'Cohere timeout';
      if (isAbortOrTimeout) {
        const timeoutErr = new Error(
          'Cohere took too long to respond. Try again or switch to another engine.'
        );
        (timeoutErr as Error & { statusCode?: number }).statusCode = 504;
        throw timeoutErr;
      }

      const statusCode = (err as { statusCode?: number })?.statusCode;
      if (!yielded && attempt < maxAttempts - 1 && (statusCode === undefined || statusCode >= 500 || statusCode === 429)) {
        await new Promise((resolve) => setTimeout(resolve, 650));
        continue;
      }

      if (statusCode !== undefined) {
        throw err;
      }

      console.error('[cohere-tutor] Unexpected request error:', {
        model,
        keySource: keyInfo.source,
        message: err instanceof Error ? err.message : 'Unknown error',
      });
      const wrapped = new Error('Unable to reach Cohere right now. Try again in a moment.');
      (wrapped as Error & { statusCode?: number }).statusCode = 502;
      throw wrapped;
    } finally {
      clearTimeout(timeoutId);
      if (input.signal) {
        input.signal.removeEventListener('abort', onExternalAbort);
      }
    }
  }
}
