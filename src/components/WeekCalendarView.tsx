import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Check } from 'lucide-react';
import type { CanvasAssignment } from '../shared/types.ts';
import { addDays, isSameDay, startOfWeekMonday } from '../utils/dateBuckets.ts';

interface WeekCalendarViewProps {
  assignments: CanvasAssignment[];
  selectedCourseId: string | null;
  localDoneIds: Set<string>;
  onOpenAssignment: (assignment: CanvasAssignment) => void;
}

export function WeekCalendarView({
  assignments,
  selectedCourseId,
  localDoneIds,
  onOpenAssignment,
}: WeekCalendarViewProps) {
  const [weekOffset, setWeekOffset] = useState(0);
  const today = new Date();

  const weekStart = useMemo(() => {
    return addDays(startOfWeekMonday(today), weekOffset * 7);
  }, [weekOffset]);

  const days = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  }, [weekStart]);

  const rangeLabel = useMemo(() => {
    const end = days[6];
    const startStr = weekStart.toLocaleDateString([], { month: 'short', day: 'numeric' });
    const endStr = end.toLocaleDateString([], {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    return `${startStr} – ${endStr}`;
  }, [days, weekStart]);

  const assignmentsByDay = useMemo(() => {
    const map = new Map<number, CanvasAssignment[]>();
    for (let i = 0; i < 7; i += 1) {
      map.set(i, []);
    }

    for (const item of assignments) {
      if (selectedCourseId && item.courseId !== selectedCourseId) continue;
      if (!item.dueAt) continue;
      const dueDate = new Date(item.dueAt);
      if (Number.isNaN(dueDate.getTime())) continue;

      for (let i = 0; i < 7; i += 1) {
        if (isSameDay(dueDate, days[i])) {
          map.get(i)!.push(item);
          break;
        }
      }
    }
    return map;
  }, [assignments, selectedCourseId, days]);

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-6 space-y-5">
      {/* Header Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-xl font-bold text-slate-900">Weekly schedule</h1>
          <span className="text-sm text-slate-500 font-mono tabular-nums">{rangeLabel}</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setWeekOffset((w) => w - 1)}
            aria-label="Previous week"
            className="p-2 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setWeekOffset(0)}
            className="px-3.5 py-1.5 rounded-lg bg-white border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => setWeekOffset((w) => w + 1)}
            aria-label="Next week"
            className="p-2 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 7-Day Grid */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-7 divide-y md:divide-y-0 md:divide-x divide-slate-200">
        {days.map((day, idx) => {
          const isToday = isSameDay(day, today);
          const dayItems = assignmentsByDay.get(idx) ?? [];
          const weekdayLabel = day.toLocaleDateString([], { weekday: 'short' });
          const dayNum = day.getDate();

          return (
            <div
              key={day.toISOString()}
              className={`flex flex-col min-h-[180px] md:min-h-[420px] ${
                isToday ? 'bg-blue-50/35' : 'bg-white'
              }`}
            >
              {/* Day Column Header */}
              <div className="px-3 py-3 border-b border-slate-100 flex md:flex-col items-center md:items-start justify-between gap-1">
                <span
                  className={`text-xs font-medium ${
                    isToday ? 'text-blue-700' : 'text-slate-500'
                  }`}
                >
                  {weekdayLabel}
                </span>
                <span
                  className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-sm font-semibold tabular-nums ${
                    isToday ? 'bg-blue-600 text-white' : 'text-slate-900'
                  }`}
                >
                  {dayNum}
                </span>
              </div>

              {/* Day Items */}
              <div className="p-2 space-y-2 flex-1">
                {dayItems.length === 0 ? (
                  <p className="text-xs text-slate-400 px-1 py-2">No items due</p>
                ) : (
                  dayItems.map((item) => {
                    const isDone =
                      item.status === 'submitted' ||
                      item.status === 'graded' ||
                      localDoneIds.has(item.id);
                    const timeStr = item.dueAt
                      ? new Date(item.dueAt).toLocaleTimeString([], {
                          hour: 'numeric',
                          minute: '2-digit',
                        })
                      : '';

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onOpenAssignment(item)}
                        className={`w-full text-left p-2 rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                          isDone
                            ? 'bg-slate-50 border-slate-200/70 opacity-75'
                            : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5 mb-1">
                          <span className="flex items-center gap-1.5 min-w-0">
                            <span
                              aria-hidden="true"
                              className="w-2 h-2 rounded-xs shrink-0"
                              style={{ backgroundColor: item.courseColor }}
                            />
                            <span className="text-[11px] font-mono tabular-nums text-slate-500 truncate">
                              {timeStr}
                            </span>
                          </span>
                          {isDone && (
                            <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                          )}
                        </div>
                        <p
                          className={`text-xs font-medium leading-snug line-clamp-2 ${
                            isDone ? 'text-slate-500 line-through' : 'text-slate-900'
                          }`}
                        >
                          {item.title}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate mt-1">
                          {item.courseName}
                        </p>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
