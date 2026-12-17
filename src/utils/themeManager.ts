export type ThemeId =
  | 'light'
  | 'dark'
  | 'space'
  | 'ocean'
  | 'nature'
  | 'sunset'
  | 'blossom';

export type DefaultStartView =
  | 'command'
  | 'todo'
  | 'upcoming'
  | 'classes'
  | 'notifications'
  | 'calendar'
  | 'summary'
  | 'cbl'
  | 'tutor';

export type DefaultTutorEngine = 'local' | 'cohere';
export type DefaultTutorModelSize = 'fast' | 'balanced';
export type DefaultTutorMode = 'guide' | 'explain' | 'quiz' | 'review';
export type BackgroundImageFit = 'cover' | 'contain' | 'tile';
export type FontStyleId = 'default' | 'serif' | 'mono';

export interface CustomColorPalette {
  presetId?: string;
  bg?: string;
  surface?: string;
  accent?: string;
}

export interface PalettePreset {
  id: string;
  name: string;
  bg: string;
  surface: string;
  accent: string;
}

export const COLOR_PALETTE_PRESETS: PalettePreset[] = [
  {
    id: 'nordic-ice',
    name: 'Nordic Ice',
    bg: '#eef4fa',
    surface: '#ffffff',
    accent: '#0284c7',
  },
  {
    id: 'matcha-studio',
    name: 'Matcha Studio',
    bg: '#f2f5ee',
    surface: '#fcfdf9',
    accent: '#4d7c0f',
  },
  {
    id: 'warm-terracotta',
    name: 'Warm Sandstone',
    bg: '#f6efe8',
    surface: '#fffcf8',
    accent: '#c2410c',
  },
  {
    id: 'amethyst-dusk',
    name: 'Amethyst Dusk',
    bg: '#130f24',
    surface: '#1c1633',
    accent: '#a855f7',
  },
  {
    id: 'espresso-gold',
    name: 'Espresso Gold',
    bg: '#161210',
    surface: '#221c18',
    accent: '#d97706',
  },
  {
    id: 'monochrome-ink',
    name: 'Monochrome Ink',
    bg: '#0f1115',
    surface: '#171a21',
    accent: '#e2e8f0',
  },
];

export const ACCENT_SWATCHES: Array<{ label: string; hex: string }> = [
  { label: 'Cobalt', hex: '#2563eb' },
  { label: 'Violet', hex: '#7c3aed' },
  { label: 'Cyan', hex: '#0891b2' },
  { label: 'Emerald', hex: '#059669' },
  { label: 'Amber', hex: '#d97706' },
  { label: 'Rose', hex: '#db2777' },
  { label: 'Crimson', hex: '#dc2626' },
  { label: 'Slate', hex: '#334155' },
];

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  category: 'Classic' | 'Playful';
  description: string;
  isDark: boolean;
  preview: {
    canvas: string;
    surface: string;
    border: string;
    accent: string;
    text: string;
    muted: string;
  };
}

export const THEMES: ThemeDefinition[] = [
  {
    id: 'light',
    name: 'Clean Light',
    category: 'Classic',
    description: 'Crisp paper-white workspace with cobalt blue accents.',
    isDark: false,
    preview: {
      canvas: '#f8f9fa',
      surface: '#ffffff',
      border: '#e2e8f0',
      accent: '#2563eb',
      text: '#0f172a',
      muted: '#64748b',
    },
  },
  {
    id: 'dark',
    name: 'Midnight Dark',
    category: 'Classic',
    description: 'High-contrast charcoal slate built for late-night studying.',
    isDark: true,
    preview: {
      canvas: '#0b1120',
      surface: '#111827',
      border: '#1f2937',
      accent: '#3b82f6',
      text: '#f8fafc',
      muted: '#94a3b8',
    },
  },
  {
    id: 'space',
    name: 'Deep Space',
    category: 'Playful',
    description: 'Starry cosmic indigo with nebula glow and violet highlights.',
    isDark: true,
    preview: {
      canvas: '#060919',
      surface: '#0f152e',
      border: '#252d52',
      accent: '#7c3aed',
      text: '#f1f5ff',
      muted: '#9aa6d1',
    },
  },
  {
    id: 'ocean',
    name: 'Ocean Reef',
    category: 'Playful',
    description: 'Deep abyssal teal waters with gentle wave lines and cyan accents.',
    isDark: true,
    preview: {
      canvas: '#041926',
      surface: '#092536',
      border: '#144159',
      accent: '#0891b2',
      text: '#ecfeff',
      muted: '#8ecae6',
    },
  },
  {
    id: 'nature',
    name: 'Forest Nature',
    category: 'Playful',
    description: 'Sunlit sage meadow with botanical greens and calm contrast.',
    isDark: false,
    preview: {
      canvas: '#eef5ee',
      surface: '#fbfdfb',
      border: '#cfe0cf',
      accent: '#15803d',
      text: '#132a17',
      muted: '#4a6b50',
    },
  },
  {
    id: 'sunset',
    name: 'Golden Sunset',
    category: 'Playful',
    description: 'Warm apricot twilight sky with amber and terracotta tones.',
    isDark: false,
    preview: {
      canvas: '#fbf2e9',
      surface: '#fffbf7',
      border: '#ebd4bf',
      accent: '#c2410c',
      text: '#2d1810',
      muted: '#7c5340',
    },
  },
  {
    id: 'blossom',
    name: 'Cherry Blossom',
    category: 'Playful',
    description: 'Soft sakura cream with gentle petal blush and rose accents.',
    isDark: false,
    preview: {
      canvas: '#fcf1f5',
      surface: '#fffcfd',
      border: '#f1d0dc',
      accent: '#be185d',
      text: '#2d101d',
      muted: '#7d4a60',
    },
  },
];

