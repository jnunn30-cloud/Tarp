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
  | 'upcoming'
  | 'classes'
  | 'calendar'
  | 'summary'
  | 'cbl';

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
}

const STORAGE_KEY = 'tarp_personalization_v1';

const DEFAULT_SETTINGS: PersonalizationSettings = {
  themeId: 'light',
  showBackdropPattern: true,
  compactDensity: false,
  defaultHomeView: 'command',
  customNickname: '',
};

const VALID_THEME_IDS = new Set<string>(THEMES.map((t) => t.id));
const VALID_START_VIEWS = new Set<string>([
  'command',
  'upcoming',
  'classes',
  'calendar',
  'summary',
  'cbl',
]);

export function loadPersonalization(): PersonalizationSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<PersonalizationSettings>;
    return {
      themeId:
        typeof parsed.themeId === 'string' && VALID_THEME_IDS.has(parsed.themeId)
          ? (parsed.themeId as ThemeId)
          : DEFAULT_SETTINGS.themeId,
      showBackdropPattern:
        typeof parsed.showBackdropPattern === 'boolean'
          ? parsed.showBackdropPattern
          : DEFAULT_SETTINGS.showBackdropPattern,
      compactDensity:
        typeof parsed.compactDensity === 'boolean'
          ? parsed.compactDensity
          : DEFAULT_SETTINGS.compactDensity,
      defaultHomeView:
        typeof parsed.defaultHomeView === 'string' &&
        VALID_START_VIEWS.has(parsed.defaultHomeView)
          ? (parsed.defaultHomeView as DefaultStartView)
          : DEFAULT_SETTINGS.defaultHomeView,
      customNickname:
        typeof parsed.customNickname === 'string' ? parsed.customNickname.slice(0, 40) : '',
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function savePersonalization(settings: PersonalizationSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function applyThemeToDocument(settings: PersonalizationSettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const theme = THEMES.find((t) => t.id === settings.themeId) ?? THEMES[0];
  root.setAttribute('data-theme', theme.id);
  root.setAttribute('data-pattern', settings.showBackdropPattern ? 'on' : 'off');
  root.setAttribute('data-density', settings.compactDensity ? 'compact' : 'comfortable');
  if (theme.isDark) {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}
