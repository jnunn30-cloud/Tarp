import { useRef, useState, type DragEvent } from 'react';
import {
  Check,
  CheckCircle2,
  ImagePlus,
  Palette,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import {
  ACCENT_SWATCHES,
  COLOR_PALETTE_PRESETS,
  THEMES,
  isHexDark,
  type BackgroundImageFit,
  type CustomColorPalette,
  type DefaultStartView,
  type FontStyleId,
  type PersonalizationSettings,
  type ThemeDefinition,
  type ThemeId,
} from '../utils/themeManager.ts';
import type { StoredBackgroundImage } from '../utils/backgroundVault.ts';

interface PersonalizationViewProps {
  settings: PersonalizationSettings;
  onUpdateSettings: (patch: Partial<PersonalizationSettings>) => void;
  onResetDefaults: () => void;
  backgroundImage: StoredBackgroundImage | null;
  onUploadBackgroundImage: (file: File) => Promise<void>;
  onClearBackgroundImage: () => Promise<void>;
}

function ThemePreviewArtwork({ theme }: { theme: ThemeDefinition }) {
  const { canvas, surface, border, accent, text, muted } = theme.preview;
  return (
    <div
      aria-hidden="true"
      className="relative h-24 w-full rounded-lg border overflow-hidden p-2.5 flex flex-col justify-between"
      style={{ backgroundColor: canvas, borderColor: border }}
    >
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

      <div className="relative z-10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: accent }} />
          <span className="h-2 w-10 rounded-xs" style={{ backgroundColor: text, opacity: 0.78 }} />
        </div>
        <span className="h-3.5 w-10 rounded-sm" style={{ backgroundColor: accent }} />
      </div>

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
  backgroundImage,
  onUploadBackgroundImage,
  onClearBackgroundImage,
}: PersonalizationViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);

  const activeBaseTheme = THEMES.find((t) => t.id === settings.themeId) ?? THEMES[0];
  const classicThemes = THEMES.filter((t) => t.category === 'Classic');
  const playfulThemes = THEMES.filter((t) => t.category === 'Playful');

  const activeBgHex = settings.customPalette?.bg ?? activeBaseTheme.preview.canvas;
  const activeSurfaceHex = settings.customPalette?.surface ?? activeBaseTheme.preview.surface;
  const activeAccentHex = settings.customPalette?.accent ?? activeBaseTheme.preview.accent;
  const hasCustomPalette = Boolean(
    settings.customPalette?.bg || settings.customPalette?.surface || settings.customPalette?.accent
  );

  function updateCustomPalette(patch: Partial<CustomColorPalette>) {
    const next: CustomColorPalette = {
      ...(settings.customPalette ?? {}),
      ...patch,
    };
    if (!patch.presetId) {
      delete next.presetId;
    }
    onUpdateSettings({ customPalette: next });
  }

  async function handleFileSelected(file: File | null | undefined) {
    if (!file) return;
    setImageError(null);
    setIsProcessingImage(true);
    try {
      await onUploadBackgroundImage(file);
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'Could not save background image.');
    } finally {
      setIsProcessingImage(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDraggingFile(false);
    const file = event.dataTransfer.files?.[0];
    void handleFileSelected(file);
  }

  function renderThemeCard(theme: ThemeDefinition) {
    const selected = settings.themeId === theme.id && !hasCustomPalette;
    return (
      <button
        key={theme.id}
        type="button"
        onClick={() => onUpdateSettings({ themeId: theme.id as ThemeId, customPalette: null })}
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

  const effectiveIsDark = isHexDark(activeSurfaceHex);
  const previewScrimColor = effectiveIsDark
    ? `rgba(6, 10, 20, ${settings.backgroundOverlayOpacity / 100})`
    : `rgba(255, 255, 255, ${settings.backgroundOverlayOpacity / 100})`;

  return (
    <div className="max-w-[1040px] mx-auto px-4 sm:px-6 py-6 space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-[var(--tarp-text)]">
            Personalization
          </h1>
          <p className="text-sm text-[var(--tarp-text-muted)] mt-0.5">
            Customize your color palette, upload a background image, and tailor how Tarp looks on this device.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setImageError(null);
            onResetDefaults();
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--tarp-surface)] border border-[var(--tarp-border)] text-[var(--tarp-text-secondary)] hover:bg-[var(--tarp-surface-muted)] transition-colors self-start sm:self-auto whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset to defaults</span>
        </button>
      </div>

      {/* Custom Color Palette Studio */}
      <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--tarp-border-subtle)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-[var(--tarp-accent-text)]" />
            <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
              Custom color palette
            </h2>
          </div>
          {hasCustomPalette && (
            <button
              type="button"
              onClick={() => onUpdateSettings({ customPalette: null })}
              className="text-xs font-medium text-[var(--tarp-accent-text)] hover:underline whitespace-nowrap"
            >
              Reset palette to theme
            </button>
          )}
        </div>

        <div className="p-5 space-y-6">
          {/* Curated Palette Presets */}
          <div className="space-y-2.5">
            <p className="text-xs font-medium text-[var(--tarp-text-muted)]">
              One-click color palettes
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {COLOR_PALETTE_PRESETS.map((preset) => {
                const isSelected = settings.customPalette?.presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() =>
                      onUpdateSettings({
                        customPalette: {
                          presetId: preset.id,
                          bg: preset.bg,
                          surface: preset.surface,
                          accent: preset.accent,
                        },
                      })
                    }
                    className={`p-2.5 rounded-lg border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tarp-accent)] ${
                      isSelected
                        ? 'bg-[var(--tarp-accent-soft)] border-[var(--tarp-accent)]'
                        : 'bg-[var(--tarp-surface-muted)] border-[var(--tarp-border)] hover:border-[var(--tarp-border-strong)]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 mb-2">
                      <span
                        className="w-4 h-4 rounded-sm border border-black/10 dark:border-white/15"
                        style={{ backgroundColor: preset.bg }}
                      />
                      <span
                        className="w-4 h-4 rounded-sm border border-black/10 dark:border-white/15"
                        style={{ backgroundColor: preset.surface }}
                      />
                      <span
                        className="w-4 h-4 rounded-sm border border-black/10 dark:border-white/15"
                        style={{ backgroundColor: preset.accent }}
                      />
                    </div>
                    <span className="block text-xs font-medium text-[var(--tarp-text)] truncate">
                      {preset.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Individual Background / Surface / Accent Pickers */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-3.5 rounded-lg bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-subtle)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <label
                  htmlFor="palette-bg-picker"
                  className="block text-sm font-medium text-[var(--tarp-text)]"
                >
                  Background
                </label>
                <span className="text-xs font-mono tabular-nums text-[var(--tarp-text-muted)] uppercase">
                  {activeBgHex}
                </span>
              </div>
              <input
                id="palette-bg-picker"
                type="color"
                value={activeBgHex}
                onChange={(e) => updateCustomPalette({ bg: e.target.value })}
                className="w-10 h-9 rounded-md border border-[var(--tarp-border)] bg-transparent cursor-pointer shrink-0"
              />
            </div>

            <div className="p-3.5 rounded-lg bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-subtle)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <label
                  htmlFor="palette-surface-picker"
                  className="block text-sm font-medium text-[var(--tarp-text)]"
                >
                  Cards &amp; sidebar
                </label>
                <span className="text-xs font-mono tabular-nums text-[var(--tarp-text-muted)] uppercase">
                  {activeSurfaceHex}
                </span>
              </div>
              <input
                id="palette-surface-picker"
                type="color"
                value={activeSurfaceHex}
                onChange={(e) => updateCustomPalette({ surface: e.target.value })}
                className="w-10 h-9 rounded-md border border-[var(--tarp-border)] bg-transparent cursor-pointer shrink-0"
              />
            </div>

            <div className="p-3.5 rounded-lg bg-[var(--tarp-surface-muted)] border border-[var(--tarp-border-subtle)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <label
                  htmlFor="palette-accent-picker"
                  className="block text-sm font-medium text-[var(--tarp-text)]"
                >
                  Accent &amp; buttons
                </label>
                <span className="text-xs font-mono tabular-nums text-[var(--tarp-text-muted)] uppercase">
                  {activeAccentHex}
                </span>
              </div>
              <input
                id="palette-accent-picker"
                type="color"
                value={activeAccentHex}
                onChange={(e) => updateCustomPalette({ accent: e.target.value })}
                className="w-10 h-9 rounded-md border border-[var(--tarp-border)] bg-transparent cursor-pointer shrink-0"
              />
            </div>
          </div>

          {/* Quick Accent Swatches */}
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-medium text-[var(--tarp-text-muted)] mr-1">
              Quick accent:
            </span>
            {ACCENT_SWATCHES.map((swatch) => {
              const selected = activeAccentHex.toLowerCase() === swatch.hex.toLowerCase();
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  title={swatch.label}
                  aria-label={`Set accent color to ${swatch.label}`}
                  aria-pressed={selected}
                  onClick={() => updateCustomPalette({ accent: swatch.hex })}
                  className={`w-7 h-7 rounded-full border transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--tarp-accent)] flex items-center justify-center ${
                    selected
                      ? 'border-[var(--tarp-text)] ring-2 ring-offset-1 ring-[var(--tarp-accent)]'
                      : 'border-black/15 dark:border-white/20'
                  }`}
                  style={{ backgroundColor: swatch.hex }}
                >
                  {selected && (
                    <Check
                      className={`w-3.5 h-3.5 ${
                        isHexDark(swatch.hex) ? 'text-white' : 'text-slate-900'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Custom Background Image Upload & Backdrop Controls */}
      <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--tarp-border-subtle)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ImagePlus className="w-4 h-4 text-[var(--tarp-accent-text)]" />
            <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
              Custom background image
            </h2>
          </div>
          {backgroundImage && (
            <button
              type="button"
              onClick={() => void onClearBackgroundImage()}
              className="inline-flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-400 hover:underline whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove image</span>
            </button>
          )}
        </div>

        <div className="p-5 space-y-5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void handleFileSelected(e.target.files?.[0])}
          />

          {imageError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-xs text-red-800 dark:text-red-300"
            >
              {imageError}
            </div>
          )}

          {!backgroundImage ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFile(true);
              }}
              onDragLeave={() => setIsDraggingFile(false)}
              onDrop={handleDrop}
              className={`rounded-xl border-2 border-dashed p-6 sm:p-8 text-center transition-colors ${
                isDraggingFile
                  ? 'border-[var(--tarp-accent)] bg-[var(--tarp-accent-soft)]'
                  : 'border-[var(--tarp-border)] bg-[var(--tarp-surface-muted)]'
              }`}
            >
              <Upload className="w-6 h-6 mx-auto text-[var(--tarp-accent-text)] mb-2.5" />
              <p className="text-sm font-medium text-[var(--tarp-text)]">
                Upload a photo, artwork, or wallpaper from your device
              </p>
              <p className="text-xs text-[var(--tarp-text-muted)] mt-1">
                Supports PNG, JPG, WebP, and GIF up to 20 MB. Saved locally in your browser.
              </p>
              <button
                type="button"
                disabled={isProcessingImage}
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-[var(--tarp-accent)] text-[var(--tarp-accent-fg)] hover:bg-[var(--tarp-accent-hover)] disabled:opacity-60 transition-colors"
              >
                <ImagePlus className="w-4 h-4" />
                <span>{isProcessingImage ? 'Processing image...' : 'Choose image'}</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Live Wallpaper Thumbnail Preview */}
              <div className="lg:col-span-5 space-y-2.5">
                <div className="relative h-44 w-full rounded-xl border border-[var(--tarp-border)] overflow-hidden bg-[var(--tarp-bg)]">
                  <div
                    className="absolute -inset-3"
                    style={{
                      backgroundImage: `url(${backgroundImage.dataUrl})`,
                      backgroundSize:
                        settings.backgroundImageFit === 'tile'
                          ? '140px'
                          : settings.backgroundImageFit,
                      backgroundPosition: 'center',
                      backgroundRepeat:
                        settings.backgroundImageFit === 'tile' ? 'repeat' : 'no-repeat',
                      filter: `blur(${settings.backgroundBlurPx}px)`,
                    }}
                  />
                  <div
                    className="absolute inset-0"
                    style={{ backgroundColor: previewScrimColor }}
                  />
                  <div className="relative z-10 h-full p-3 flex items-end justify-between gap-2">
                    <div
                      className="px-3 py-1.5 rounded-lg border border-[var(--tarp-border)] text-xs font-medium text-[var(--tarp-text)] truncate max-w-[70%]"
                      style={{ backgroundColor: 'var(--tarp-surface)' }}
                    >
                      {backgroundImage.name}
                    </div>
                    <button
                      type="button"
                      disabled={isProcessingImage}
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--tarp-surface)] border border-[var(--tarp-border)] text-[var(--tarp-text)] hover:bg-[var(--tarp-surface-muted)] transition-colors shrink-0"
                    >
                      {isProcessingImage ? 'Saving...' : 'Replace'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Wallpaper Adjustment Controls */}
              <div className="lg:col-span-7 space-y-4">
                {/* Image Fit */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-sm font-medium text-[var(--tarp-text)]">
                    Image fit
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Background image fit"
                    className="inline-flex items-center gap-1 p-1 rounded-lg bg-[var(--tarp-surface-track)] self-start sm:self-auto"
                  >
                    {(
                      [
                        { id: 'cover', label: 'Fill screen' },
                        { id: 'contain', label: 'Fit whole' },
                        { id: 'tile', label: 'Tile' },
                      ] as Array<{ id: BackgroundImageFit; label: string }>
                    ).map((opt) => {
                      const active = settings.backgroundImageFit === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => onUpdateSettings({ backgroundImageFit: opt.id })}
                          className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                              : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Dimming Scrim Slider */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="bg-overlay-slider"
                      className="text-sm font-medium text-[var(--tarp-text)]"
                    >
                      Readability dim overlay
                    </label>
                    <span className="text-xs font-mono tabular-nums text-[var(--tarp-text-muted)]">
                      {settings.backgroundOverlayOpacity}%
                    </span>
                  </div>
                  <input
                    id="bg-overlay-slider"
                    type="range"
                    min={0}
                    max={80}
                    step={5}
                    value={settings.backgroundOverlayOpacity}
                    onChange={(e) =>
                      onUpdateSettings({ backgroundOverlayOpacity: Number(e.target.value) })
                    }
                    className="w-full accent-[var(--tarp-accent)] cursor-pointer"
                  />
                </div>

                {/* Backdrop Blur Slider */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="bg-blur-slider"
                      className="text-sm font-medium text-[var(--tarp-text)]"
                    >
                      Background blur
                    </label>
                    <span className="text-xs font-mono tabular-nums text-[var(--tarp-text-muted)]">
                      {settings.backgroundBlurPx}px
                    </span>
                  </div>
                  <input
                    id="bg-blur-slider"
                    type="range"
                    min={0}
                    max={24}
                    step={2}
                    value={settings.backgroundBlurPx}
                    onChange={(e) =>
                      onUpdateSettings({ backgroundBlurPx: Number(e.target.value) })
                    }
                    className="w-full accent-[var(--tarp-accent)] cursor-pointer"
                  />
                </div>

                {/* Card Transparency */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <span className="text-sm font-medium text-[var(--tarp-text)]">
                      Card surface style
                    </span>
                    <p className="text-xs text-[var(--tarp-text-muted)]">
                      Let your wallpaper glow faintly through panels and sidebars.
                    </p>
                  </div>
                  <div
                    role="radiogroup"
                    aria-label="Card surface opacity"
                    className="inline-flex items-center gap-1 p-1 rounded-lg bg-[var(--tarp-surface-track)] self-start sm:self-auto shrink-0"
                  >
                    {[
                      { value: 100, label: 'Solid' },
                      { value: 92, label: 'Frosted' },
                      { value: 80, label: 'Glass' },
                    ].map((opt) => {
                      const active = settings.surfaceOpacity === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => onUpdateSettings({ surfaceOpacity: opt.value })}
                          className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                              : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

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

      {/* Workspace & Typography Preferences */}
      <section className="bg-[var(--tarp-surface)] border border-[var(--tarp-border)] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--tarp-border-subtle)] flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-[var(--tarp-accent-text)]" />
          <h2 className="font-display text-sm font-semibold text-[var(--tarp-text)]">
            Workspace &amp; typography
          </h2>
        </div>

        <div className="divide-y divide-[var(--tarp-border-subtle)]">
          {/* Font Style */}
          <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Type className="w-3.5 h-3.5 text-[var(--tarp-text-muted)]" />
                <p className="text-sm font-medium text-[var(--tarp-text)]">
                  Typography style
                </p>
              </div>
              <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                Switch between crisp modern sans, warm editorial serif, or focused monospace.
              </p>
            </div>
            <div
              role="radiogroup"
              aria-label="Typography style"
              className="inline-flex items-center gap-1 p-1 rounded-lg bg-[var(--tarp-surface-track)] self-start sm:self-auto shrink-0"
            >
              {(
                [
                  { id: 'default', label: 'Modern Sans' },
                  { id: 'serif', label: 'Editorial Serif' },
                  { id: 'mono', label: 'Mono Focus' },
                ] as Array<{ id: FontStyleId; label: string }>
              ).map((opt) => {
                const active = settings.fontStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onUpdateSettings({ fontStyle: opt.id })}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[var(--tarp-surface)] text-[var(--tarp-text)] shadow-xs'
                        : 'text-[var(--tarp-text-muted)] hover:text-[var(--tarp-text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Atmospheric Backdrop Toggle */}
          <div className="px-5 py-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--tarp-text)]">
                Atmospheric theme backdrop
              </p>
              <p className="text-xs text-[var(--tarp-text-muted)] mt-0.5">
                Show subtle starfields, ocean ripples, and sky gradients when no custom image is set.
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
              <option value="todo">Daily To-Do List</option>
              <option value="upcoming">Upcoming</option>
              <option value="classes">Classes</option>
              <option value="calendar">Calendar</option>
              <option value="summary">Summary</option>
              <option value="cbl">CBL Sheets</option>
              <option value="tutor">Robert</option>
              <option value="notifications">Notifications</option>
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
