export interface TeacherContact {
  teacherName: string;
  email: string;
}

const STORAGE_KEY = 'tarp_teacher_contacts_v1';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmailAddress(raw: string): boolean {
  return EMAIL_REGEX.test(raw.trim());
}

export function loadTeacherContacts(): Record<string, TeacherContact> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};

    const cleaned: Record<string, TeacherContact> = {};
    for (const [courseId, val] of Object.entries(parsed)) {
      if (!val || typeof val !== 'object') continue;
      const obj = val as { teacherName?: unknown; email?: unknown };
      const email = typeof obj.email === 'string' ? obj.email.trim() : '';
      const teacherName = typeof obj.teacherName === 'string' ? obj.teacherName.trim() : '';
      if (email || teacherName) {
        cleaned[courseId] = {
          teacherName: teacherName.slice(0, 100),
          email: email.slice(0, 160),
        };
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

export function saveTeacherContacts(contacts: Record<string, TeacherContact>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(contacts));
  } catch {
    // Ignore storage quota errors
  }
}
