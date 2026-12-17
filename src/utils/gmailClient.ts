import { getApps, initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/drive',
];

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  provider.addScope(scope);
}

// Access token is kept strictly in module memory (never localStorage or sessionStorage)
let cachedAccessToken: string | null = null;
let isSigningIn = false;

export interface TeacherGmailMessage {
  id: string;
  threadId: string;
  fromName: string;
  fromEmail: string;
  subject: string;
  snippet: string;
  dateIso: string;
  isUnreadInGmail: boolean;
  matchedCourseId?: string;
  matchedCourseName?: string;
  matchedCourseColor?: string;
  gmailUrl: string;
}

export interface GmailAuthState {
  signedIn: boolean;
  email: string | null;
  displayName: string | null;
}

export function hasGmailAccessToken(): boolean {
  return Boolean(cachedAccessToken);
}

export function getGoogleAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearGoogleAccessToken(): void {
  cachedAccessToken = null;
}

export function initGmailAuth(onStateChange: (state: GmailAuthState) => void): () => void {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user && cachedAccessToken) {
      onStateChange({
        signedIn: true,
        email: user.email,
        displayName: user.displayName,
      });
    } else {
      if (!isSigningIn) {
        cachedAccessToken = null;
      }
      onStateChange({
        signedIn: false,
        email: user?.email ?? null,
        displayName: user?.displayName ?? null,
      });
    }
  });
}

export async function signInWithGoogleForGmail(): Promise<GmailAuthState> {
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Gmail send access from Google Sign-In.');
    }
    cachedAccessToken = credential.accessToken;
    return {
      signedIn: true,
      email: result.user.email,
      displayName: result.user.displayName,
    };
  } finally {
    isSigningIn = false;
  }
}

export async function signOutGmail(): Promise<void> {
  cachedAccessToken = null;
  await signOut(auth);
}

