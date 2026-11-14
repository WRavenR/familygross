import { describe, expect, it } from 'vitest';
import { resolveTheme } from '../../src/shared/theme';

describe('переключатель тем', () => {
  it('выбор пользователя всегда побеждает системную тему', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('system следит за системной темой', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });
});