export interface PersonalizationSettings {
  themeId: ThemeId;
  showBackdropPattern: boolean;
  compactDensity: boolean;
  defaultHomeView: DefaultStartView;
  customNickname: string;
  tutorEngine: DefaultTutorEngine;
  tutorModelSize: DefaultTutorModelSize;
  tutorHelpMode: DefaultTutorMode;
  customPalette: CustomColorPalette | null;
  backgroundImageFit: BackgroundImageFit;
  backgroundOverlayOpacity: number;
  backgroundBlurPx: number;
  surfaceOpacity: number;
  fontStyle: FontStyleId;
}

const STORAGE_KEY = 'tarp_personalization_v1';

export const DEFAULT_PERSONALIZATION_SETTINGS: PersonalizationSettings = {
  themeId: 'light',
  showBackdropPattern: true,
  compactDensity: false,
  defaultHomeView: 'command',
  customNickname: '',
  tutorEngine: 'cohere',
  tutorModelSize: 'fast',
  tutorHelpMode: 'guide',
  customPalette: null,
  backgroundImageFit: 'cover',
  backgroundOverlayOpacity: 35,
  backgroundBlurPx: 0,
  surfaceOpacity: 92,
  fontStyle: 'default',
};

const VALID_THEME_IDS = new Set<string>(THEMES.map((t) => t.id));
const VALID_START_VIEWS = new Set<string>([
  'command',
  'todo',
  'upcoming',
  'classes',
  'notifications',
  'calendar',
  'summary',
  'cbl',
  'tutor',
]);
const VALID_TUTOR_MODES = new Set<string>(['guide', 'explain', 'quiz', 'review']);
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export function normalizeHexColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return HEX_COLOR_REGEX.test(trimmed) ? trimmed.toLowerCase() : undefined;
}

