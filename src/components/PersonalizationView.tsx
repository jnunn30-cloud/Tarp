import { Check, CheckCircle2, Palette, RotateCcw, Sparkles } from 'lucide-react';
import {
  THEMES,
  type DefaultStartView,
  type PersonalizationSettings,
  type ThemeDefinition,
  type ThemeId,
} from '../utils/themeManager.ts';

interface PersonalizationViewProps {
  settings: PersonalizationSettings;
  onUpdateSettings: (patch: Partial<PersonalizationSettings>) => void;
  onResetDefaults: () => void;
}

function ThemePreviewArtwork({ theme }: { theme: ThemeDefinition }) {
  const { canvas, surface, border, accent, text, muted } = theme.preview;
  return (
    <div
      aria-hidden="true"
      className="relative h-24 w-full rounded-lg border overflow-hidden p-2.5 flex flex-col justify-between"
      style={{ backgroundColor: canvas, borderColor: border }}
    >
      {/* Subtle theme-specific atmospheric accents */}
      {theme.id === 'space' && (
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 200 100"
          preserveAspectRatio="none"
        >
          <circle cx="24" cy="18" r="1.2" fill="#ffffff" fillOpacity="0.85" />
          <circle cx="66" cy="28" r="0.9" fill="#c4b5fd" fillOpacity="0.75" />
          <circle cx="138" cy="15" r="1.3" fill="#ffffff" fillOpacity="0.8" />
          <circle cx="174" cy="34" r="1" fill="#7dd3fc" fillOpacity="0.75" />
          <circle cx="154" cy="76" r="0.9" fill="#ffffff" fillOpacity="0.6" />
          <circle cx="42" cy="80" r="1" fill="#c4b5fd" fillOpacity="0.6" />
        </svg>
      )}
      {theme.id === 'ocean' && (
        <svg
          className="absolute inset-x-0 bottom-0 w-full h-12 pointer-events-none"
          viewBox="0 0 200 50"
          preserveAspectRatio="none"
        >
          <path
            d="M0 24 Q 40 12, 85 24 T 170 22 T 200 20 L 200 50 L 0 50 Z"
            fill="#06b6d4"
            fillOpacity="0.14"
          />
          <path
            d="M0 34 Q 50 24, 100 34 T 200 32 L 200 50 L 0 50 Z"
            fill="#2dd4bf"
            fillOpacity="0.1"
          />
        </svg>
      )}
      {theme.id === 'nature' && (
        <svg
          className="absolute -right-3 -top-3 w-20 h-20 pointer-events-none"
          viewBox="0 0 80 80"
        >
          <path
            d="M72 8 C 46 10, 26 28, 24 56 C 48 54, 68 36, 72 8 Z"
            fill="#16a34a"
            fillOpacity="0.14"
          />
        </svg>
      )}
      {theme.id === 'sunset' && (
        <div
          className="absolute -top-6 -right-4 w-24 h-24 rounded-full pointer-events-none"
          style={{
            background: 'radial-gradient(circle, rgba(251,146,60,0.32) 0%, transparent 70%)',
          }}
        />
      )}
      {theme.id === 'blossom' && (
        <svg
          className="absolute right-1 top-1 w-16 h-16 pointer-events-none"
          viewBox="0 0 64 64"
        >
          <circle cx="44" cy="18" r="5" fill="#f472b6" fillOpacity="0.22" />
          <circle cx="52" cy="25" r="4" fill="#fb7185" fillOpacity="0.2" />
          <circle cx="36" cy="26" r="3.5" fill="#f472b6" fillOpacity="0.16" />
        </svg>
      )}

      {/* Mini UI header bar */}
      <div className="relative z-10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: accent }} />
          <span className="h-2 w-10 rounded-xs" style={{ backgroundColor: text, opacity: 0.78 }} />
        </div>
        <span className="h-3.5 w-10 rounded-sm" style={{ backgroundColor: accent }} />
      </div>

      {/* Mini content card */}
      <div
        className="relative z-10 rounded-md border p-2 space-y-1.5"
        style={{ backgroundColor: surface, borderColor: border }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="h-2 w-20 rounded-xs" style={{ backgroundColor: text, opacity: 0.8 }} />
          <span className="h-1.5 w-7 rounded-xs" style={{ backgroundColor: accent }} />
        </div>
        <div className="h-1.5 w-28 rounded-xs" style={{ backgroundColor: muted, opacity: 0.45 }} />
      </div>
    </div>
  );
}

export function PersonalizationView({
  settings,
  onUpdateSettings,
  onResetDefaults,
}: PersonalizationViewProps) {
  const classicThemes = THEMES.filter((t) => t.category === 'Classic');
  const playfulThemes = THEMES.filter((t) => t.category === 'Playful');

  function renderThemeCard(theme: ThemeDefinition) {
    const selected = settings.themeId === theme.id;
    return (
      <button
        key={theme.id}
        type="button"
        onClick={() => onUpdateSettings({ themeId: theme.id as ThemeId })}
        aria-pressed={selected}
        className={`text-left p-3.5 rounded-xl border transition-colors flex flex-col gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tarp-accent)] ${
          selected
            ? 'bg-[var(--tarp-accent-soft)] border-[var(--tarp-accent)]'
            : 'bg-[var(--tarp-surface)] border-[var(--tarp-border)] hover:border-[var(--tarp-border-strong)]'
        }`}
      >
        <ThemePreviewArtwork theme={theme} />

        <div className="space-y-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-sm font-semibold text-[var(--tarp-text)] truncate">
              {theme.name}
            </span>
            {selected && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--tarp-accent-text)] shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Active</span>
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--tarp-text-muted)] leading-relaxed">
            {theme.description}
          </p>
        </div>
      </button>
    );
  }

  return (
    <div className="max-w-[1040px] mx-auto px-4 sm:px-6 py-6 space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-[var(--tarp-text)]">
            Personalization
          </h1>
          <p className="text-sm text-[var(--tarp-text-muted)] mt-0.5">
            Switch between classic light/dark modes or playful study atmospheres, saved automatically to this browser.
          </p>
        </div>

        <button
          type="button"
          onClick={onResetDefaults}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--tarp-surface)] border border-[var(--tarp-border)] text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-muted)] transition-colors self-start sm:self-auto whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset to defaults</span>
        </button>
      </div>

      {/* Classic Themes */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 text-[var(--tarp-accent-text)]" />
          <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
            Classic modes
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {classicThemes.map(renderThemeCard)}
        </div>
      </section>

      {/* Playful Themes */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[var(--tarp-accent-text)]" />
          <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
            Playful themes
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {playfulThemes.map(renderThemeCard)}
        </div>
      </section>

      {/* Workspace Preferences */}
      <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--tarp-border-subtle)]">
          <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
            Workspace preferences
          </h2>
        </div>

        <div className="divide-y divide-[var(--tarp-border-subtle)]">
          {/* Atmospheric Backdrop Toggle */}
          <div className="px-5 py-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--tarp-text)]">
                Atmospheric theme backdrop
              </p>
              <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                Show subtle starfields, ocean ripples, and sky gradients on playful themes.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.showBackdropPattern}
              onClick={() =>
                onUpdateSettings({ showBackdropPattern: !settings.showBackdropPattern })
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors shrink-0 ${
                settings.showBackdropPattern
                  ? 'bg-[var(--tarp-accent)] border-[var(--tarp-accent)] text-[var(--tarp-accent-fg)]'
                  : 'bg-[var(--tarp-surface-muted)] border-[var(--tarp-border)] text-[var(--tarp-text-secondary)]'
              }`}
            >
              {settings.showBackdropPattern && <Check className="w-3.5 h-3.5" />}
              <span>{settings.showBackdropPattern ? 'Enabled' : 'Off'}</span>
            </button>
          </div>

          {/* List Density Segmented Toggle */}
          <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--tarp-text)]">
                Workspace density
              </p>
              <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                Compact mode fits more assignments and course rows on screen at once.
              </p>
            </div>
            <div
              role="radiogroup"
              aria-label="Workspace density"
              className="inline-flex items-center gap-1 p-1 rounded-lg bg-[var(--tarp-surface-track)] self-start sm:self-auto shrink-0"
            >
              <button
                type="button"
                role="radio"
                aria-checked={!settings.compactDensity}
                onClick={() => onUpdateSettings({ compactDensity: false })}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  !settings.compactDensity
                    ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                    : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
                }`}
              >
                Comfortable
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={settings.compactDensity}
                onClick={() => onUpdateSettings({ compactDensity: true })}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  settings.compactDensity
                    ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                    : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
                }`}
              >
                Compact
              </button>
            </div>
          </div>

          {/* Default Start Tab */}
          <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--tarp-text)]">
                Default start page
              </p>
              <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                Choose which page opens automatically when you sign in to Tarp.
              </p>
            </div>
            <select
              aria-label="Default start page"
              value={settings.defaultHomeView}
              onChange={(e) =>
                onUpdateSettings({ defaultHomeView: e.target.value as DefaultStartView })
              }
              className="px-3 py-1.5 rounded-lg text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] text-[var(--tarp-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)] shrink-0"
            >
              <option value="command">Command Center</option>
              <option value="upcoming">Upcoming</option>
              <option value="classes">Classes</option>
              <option value="calendar">Calendar</option>
              <option value="summary">Summary</option>
              <option value="cbl">CBL Sheets</option>
            </select>
          </div>

          {/* Custom Command Center Nickname */}
          <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <label
                htmlFor="personalize-nickname-input"
                className="block text-sm font-medium text-[var(--tarp-text)]"
              >
                Command Center greeting name
              </label>
              <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                Leave blank to use your Canvas profile name.
              </p>
            </div>
            <input
              id="personalize-nickname-input"
              type="text"
              maxLength={40}
              value={settings.customNickname}
              onChange={(e) => onUpdateSettings({ customNickname: e.target.value })}
              placeholder="Canvas profile name"
              className="w-full sm:w-56 px-3 py-1.5 rounded-lg text-sm bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border)] text-[var(--tarp-text)] placeholder:text-[var(--tarp-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--tarp-accent)] shrink-0"
            />
          </div>
        </div>
      </section>
    </div>
  );
}
