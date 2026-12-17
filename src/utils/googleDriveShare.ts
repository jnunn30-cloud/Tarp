import { clearGoogleAccessToken, getGoogleAccessToken } from './gmailClient.ts';
import { isValidEmailAddress } from './teacherContacts.ts';

export type GoogleDriveFileKind =
  | 'Google Doc'
  | 'Google Slides'
  | 'Google Sheets'
  | 'Google Drive file';

export interface DetectedGoogleDriveFile {
  fileId: string;
  kind: GoogleDriveFileKind;
  url: string;
}

export interface ShareDriveFileResult {
  fileId: string;
  kind: GoogleDriveFileKind;
  status: 'added_editor' | 'upgraded_to_editor' | 'already_editor';
}

const URL_EXTRACT_REGEX = /https?:\/\/[^\s<>"{}|\\^`[\]]+/gi;

const DRIVE_PATTERNS: Array<{ regex: RegExp; kind: GoogleDriveFileKind }> = [
  {
    regex: /^https?:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]{10,})/i,
    kind: 'Google Doc',
  },
  {
    regex: /^https?:\/\/docs\.google\.com\/presentation\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]{10,})/i,
    kind: 'Google Slides',
  },
  {
    regex: /^https?:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]{10,})/i,
    kind: 'Google Sheets',
  },
  {
    regex: /^https?:\/\/drive\.google\.com\/file\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]{10,})/i,
    kind: 'Google Drive file',
  },
  {
    regex: /^https?:\/\/(?:drive|docs)\.google\.com\/(?:u\/\d+\/)?open\b/i,
    kind: 'Google Drive file',
  },
];

export function extractGoogleDriveFiles(text: string): DetectedGoogleDriveFile[] {
  if (!text || !text.trim()) return [];

  const matches = text.match(URL_EXTRACT_REGEX) ?? [];
  const seenIds = new Set<string>();
  const detected: DetectedGoogleDriveFile[] = [];

  for (const rawUrl of matches) {
    const cleanUrl = rawUrl.replace(/[),.;!?]+$/, '');
    let matchedFileId = '';
    let matchedKind: GoogleDriveFileKind = 'Google Drive file';

    for (const pattern of DRIVE_PATTERNS) {
      const m = pattern.regex.exec(cleanUrl);
      if (!m) continue;

      if (m[1]) {
        matchedFileId = m[1];
        matchedKind = pattern.kind;
        break;
      }

      try {
        const parsed = new URL(cleanUrl);
        const idParam = parsed.searchParams.get('id');
        if (idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam)) {
          matchedFileId = idParam;
          matchedKind = pattern.kind;
          break;
        }
      } catch {
        // Ignore malformed URL
      }
    }

    if (matchedFileId && !seenIds.has(matchedFileId)) {
      seenIds.add(matchedFileId);
      detected.push({
        fileId: matchedFileId,
        kind: matchedKind,
        url: cleanUrl,
      });
    }
  }

  return detected;
}

interface DrivePermissionEntry {
  id?: string;
  emailAddress?: string;
  role?: string;
}

async function parseDriveError(res: Response, fallback: string): Promise<{ message: string; reason?: string }> {
  try {
    const data = (await res.json()) as {
      error?: {
        message?: string;
        errors?: Array<{ reason?: string; message?: string }>;
      };
    };
    const reason = data?.error?.errors?.[0]?.reason;
    const message = data?.error?.message || data?.error?.errors?.[0]?.message || fallback;
    return { message, reason };
  } catch {
    return { message: fallback };
  }
}

