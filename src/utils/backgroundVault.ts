export interface StoredBackgroundImage {
  dataUrl: string;
  name: string;
}

const DB_NAME = 'tarp_media_vault_v1';
const STORE_NAME = 'backgrounds';
const ACTIVE_KEY = 'active_bg';
const FALLBACK_STORAGE_KEY = 'tarp_custom_bg_fallback_v1';

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open IndexedDB'));
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

function optimizeImageDataUrl(rawUrl: string, mimeType: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxEdge = 1920;
      const { naturalWidth: w, naturalHeight: h } = img;
      if (!w || !h) {
        resolve(rawUrl);
        return;
      }

      const scale = Math.min(1, maxEdge / Math.max(w, h));
      if (scale >= 1 && rawUrl.length <= 900_000) {
        resolve(rawUrl);
        return;
      }

      const targetW = Math.max(1, Math.round(w * scale));
      const targetH = Math.max(1, Math.round(h * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const outputMime = mimeType === 'image/png' ? 'image/webp' : 'image/jpeg';
      const compressed = canvas.toDataURL(outputMime, 0.86);
      resolve(compressed.length < rawUrl.length ? compressed : rawUrl);
    };
    img.onerror = () => resolve(rawUrl);
    img.src = rawUrl;
  });
}

export async function processAndSaveBackgroundImage(
  file: File
): Promise<StoredBackgroundImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (PNG, JPG, WebP, or GIF).');
  }
  if (file.size > 20 * 1024 * 1024) {
    throw new Error('Image is larger than 20 MB. Please choose a smaller file.');
  }

  const rawUrl = await readFileAsDataUrl(file);
  const keepOriginal =
    file.type === 'image/gif' ||
    file.type === 'image/svg+xml' ||
    (file.size <= 650 * 1024 && rawUrl.length <= 900_000);

  const finalUrl = keepOriginal ? rawUrl : await optimizeImageDataUrl(rawUrl, file.type);
  const payload: StoredBackgroundImage = {
    dataUrl: finalUrl,
    name: file.name.slice(0, 80) || 'Custom background',
  };

  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(payload, ACTIVE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save background image.'));
    });
    db.close();
    try {
      localStorage.removeItem(FALLBACK_STORAGE_KEY);
    } catch {
      // Ignore
    }
  } catch {
    try {
      localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      throw new Error('Browser storage is full. Try a smaller image file.');
    }
  }

  return payload;
}

export async function loadCustomBackgroundImage(): Promise<StoredBackgroundImage | null> {
  try {
    const db = await openVaultDb();
    const record = await new Promise<StoredBackgroundImage | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(ACTIVE_KEY);
      req.onsuccess = () => {
        const val = req.result as StoredBackgroundImage | undefined;
        if (val && typeof val.dataUrl === 'string' && val.dataUrl.startsWith('data:image/')) {
          resolve({
            dataUrl: val.dataUrl,
            name: typeof val.name === 'string' ? val.name : 'Custom background',
          });
        } else {
          resolve(null);
        }
      };
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (record) return record;
  } catch {
    // Fall back to localStorage
  }

  try {
    const raw = localStorage.getItem(FALLBACK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredBackgroundImage>;
    if (typeof parsed.dataUrl === 'string' && parsed.dataUrl.startsWith('data:image/')) {
      return {
        dataUrl: parsed.dataUrl,
        name: typeof parsed.name === 'string' ? parsed.name : 'Custom background',
      };
    }
  } catch {
    // Ignore
  }
  return null;
}

export async function clearCustomBackgroundImage(): Promise<void> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(ACTIVE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore
  }

  try {
    localStorage.removeItem(FALLBACK_STORAGE_KEY);
  } catch {
    // Ignore
  }
}
