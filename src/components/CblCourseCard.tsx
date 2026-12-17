import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Calculator,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  Plus,
  RotateCcw,
  Search,
} from 'lucide-react';
import type {
  CanvasAssignment,
  CanvasCourse,
  CblOutcomeStatus,
  CourseCblSheet,
} from '../shared/types.ts';
import { formatDueLabel } from '../utils/dateBuckets.ts';
import { simulateCourseGrade } from '../utils/gradeMetrics.ts';

function OutcomeStatusText({ status }: { status: CblOutcomeStatus }) {
  if (status === 'exceeds') {
    return (
      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Exceeds</span>
      </span>
    );
  }
  if (status === 'mastered') {
    return (
      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Mastered</span>
      </span>
    );
  }
  if (status === 'approaching') {
    return (
      <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>Approaching</span>
      </span>
    );
  }
  if (status === 'developing') {
    return (
      <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 font-medium">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
        <span>Developing</span>
      </span>
    );
  }
  return <span className="text-[var(--tarp-text-muted)]">Not assessed</span>;
}

function letterToneClasses(letter: string | null): string {
  if (!letter) {
    return 'bg-[var(--tarp-surface-muted)] border-[var(--tarp-border)] text-[var(--tarp-text-secondary)]';
  }
  const upper = letter.trim().toUpperCase();
  if (upper.startsWith('A') || upper === 'E' || upper === 'EXCEEDS' || upper === 'M') {
    return 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300';
  }
  if (upper.startsWith('B')) {
    return 'bg-sky-50 dark:bg-sky-950/50 border-sky-200 dark:border-sky-800/70 text-sky-800 dark:text-sky-300';
  }
  if (upper.startsWith('C')) {
    return 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300';
  }
  return 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-900/70 text-red-800 dark:text-red-300';
}

interface CblCourseCardProps {
  sheet: CourseCblSheet;
  course?: CanvasCourse;
  courseAssignments: CanvasAssignment[];
  defaultSimulatorOpen?: boolean;
  onPinSheetForCourse: (courseId: string) => void;
}

type AssignmentFilterMode = 'open' | 'all' | 'testing';

