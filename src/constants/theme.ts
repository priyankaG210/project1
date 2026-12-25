export interface ThemePalette {
  mode: 'light' | 'dark';
  bg: string;
  card: string;
  surface: string;
  border: string;
  text: string;
  textMuted: string;
  primary: string;
  primaryText: string;
  success: string;
  successBg: string;
  warning: string;
  warningBg: string;
  danger: string;
  dangerBg: string;
  info: string;
  accent: string;
  tabBar: string;
}

export const LIGHT_THEME: ThemePalette = {
  mode: 'light',
  bg: '#F8FAFC',
  card: '#FFFFFF',
  surface: '#F1F5F9',
  border: '#E2E8F0',
  text: '#0F172A',
  textMuted: '#64748B',
  primary: '#4F46E5',
  primaryText: '#FFFFFF',
  success: '#059669',
  successBg: '#ECFDF5',
  warning: '#D97706',
  warningBg: '#FFFBEB',
  danger: '#DC2626',
  dangerBg: '#FEF2F2',
  info: '#0284C7',
  accent: '#7C3AED',
  tabBar: '#FFFFFF',
};

export const DARK_THEME: ThemePalette = {
  mode: 'dark',
  bg: '#0B0F17',
  card: '#131926',
  surface: '#1C2434',
  border: '#243044',
  text: '#F1F5F9',
  textMuted: '#94A3B8',
  primary: '#818CF8',
  primaryText: '#0B0F17',
  success: '#34D399',
  successBg: '#064E3B',
  warning: '#FBBF24',
  warningBg: '#451A03',
  danger: '#F87171',
  dangerBg: '#450A0A',
  info: '#38BDF8',
  accent: '#A78BFA',
  tabBar: '#101622',
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const RADIUS = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  pill: 999,
} as const;
