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

export type CloudProviderId = 'cloudflare';

export interface TutorCloudStatus {
  cloudAvailable: boolean;
  activeProvider: CloudProviderId | null;
  providerLabel: string | null;
}

let cachedCloudflareAccount: { token: string; accountId: string } | null = null;

function readConfiguredKeys(): {
  cloudflareToken: string | null;
  cloudflareAccountId: string | null;
} {
  const cloudflareToken =
    process.env.CLOUDFLARE_API_TOKEN?.trim() ||
    process.env.CLOUDFLARE_API_KEY?.trim() ||
    process.env.CF_API_TOKEN?.trim() ||
    process.env.CF_API_KEY?.trim() ||
    null;
  const cloudflareAccountId =
    process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || process.env.CF_ACCOUNT_ID?.trim() || null;

  return {
    cloudflareToken,
    cloudflareAccountId,
  };
}

export function getTutorCloudStatus(): TutorCloudStatus {
  const { cloudflareToken } = readConfiguredKeys();
  const activeProvider: CloudProviderId | null = cloudflareToken ? 'cloudflare' : null;

  return {
    cloudAvailable: activeProvider !== null,
    activeProvider,
    providerLabel: activeProvider ? 'Cloudflare Workers AI' : null,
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
    'You are Tarp AI Tutor, a friendly, patient, and encouraging academic tutor for high school and college students.',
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

function formatOpenAiCompatibleError(
  providerLabel: string,
  err: unknown
): { statusCode: number; message: string } {
  const anyErr = err as { statusCode?: number; status?: number; name?: string };
  const status = anyErr?.statusCode || anyErr?.status || 502;
  const name = anyErr?.name || '';

  if (name === 'TimeoutError' || name === 'AbortError' || status === 408) {
    return {
      statusCode: 504,
      message: `${providerLabel} took too long to respond. Try again or switch to Free On-Device AI.`,
    };
  }
  if (status === 401 || status === 403) {
    return {
      statusCode: 403,
      message: `${providerLabel} rejected the server credential. Verify your token in Settings > Secrets or host environment variables, or use Free On-Device AI.`,
    };
  }
  if (status === 404) {
    return {
      statusCode: 502,
      message: `The ${providerLabel} tutor model is currently unavailable. Try again in a moment or use Free On-Device AI.`,
    };
  }
  if (status === 429) {
    return {
      statusCode: 429,
      message: `${providerLabel} rate limit reached for a moment. Wait a few seconds and try again, or switch to Free On-Device AI.`,
    };
  }
  if (status >= 500) {
    return {
      statusCode: 502,
      message: `${providerLabel} is temporarily unavailable. Try again shortly or use Free On-Device AI.`,
    };
  }

  return {
    statusCode: 400,
    message: `Could not complete the request with ${providerLabel}. Try rephrasing or use Free On-Device AI.`,
  };
}

async function* streamOpenAiCompatible(params: {
  url: string;
  apiKey?: string;
  model: string;
  systemInstruction: string;
  history: TutorHistoryTurn[];
  message: string;
  extraHeaders?: Record<string, string>;
  extraBody?: Record<string, unknown>;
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

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(params.extraHeaders ?? {}),
  };
  if (params.apiKey) {
    headers.Authorization = `Bearer ${params.apiKey}`;
  }

  const response = await fetch(params.url, {
    method: 'POST',
    headers,
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({
      model: params.model,
      messages,
      stream: true,
      ...(params.extraBody ?? {}),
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

async function resolveCloudflareAccountId(
  apiToken: string,
  explicitAccountId: string | null
): Promise<string> {
  if (explicitAccountId) {
    return explicitAccountId;
  }
  if (cachedCloudflareAccount && cachedCloudflareAccount.token === apiToken) {
    return cachedCloudflareAccount.accountId;
  }

  const res = await fetch('https://api.cloudflare.com/client/v4/accounts?per_page=5', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    const err = new Error(
      'Could not look up your Cloudflare Account ID automatically. Add CLOUDFLARE_ACCOUNT_ID alongside CLOUDFLARE_API_TOKEN in Settings > Secrets.'
    );
    (err as Error & { statusCode?: number }).statusCode = res.status === 401 || res.status === 403 ? 403 : 502;
    throw err;
  }

  const data = (await res.json()) as { result?: Array<{ id?: string }> };
  const accountId = data.result?.[0]?.id?.trim();
  if (!accountId) {
    const err = new Error(
      'No Cloudflare account was found for that token. Add CLOUDFLARE_ACCOUNT_ID alongside CLOUDFLARE_API_TOKEN in Settings > Secrets.'
    );
    (err as Error & { statusCode?: number }).statusCode = 400;
    throw err;
  }

  cachedCloudflareAccount = { token: apiToken, accountId };
  return accountId;
}

export async function* streamTutorReply(input: TutorChatInput): AsyncGenerator<string, void, unknown> {
  const systemInstruction = buildSystemInstruction(input.mode, input.context);
  const { cloudflareToken, cloudflareAccountId } = readConfiguredKeys();

  if (!cloudflareToken) {
    const err = new Error(
      'Cloud AI Tutor is not configured yet. Add CLOUDFLARE_API_TOKEN (and optionally CLOUDFLARE_ACCOUNT_ID) in Settings > Secrets or host environment variables, or use Free On-Device AI.'
    );
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }

  const accountId = await resolveCloudflareAccountId(cloudflareToken, cloudflareAccountId);
  const cfUrl = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/v1/chat/completions`;
  const cfModels = [
    '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    '@cf/meta/llama-3.1-8b-instruct',
  ];

  let lastCfErr: unknown;
  for (let i = 0; i < cfModels.length; i += 1) {
    let yielded = false;
    try {
      for await (const chunk of streamOpenAiCompatible({
        url: cfUrl,
        apiKey: cloudflareToken,
        model: cfModels[i],
        systemInstruction,
        history: input.history,
        message: input.message,
      })) {
        yielded = true;
        yield chunk;
      }
      return;
    } catch (err) {
      lastCfErr = err;
      const status = (err as { statusCode?: number })?.statusCode;
      if (!yielded && i < cfModels.length - 1 && (status === 400 || status === 404)) {
        continue;
      }
      const formatted = formatOpenAiCompatibleError('Cloudflare Workers AI', err);
      const wrapped = new Error(formatted.message);
      (wrapped as Error & { statusCode?: number }).statusCode = formatted.statusCode;
      throw wrapped;
    }
  }

  const formatted = formatOpenAiCompatibleError('Cloudflare Workers AI', lastCfErr);
  const wrapped = new Error(formatted.message);
  (wrapped as Error & { statusCode?: number }).statusCode = formatted.statusCode;
  throw wrapped;
}
