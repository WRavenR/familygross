import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, type ElectronApplication, type Page } from 'playwright';
import { SCHEMA_VERSION } from '../../src/shared/types';

const require = createRequire(import.meta.url);
const APP_ENTRY = join(process.cwd(), 'dist', 'main', 'main.js');
const LAUNCH_TIMEOUT = 60_000;

function seedBudget(dir: string, theme: 'light' | 'dark'): void {
  writeFileSync(
    join(dir, 'budget.json'),
    JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      settings: { theme },
      members: [],
      entries: [],
      recurring: [],
      dismissedGenerations: []
    }),
    'utf8'
  );
}

function readTheme(dir: string): string {
  const saved = JSON.parse(readFileSync(join(dir, 'budget.json'), 'utf8')) as { settings?: { theme?: string } };
  return saved.settings?.theme ?? '';
}

async function launch(theme: 'light' | 'dark'): Promise<{ app: ElectronApplication; page: Page; dir: string; errors: string[] }> {
  const dir = mkdtempSync(join(tmpdir(), 'family-gross-smoke-'));
  seedBudget(dir, theme);
  const errors: string[] = [];
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [APP_ENTRY],
    env: { ...process.env, FAMILY_GROSS_DATA_DIR: dir }
  });
  const page = await app.firstWindow();
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.waitForSelector('.summary-title');
  return { app, page, dir, errors };
}

async function withApp(
  theme: 'light' | 'dark',
  run: (ctx: { page: Page; dir: string; errors: string[] }) => Promise<void>
): Promise<void> {
  const { app, page, dir, errors } = await launch(theme);
  try {
    await run({ page, dir, errors });
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('smoke: приложение запускается', () => {
  it('окно рендерит месяц, периоды ЗП/Аванс и колонки Расход/Доход', { timeout: LAUNCH_TIMEOUT }, async () => {
    await withApp('light', async ({ page, errors }) => {
      expect(await page.title()).toContain('Семейный бюджет');
      expect(await page.textContent('.summary-title')).toMatch(/\d{4}$/);

      const periods = (await page.locator('.period-title').allTextContents()).join(' ');
      expect(periods).toContain('ЗП');
      expect(periods).toContain('Аванс');

      const sides = (await page.locator('.side-title').allTextContents()).join(' ');
      expect(sides).toContain('Расход');
      expect(sides).toContain('Доход');

      const totals = (await page.locator('.side-total').allTextContents()).join(' ');
      expect(totals).toContain('Итого');
      expect(errors).toEqual([]);
    });
  });

  it('сохранённая тема применяется к документу', { timeout: LAUNCH_TIMEOUT }, async () => {
    await withApp('dark', async ({ page, errors }) => {
      expect(await page.getAttribute('html', 'data-theme')).toBe('dark');
      expect(errors).toEqual([]);
    });
  });

  it('переключатель темы меняет документ и сохраняется в budget.json', { timeout: LAUNCH_TIMEOUT }, async () => {
    await withApp('dark', async ({ page, dir }) => {
      expect(await page.getAttribute('html', 'data-theme')).toBe('dark');
      await page.click('#theme-toggle');
      await expect.poll(() => page.getAttribute('html', 'data-theme')).toBe('light');
      expect(readTheme(dir)).toBe('light');
    });
  });

  it('пустой месяц показывает нулевые итоги и кнопки добавления', { timeout: LAUNCH_TIMEOUT }, async () => {
    await withApp('light', async ({ page }) => {
      const totals = (await page.locator('.total-value').allTextContents());
      expect(totals.length).toBe(4);
      expect(totals.every((value) => value.trim() === '0')).toBe(true);

      expect(await page.locator('.side-expense .side-head button').count()).toBe(2);
      expect(await page.locator('.side-income .side-head button').count()).toBe(2);
      expect(await page.textContent('.empty-note')).toContain('Бюджет пока пустой');
    });
  });
});