function encodeMimeHeaderUtf8(text: string): string {
  const safe = text.replace(/[\r\n]+/g, ' ').trim();
  if (/^[\x20-\x7E]*$/.test(safe)) {
    return safe;
  }
  const bytes = new TextEncoder().encode(safe);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

function encodeBase64UrlUtf8(raw: string): string {
  const bytes = new TextEncoder().encode(raw);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sendGmailMessage(params: {
  to: string;
  subject: string;
  body: string;
}): Promise<{ messageId: string }> {
  if (!cachedAccessToken) {
    throw new Error('Sign in with Google first to send emails via Gmail.');
  }

  const safeTo = params.to.replace(/[\r\n]+/g, '').trim();
  if (!safeTo) {
    throw new Error('Enter a valid teacher email address.');
  }

  const safeSubject = encodeMimeHeaderUtf8(params.subject);
  const normalizedBody = params.body.replace(/\r?\n/g, '\r\n');

  const rawMime = [
    `To: ${safeTo}`,
    `Subject: ${safeSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    normalizedBody,
  ].join('\r\n');

  const encodedRaw = encodeBase64UrlUtf8(rawMime);

  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cachedAccessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw: encodedRaw }),
  });

  if (response.status === 401 || response.status === 403) {
    cachedAccessToken = null;
    throw new Error('Your Gmail session expired or lacks send permission. Sign in with Google again.');
  }

  if (!response.ok) {
    let errDetail = 'Could not send email through Gmail.';
    try {
      const errJson = (await response.json()) as { error?: { message?: string } };
      if (errJson?.error?.message) {
        errDetail = errJson.error.message;
      }
    } catch {
      // keep default error
    }
    throw new Error(errDetail);
  }

  const result = (await response.json()) as { id?: string };
  return { messageId: result.id ?? 'sent' };
}

interface RawGmailHeader {
  name?: string;
  value?: string;
}

interface RawGmailMessageResponse {
  id?: string;
  threadId?: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: {
    headers?: RawGmailHeader[];
  };
}

function decodeBasicHtmlEntities(raw: string): string {
  return raw
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    });
}

function parseFromHeader(rawFrom: string): { name: string; email: string } {
  const trimmed = rawFrom.trim();
  const angleMatch = /^(.*)<([^<>@\s]+@[^<>@\s]+)>$/.exec(trimmed);
  if (angleMatch) {
    const cleanName = angleMatch[1].replace(/^["']|["']$/g, '').trim();
    const email = angleMatch[2].trim().toLowerCase();
    return {
      name: cleanName || email,
      email,
    };
  }
  const emailOnly = /([^\s<>]+@[^\s<>]+)/.exec(trimmed);
  if (emailOnly) {
    const email = emailOnly[1].toLowerCase();
    return { name: email, email };
  }
  return { name: trimmed || 'Teacher', email: '' };
}

function normalizePersonName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(mr|mrs|ms|mx|dr|prof)\.?\b/g, ' ')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function fetchTeacherGmailMessages(params: {
  courses: Array<{ id: string; name: string; color: string; teacherName?: string }>;
  teacherContacts: Record<string, { teacherName: string; email: string }>;
  userEmail?: string | null;
}): Promise<TeacherGmailMessage[]> {
  if (!cachedAccessToken) {
    return [];
  }

  const emailToCourse = new Map<
    string,
    { courseId: string; courseName: string; courseColor: string; teacherName?: string }
  >();
  const teacherNames: Array<{
    tokens: string[];
    fullNormalized: string;
    courseId: string;
    courseName: string;
    courseColor: string;
  }> = [];

  for (const course of params.courses) {
    const contact = params.teacherContacts[course.id];
    const savedEmail = contact?.email?.trim().toLowerCase();
    if (savedEmail) {
      emailToCourse.set(savedEmail, {
        courseId: course.id,
        courseName: course.name,
        courseColor: course.color,
        teacherName: contact?.teacherName || course.teacherName,
      });
    }

    const rawName = (contact?.teacherName || course.teacherName || '').trim();
    const norm = normalizePersonName(rawName);
    if (norm) {
      const tokens = norm.split(' ').filter((t) => t.length >= 2);
      if (tokens.length > 0) {
        teacherNames.push({
          tokens,
          fullNormalized: norm,
          courseId: course.id,
          courseName: course.name,
          courseColor: course.color,
        });
      }
    }
  }

  const listQueries: string[] = ['in:inbox -from:me'];
  const savedEmails = Array.from(emailToCourse.keys());
  if (savedEmails.length > 0) {
    const fromClause = savedEmails.slice(0, 15).map((e) => `from:${e}`).join(' OR ');
    listQueries.push(`(${fromClause}) -from:me`);
  }

  const candidateIds = new Set<string>();
  for (const q of listQueries) {
    const url = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages');
    url.searchParams.set('maxResults', '25');
    url.searchParams.set('q', q);

    const listRes = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${cachedAccessToken}`,
      },
    });

    if (listRes.status === 401 || listRes.status === 403) {
      cachedAccessToken = null;
      throw new Error(
        'Gmail read permission expired or was not granted. Sign in with Google again to check teacher emails.'
      );
    }

    if (!listRes.ok) {
      let errDetail = 'Could not check Gmail messages.';
      try {
        const errJson = (await listRes.json()) as { error?: { message?: string } };
        if (errJson?.error?.message) {
          errDetail = errJson.error.message;
        }
      } catch {
        // ignore parse failure
      }
      throw new Error(errDetail);
    }

    const listJson = (await listRes.json()) as {
      messages?: Array<{ id?: string; threadId?: string }>;
    };
    for (const msg of listJson.messages ?? []) {
      if (msg.id) {
        candidateIds.add(msg.id);
      }
    }
  }

  const idsToFetch = Array.from(candidateIds).slice(0, 25);
  if (idsToFetch.length === 0) {
    return [];
  }

  const detailedMessages = await Promise.all(
    idsToFetch.map(async (id): Promise<RawGmailMessageResponse | null> => {
      const detailUrl = new URL(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}`
      );
      detailUrl.searchParams.set('format', 'metadata');
      detailUrl.searchParams.append('metadataHeaders', 'From');
      detailUrl.searchParams.append('metadataHeaders', 'Subject');
      detailUrl.searchParams.append('metadataHeaders', 'Date');

      const res = await fetch(detailUrl.toString(), {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${cachedAccessToken}`,
        },
      });
      if (!res.ok) return null;
      return (await res.json()) as RawGmailMessageResponse;
    })
  );

  const selfEmailLower = (params.userEmail ?? '').trim().toLowerCase();
  const matched: TeacherGmailMessage[] = [];

  for (const raw of detailedMessages) {
    if (!raw?.id) continue;
    const headers = raw.payload?.headers ?? [];
    const getHeader = (target: string) =>
      headers.find((h) => h.name?.toLowerCase() === target.toLowerCase())?.value ?? '';

    const rawFrom = getHeader('From');
    const parsedFrom = parseFromHeader(rawFrom);
    if (!parsedFrom.email) continue;
    if (selfEmailLower && parsedFrom.email === selfEmailLower) continue;
    // Skip automated Canvas / no-reply notifications unless explicitly saved as a teacher contact
    const exactMatch = emailToCourse.get(parsedFrom.email);
    const isAutomated =
      !exactMatch &&
      /\b(no-?reply|donotreply|notifications@|mailer-daemon)\b/i.test(parsedFrom.email);
    if (isAutomated) continue;

    let courseMatch = exactMatch
      ? {
          courseId: exactMatch.courseId,
          courseName: exactMatch.courseName,
          courseColor: exactMatch.courseColor,
        }
      : undefined;

    if (!courseMatch) {
      const normFromName = normalizePersonName(parsedFrom.name);
      if (normFromName) {
        const fromWords = normFromName.split(' ').filter((w) => w.length >= 2);
        const found = teacherNames.find((t) => {
          if (normFromName === t.fullNormalized) return true;
          if (t.tokens.length >= 2) {
            return t.tokens.every((tok) => fromWords.includes(tok));
          }
          return t.tokens.length === 1 && fromWords.includes(t.tokens[0]);
        });
        if (found) {
          courseMatch = {
            courseId: found.courseId,
            courseName: found.courseName,
            courseColor: found.courseColor,
          };
        }
      }
    }

    if (!courseMatch) {
      continue;
    }

    const subject = getHeader('Subject').trim() || '(No subject)';
    const dateHeader = getHeader('Date');
    const internalMs = raw.internalDate ? Number(raw.internalDate) : Number.NaN;
    const parsedHeaderMs = dateHeader ? Date.parse(dateHeader) : Number.NaN;
    const timestampMs = !Number.isNaN(internalMs)
      ? internalMs
      : !Number.isNaN(parsedHeaderMs)
        ? parsedHeaderMs
        : Date.now();

    const targetHash = encodeURIComponent(raw.threadId || raw.id);
    matched.push({
      id: raw.id,
      threadId: raw.threadId || raw.id,
      fromName: parsedFrom.name,
      fromEmail: parsedFrom.email,
      subject,
      snippet: decodeBasicHtmlEntities((raw.snippet ?? '').trim()),
      dateIso: new Date(timestampMs).toISOString(),
      isUnreadInGmail: Boolean(raw.labelIds?.includes('UNREAD')),
      matchedCourseId: courseMatch.courseId,
      matchedCourseName: courseMatch.courseName,
      matchedCourseColor: courseMatch.courseColor,
      gmailUrl: `https://mail.google.com/mail/u/0/#inbox/${targetHash}`,
    });
  }

  matched.sort((a, b) => Date.parse(b.dateIso) - Date.parse(a.dateIso));
  return matched;
}
