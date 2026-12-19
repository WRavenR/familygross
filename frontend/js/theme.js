function resolveTheme(setting, prefersDark) {
  if (setting === 'system') return prefersDark ? 'dark' : 'light';
  return setting;
}

export function applyTheme(setting) {
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const resolved = resolveTheme(setting, prefersDark);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.setProperty('color-scheme', resolved);
  return resolved;
}