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

const SCOPES = ['https://www.googleapis.com/auth/gmail.send'];

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  provider.addScope(scope);
}

// Access token is kept strictly in module memory (never localStorage or sessionStorage)
let cachedAccessToken: string | null = null;
let isSigningIn = false;

export interface GmailAuthState {
  signedIn: boolean;
  email: string | null;
  displayName: string | null;
}

export function hasGmailAccessToken(): boolean {
  return Boolean(cachedAccessToken);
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
