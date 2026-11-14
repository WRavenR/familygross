import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { _electron as electron } from 'playwright';

const require = createRequire(import.meta.url);
const root = join(process.cwd());
const outDir = join(root, 'tmp', 'ui');
mkdirSync(outDir, { recursive: true });

// Демо-сид для снимков UI: значения синтетические, реальных данных семьи здесь быть не должно.
// TODO: если нужны реальные суммы/имена для проверки — брать их из локального budget.json
// пользователя, но не записывать в этот файл.
function seedState(theme) {
  const member = (id, name) => ({
    id,
    name,
    createdAt: '2026-10-01T10:00:00.000Z',
    updatedAt: '2026-10-01T10:00:00.000Z'
  });
  const entry = (id, year, month, period, kind, category, amount, memberId, recurringId) => ({
    id,
    year,
    month,
    period,
    kind,
    category,
    amount,
    memberId,
    recurringId,
    note: '',
    edited: false,
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-01T10:00:00.000Z'
  });

  return {
    schemaVersion: 1,
    settings: { theme },
    members: [member('m_1', '<MEMBER_1>'), member('m_2', '<MEMBER_2>'), member('m_3', '<MEMBER_3>')],
    entries: [
      entry('e_1', 2026, 11, 'salary', 'expense', '<CATEGORY_1>', 100, 'm_1', null),
      entry('e_2', 2026, 11, 'salary', 'expense', '<CATEGORY_2>', 500, 'm_3', null),
      entry('e_3', 2026, 11, 'salary', 'expense', '<CATEGORY_3>', 1000, 'm_2', 'r_1'),
      entry('e_4', 2026, 11, 'salary', 'expense', '<CATEGORY_4>', 2000, 'm_1', null),
      entry('e_5', 2026, 11, 'salary', 'income', '<CATEGORY_5>', 5000, 'm_2', null),
      entry('e_6', 2026, 11, 'advance', 'expense', '<CATEGORY_6>', 800, 'm_2', null),
      entry('e_7', 2026, 11, 'advance', 'expense', '<CATEGORY_7>', 1500, 'm_1', null),
      entry('e_8', 2026, 11, 'advance', 'income', '<CATEGORY_8>', 3000, 'm_2', null)
    ],
    recurring: [
      {
        id: 'r_1',
        kind: 'expense',
        category: '<CATEGORY_3>',
        amount: 1000,
        period: 'salary',
        memberId: 'm_2',
        startYear: 2026,
        startMonth: 10,
        active: true,
        note: '',
        createdAt: '2026-10-01T10:00:00.000Z',
        updatedAt: '2026-10-01T10:00:00.000Z'
      },
      {
        id: 'r_2',
        kind: 'expense',
        category: '<CATEGORY_1>',
        amount: 100,
        period: 'salary',
        memberId: 'm_1',
        startYear: 2026,
        startMonth: 11,
        active: false,
        note: '',
        createdAt: '2026-10-01T10:00:00.000Z',
        updatedAt: '2026-11-05T10:00:00.000Z'
      }
    ],
    dismissedGenerations: []
  };
}

async function capture(name, theme, extra, seed = true) {
  const dataDir = mkdtempSync(join(tmpdir(), 'family-gross-ui-'));
  const state = seed
    ? seedState(theme)
    : { schemaVersion: 1, settings: { theme }, members: [], entries: [], recurring: [], dismissedGenerations: [] };
  writeFileSync(join(dataDir, 'budget.json'), JSON.stringify(state, null, 2));
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [join(root, 'dist', 'main', 'main.js')],
    env: { ...process.env, FAMILY_GROSS_DATA_DIR: dataDir }
  });
  const problems = [];
  const window = await app.firstWindow();
  window.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  window.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(`console: ${msg.text()}`);
  });
  await window.waitForSelector('.period-block');
  await window.waitForFunction(() => document.querySelector('.side-total')?.textContent?.includes('Итого'));
  if (extra) await extra(window);
  await window.screenshot({ path: join(outDir, `${name}.png`), fullPage: true });
  const themeResolved = await window.getAttribute('#theme-toggle', 'aria-label');
  await app.close();
  rmSync(dataDir, { recursive: true, force: true });
  return { name, themeResolved, problems };
}

const results = [];
results.push(await capture('month-light', 'light'));
results.push(await capture('month-dark', 'dark'));
results.push(await capture('rules-light', 'light', async (window) => {
  await window.click('.tab[data-view="rules"]');
  await window.waitForSelector('.rule-row');
}));
results.push(await capture('family-dark', 'dark', async (window) => {
  await window.click('.tab[data-view="family"]');
  await window.waitForSelector('.member-row');
}));
results.push(await capture('entry-dialog-light', 'light', async (window) => {
  await window.click('.side-expense .side-head button');
  await window.waitForSelector('#app-dialog[data-open="true"]');
}));
results.push(await capture('empty-dark', 'dark', undefined, false));
results.push(await capture('error-light', 'light', async (window) => {
  await window.click('.side-income .side-head button');
  await window.fill('#app-dialog input[name="amount"]', 'abc');
  await window.click('#app-dialog .primary-btn');
  await window.waitForSelector('#app-dialog .dialog-error');
}));
results.push(await capture('narrow-light', 'light', async (window) => {
  await window.setViewportSize({ width: 880, height: 760 });
  await window.locator('.topbar').screenshot({ path: join(outDir, 'topbar-narrow.png') });
}));

for (const result of results) {
  console.log(`${result.name}: theme=${result.themeResolved} problems=${result.problems.length}`);
  for (const problem of result.problems) console.log(`  ${problem}`);
}
console.log(`screenshots written to ${outDir}`);
