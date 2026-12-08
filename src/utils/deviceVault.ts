import type { CanvasConnectionMode } from '../shared/types.ts';

export interface SavedCanvasInput {
  mode: CanvasConnectionMode;
  baseUrl?: string;
  accessToken?: string;
  icsUrl?: string;
}

const DB_NAME = 'coursestream_vault_v1';
const STORE_NAME = 'credentials';
const KEY_ID = 'device_aes_key';
const PAYLOAD_ID = 'saved_canvas_creds';
const LAST_DOMAIN_STORAGE_KEY = 'coursestream_last_domain_v1';

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

function idbGet<T>(db: IDBDatabase, key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed'));
  });
}

function idbPut(db: IDBDatabase, key: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(value, key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('IndexedDB write failed'));
  });
}

function idbDelete(db: IDBDatabase, key: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('IndexedDB delete failed'));
  });
}

async function getOrCreateDeviceKey(db: IDBDatabase): Promise<CryptoKey> {
  const existing = await idbGet<CryptoKey>(db, KEY_ID);
  if (existing) return existing;

  const generated = await window.crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  await idbPut(db, KEY_ID, generated);
  return generated;
}

export function saveLastCanvasDomain(mode: CanvasConnectionMode, baseUrl?: string): void {
  try {
    localStorage.setItem(
      LAST_DOMAIN_STORAGE_KEY,
      JSON.stringify({
        mode,
        baseUrl: baseUrl?.trim() || '',
      })
    );
  } catch {
    // Ignore storage errors
  }
}

export function loadLastCanvasDomain(): { mode: CanvasConnectionMode; baseUrl: string } {
  try {
    const raw = localStorage.getItem(LAST_DOMAIN_STORAGE_KEY);
    if (!raw) return { mode: 'token', baseUrl: '' };
    const parsed = JSON.parse(raw) as { mode?: string; baseUrl?: string };
    return {
      mode: parsed.mode === 'ics' ? 'ics' : 'token',
      baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl : '',
    };
  } catch {
    return { mode: 'token', baseUrl: '' };
  }
}

export async function saveEncryptedCredentials(creds: SavedCanvasInput): Promise<void> {
  try {
    if (typeof window === 'undefined' || !window.crypto?.subtle) return;
    const db = await openVaultDb();
    try {
      const key = await getOrCreateDeviceKey(db);
      const iv = window.crypto.getRandomValues(new Uint8Array(12));
      const encoded = new TextEncoder().encode(JSON.stringify(creds));
      const ciphertext = await window.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        encoded
      );
      await idbPut(db, PAYLOAD_ID, { iv, ciphertext });
    } finally {
      db.close();
    }
  } catch {
    // Graceful fallback if IndexedDB or SubtleCrypto is unavailable
  }
}

export async function loadEncryptedCredentials(): Promise<SavedCanvasInput | null> {
  try {
    if (typeof window === 'undefined' || !window.crypto?.subtle) return null;
    const db = await openVaultDb();
    try {
      const key = await idbGet<CryptoKey>(db, KEY_ID);
      const record = await idbGet<{ iv: Uint8Array; ciphertext: ArrayBuffer }>(db, PAYLOAD_ID);
      if (!key || !record?.iv || !record?.ciphertext) {
        return null;
      }
      const decrypted = await window.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: new Uint8Array(record.iv) },
        key,
        record.ciphertext
      );
      const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as SavedCanvasInput;
      if (!parsed || (parsed.mode !== 'token' && parsed.mode !== 'ics')) {
        return null;
      }
      return parsed;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function clearEncryptedCredentials(): Promise<void> {
  try {
    const db = await openVaultDb();
    try {
      await idbDelete(db, PAYLOAD_ID);
    } finally {
      db.close();
    }
  } catch {
    // Ignore cleanup errors
  }
}
