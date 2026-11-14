// E2E: полный сценарий работы приложения через реальный интерфейс (Electron + Playwright).
// Данные пишутся в отдельный временный каталог, реальный бюджет не затрагивается.
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from 'playwright';

const require = createRequire(import.meta.url);
const APP_ENTRY = join(process.cwd(), 'dist', 'main', 'main.js');

const results = [];
let stepIndex = 0;

function check(name, actual, expected) {
  stepIndex += 1;
  const ok = actual === expected;
  results.push({ step: stepIndex, name, ok, actual, expected });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${stepIndex}. ${name}${ok ? '' : ` (получено: ${actual}, ожидалось: ${expected})`}`);
}

function checkContains(name, actual, needle) {
  stepIndex += 1;
  const ok = typeof actual === 'string' && actual.includes(needle);
  results.push({ step: stepIndex, name, ok, actual, expected: `содержит «${needle}»` });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${stepIndex}. ${name}${ok ? '' : ` (получено: ${JSON.stringify(actual)})`}`);
}

/** Суммы в интерфейсе разделяются неразрывным пробелом, поэтому сравнение — без пробелов. */
function digits(text) {
  return text.replace(/[\s\u00A0\u2009\u202F]/g, '');
}

async function total(page, period, kind) {
  const block = page.locator(`.period-block:has(.period-title[data-period="${period}"])`);
  return digits(await block.locator(`.side-${kind} .total-value`).textContent());
}

async function openTab(page, view) {
  await page.click(`.tab[data-view="${view}"]`);
  await page.waitForSelector(`.view.${view}-view`);
}

async function pickMonth(page, year, month) {
  await page.selectOption('#year-select', String(year));
  await page.selectOption('#month-select', String(month));
  await page.waitForFunction((year) => document.querySelector('.summary-title')?.textContent?.includes(String(year)), year);
}

async function submitDialog(page) {
  await page.click('#app-dialog .dialog-footer .primary-btn');
  await page.waitForFunction(() => !document.querySelector('#app-dialog[data-open="true"]'));
}

async function cancelDialog(page) {
  await page.click('#app-dialog .dialog-footer .ghost-btn');
  await page.waitForFunction(() => !document.querySelector('#app-dialog[data-open="true"]'));
}

/** Удаление в интерфейсе подтверждается отдельным диалогом. */
async function confirmDelete(page) {
  await page.waitForFunction(() => document.querySelector('#app-dialog[data-open="true"]') !== null);
  await submitDialog(page);
}