export function loadPersonalization(): PersonalizationSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PERSONALIZATION_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<PersonalizationSettings>;

    let customPalette: CustomColorPalette | null = null;
    if (parsed.customPalette && typeof parsed.customPalette === 'object') {
      const bg = normalizeHexColor(parsed.customPalette.bg);
      const surface = normalizeHexColor(parsed.customPalette.surface);
      const accent = normalizeHexColor(parsed.customPalette.accent);
      const presetId =
        typeof parsed.customPalette.presetId === 'string'
          ? parsed.customPalette.presetId.slice(0, 40)
          : undefined;
      if (bg || surface || accent) {
        customPalette = { presetId, bg, surface, accent };
      }
    }

    const fit = parsed.backgroundImageFit;
    const backgroundImageFit: BackgroundImageFit =
      fit === 'cover' || fit === 'contain' || fit === 'tile' ? fit : 'cover';

    const overlayRaw = Number(parsed.backgroundOverlayOpacity);
    const backgroundOverlayOpacity = Number.isFinite(overlayRaw)
      ? Math.max(0, Math.min(80, Math.round(overlayRaw)))
      : DEFAULT_PERSONALIZATION_SETTINGS.backgroundOverlayOpacity;

    const blurRaw = Number(parsed.backgroundBlurPx);
    const backgroundBlurPx = Number.isFinite(blurRaw)
      ? Math.max(0, Math.min(24, Math.round(blurRaw)))
      : DEFAULT_PERSONALIZATION_SETTINGS.backgroundBlurPx;

    const opacityRaw = Number(parsed.surfaceOpacity);
    const surfaceOpacity =
      opacityRaw === 80 || opacityRaw === 92 || opacityRaw === 100
        ? opacityRaw
        : DEFAULT_PERSONALIZATION_SETTINGS.surfaceOpacity;

    const fontStyle: FontStyleId =
      parsed.fontStyle === 'serif' || parsed.fontStyle === 'mono' || parsed.fontStyle === 'default'
        ? parsed.fontStyle
        : 'default';

    return {
      themeId:
        typeof parsed.themeId === 'string' && VALID_THEME_IDS.has(parsed.themeId)
          ? (parsed.themeId as ThemeId)
          : DEFAULT_PERSONALIZATION_SETTINGS.themeId,
      showBackdropPattern:
        typeof parsed.showBackdropPattern === 'boolean'
          ? parsed.showBackdropPattern
          : DEFAULT_PERSONALIZATION_SETTINGS.showBackdropPattern,
      compactDensity:
        typeof parsed.compactDensity === 'boolean'
          ? parsed.compactDensity
          : DEFAULT_PERSONALIZATION_SETTINGS.compactDensity,
      defaultHomeView:
        typeof parsed.defaultHomeView === 'string' &&
        VALID_START_VIEWS.has(parsed.defaultHomeView)
          ? (parsed.defaultHomeView as DefaultStartView)
          : DEFAULT_PERSONALIZATION_SETTINGS.defaultHomeView,
      customNickname:
        typeof parsed.customNickname === 'string' ? parsed.customNickname.slice(0, 40) : '',
      tutorEngine:
        parsed.tutorEngine === 'cohere' || parsed.tutorEngine === 'local'
          ? parsed.tutorEngine
          : DEFAULT_PERSONALIZATION_SETTINGS.tutorEngine,
      tutorModelSize:
        parsed.tutorModelSize === 'balanced' || parsed.tutorModelSize === 'fast'
          ? parsed.tutorModelSize
          : DEFAULT_PERSONALIZATION_SETTINGS.tutorModelSize,
      tutorHelpMode:
        typeof parsed.tutorHelpMode === 'string' && VALID_TUTOR_MODES.has(parsed.tutorHelpMode)
          ? (parsed.tutorHelpMode as DefaultTutorMode)
          : DEFAULT_PERSONALIZATION_SETTINGS.tutorHelpMode,
      customPalette,
      backgroundImageFit,
      backgroundOverlayOpacity,
      backgroundBlurPx,
      surfaceOpacity,
      fontStyle,
    };
  } catch {
    return DEFAULT_PERSONALIZATION_SETTINGS;
  }
}

export function savePersonalization(settings: PersonalizationSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('')
  );
}

function mixHex(hexA: string, hexB: string, weightB: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, weightB));
  return rgbToHex(
    a.r * (1 - w) + b.r * w,
    a.g * (1 - w) + b.g * w,
    a.b * (1 - w) + b.b * w
  );
}

function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const srgb = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0] + 0.7152 * srgb[1] + 0.0722 * srgb[2];
}

export function isHexDark(hex: string): boolean {
  return getRelativeLuminance(hex) < 0.32;
}

function hexToRgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const CUSTOM_CSS_VARS = [
  '--tarp-bg',
  '--tarp-backdrop',
  '--tarp-surface',
  '--tarp-surface-muted',
  '--tarp-surface-strong',
  '--tarp-surface-track',
  '--tarp-border',
  '--tarp-border-subtle',
  '--tarp-border-strong',
  '--tarp-text',
  '--tarp-text-secondary',
  '--tarp-text-muted',
  '--tarp-accent',
  '--tarp-accent-hover',
  '--tarp-accent-fg',
  '--tarp-accent-soft',
  '--tarp-accent-text',
  '--tarp-accent-border',
];

