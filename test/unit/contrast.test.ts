import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(process.cwd(), 'src', 'renderer', 'styles.css'), 'utf8');

function themeTokens(selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, (char) => `\\${char}`);
  const block = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
  const body = block?.[1];
  if (body === undefined) throw new Error(`Токены темы не найдены: ${selector}`);
  const tokens: Record<string, string> = {};
  for (const match of body.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{3,6})/g)) {
    const name = match[1];
    const value = match[2];
    if (name === undefined || value === undefined) continue;
    tokens[name] = value;
  }
  return tokens;
}

function channel(value: number): number {
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const normalized = hex.replace('#', '');
  const expanded = normalized.length === 3 ? normalized.split('').map((c) => c + c).join('') : normalized;
  const r = parseInt(expanded.slice(0, 2), 16) / 255;
  const g = parseInt(expanded.slice(2, 4), 16) / 255;
  const b = parseInt(expanded.slice(4, 6), 16) / 255;
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: string, b: string): number {
  const light = Math.max(luminance(a), luminance(b));
  const dark = Math.min(luminance(a), luminance(b));
  return (light + 0.05) / (dark + 0.05);
}

const pairs = [
  ['text', 'bg'],
  ['text', 'panel'],
  ['text', 'panel-2'],
  ['muted', 'panel'],
  ['muted', 'panel-2'],
  ['expense-text', 'expense-bg'],
  ['income-text', 'income-bg'],
  ['danger', 'danger-bg'],
  ['negative', 'bg'],
  ['positive', 'bg']
] as const;

describe('контраст цветов обеих тем', () => {
  for (const selector of ['html[data-theme="light"]', 'html[data-theme="dark"]']) {
    it(`${selector}: все пары текста читаемы (WCAG AA >= 4.5)`, () => {
      const tokens = themeTokens(selector);
      const failures: string[] = [];
      for (const [fg, bg] of pairs) {
        const ratio = contrast(tokens[fg] ?? '', tokens[bg] ?? '');
        if (ratio < 4.5) failures.push(`${fg} на ${bg}: ${ratio.toFixed(2)}`);
      }
      expect(failures).toEqual([]);
    });

    it(`${selector}: акцентная кнопка различима (>= 4.5 с её текстом)`, () => {
      const tokens = themeTokens(selector);
      const buttonText = selector.includes('dark') ? '#10161f' : '#ffffff';
      expect(contrast(tokens['accent'] ?? '', buttonText)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(tokens['accent'] ?? '', tokens['panel'] ?? '')).toBeGreaterThanOrEqual(3);
    });
  }
});