export async function shareGoogleFileAsEditorWithoutEmail(params: {
  file: DetectedGoogleDriveFile;
  teacherEmail: string;
}): Promise<ShareDriveFileResult> {
  const token = getGoogleAccessToken();
  if (!token) {
    throw new Error('Sign in with Google first to add your teacher as an editor.');
  }

  const normalizedEmail = params.teacherEmail.trim().toLowerCase();
  if (!isValidEmailAddress(normalizedEmail)) {
    throw new Error('Enter a valid teacher email address.');
  }

  const encodedFileId = encodeURIComponent(params.file.fileId);

  // Check existing permissions first so we don't duplicate or fail if teacher is already editor/owner
  const listUrl = `https://www.googleapis.com/drive/v3/files/${encodedFileId}/permissions?fields=permissions(id,emailAddress,role)&supportsAllDrives=true`;
  const listRes = await fetch(listUrl, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (listRes.status === 401) {
    clearGoogleAccessToken();
    throw new Error('Your Google session expired. Sign in with Google again to share.');
  }

  if (listRes.ok) {
    const listData = (await listRes.json()) as { permissions?: DrivePermissionEntry[] };
    const existing = (listData.permissions ?? []).find(
      (perm) => perm.emailAddress?.trim().toLowerCase() === normalizedEmail
    );

    if (existing) {
      if (existing.role === 'owner' || existing.role === 'writer') {
        return {
          fileId: params.file.fileId,
          kind: params.file.kind,
          status: 'already_editor',
        };
      }

      if (existing.id) {
        const patchUrl = `https://www.googleapis.com/drive/v3/files/${encodedFileId}/permissions/${encodeURIComponent(existing.id)}?supportsAllDrives=true`;
        const patchRes = await fetch(patchUrl, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ role: 'writer' }),
        });

        if (patchRes.status === 401) {
          clearGoogleAccessToken();
          throw new Error('Your Google session expired. Sign in with Google again to share.');
        }

        if (!patchRes.ok) {
          const parsed = await parseDriveError(patchRes, 'Could not upgrade teacher to Editor.');
          throw new Error(parsed.message);
        }

        return {
          fileId: params.file.fileId,
          kind: params.file.kind,
          status: 'upgraded_to_editor',
        };
      }
    }
  } else if (listRes.status === 403) {
    const parsed = await parseDriveError(listRes, '');
    if (parsed.reason === 'insufficientPermissions') {
      clearGoogleAccessToken();
      throw new Error(
        'Google Drive sharing permission is missing. Click Sign in with Google again to grant Drive access.'
      );
    }
  } else if (listRes.status === 404) {
    throw new Error(
      'Google Drive could not find that file, or your signed-in Google account does not have access to it.'
    );
  }

  // Create editor permission explicitly with sendNotificationEmail=false (no Gmail alert)
  const createUrl = `https://www.googleapis.com/drive/v3/files/${encodedFileId}/permissions?sendNotificationEmail=false&supportsAllDrives=true`;
  const createRes = await fetch(createUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      type: 'user',
      role: 'writer',
      emailAddress: normalizedEmail,
    }),
  });

  if (createRes.status === 401) {
    clearGoogleAccessToken();
    throw new Error('Your Google session expired. Sign in with Google again to share.');
  }

  if (!createRes.ok) {
    const parsed = await parseDriveError(
      createRes,
      'Could not add your teacher as an editor on Google Drive.'
    );
    if (createRes.status === 403 && parsed.reason === 'insufficientPermissions') {
      clearGoogleAccessToken();
      throw new Error(
        'Google Drive sharing permission is missing. Click Sign in with Google again to grant Drive access.'
      );
    }
    if (createRes.status === 404) {
      throw new Error(
        'Google Drive could not find that file, or your signed-in Google account does not have access to it.'
      );
    }
    throw new Error(parsed.message);
  }

  return {
    fileId: params.file.fileId,
    kind: params.file.kind,
    status: 'added_editor',
  };
}

export async function shareGoogleFilesAsEditorWithoutEmail(params: {
  files: DetectedGoogleDriveFile[];
  teacherEmail: string;
}): Promise<ShareDriveFileResult[]> {
  const results: ShareDriveFileResult[] = [];
  for (const file of params.files) {
    const result = await shareGoogleFileAsEditorWithoutEmail({
      file,
      teacherEmail: params.teacherEmail,
    });
    results.push(result);
  }
  return results;
}
