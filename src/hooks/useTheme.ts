import { useColorScheme } from 'react-native';
import { DARK_THEME, LIGHT_THEME, ThemePalette } from '../constants/theme';
import { useAppStore } from '../store/useAppStore';

export function useTheme(): ThemePalette {
  const systemScheme = useColorScheme();
  const themePref = useAppStore((s) => s.themePref);

  if (themePref === 'dark') return DARK_THEME;
  if (themePref === 'light') return LIGHT_THEME;
  return systemScheme === 'dark' ? DARK_THEME : LIGHT_THEME;
}