export function applyThemeToDocument(
  settings: PersonalizationSettings,
  hasCustomBgImage = false
): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const theme = THEMES.find((t) => t.id === settings.themeId) ?? THEMES[0];

  // Clear inline overrides first so base theme CSS variables take effect cleanly
  for (const prop of CUSTOM_CSS_VARS) {
    root.style.removeProperty(prop);
  }
  root.style.removeProperty('color-scheme');

  root.setAttribute('data-theme', theme.id);
  root.setAttribute(
    'data-pattern',
    hasCustomBgImage ? 'off' : settings.showBackdropPattern ? 'on' : 'off'
  );
  root.setAttribute('data-density', settings.compactDensity ? 'compact' : 'comfortable');
  root.setAttribute('data-font', settings.fontStyle);
  root.setAttribute('data-has-bg-image', hasCustomBgImage ? 'true' : 'false');

  const customBg = normalizeHexColor(settings.customPalette?.bg);
  const customSurface = normalizeHexColor(settings.customPalette?.surface);
  const customAccent = normalizeHexColor(settings.customPalette?.accent);

  let effectiveBg = customBg ?? theme.preview.canvas;
  let effectiveSurface = customSurface ?? theme.preview.surface;

  // If user chose only a custom background, derive a harmonious card surface if not set explicitly
  if (customBg && !customSurface) {
    effectiveSurface = isHexDark(customBg) ? mixHex(customBg, '#ffffff', 0.06) : '#ffffff';
  }

  const effectiveIsDark = isHexDark(effectiveSurface);

  if (effectiveIsDark) {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }

  if (customBg || customSurface) {
    root.style.setProperty('--tarp-bg', effectiveBg);
    root.style.setProperty('--tarp-backdrop', 'none');
    root.style.setProperty('color-scheme', effectiveIsDark ? 'dark' : 'light');

    const mutedSurface = effectiveIsDark
      ? mixHex(effectiveSurface, '#ffffff', 0.04)
      : mixHex(effectiveSurface, '#0f172a', 0.025);
    const strongSurface = effectiveIsDark
      ? mixHex(effectiveSurface, '#ffffff', 0.09)
      : mixHex(effectiveSurface, '#0f172a', 0.06);
    const border = effectiveIsDark
      ? mixHex(effectiveSurface, '#ffffff', 0.14)
      : mixHex(effectiveSurface, '#0f172a', 0.12);
    const borderSubtle = effectiveIsDark
      ? mixHex(effectiveSurface, '#ffffff', 0.08)
      : mixHex(effectiveSurface, '#0f172a', 0.06);
    const borderStrong = effectiveIsDark
      ? mixHex(effectiveSurface, '#ffffff', 0.24)
      : mixHex(effectiveSurface, '#0f172a', 0.22);

    root.style.setProperty('--tarp-surface', effectiveSurface);
    root.style.setProperty('--tarp-surface-muted', mutedSurface);
    root.style.setProperty('--tarp-surface-strong', strongSurface);
    root.style.setProperty(
      '--tarp-surface-track',
      hexToRgba(strongSurface, effectiveIsDark ? 0.85 : 0.72)
    );
    root.style.setProperty('--tarp-border', border);
    root.style.setProperty('--tarp-border-subtle', borderSubtle);
    root.style.setProperty('--tarp-border-strong', borderStrong);

    if (effectiveIsDark) {
      root.style.setProperty('--tarp-text', '#f8fafc');
      root.style.setProperty('--tarp-text-secondary', '#cbd5e1');
      root.style.setProperty('--tarp-text-muted', '#94a3b8');
    } else {
      root.style.setProperty('--tarp-text', '#0f172a');
      root.style.setProperty('--tarp-text-secondary', '#334155');
      root.style.setProperty('--tarp-text-muted', '#64748b');
    }
  }

  // Apply translucent / frosted card surfaces when an uploaded background image is active
  if (hasCustomBgImage && settings.surfaceOpacity < 100) {
    const alpha = settings.surfaceOpacity / 100;
    const baseMuted = effectiveIsDark
      ? mixHex(effectiveSurface, '#ffffff', 0.04)
      : mixHex(effectiveSurface, '#0f172a', 0.025);
    root.style.setProperty('--tarp-surface', hexToRgba(effectiveSurface, alpha));
    root.style.setProperty('--tarp-surface-muted', hexToRgba(baseMuted, Math.min(0.96, alpha + 0.04)));
  }

  if (customAccent) {
    const accentIsBright = getRelativeLuminance(customAccent) > 0.42;
    const hoverHex = effectiveIsDark
      ? mixHex(customAccent, '#ffffff', 0.16)
      : mixHex(customAccent, '#000000', 0.16);
    const textHex = effectiveIsDark
      ? getRelativeLuminance(customAccent) < 0.24
        ? mixHex(customAccent, '#ffffff', 0.42)
        : customAccent
      : accentIsBright
      ? mixHex(customAccent, '#000000', 0.35)
      : customAccent;

    root.style.setProperty('--tarp-accent', customAccent);
    root.style.setProperty('--tarp-accent-hover', hoverHex);
    root.style.setProperty('--tarp-accent-fg', accentIsBright ? '#0f172a' : '#ffffff');
    root.style.setProperty(
      '--tarp-accent-soft',
      hexToRgba(customAccent, effectiveIsDark ? 0.2 : 0.11)
    );
    root.style.setProperty('--tarp-accent-text', textHex);
    root.style.setProperty(
      '--tarp-accent-border',
      hexToRgba(customAccent, effectiveIsDark ? 0.45 : 0.36)
    );
  }
}