async function launch(dataDir) {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [APP_ENTRY],
    env: { ...process.env, FAMILY_GROSS_DATA_DIR: dataDir }
  });
  const page = await app.firstWindow();
  const problems = [];
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`);
  });
  await page.waitForSelector('.summary-title');
  return { app, page, problems };
}

function readTheme(dataDir) {
  return JSON.parse(readFileSync(join(dataDir, 'budget.json'), 'utf8')).settings.theme;
}

async function main() {
  const dataDir = mkdtempSync(join(tmpdir(), 'family-gross-e2e-'));
  writeFileSync(
    join(dataDir, 'budget.json'),
    JSON.stringify({ schemaVersion: 1, settings: { theme: 'light' }, members: [], entries: [], recurring: [], dismissedGenerations: [] }, null, 2)
  );

  const { app, page, problems } = await launch(dataDir);
  try {
    check('1. тема из файла применена', await page.getAttribute('html', 'data-theme'), 'light');

    // Семья: добавление и переименование.
    await openTab(page, 'family');
    checkContains('2. пустая семья подсказывает добавление', await page.textContent('.empty-note'), 'никто не добавлен');
    await page.click('.family-view .view-head .primary-btn');
    await page.fill('#app-dialog [name="name"]', 'Мама');
    await submitDialog(page);
    check('3. член семьи появился в списке', await page.locator('.member-row').count(), 1);
    checkContains('4. имя члена семьи отображается', await page.textContent('.member-name'), 'Мама');

    await page.click('.member-row .ghost-btn');
    await page.fill('#app-dialog [name="name"]', 'Мамочка');
    await submitDialog(page);
    checkContains('5. переименование применилось', await page.textContent('.member-name'), 'Мамочка');

    // Месяц: ручная запись расхода с привязкой к члену семьи.
    await openTab(page, 'month');
    await pickMonth(page, 2026, 11);
    checkContains('6. заголовок месяца', await page.textContent('.summary-title'), 'Ноябрь 2026');

    await page.click('.period-block:has(.period-title[data-period="salary"]) .side-expense .side-head button');
    await page.fill('#app-dialog [name="category"]', 'Яндекс Плюс (Е)');
    await page.fill('#app-dialog [name="amount"]', '319');
    await page.selectOption('#app-dialog [name="member"]', { label: 'Мамочка' });
    await submitDialog(page);
    check('7. строка расхода появилась', await page.locator('.period-block:has(.period-title[data-period="salary"]) .side-expense .entry-row').count(), 1);
    checkContains('8. категория в строке', await page.textContent('.period-block:has(.period-title[data-period="salary"]) .side-expense .entry-category'), 'Яндекс Плюс');
    checkContains('9. член семьи в строке', await page.textContent('.period-block:has(.period-title[data-period="salary"]) .side-expense .entry-member'), 'Мамочка');
    check('10. итог расхода ЗП', await total(page, 'salary', 'expense'), '319');

    // Ошибка валидации в диалоге остаётся открытым и показывает текст.
    await page.click('.period-block:has(.period-title[data-period="salary"]) .side-expense .side-head button');
    await page.fill('#app-dialog [name="category"]', 'Мусор');
    await page.fill('#app-dialog [name="amount"]', '0');
    await page.click('#app-dialog .dialog-footer .primary-btn');
    await page.waitForSelector('#dialog-error:not([hidden])');
    checkContains('11. ошибка суммы показана', await page.textContent('#dialog-error'), 'Сумма должна быть больше нуля');
    await cancelDialog(page);

    // Ручной доход в ЗП.
    await page.click('.period-block:has(.period-title[data-period="salary"]) .side-income .side-head button');
    await page.click('#app-dialog [name="kind"][value="income"]');
    await page.fill('#app-dialog [name="category"]', 'Подработка');
    await page.fill('#app-dialog [name="amount"]', '15 000');
    await submitDialog(page);
    check('12. итог дохода ЗП', await total(page, 'salary', 'income'), '15000');

    // Регулярная операция: доход в ЗП каждый месяц начиная с ноября.
    await openTab(page, 'rules');
    await page.click('.rules-view .view-head .primary-btn');
    await page.fill('#app-dialog [name="category"]', 'Зарплата');
    await page.click('#app-dialog [name="kind"][value="income"]');
    await page.click('#app-dialog [name="period"][value="salary"]');
    await page.fill('#app-dialog [name="amount"]', '123000');
    await page.selectOption('#app-dialog [name="member"]', { label: 'Мамочка' });
    await page.selectOption('#app-dialog [name="startMonth"]', { value: '11' });
    await page.selectOption('#app-dialog [name="startYear"]', { value: '2026' });
    await submitDialog(page);
    check('13. правило появилось', await page.locator('.rule-row').count(), 1);
    check('14. правило активно', await page.getAttribute('.rule-row', 'data-active'), 'true');

    await openTab(page, 'month');
    await pickMonth(page, 2026, 11);
    check('15. регулярная строка добавлена в ноябрь', await page.locator('.period-block:has(.period-title[data-period="salary"]) .side-income .entry-badge').count(), 1);
    checkContains('16. метка регулярной строки', await page.textContent('.period-block:has(.period-title[data-period="salary"]) .side-income .entry-badge'), 'регулярная');
    check('17. итог дохода ЗП с регулярной операцией', await total(page, 'salary', 'income'), '138000');

    // Следующий месяц: регулярная операция учитывается автоматически, ручные записи не переносятся.
    await page.click('#next-month');
    await page.waitForFunction(() => document.querySelector('.summary-title')?.textContent?.includes('Декабрь'));
    checkContains('18. месяц переключился на декабрь', await page.textContent('.summary-title'), 'Декабрь');
    check('19. расход декабря пуст', await total(page, 'salary', 'expense'), '0');
    check('20. регулярный доход декабря', await total(page, 'salary', 'income'), '123000');
    check('21. только одна регулярная строка в декабре', await page.locator('.period-block:has(.period-title[data-period="salary"]) .side-income .entry-row').count(), 1);

    // Выключение правила: строка остаётся в декабре как обычная, деньги сохраняются.
    await openTab(page, 'rules');
    await page.click('.rule-toggle');
    await page.waitForFunction(() => document.querySelector('.rule-row')?.dataset.active === 'false');
    check('22. правило выключено', await page.getAttribute('.rule-row', 'data-active'), 'false');
    await openTab(page, 'month');
    await pickMonth(page, 2026, 12);
    check('23. декабрьский доход сохранён после выключения', await total(page, 'salary', 'income'), '123000');
    check('24. метка регулярности снята', await page.locator('.period-block:has(.period-title[data-period="salary"]) .side-income .entry-badge').count(), 0);

    // Удаление правила: строки остаются обычными записями.
    await openTab(page, 'rules');
    await page.click('.rule-row .danger-icon-btn');
    await confirmDelete(page);
    await page.waitForFunction(() => document.querySelectorAll('.rule-row').length === 0);
    checkContains('25. список правил пуст', await page.textContent('.empty-note'), 'нет регулярных операций');
    await openTab(page, 'month');
    await pickMonth(page, 2026, 12);
    check('26. декабрьский доход после удаления правила', await total(page, 'salary', 'income'), '123000');

    // Удаление члена семьи: записи остаются без привязки.
    await openTab(page, 'family');
    await page.click('.member-row .danger-btn');
    await confirmDelete(page);
    await page.waitForFunction(() => document.querySelectorAll('.member-row').length === 0);
    check('27. записи без привязки показаны', await page.locator('.empty-note:has-text("без привязки")').count(), 1);
    await openTab(page, 'month');
    await pickMonth(page, 2026, 11);
    check('28. ноябрьские записи целы', await page.locator('.entry-row').count(), 3);
    check('29. привязка члена исчезла из строк', await page.locator('.entry-member').count(), 0);
    check('30. итог расхода ноября цел', await total(page, 'salary', 'expense'), '319');

    // Тема переключается и сохраняется на диске.
    await page.click('#theme-toggle');
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    check('31. тема сменилась на тёмную', await page.getAttribute('html', 'data-theme'), 'dark');
    check('32. тема записана в budget.json', readTheme(dataDir), 'dark');

    // Удаление строки через интерфейс.
    await page.click('.period-block:has(.period-title[data-period="salary"]) .side-expense .entry-row .danger-icon-btn');
    await confirmDelete(page);
    await page.waitForFunction(() => document.querySelectorAll('.period-block:has(.period-title[data-period="salary"]) .side-expense .entry-row').length === 0);
    check('33. строка удалена и итог обнулился', await total(page, 'salary', 'expense'), '0');

    await app.close();

    // Перезапуск: всё, что было сделано, прочитано с диска; тема тёмная.
    const again = await launch(dataDir);
    try {
      check('34. тема после перезапуска тёмная', await again.page.getAttribute('html', 'data-theme'), 'dark');
      await pickMonth(again.page, 2026, 11);
      check('35. доход ноября после перезапуска', await total(again.page, 'salary', 'income'), '138000');
      await pickMonth(again.page, 2026, 12);
      check('36. доход декабря после перезапуска', await total(again.page, 'salary', 'income'), '123000');
      check('37. удалённая строка не вернулась', await again.page.locator('.period-block:has(.period-title[data-period="salary"]) .side-expense .entry-row').count(), 0);
      await openTab(again.page, 'family');
      check('38. удалённый член семьи не вернулся', await again.page.locator('.member-row').count(), 0);
      check('39. записи без привязки видны после перезапуска', await again.page.locator('.empty-note:has-text("без привязки")').count(), 1);
      check('40. ошибок во втором запуске нет', again.problems.length, 0);
    } finally {
      await again.app.close();
    }

    check('41. ошибок в первом запуске нет', problems.length, 0);
  } finally {
    await app.close().catch(() => undefined);
    rmSync(dataDir, { recursive: true, force: true });
  }

  const failed = results.filter((result) => !result.ok);
  console.log(`\nE2E: ${results.length - failed.length}/${results.length} шагов пройдено`);
  if (failed.length > 0) {
    console.log(`Провалиено ${failed.length}: ${failed.map((f) => `${f.step}. ${f.name}`).join('; ')}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.log(`FAIL: сценарий остановился: ${error.message}`);
  process.exitCode = 1;
});
