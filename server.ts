import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createMemorySession,
  decryptSessionPayload,
  deleteMemorySession,
  encryptSessionPayload,
  getMemorySession,
  parseCookieHeader,
  type StoredCanvasCredentials,
} from './server/sessionCrypto.ts';
import {
  fetchCanvasCblSheets,
  fetchCanvasIcsData,
  fetchCanvasTokenData,
  submitCanvasAssignment,
  uploadCanvasAssignmentFile,
} from './server/canvasService.ts';
import { validateCanvasBaseUrl, validateCanvasIcsUrl } from './server/urlGuard.ts';
import {
  getCohereTutorStatus,
  logCohereStartupStatus,
  streamCohereTutorReply,
  type TutorAssignmentContext,
  type TutorHelpMode,
  type TutorHistoryTurn,
} from './server/cohereTutorService.ts';
import {
  extractWorkFromFileBuffer,
  extractWorkFromGoogleUrl,
} from './server/documentExtractor.ts';
import type { CanvasStatusResponse } from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SESSION_COOKIE_NAME = 'cs_canvas_session';
const PORT = Number(process.env.PORT || 3000);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '64kb' }));

app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (isHttpsRequest(req)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string') {
    return proto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return false;
}

function setSessionCookie(req: Request, res: Response, encryptedPayload: string): void {
  const maxAge = 60 * 60 * 24 * 14;
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(encryptedPayload)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=None; Partitioned`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(encryptedPayload)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax`
    );
  }
}

