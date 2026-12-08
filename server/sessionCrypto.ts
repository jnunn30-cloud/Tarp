import crypto from 'node:crypto';
import type { CanvasConnectionMode } from '../src/shared/types.ts';

export interface StoredCanvasCredentials {
  mode: CanvasConnectionMode;
  baseUrl?: string;
  accessToken?: string;
  icsUrl?: string;
  institutionHost: string;
}

const SESSION_KEY: Buffer = (() => {
  const raw = process.env.SESSION_SECRET;
  if (raw && raw.trim().length >= 16) {
    return crypto.createHash('sha256').update(raw.trim()).digest();
  }
  return crypto.randomBytes(32);
})();

const MEMORY_SESSIONS = new Map<string, { creds: StoredCanvasCredentials; expiresAt: number }>();
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days

export function encryptSessionPayload(creds: StoredCanvasCredentials): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', SESSION_KEY, iv);
  const plaintext = Buffer.from(JSON.stringify(creds), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString('base64url'), tag.toString('base64url'), encrypted.toString('base64url')].join('.');
}

export function decryptSessionPayload(token: string): StoredCanvasCredentials | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [ivB64, tagB64, dataB64] = parts;
    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    const data = Buffer.from(dataB64, 'base64url');
    if (iv.length !== 12 || tag.length !== 16) return null;

    const decipher = crypto.createDecipheriv('aes-256-gcm', SESSION_KEY, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    const parsed = JSON.parse(decrypted.toString('utf8')) as StoredCanvasCredentials;
    if (!parsed || (parsed.mode !== 'token' && parsed.mode !== 'ics')) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function createMemorySession(creds: StoredCanvasCredentials): string {
  const now = Date.now();
  for (const [key, value] of MEMORY_SESSIONS.entries()) {
    if (value.expiresAt < now) {
      MEMORY_SESSIONS.delete(key);
    }
  }
  const sessionId = crypto.randomBytes(24).toString('base64url');
  MEMORY_SESSIONS.set(sessionId, {
    creds,
    expiresAt: now + SESSION_TTL_MS,
  });
  return sessionId;
}

export function getMemorySession(sessionId: string): StoredCanvasCredentials | null {
  const entry = MEMORY_SESSIONS.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) {
    MEMORY_SESSIONS.delete(sessionId);
    return null;
  }
  return entry.creds;
}

export function deleteMemorySession(sessionId: string): void {
  MEMORY_SESSIONS.delete(sessionId);
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const val = part.slice(eqIndex + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}
