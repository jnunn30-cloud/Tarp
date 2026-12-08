import { LogOut, RefreshCw, Layers } from 'lucide-react';
import type { CanvasConnectionMode, CanvasCourse, CanvasUserProfile } from '../shared/types.ts';

interface CourseSidebarProps {
  courses: CanvasCourse[];
  selectedCourseId: string | null;
  onSelectCourse: (courseId: string | null) => void;
  openCountByCourse: Record<string, number>;
  totalOpenCount: number;
  user: CanvasUserProfile;
  mode: CanvasConnectionMode;
  onSwitchAccount: () => void;
  onDisconnect: () => void;
  isLoggingOut?: boolean;
}

export function CourseSidebar({
  courses,
  selectedCourseId,
  onSelectCourse,
  openCountByCourse,
  totalOpenCount,
  user,
  mode,
  onSwitchAccount,
  onDisconnect,
  isLoggingOut = false,
}: CourseSidebarProps) {
  return (
    <aside
      aria-label="Enrolled courses"
      className="hidden lg:flex flex-col w-64 shrink-0 border-r border-slate-200 bg-white min-h-[calc(100vh-4rem)]"
    >
      <div className="p-4 flex-1 overflow-y-auto">
        <button
          type="button"
          onClick={() => onSelectCourse(null)}
          className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
            selectedCourseId === null
              ? 'bg-blue-50 text-blue-700'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <span className="flex items-center gap-2.5 truncate">
            <Layers className="w-4 h-4 shrink-0" />
            <span className="truncate">All classes</span>
          </span>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {totalOpenCount}
          </span>
        </button>

        <div className="mt-5 mb-2 px-3 text-xs font-medium text-slate-500">
          Enrolled courses
        </div>

        <ul className="space-y-0.5">
          {courses.map((course) => {
            const isSelected = selectedCourseId === course.id;
            const openCount = openCountByCourse[course.id] ?? 0;
            return (
              <li key={course.id}>
                <button
                  type="button"
                  onClick={() => onSelectCourse(course.id)}
                  title={course.name}
                  className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors text-left ${
                    isSelected
                      ? 'bg-blue-50 text-blue-700 font-medium'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span
                      aria-hidden="true"
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: course.color }}
                    />
                    <span className="truncate">{course.name}</span>
                  </span>
                  {openCount > 0 && (
                    <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                      {openCount}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Account Footer */}
      <div className="p-4 border-t border-slate-200 bg-slate-50/70 space-y-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900 truncate">{user.name}</p>
          <p className="text-xs text-slate-500 truncate mt-0.5">
            {user.institutionHost} · {mode === 'token' ? 'API sync' : 'Calendar feed'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onSwitchAccount}
            disabled={isLoggingOut}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Switch</span>
          </button>
          <button
            type="button"
            onClick={onDisconnect}
            disabled={isLoggingOut}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 disabled:opacity-60 transition-colors whitespace-nowrap"
            title="Log out of Canvas account"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{isLoggingOut ? 'Logging out...' : 'Log out'}</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