function clearSessionCookie(req: Request, res: Response): void {
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`
    );
  }
}

function verifyRequestOrigin(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  const rawHost = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host || '';
  const expectedHost = rawHost.split(',')[0].trim().toLowerCase();

  if (typeof origin === 'string' && origin.trim()) {
    try {
      const parsedOrigin = new URL(origin);
      if (expectedHost && parsedOrigin.host.toLowerCase() === expectedHost) {
        next();
        return;
      }
    } catch {
      // fall through to 403
    }
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }

  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    next();
    return;
  }

  res.status(403).json({ error: 'Invalid request origin.' });
}

async function resolveEnvCredentials(): Promise<StoredCanvasCredentials | null> {
  const envIcs = process.env.CANVAS_ICS_URL?.trim();
  const envBase = process.env.CANVAS_BASE_URL?.trim();
  const envToken = process.env.CANVAS_ACCESS_TOKEN?.trim();

  if (envBase && envToken) {
    const baseUrl = await validateCanvasBaseUrl(envBase);
    return {
      mode: 'token',
      baseUrl,
      accessToken: envToken,
      institutionHost: new URL(baseUrl).hostname,
    };
  }
  if (envIcs) {
    const icsUrl = await validateCanvasIcsUrl(envIcs);
    return {
      mode: 'ics',
      icsUrl,
      institutionHost: new URL(icsUrl).hostname,
    };
  }
  return null;
}

async function resolveRequestCredentials(req: Request): Promise<StoredCanvasCredentials | null> {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    const memCreds = getMemorySession(token);
    if (memCreds) return memCreds;
  }

  const cookies = parseCookieHeader(req.headers.cookie);
  const rawCookie = cookies[SESSION_COOKIE_NAME];
  if (rawCookie) {
    const decrypted = decryptSessionPayload(rawCookie);
    if (decrypted) return decrypted;
  }

  return resolveEnvCredentials();
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

app.get('/api/canvas/status', async (req: Request, res: Response) => {
  try {
    const creds = await resolveRequestCredentials(req);
    const hasEnvConfig = Boolean(
      (process.env.CANVAS_BASE_URL && process.env.CANVAS_ACCESS_TOKEN) || process.env.CANVAS_ICS_URL
    );

    if (!creds) {
      const body: CanvasStatusResponse = { connected: false, hasEnvConfig };
      res.json(body);
      return;
    }

    const body: CanvasStatusResponse = {
      connected: true,
      mode: creds.mode,
      institutionHost: creds.institutionHost,
      hasEnvConfig,
    };
    res.json(body);
  } catch {
    res.json({ connected: false, hasEnvConfig: false } satisfies CanvasStatusResponse);
  }
});

app.post('/api/canvas/connect', verifyRequestOrigin, async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as {
      mode?: string;
      baseUrl?: string;
      accessToken?: string;
      icsUrl?: string;
    };

    const mode = body.mode === 'token' || body.mode === 'ics' ? body.mode : null;
    if (!mode) {
      res.status(400).json({ error: 'Choose either Canvas Calendar Feed (.ics) or Access Token.' });
      return;
    }

    let creds: StoredCanvasCredentials;
    if (mode === 'token') {
      const normalizedBase = await validateCanvasBaseUrl(String(body.baseUrl ?? ''));
      const accessToken = String(body.accessToken ?? '').trim();
      if (!accessToken || accessToken.length < 10) {
        res.status(400).json({ error: 'Paste a valid Canvas Personal Access Token.' });
        return;
      }
      creds = {
        mode: 'token',
        baseUrl: normalizedBase,
        accessToken,
        institutionHost: new URL(normalizedBase).hostname,
      };
    } else {
      const normalizedIcs = await validateCanvasIcsUrl(String(body.icsUrl ?? ''));
      creds = {
        mode: 'ics',
        icsUrl: normalizedIcs,
        institutionHost: new URL(normalizedIcs).hostname,
      };
    }

    const workspaceData =
      creds.mode === 'token'
        ? await fetchCanvasTokenData(creds.baseUrl!, creds.accessToken!)
        : await fetchCanvasIcsData(creds.icsUrl!);

    const encrypted = encryptSessionPayload(creds);
    setSessionCookie(req, res, encrypted);
    const sessionToken = createMemorySession(creds);

    res.json({
      sessionToken,
      data: workspaceData,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to connect to Canvas.';
    res.status(400).json({ error: message });
  }
});

app.get('/api/canvas/sync', async (req: Request, res: Response) => {
  try {
    const creds = await resolveRequestCredentials(req);
    if (!creds) {
      res.status(401).json({ error: 'Canvas account is not connected.' });
      return;
    }

    const workspaceData =
      creds.mode === 'token'
        ? await fetchCanvasTokenData(creds.baseUrl!, creds.accessToken!)
        : await fetchCanvasIcsData(creds.icsUrl!);

    res.json({ data: workspaceData });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to sync with Canvas.';
    res.status(502).json({ error: message });
  }
});

app.get('/api/canvas/cbl', async (req: Request, res: Response) => {
  try {
    const creds = await resolveRequestCredentials(req);
    if (!creds) {
      res.status(401).json({ error: 'Canvas account is not connected.' });
      return;
    }
    if (creds.mode !== 'token' || !creds.baseUrl || !creds.accessToken) {
      res.json({
        data: {
          mode: creds.mode,
          syncedAt: new Date().toISOString(),
          courses: [],
        },
      });
      return;
    }

    const cblData = await fetchCanvasCblSheets(creds.baseUrl, creds.accessToken);
    res.json({ data: cblData });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load CBL grading sheets.';
    res.status(502).json({ error: message });
  }
});

app.post('/api/canvas/disconnect', verifyRequestOrigin, (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    deleteMemorySession(authHeader.slice('Bearer '.length).trim());
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.post(
  '/api/canvas/upload-file',
  verifyRequestOrigin,
  express.raw({ type: 'application/octet-stream', limit: '20mb' }),
  async (req: Request, res: Response) => {
    try {
      const creds = await resolveRequestCredentials(req);
      if (!creds || creds.mode !== 'token' || !creds.baseUrl || !creds.accessToken) {
        res.status(401).json({
          error: 'Submitting assignments requires a Canvas Access Token connection.',
        });
        return;
      }

      const courseId = String(req.query.courseId ?? '').trim();
      const assignmentId = String(req.query.assignmentId ?? '').trim();
      const rawName = String(req.headers['x-file-name'] ?? 'upload.bin');
      let decodedName = 'upload.bin';
      try {
        decodedName = decodeURIComponent(rawName);
      } catch {
        decodedName = rawName;
      }
      const safeName = path.basename(decodedName).slice(0, 200) || 'upload.bin';
      const mimeType = String(req.headers['x-file-type'] ?? 'application/octet-stream').slice(0, 120);
      const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

      if (bytes.byteLength === 0) {
        res.status(400).json({ error: 'Selected file is empty.' });
        return;
      }

      const uploaded = await uploadCanvasAssignmentFile({
        baseUrl: creds.baseUrl,
        accessToken: creds.accessToken,
        courseId,
        assignmentId,
        fileName: safeName,
        mimeType,
        bytes,
      });

      res.json(uploaded);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'File upload failed.';
      res.status(400).json({ error: message });
    }
  }
);

app.post('/api/canvas/submit', verifyRequestOrigin, async (req: Request, res: Response) => {
  try {
    const creds = await resolveRequestCredentials(req);
    if (!creds || creds.mode !== 'token' || !creds.baseUrl || !creds.accessToken) {
      res.status(401).json({
        error: 'Submitting assignments requires a Canvas Access Token connection.',
      });
      return;
    }

    const body = (req.body ?? {}) as {
      courseId?: unknown;
      assignmentId?: unknown;
      submissionType?: unknown;
      discussionTopicId?: unknown;
      bodyText?: unknown;
      url?: unknown;
      fileIds?: unknown;
      commentText?: unknown;
    };

    const courseId = String(body.courseId ?? '').trim();
    const assignmentId = String(body.assignmentId ?? '').trim();
    const subType = body.submissionType;

    if (
      subType !== 'online_upload' &&
      subType !== 'online_text_entry' &&
      subType !== 'online_url' &&
      subType !== 'discussion_topic'
    ) {
      res.status(400).json({ error: 'Unsupported submission type.' });
      return;
    }

    const fileIds = Array.isArray(body.fileIds)
      ? body.fileIds.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0)
      : undefined;

    const result = await submitCanvasAssignment({
      baseUrl: creds.baseUrl,
      accessToken: creds.accessToken,
      courseId,
      assignmentId,
      submissionType: subType,
      discussionTopicId:
        typeof body.discussionTopicId === 'string' ? body.discussionTopicId.trim() : undefined,
      bodyText: typeof body.bodyText === 'string' ? body.bodyText : undefined,
      url: typeof body.url === 'string' ? body.url : undefined,
      fileIds,
      commentText: typeof body.commentText === 'string' ? body.commentText : undefined,
    });

    res.json({ result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to turn in assignment.';
    res.status(400).json({ error: message });
  }
});

const VALID_TUTOR_MODES = new Set<TutorHelpMode>(['guide', 'explain', 'quiz', 'review']);

function parseTutorChatPayload(
  req: Request,
  res: Response
): {
  mode: TutorHelpMode;
  message: string;
  history: TutorHistoryTurn[];
  context?: TutorAssignmentContext;
} | null {
  const body = (req.body ?? {}) as {
    mode?: unknown;
    message?: unknown;
    history?: unknown;
    context?: unknown;
  };

  const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
  if (!rawMessage) {
    res.status(400).json({ error: 'Enter a question or prompt for Robert.' });
    return null;
  }
  if (rawMessage.length > 4000) {
    res.status(400).json({ error: 'Message is too long (maximum 4,000 characters).' });
    return null;
  }

  const mode: TutorHelpMode =
    typeof body.mode === 'string' && VALID_TUTOR_MODES.has(body.mode as TutorHelpMode)
      ? (body.mode as TutorHelpMode)
      : 'guide';

  const history: TutorHistoryTurn[] = [];
  if (Array.isArray(body.history)) {
    for (const entry of body.history.slice(-16)) {
      if (!entry || typeof entry !== 'object') continue;
      const turn = entry as { role?: unknown; text?: unknown };
      if ((turn.role === 'user' || turn.role === 'model') && typeof turn.text === 'string') {
        const text = turn.text.trim();
        if (text) {
          history.push({ role: turn.role, text: text.slice(0, 4000) });
        }
      }
    }
  }

  let context: TutorAssignmentContext | undefined;
  if (body.context && typeof body.context === 'object') {
    const ctx = body.context as Record<string, unknown>;
    const courseName = typeof ctx.courseName === 'string' ? ctx.courseName.trim() : '';
    const assignmentTitle =
      typeof ctx.assignmentTitle === 'string' ? ctx.assignmentTitle.trim() : '';
    const dueAt = typeof ctx.dueAt === 'string' ? ctx.dueAt.trim() : null;
    const pointsPossible =
      typeof ctx.pointsPossible === 'number' && Number.isFinite(ctx.pointsPossible)
        ? ctx.pointsPossible
        : null;
    const instructions = typeof ctx.instructions === 'string' ? ctx.instructions.trim() : '';

    if (courseName || assignmentTitle || instructions) {
      context = {
        courseName: courseName || undefined,
        assignmentTitle: assignmentTitle || undefined,
        dueAt,
        pointsPossible,
        instructions: instructions || undefined,
      };
    }
  }

  return { mode, message: rawMessage, history, context };
}

async function streamTutorSseResponse(
  res: Response,
  providerLabel: string,
  createIterator: (abortController: AbortController) => AsyncGenerator<string, void, unknown>
): Promise<void> {
  let clientClosed = false;
  const upstreamAbort = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
      upstreamAbort.abort();
    }
  });

  const iterator = createIterator(upstreamAbort);

  try {
    const firstStep = await iterator.next();
    if (clientClosed) {
      await iterator.return?.();
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    if (!firstStep.done && firstStep.value) {
      res.write(`data: ${JSON.stringify({ delta: firstStep.value })}\n\n`);
    }

    if (!firstStep.done) {
      while (!clientClosed) {
        const step = await iterator.next();
        if (step.done) break;
        if (step.value) {
          res.write(`data: ${JSON.stringify({ delta: step.value })}\n\n`);
        }
      }
    }

    if (!clientClosed) {
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } else {
      await iterator.return?.();
    }
  } catch (err) {
    const anyErr = err as { statusCode?: number; message?: string };
    const hasCuratedStatus =
      typeof anyErr?.statusCode === 'number' &&
      anyErr.statusCode >= 400 &&
      anyErr.statusCode < 600;
    const statusCode = hasCuratedStatus ? anyErr.statusCode! : 502;
    const message =
      hasCuratedStatus && anyErr?.message
        ? anyErr.message
        : `Unable to get a response from ${providerLabel} right now.`;

    if (!hasCuratedStatus) {
      console.error(`[${providerLabel.toLowerCase()}-tutor] Unexpected stream error:`, {
        message: anyErr?.message || 'Unknown error',
      });
    }

    if (!res.headersSent) {
      res.status(statusCode).json({ error: message });
    } else if (!clientClosed) {
      res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
      res.end();
    }
  }
}

app.get('/api/tutor/cohere/status', (_req: Request, res: Response) => {
  res.json(getCohereTutorStatus());
});

app.post('/api/tutor/cohere/chat', verifyRequestOrigin, async (req: Request, res: Response) => {
  const payload = parseTutorChatPayload(req, res);
  if (!payload) return;

  await streamTutorSseResponse(res, 'Cohere', (abortController) =>
    streamCohereTutorReply({ ...payload, signal: abortController.signal })
  );
});

app.post(
  '/api/grader/extract-file',
  verifyRequestOrigin,
  express.raw({ type: 'application/octet-stream', limit: '15mb' }),
  async (req: Request, res: Response) => {
    try {
      const rawName = String(req.headers['x-file-name'] ?? 'submission.txt');
      let decodedName = 'submission.txt';
      try {
        decodedName = decodeURIComponent(rawName);
      } catch {
        decodedName = rawName;
      }
      const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (bytes.byteLength === 0) {
        res.status(400).json({ error: 'Uploaded file is empty.' });
        return;
      }

      const extracted = await extractWorkFromFileBuffer(bytes, decodedName);
      res.json({ extracted });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not read text from the uploaded file.';
      res.status(400).json({ error: message });
    }
  }
);

app.post('/api/grader/extract-url', verifyRequestOrigin, async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as { url?: unknown };
    const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Paste a Google Docs or Google Slides URL first.' });
      return;
    }

    const extracted = await extractWorkFromGoogleUrl(rawUrl);
    res.json({ extracted });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Could not load content from that Google link.';
    res.status(400).json({ error: message });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Tarp server listening on http://0.0.0.0:${PORT}`);
    logCohereStartupStatus();
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