export function CblCourseCard({
  sheet,
  course,
  courseAssignments,
  defaultSimulatorOpen = false,
  onPinSheetForCourse,
}: CblCourseCardProps) {
  const [simulatorOpen, setSimulatorOpen] = useState(defaultSimulatorOpen);
  const [whatIfScores, setWhatIfScores] = useState<Record<string, number>>({});
  const [whatIfOutcomeScores, setWhatIfOutcomeScores] = useState<Record<string, number>>({});
  const [assignmentFilter, setAssignmentFilter] = useState<AssignmentFilterMode>('open');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (defaultSimulatorOpen) {
      setSimulatorOpen(true);
    }
  }, [defaultSimulatorOpen]);

  const simulation = useMemo(
    () =>
      simulateCourseGrade({
        course,
        cblSheet: sheet,
        courseAssignments,
        whatIfScores,
        whatIfOutcomeScores,
      }),
    [course, sheet, courseAssignments, whatIfScores, whatIfOutcomeScores]
  );

  const groupNameById = useMemo(() => {
    const map = new Map<string, { name: string; weight: number }>();
    for (const g of sheet.assignmentGroups ?? []) {
      map.set(g.id, { name: g.name, weight: g.weight });
    }
    return map;
  }, [sheet.assignmentGroups]);

  const testableAssignments = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const list = courseAssignments.filter((a) => {
      if (a.isExcused || a.omitFromFinalGrade) return false;
      if (a.pointsPossible === null || a.pointsPossible <= 0) return false;
      if (query && !a.title.toLowerCase().includes(query)) return false;

      if (assignmentFilter === 'testing') {
        return Object.prototype.hasOwnProperty.call(whatIfScores, a.id);
      }
      if (assignmentFilter === 'open') {
        const isTested = Object.prototype.hasOwnProperty.call(whatIfScores, a.id);
        const isGraded = a.status === 'graded' && a.score !== null;
        return isTested || !isGraded;
      }
      return true;
    });

    // Prioritize missing, upcoming, and tested items near the top
    return [...list].sort((a, b) => {
      const aTested = Object.prototype.hasOwnProperty.call(whatIfScores, a.id) ? 1 : 0;
      const bTested = Object.prototype.hasOwnProperty.call(whatIfScores, b.id) ? 1 : 0;
      if (aTested !== bTested) return bTested - aTested;

      const aOpen = a.status !== 'graded' ? 1 : 0;
      const bOpen = b.status !== 'graded' ? 1 : 0;
      if (aOpen !== bOpen) return bOpen - aOpen;

      const aMs = a.dueAt ? Date.parse(a.dueAt) : Number.MAX_SAFE_INTEGER;
      const bMs = b.dueAt ? Date.parse(b.dueAt) : Number.MAX_SAFE_INTEGER;
      return aMs - bMs;
    });
  }, [courseAssignments, assignmentFilter, searchQuery, whatIfScores]);

  const totalTestableCount = useMemo(
    () =>
      courseAssignments.filter(
        (a) => !a.isExcused && !a.omitFromFinalGrade && a.pointsPossible !== null && a.pointsPossible > 0
      ).length,
    [courseAssignments]
  );

  function updateAssignmentTestScore(assignmentId: string, rawValue: string) {
    if (rawValue.trim() === '') {
      setWhatIfScores((prev) => {
        const next = { ...prev };
        delete next[assignmentId];
        return next;
      });
      return;
    }
    const parsed = Number.parseFloat(rawValue);
    if (Number.isNaN(parsed) || parsed < 0) return;
    setWhatIfScores((prev) => ({
      ...prev,
      [assignmentId]: Number(parsed.toFixed(2)),
    }));
  }

  function applyQuickPercent(assignment: CanvasAssignment, pct: number) {
    if (!assignment.pointsPossible || assignment.pointsPossible <= 0) return;
    const score = Number(((assignment.pointsPossible * pct) / 100).toFixed(2));
    setWhatIfScores((prev) => ({
      ...prev,
      [assignment.id]: score,
    }));
  }

  function clearSingleAssignment(assignmentId: string) {
    setWhatIfScores((prev) => {
      const next = { ...prev };
      delete next[assignmentId];
      return next;
    });
  }

  function updateOutcomeTestScore(outcomeId: string, rawValue: string) {
    if (rawValue.trim() === '') {
      setWhatIfOutcomeScores((prev) => {
        const next = { ...prev };
        delete next[outcomeId];
        return next;
      });
      return;
    }
    const parsed = Number.parseFloat(rawValue);
    if (Number.isNaN(parsed) || parsed < 0) return;
    setWhatIfOutcomeScores((prev) => ({
      ...prev,
      [outcomeId]: Number(parsed.toFixed(2)),
    }));
  }

  function resetAllSimulations() {
    setWhatIfScores({});
    setWhatIfOutcomeScores({});
  }

  const hasActiveTests = simulation.activeTestCount > 0;
  const openCount = useMemo(
    () =>
      courseAssignments.filter(
        (a) =>
          !a.isExcused &&
          !a.omitFromFinalGrade &&
          a.pointsPossible !== null &&
          a.pointsPossible > 0 &&
          a.status !== 'graded'
      ).length,
    [courseAssignments]
  );

  return (
    <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
      {/* Course Sheet Header with Official Canvas Gradebook Letter Grade */}
      <div className="px-5 py-4 border-b border-[var(--tarp-border)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          {(() => {
            const tileLetter =
              hasActiveTests && simulation.hasOfficialScheme
                ? simulation.projectedLetter
                : simulation.baselineLetter;
            const tilePercent =
              hasActiveTests && simulation.hasOfficialScheme
                ? simulation.projectedPercent
                : simulation.baselinePercent;
            return (
              <div
                className={`w-12 h-12 rounded-lg border flex flex-col items-center justify-center shrink-0 ${letterToneClasses(
                  tileLetter
                )}`}
                title={
                  tileLetter
                    ? `${simulation.baselineSourceLabel}: ${tileLetter}`
                    : 'No letter grade posted in Canvas'
                }
              >
                <span className="font-display text-lg font-bold leading-none">
                  {tileLetter ?? '—'}
                </span>
                {tilePercent !== null && (
                  <span className="text-[11px] font-mono tabular-nums mt-0.5 opacity-90">
                    {tilePercent}%
                  </span>
                )}
              </div>
            );
          })()}

          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <span
                aria-hidden="true"
                className="w-2.5 h-2.5 rounded-xs shrink-0"
                style={{ backgroundColor: sheet.courseColor }}
              />
              <h2 className="font-display text-base font-bold text-[var(--tarp-text)] truncate">
                {sheet.courseName}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-[var(--tarp-text-muted)] mt-1">
              {sheet.teacherName && <span className="truncate">{sheet.teacherName}</span>}
              {sheet.teacherName && <span aria-hidden="true">·</span>}
              <span>
                {simulation.baselineLetter ? (
                  <>
                    Canvas grade: {simulation.baselineLetter}
                    {simulation.baselinePercent !== null && (
                      <span className="font-mono tabular-nums">
                        {' '}
                        ({simulation.baselinePercent}%)
                      </span>
                    )}
                  </>
                ) : simulation.baselinePercent !== null ? (
                  <>
                    Not posted · Current score:{' '}
                    <span className="font-mono tabular-nums">{simulation.baselinePercent}%</span>
                  </>
                ) : (
                  'Not posted'
                )}
              </span>
              {(simulation.baselineLetter !== null || simulation.baselinePercent !== null) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{simulation.baselineSourceLabel}</span>
                </>
              )}
              {sheet.overrideGrade && sheet.finalGrade && sheet.overrideGrade !== sheet.finalGrade && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Calculated: {sheet.finalGrade}</span>
                </>
              )}
            </div>

            {hasActiveTests && (
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs font-medium">
                {simulation.hasOfficialScheme ? (
                  <span
                    className={
                      simulation.letterChanged
                        ? simulation.letterDirection === 'up'
                          ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                          : 'text-red-700 dark:text-red-400 font-semibold'
                        : 'text-[var(--tarp-accent-text)]'
                    }
                  >
                    What-if ({simulation.activeTestCount}{' '}
                    {simulation.activeTestCount === 1 ? 'score' : 'scores'}):{' '}
                    {simulation.baselineLetter ?? 'Not posted'}
                    {simulation.baselinePercent !== null && (
                      <span className="font-mono tabular-nums">
                        {' '}
                        ({simulation.baselinePercent}%)
                      </span>
                    )}{' '}
                    → {simulation.projectedLetter ?? '—'}
                    {simulation.projectedPercent !== null && (
                      <span className="font-mono tabular-nums">
                        {' '}
                        ({simulation.projectedPercent}%)
                      </span>
                    )}
                    {simulation.letterChanged
                      ? ' · Letter grade changes'
                      : ' · Letter stays the same'}
                  </span>
                ) : (
                  <span className="text-[var(--tarp-accent-text)]">
                    What-if ({simulation.activeTestCount}{' '}
                    {simulation.activeTestCount === 1 ? 'score' : 'scores'}):{' '}
                    <span className="font-mono tabular-nums">
                      {simulation.baselinePercent !== null ? `${simulation.baselinePercent}%` : '—'}{' '}
                      →{' '}
                      {simulation.projectedPercent !== null ? `${simulation.projectedPercent}%` : '—'}
                      {simulation.percentDelta !== null && simulation.percentDelta !== 0
                        ? ` (${simulation.percentDelta > 0 ? '+' : ''}${simulation.percentDelta}%)`
                        : ''}
                    </span>{' '}
                    · Percentage only (Canvas grading scheme not shared)
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSimulatorOpen((prev) => !prev)}
            aria-expanded={simulatorOpen}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
              simulatorOpen || hasActiveTests
                ? 'bg-[var(--tarp-accent)] border-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)]'
                : 'bg-[var(--tarp-surface-muted)] border-[var(--tarp-border-strong)] text-[var(--tarp-text)] hover:bg-[var(--tarp-surface-strong)]'
            }`}
          >
            <Calculator className="w-3.5 h-3.5" />
            <span>
              {simulatorOpen
                ? 'Hide grade tester'
                : hasActiveTests
                  ? `Testing grades (${simulation.activeTestCount})`
                  : 'Test assignment grades'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onPinSheetForCourse(sheet.courseId)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--tarp-text-secondary)] bg-[var(--tarp-surface-strong)] hover:opacity-90 transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Pin CBL sheet</span>
          </button>

          {sheet.gradesUrl && (
            <a
              href={sheet.gradesUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[var(--tarp-accent-text)] bg-[var(--tarp-accent-soft)] hover:opacity-90 transition-colors whitespace-nowrap"
            >
              <span>Canvas Grades</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>

      {/* Interactive What-If Assignment Grade Tester */}
      {simulatorOpen && (
        <div className="border-b border-[var(--tarp-border)] bg-[var(--tarp-surface-muted)] p-5 space-y-4">
          {/* Top Projection Comparison */}
          <div className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                {/* Current Grade Box */}
                <div className="px-3.5 py-2 rounded-lg border border-[var(--tarp-border)] bg-[var(--tarp-surface-muted)]">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--tarp-text-muted)]">
                    Current (Canvas)
                  </p>
                  <p className="font-display text-lg font-bold text-[var(--tarp-text)] tabular-nums">
                    {simulation.baselineLetter ?? (
                      <span className="text-sm font-sans font-semibold text-[var(--tarp-text-muted)]">
                        Not posted
                      </span>
                    )}
                    {simulation.baselinePercent !== null && (
                      <span className="ml-1.5 text-sm font-mono font-normal text-[var(--tarp-text-secondary)]">
                        {simulation.baselinePercent}%
                      </span>
                    )}
                  </p>
                </div>

                <ArrowRight className="w-4 h-4 text-[var(--tarp-text-muted)] shrink-0" />

                {/* Projected Grade Box */}
                <div
                  className={`px-3.5 py-2 rounded-lg border ${
                    hasActiveTests
                      ? simulation.hasOfficialScheme
                        ? letterToneClasses(simulation.projectedLetter)
                        : 'border-[var(--tarp-accent-border)] bg-[var(--tarp-accent-soft)] text-[var(--tarp-accent-text)]'
                      : 'border-[var(--tarp-border)] bg-[var(--tarp-surface-muted)] text-[var(--tarp-text)]'
                  }`}
                >
                  <p className="text-[11px] font-medium uppercase tracking-wider opacity-80">
                    What-If Overall
                  </p>
                  {hasActiveTests && !simulation.hasOfficialScheme ? (
                    <p className="font-mono text-lg font-bold tabular-nums">
                      {simulation.projectedPercent !== null ? `${simulation.projectedPercent}%` : '—'}
                      {simulation.percentDelta !== null && simulation.percentDelta !== 0 && (
                        <span className="ml-1.5 text-xs font-mono font-normal">
                          ({simulation.percentDelta > 0 ? '+' : ''}
                          {simulation.percentDelta}%)
                        </span>
                      )}
                    </p>
                  ) : (
                    <p className="font-display text-lg font-bold tabular-nums">
                      {simulation.projectedLetter ?? (
                        <span className="text-sm font-sans font-semibold text-[var(--tarp-text-muted)]">
                          {hasActiveTests ? '—' : 'Not posted'}
                        </span>
                      )}
                      {simulation.projectedPercent !== null && (
                        <span className="ml-1.5 text-sm font-mono font-normal opacity-90">
                          {simulation.projectedPercent}%
                        </span>
                      )}
                      {hasActiveTests &&
                        simulation.percentDelta !== null &&
                        simulation.percentDelta !== 0 && (
                          <span className="ml-1.5 text-xs font-mono">
                            ({simulation.percentDelta > 0 ? '+' : ''}
                            {simulation.percentDelta}%)
                          </span>
                        )}
                    </p>
                  )}
                </div>

                {/* Change Verdict */}
                <div className="text-xs space-y-0.5">
                  {hasActiveTests ? (
                    simulation.hasOfficialScheme ? (
                      simulation.letterChanged ? (
                        <p
                          className={`font-semibold ${
                            simulation.letterDirection === 'up'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          Overall letter grade changes: {simulation.baselineLetter ?? 'Not posted'} →{' '}
                          {simulation.projectedLetter}
                        </p>
                      ) : (
                        <p className="font-semibold text-[var(--tarp-text)]">
                          Overall letter grade stays{' '}
                          {simulation.projectedLetter ?? simulation.baselineLetter ?? '—'}
                        </p>
                      )
                    ) : (
                      <>
                        <p className="font-semibold text-[var(--tarp-text)] tabular-nums">
                          Projected score:{' '}
                          <span className="font-mono">
                            {simulation.projectedPercent !== null
                              ? `${simulation.projectedPercent}%`
                              : '—'}
                          </span>
                          {simulation.percentDelta !== null && simulation.percentDelta !== 0 && (
                            <span className="ml-1 font-mono text-[var(--tarp-accent-text)]">
                              ({simulation.percentDelta > 0 ? '+' : ''}
                              {simulation.percentDelta}%)
                            </span>
                          )}
                        </p>
                        <p className="text-[var(--tarp-text-muted)]">
                          Canvas did not share a grading scheme for this class — percentage impact only
                        </p>
                      </>
                    )
                  ) : (
                    <p className="font-medium text-[var(--tarp-text-secondary)]">
                      Enter a test score below to see how your overall grade changes
                    </p>
                  )}

                  {simulation.nextThreshold && (
                    <p className="text-[var(--tarp-text-muted)] tabular-nums">
                      <span className="font-mono">{simulation.nextThreshold.deltaPercent}%</span> away
                      from{' '}
                      <span className="font-semibold text-[var(--tarp-text-secondary)]">
                        {simulation.nextThreshold.nextLetter}
                      </span>{' '}
                      (<span className="font-mono">{simulation.nextThreshold.minPercent}%</span>)
                    </p>
                  )}
                </div>
              </div>

              {hasActiveTests && (
                <button
                  type="button"
                  onClick={resetAllSimulations}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--tarp-border-strong)] bg-[var(--tarp-surface-muted)] text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-strong)] self-start sm:self-center shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset all</span>
                </button>
              )}
            </div>

            {/* Canvas Grading Scheme & Calculation Method Metadata */}
            <div className="pt-3 border-t border-[var(--tarp-border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[var(--tarp-text-muted)]">
                <span>
                  {simulation.hasOfficialScheme
                    ? sheet.gradingSchemeTitle
                      ? `Canvas grading scheme: ${sheet.gradingSchemeTitle}`
                      : 'Canvas grading scheme (official)'
                    : 'Canvas grading scheme not shared for this class'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Method:{' '}
                  {simulation.calculationMethod === 'weighted_groups'
                    ? 'Weighted categories'
                    : simulation.calculationMethod === 'cbl_outcomes'
                      ? 'CBL mastery average'
                      : 'Total points'}
                </span>
              </div>

              {simulation.hasOfficialScheme && (
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono tabular-nums text-[11px] text-[var(--tarp-text-muted)]">
                  {simulation.activeScheme.slice(0, 6).map((entry) => (
                    <span key={entry.name}>
                      {entry.name}≥{entry.minPercent}%
                    </span>
                  ))}
                </div>
              )}
            </div>

            {simulation.groupBreakdown.length > 0 && sheet.applyAssignmentGroupWeights && (
              <div className="pt-2 flex flex-wrap gap-2">
                {simulation.groupBreakdown.map((grp) => (
                  <div
                    key={grp.id}
                    className="px-2.5 py-1 rounded-md bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] text-xs tabular-nums"
                  >
                    <span className="font-medium text-[var(--tarp-text)]">{grp.name}</span>{' '}
                    <span className="text-[var(--tarp-text-muted)]">({grp.weight}%):</span>{' '}
                    <span className="font-mono font-semibold text-[var(--tarp-text-secondary)]">
                      {grp.basePercent !== null ? `${grp.basePercent.toFixed(1)}%` : '—'}
                      {hasActiveTests &&
                      grp.projectedPercent !== null &&
                      grp.projectedPercent !== grp.basePercent
                        ? ` → ${grp.projectedPercent.toFixed(1)}%`
                        : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Assignment Filter & Search */}
          {totalTestableCount > 0 ? (
            <div className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-[var(--tarp-border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div
                  role="tablist"
                  aria-label="Filter assignments to test"
                  className="inline-flex items-center gap-1 p-0.5 bg-[var(--tarp-surface-muted)] rounded-lg self-start"
                >
                  {(
                    [
                      { id: 'open', label: `Open & missing (${openCount})` },
                      { id: 'all', label: `All (${totalTestableCount})` },
                      { id: 'testing', label: `Testing (${Object.keys(whatIfScores).length})` },
                    ] as const
                  ).map((tab) => {
                    const active = assignmentFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setAssignmentFilter(tab.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                            : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                <div className="relative w-full sm:w-56">
                  <Search className="w-3.5 h-3.5 text-[var(--tarp-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Find an assignment..."
                    aria-label="Search assignments in course"
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] rounded-lg text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                  />
                </div>
              </div>

              {testableAssignments.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-[var(--tarp-text-muted)]">
                  {assignmentFilter === 'open' && openCount === 0
                    ? 'No ungraded or missing assignments left. Switch to "All" above to test retakes or edits on graded assignments.'
                    : assignmentFilter === 'testing'
                      ? 'No test scores entered yet. Switch to "Open & missing" or "All" to test a grade.'
                      : 'No scored assignments match your search.'}
                </div>
              ) : (
                <ul className="divide-y divide-[var(--tarp-border-subtle)] max-h-[380px] overflow-y-auto">
                  {testableAssignments.map((a) => {
                    const pointsPossible = a.pointsPossible ?? 0;
                    const isTested = Object.prototype.hasOwnProperty.call(whatIfScores, a.id);
                    const displayScore = isTested ? whatIfScores[a.id] : a.score;
                    const displayPct =
                      displayScore !== null && pointsPossible > 0
                        ? Math.round((displayScore / pointsPossible) * 100)
                        : null;
                    const grp = a.assignmentGroupId
                      ? groupNameById.get(a.assignmentGroupId)
                      : undefined;

                    return (
                      <li
                        key={a.id}
                        className={`px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3 transition-colors ${
                          isTested
                            ? 'bg-[var(--tarp-accent-soft)]/50'
                            : 'hover:bg-[var(--tarp-surface-muted)]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <p className="text-sm font-medium text-[var(--tarp-text)] truncate">
                              {a.title}
                            </p>
                            {isTested && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] shrink-0">
                                Test
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--tarp-text-muted)] mt-0.5">
                            <span>
                              {a.status === 'missing'
                                ? a.isIncomplete
                                  ? 'Missing / Incomplete'
                                  : 'Missing'
                                : a.status === 'graded'
                                  ? `Current: ${a.score ?? 0}/${pointsPossible}`
                                  : a.status === 'submitted'
                                    ? 'Submitted (ungraded)'
                                    : a.dueAt
                                      ? `Due ${formatDueLabel(a.dueAt)}`
                                      : 'Upcoming'}
                            </span>
                            {grp && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {grp.name}
                                  {sheet.applyAssignmentGroupWeights && grp.weight > 0
                                    ? ` (${grp.weight}%)`
                                    : ''}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <div className="inline-flex items-center gap-1">
                            {[100, 90, 80, 70, 0].map((pct) => (
                              <button
                                key={pct}
                                type="button"
                                onClick={() => applyQuickPercent(a, pct)}
                                className="px-2 py-1 rounded text-[11px] font-mono font-medium border border-[var(--tarp-border)] bg-[var(--tarp-surface)] text-[var(--tarp-text-secondary)] hover:border-[var(--tarp-accent)] hover:text-[var(--tarp-accent-text)] transition-colors"
                              >
                                {pct}%
                              </button>
                            ))}
                          </div>

                          <div className="inline-flex items-center gap-1.5">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              aria-label={`Test score for ${a.title}`}
                              value={isTested ? whatIfScores[a.id] : ''}
                              onChange={(e) => updateAssignmentTestScore(a.id, e.target.value)}
                              placeholder={a.score !== null ? String(a.score) : 'Score'}
                              className="w-20 px-2 py-1 text-xs font-mono tabular-nums text-right bg-[var(--tarp-surface)] border border-[var(--tarp-border-strong)] rounded-md text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                            />
                            <span className="text-xs font-mono tabular-nums text-[var(--tarp-text-muted)]">
                              / {pointsPossible}
                              {displayPct !== null ? ` (${displayPct}%)` : ''}
                            </span>
                          </div>

                          {isTested && (
                            <button
                              type="button"
                              onClick={() => clearSingleAssignment(a.id)}
                              className="text-xs font-medium text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)] px-1.5 py-1"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : (
            <p className="text-xs text-[var(--tarp-text-muted)]">
              No point-based assignments are published for this course yet.
              {sheet.outcomes.length > 0
                ? ' You can test CBL outcome scores in the outcomes table below.'
                : ''}
            </p>
          )}
        </div>
      )}

      {/* Discovered Module Links */}
      {sheet.discoveredLinks.length > 0 && (
        <div className="px-5 py-3 bg-[var(--tarp-surface-muted)] border-b border-[var(--tarp-border-subtle)] flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-[var(--tarp-text-secondary)] mr-1">
            Course CBL links:
          </span>
          {sheet.discoveredLinks.map((link) => (
            <a
              key={link.id}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-[var(--tarp-surface)] border border-[var(--tarp-border)] text-[var(--tarp-accent-text)] hover:border-[var(--tarp-accent-border)] transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate max-w-[220px]">{link.title}</span>
              <ExternalLink className="w-3 h-3 shrink-0" />
            </a>
          ))}
        </div>
      )}

      {/* Canvas Learning Mastery Outcomes Table */}
      {sheet.outcomes.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--tarp-border-subtle)] text-xs font-medium text-[var(--tarp-text-muted)]">
                <th className="py-2.5 px-5">Competency / Outcome</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Assessed</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Mastery</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Score</th>
                {simulatorOpen && (
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">What-If</th>
                )}
                <th className="py-2.5 px-5 text-right whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--tarp-border-subtle)] text-sm">
              {sheet.outcomes.map((outcome) => {
                const isTestedOutcome = Object.prototype.hasOwnProperty.call(
                  whatIfOutcomeScores,
                  outcome.id
                );
                return (
                  <tr
                    key={outcome.id}
                    className="hover:bg-[var(--tarp-surface-muted)] transition-colors"
                  >
                    <td className="tarp-row py-2.5 px-5">
                      <p className="font-medium text-[var(--tarp-text)]">{outcome.title}</p>
                      {outcome.description && (
                        <p className="text-xs text-[var(--tarp-text-muted)] line-clamp-1 mt-0.5">
                          {outcome.description}
                        </p>
                      )}
                    </td>
                    <td className="tarp-row py-2.5 px-4 text-right font-mono tabular-nums text-xs text-[var(--tarp-text-muted)]">
                      {outcome.assessmentsCount}
                    </td>
                    <td className="tarp-row py-2.5 px-4 text-right font-mono tabular-nums text-xs text-[var(--tarp-text-muted)]">
                      {outcome.masteryPoints !== null
                        ? `${outcome.masteryPoints}${outcome.pointsPossible ? `/${outcome.pointsPossible}` : ''}`
                        : '—'}
                    </td>
                    <td className="tarp-row py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[var(--tarp-text)]">
                      {outcome.score !== null
                        ? outcome.pointsPossible !== null
                          ? `${outcome.score.toFixed(1)}/${outcome.pointsPossible}`
                          : outcome.score.toFixed(1)
                        : '—'}
                    </td>
                    {simulatorOpen && (
                      <td className="tarp-row py-2.5 px-4 text-right">
                        <input
                          type="number"
                          min={0}
                          max={outcome.pointsPossible ?? 4}
                          step="0.1"
                          aria-label={`Test outcome score for ${outcome.title}`}
                          value={isTestedOutcome ? whatIfOutcomeScores[outcome.id] : ''}
                          onChange={(e) => updateOutcomeTestScore(outcome.id, e.target.value)}
                          placeholder={outcome.score !== null ? outcome.score.toFixed(1) : '—'}
                          className="w-16 px-2 py-1 text-xs font-mono tabular-nums text-right bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-strong)] rounded-md text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)]"
                        />
                      </td>
                    )}
                    <td className="tarp-row py-2.5 px-5 text-right text-xs whitespace-nowrap">
                      <OutcomeStatusText status={outcome.status} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="px-5 py-4 text-xs text-[var(--tarp-text-muted)] flex flex-wrap items-center justify-between gap-2">
          <span>
            Canvas Learning Mastery outcomes are not published for this course. Use{' '}
            <strong>Test assignment grades</strong> above to see how upcoming or missing work affects your letter grade, or open <strong>Canvas Grades</strong>.
          </span>
        </div>
      )}
    </section>
  );
}
