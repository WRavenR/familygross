import { resolveTheme, ResolvedTheme } from '../shared/theme';
import { ThemeSetting } from '../shared/types';

export function applyTheme(setting: ThemeSetting): ResolvedTheme {
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const resolved = resolveTheme(setting, prefersDark);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.setProperty('color-scheme', resolved);
  return resolved;
}

export function nextThemeSetting(current: ThemeSetting): ThemeSetting {
  return applyTheme(current) === 'dark' ? 'light' : 'dark';
}
