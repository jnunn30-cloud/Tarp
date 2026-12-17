import { useMemo, useState, type FormEvent } from 'react';
import {
  ExternalLink,
  FileSpreadsheet,
  Plus,
  RefreshCw,
  Trash2,
  Award,
} from 'lucide-react';
import type {
  CanvasAssignment,
  CanvasConnectionMode,
  CanvasCourse,
  CblSheetsResponse,
} from '../shared/types.ts';
import { CblCourseCard } from './CblCourseCard.tsx';

interface PinnedCblSheet {
  id: string;
  title: string;
  url: string;
  courseId: string;
}

const PINNED_SHEETS_STORAGE_KEY = 'coursestream_cbl_pins_v1';

function isSafeHttpUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function loadPinnedSheets(): PinnedCblSheet[] {
  try {
    const raw = localStorage.getItem(PINNED_SHEETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PinnedCblSheet =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.title === 'string' &&
        typeof item.url === 'string' &&
        Boolean(isSafeHttpUrl(item.url))
    );
  } catch {
    return [];
  }
}

function savePinnedSheets(items: PinnedCblSheet[]): void {
  try {
    localStorage.setItem(PINNED_SHEETS_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

interface CblSheetsViewProps {
  courses: CanvasCourse[];
  assignments: CanvasAssignment[];
  connectionMode: CanvasConnectionMode;
  institutionHost: string;
  selectedCourseId: string | null;
  onSelectCourse: (courseId: string | null) => void;
  cblData: CblSheetsResponse | null;
  isLoading: boolean;
  errorMessage: string | null;
  onRefresh: () => void;
  onSwitchAccount: () => void;
}

export function CblSheetsView({
  courses,
  assignments,
  connectionMode,
  institutionHost,
  selectedCourseId,
  onSelectCourse,
  cblData,
  isLoading,
  errorMessage,
  onRefresh,
  onSwitchAccount,
}: CblSheetsViewProps) {
  const [pinnedSheets, setPinnedSheets] = useState<PinnedCblSheet[]>(() => loadPinnedSheets());
  const [showAddForm, setShowAddForm] = useState(false);
  const [pinTitle, setPinTitle] = useState('');
  const [pinUrl, setPinUrl] = useState('');
  const [pinCourseId, setPinCourseId] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  const courseNameMap = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);

  const assignmentCblLinks = useMemo(() => {
    const seen = new Set<string>();
    const results: Array<{
      id: string;
      title: string;
      url: string;
      courseId: string;
      courseName: string;
    }> = [];

    for (const a of assignments) {
      if (selectedCourseId && a.courseId !== selectedCourseId) continue;
      for (const link of a.links) {
        const hay = `${link.label} ${link.url} ${a.title}`.toLowerCase();
        const looksLikeSheet =
          hay.includes('docs.google.com/spreadsheets') ||
          /\bcbl\b/.test(hay) ||
          hay.includes('grading sheet') ||
          hay.includes('competency');
        if (!looksLikeSheet || seen.has(link.url)) continue;
        const safe = isSafeHttpUrl(link.url);
        if (!safe) continue;
        seen.add(safe);
        results.push({
          id: `${a.id}-${safe}`,
          title: link.label === link.url ? `${a.title} (Sheet)` : link.label,
          url: safe,
          courseId: a.courseId,
          courseName: a.courseName,
        });
      }
    }
    return results;
  }, [assignments, selectedCourseId]);

  const filteredPinned = useMemo(() => {
    if (!selectedCourseId) return pinnedSheets;
    return pinnedSheets.filter((p) => !p.courseId || p.courseId === selectedCourseId);
  }, [pinnedSheets, selectedCourseId]);

  const displayedCourseSheets = useMemo(() => {
    const list = cblData?.courses ?? [];
    if (!selectedCourseId) return list;
    return list.filter((c) => c.courseId === selectedCourseId);
  }, [cblData, selectedCourseId]);

  function openPinFormForCourse(courseId = '') {
    setPinCourseId(courseId);
    const course = courseId ? courseNameMap.get(courseId) : undefined;
    setPinTitle(course ? `${course.name} CBL Sheet` : '');
    setPinUrl('');
    setPinError(null);
    setShowAddForm(true);
  }

  function handleAddPin(e: FormEvent) {
    e.preventDefault();
    const safeUrl = isSafeHttpUrl(pinUrl);
    if (!safeUrl) {
      setPinError('Enter a valid https:// link (for example, a Google Sheet or CBL dashboard URL).');
      return;
    }
    const cleanTitle = pinTitle.trim() || 'CBL Grading Sheet';
    const next: PinnedCblSheet[] = [
      ...pinnedSheets,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title: cleanTitle,
        url: safeUrl,
        courseId: pinCourseId,
      },
    ];
    setPinnedSheets(next);
    savePinnedSheets(next);
    setPinTitle('');
    setPinUrl('');
    setPinCourseId('');
    setPinError(null);
    setShowAddForm(false);
  }

  function handleRemovePin(id: string) {
    const next = pinnedSheets.filter((p) => p.id !== id);
    setPinnedSheets(next);
    savePinnedSheets(next);
  }

  return (
    <div className="max-w-[1040px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header & Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-[var(--tarp-text)]">
            CBL grading sheets
          </h1>
          <p className="text-sm text-[var(--tarp-text-muted)] mt-0.5">
            Gradebook letter grades, competency outcomes, and what-if assignment score testing for every class.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            aria-label="Filter by course"
            value={selectedCourseId ?? ''}
            onChange={(e) => onSelectCourse(e.target.value || null)}
            className="px-3 py-1.5 text-sm bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-lg text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)] max-w-[200px]"
          >
            <option value="">All classes</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => openPinFormForCourse(selectedCourseId ?? '')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium bg-[var(--tarp-surface)] border border-[var(--tarp-border)] text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-muted)] transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Pin sheet</span>
          </button>

          {connectionMode === 'token' && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
              <span>{isLoading ? 'Loading' : 'Refresh'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Add Pinned CBL Sheet Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddPin}
          className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
              Pin a CBL grading sheet or dashboard
            </h2>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="text-xs font-medium text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="cbl-pin-title"
                className="block text-xs font-medium text-[var(--tarp-text-secondary)] mb-1"
              >
                Sheet label
              </label>
              <input
                id="cbl-pin-title"
                type="text"
                required
                value={pinTitle}
                onChange={(e) => setPinTitle(e.target.value)}
                placeholder="e.g. d.tech CBL Dashboard"
                className="w-full px-3 py-2 text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] rounded-lg text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
              />
            </div>

            <div>
              <label
                htmlFor="cbl-pin-url"
                className="block text-xs font-medium text-[var(--tarp-text-secondary)] mb-1"
              >
                Sheet URL
              </label>
              <input
                id="cbl-pin-url"
                type="url"
                required
                value={pinUrl}
                onChange={(e) => setPinUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/..."
                className="w-full px-3 py-2 text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] rounded-lg text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
              />
            </div>

            <div>
              <label
                htmlFor="cbl-pin-course"
                className="block text-xs font-medium text-[var(--tarp-text-secondary)] mb-1"
              >
                Class (optional)
              </label>
              <select
                id="cbl-pin-course"
                value={pinCourseId}
                onChange={(e) => setPinCourseId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[var(--tarp-border-strong)] rounded-lg bg-[var(--tarp-surface-muted)] text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
              >
                <option value="">General / All classes</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {pinError && (
            <p role="alert" className="text-xs text-red-700 dark:text-red-400">
              {pinError}
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              className="px-4 py-2 rounded-lg text-sm font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] transition-colors"
            >
              Save sheet link
            </button>
          </div>
        </form>
      )}

      {/* Pinned Sheets + Discovered Assignment Sheets */}
      {(filteredPinned.length > 0 || assignmentCblLinks.length > 0) && (
        <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[var(--tarp-border-subtle)] flex items-center justify-between gap-4">
            <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
              Pinned &amp; linked CBL spreadsheets
            </h2>
            <span className="text-xs font-mono tabular-nums text-[var(--tarp-text-muted)]">
              {filteredPinned.length + assignmentCblLinks.length}
            </span>
          </div>

          <ul className="divide-y divide-[var(--tarp-border-subtle)]">
            {filteredPinned.map((pin) => {
              const linkedCourse = pin.courseId ? courseNameMap.get(pin.courseId) : undefined;
              return (
                <li
                  key={pin.id}
                  className="tarp-row px-5 py-3 flex items-center justify-between gap-4 hover:bg-[var(--tarp-surface-muted)] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400"
                      aria-hidden="true"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[var(--tarp-text)] truncate">
                        {pin.title}
                      </p>
                      <p className="text-xs text-[var(--tarp-text-muted)] truncate">
                        {linkedCourse ? `${linkedCourse.name} · ` : ''}
                        {new URL(pin.url).hostname}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={pin.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--tarp-surface-strong)] text-[var(--tarp-text-secondary)] hover:opacity-90 transition-colors"
                    >
                      <span>Open sheet</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => handleRemovePin(pin.id)}
                      aria-label={`Remove ${pin.title}`}
                      className="p-1.5 text-[var(--tarp-text-muted)] hover:text-red-600 dark:hover:text-red-400 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              );
            })}

            {assignmentCblLinks.map((item) => (
              <li
                key={item.id}
                className="tarp-row px-5 py-3 flex items-center justify-between gap-4 hover:bg-[var(--tarp-surface-muted)] transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-[var(--tarp-accent-soft)] text-[var(--tarp-accent-text)]"
                    aria-hidden="true"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--tarp-text)] truncate">
                      {item.title}
                    </p>
                    <p className="text-xs text-[var(--tarp-text-muted)] truncate">
                      {item.courseName} · Found in Canvas assignment
                    </p>
                  </div>
                </div>

                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--tarp-surface-strong)] text-[var(--tarp-text-secondary)] hover:opacity-90 transition-colors shrink-0"
                >
                  <span>Open sheet</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ICS Mode Notice */}
      {connectionMode === 'ics' ? (
        <div className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl p-8 text-center space-y-3">
          <Award className="w-10 h-10 text-[var(--tarp-accent-text)] mx-auto" />
          <h2 className="font-display text-lg font-semibold text-[var(--tarp-text)]">
            Connect an Access Token for live Canvas Outcomes
          </h2>
          <p className="text-sm text-[var(--tarp-text-muted)] max-w-lg mx-auto">
            Calendar Feed (.ics) mode only includes assignment due dates. Switch to a Canvas Access Token to automatically pull each course&apos;s Learning Mastery outcomes, grades, and CBL module sheets — or use <strong>Pin sheet</strong> above to bookmark your Google Sheets CBL trackers.
          </p>
          <div className="pt-2 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={onSwitchAccount}
              className="px-4 py-2 rounded-lg text-sm font-semibold bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] transition-colors"
            >
              Connect Access Token
            </button>
            <a
              href={`https://${institutionHost}/grades`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium border border-[var(--tarp-border)] text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-muted)] transition-colors"
            >
              <span>Open Canvas Grades</span>
              <ExternalLink className="w-4 h-4" />
            </a>
          </div>
        </div>
      ) : (
        <>
          {errorMessage && (
            <div
              role="alert"
              className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-sm text-red-800 dark:text-red-300 flex items-center justify-between gap-4"
            >
              <span>{errorMessage}</span>
              <button
                type="button"
                onClick={onRefresh}
                className="text-xs font-semibold underline shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {isLoading && !cblData ? (
            <div className="space-y-4">
              {[1, 2].map((card) => (
                <div
                  key={card}
                  className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl p-5 space-y-3"
                >
                  <div className="h-5 w-48 bg-[var(--tarp-surface-strong)] rounded animate-pulse" />
                  <div className="h-10 w-full bg-[var(--tarp-surface-muted)] rounded animate-pulse" />
                  <div className="h-10 w-full bg-[var(--tarp-surface-muted)] rounded animate-pulse" />
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-5">
              {displayedCourseSheets.map((sheet) => (
                <CblCourseCard
                  key={sheet.courseId}
                  sheet={sheet}
                  course={courseNameMap.get(sheet.courseId)}
                  courseAssignments={assignments.filter((a) => a.courseId === sheet.courseId)}
                  defaultSimulatorOpen={Boolean(selectedCourseId)}
                  onPinSheetForCourse={(cid) => openPinFormForCourse(cid)}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
