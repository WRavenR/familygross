// E2E-проверка Tauri-приложения через CDP (WebView2 remote debugging), схема v2.
// Запуск: приложение запущено с WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222
// и FAMILY_GROSS_DATA_DIR / FAMILY_GROSS_EXPORT_DIR, указывающими на пустые тестовые каталоги.
// Сценарий стартует с пустого бюджета: кнопки «Загрузить пример» больше нет,
// категория и член семьи добавляются прямо из окна записи (вложенный диалог).
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const DATA_DIR = process.env.FAMILY_GROSS_DATA_DIR ?? join(process.env.TEMP ?? '.', 'fg-rs-run');
const EXPORT_DIR = process.env.FAMILY_GROSS_EXPORT_DIR ?? join(process.env.TEMP ?? '.', 'fg-rs-export');

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

const list = await fetch('http://127.0.0.1:9222/json/list').then((r) => r.json());
const page = list.find((t) => t.type === 'page' && t.url.includes('index.html')) ?? list.find((t) => t.type === 'page');
if (!page) throw new Error('Нет целевой страницы в CDP');

const ws = new WebSocket(page.webSocketDebuggerUrl);
let nextId = 0;
const pending = new Map();
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
await new Promise((res, rej) => {
  ws.addEventListener('open', res);
  ws.addEventListener('error', () => rej(new Error('WebSocket не открылся')));
});

function send(method, params = {}) {
  return new Promise((res) => {
    const id = ++nextId;
    pending.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evalJs(expression) {
  const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (response.result?.exceptionDetails) {
    throw new Error('Исключение в странице: ' + JSON.stringify(response.result.exceptionDetails.exception ?? response.result.exceptionDetails));
  }
  return response.result?.result?.value;
}

async function wait(expr, timeout = 10000, label = expr) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const value = await evalJs(expr);
    if (value) return value;
    await sleep(150);
  }
  throw new Error('Таймаут ожидания: ' + label);
}

const checks = [];
function check(name, condition) {
  checks.push({ name, ok: Boolean(condition) });
  console.log(`${condition ? '✓' : '✗'} ${name}`);
  if (!condition) process.exitCode = 1;
}

// 1. Пустой бюджет: кнопки «Загрузить пример» нет, но всё управляемо.
await wait('window.familyGrossDebug && window.familyGrossDebug.getState() !== null', 15000, 'загрузка состояния');
check('состояние загружено', await evalJs('window.familyGrossDebug.getState() !== null'));
check('начальное состояние: 13 категорий, без записей/членов/правил', await evalJs(`(() => {
  const s = window.familyGrossDebug.getState();
  return s.categories.length === 13 && s.entries.length === 0 && s.members.length === 0 && s.recurring.length === 0;
})()`));
check('кнопки «Загрузить пример» больше нет', await evalJs('![...document.querySelectorAll("button")].some((b) => b.textContent.includes("Загрузить пример"))'));
check('пустой бюджет показывает подсказку', await evalJs('Boolean(document.querySelector(".empty-note"))'));
check('кнопки добавления видны в пустом бюджете', await evalJs('Boolean(document.querySelector(".side-expense .ghost-btn") && document.querySelector(".side-income .ghost-btn"))'));

// 2. Первая запись из пустого бюджета; категория создаётся прямо в окне записи.
await evalJs('document.querySelector(".side-expense .ghost-btn").click()');
await wait('document.getElementById("app-dialog").open', 5000, 'диалог открыт');
check('диалог новой записи открыт', true);
await evalJs('document.querySelector(\'#app-dialog .quick-add-btn[aria-label="Добавить новую категорию"]\').click()');
await wait('Boolean(document.querySelector("dialog.dialog-sub"))', 5000, 'вложенный диалог открыт');
check('диалог быстрой категории открыт поверх окна записи', await evalJs('Boolean(document.querySelector("dialog.dialog-sub").open && document.getElementById("app-dialog").open)'));
check('заголовок вложенного диалога верный', (await evalJs('document.getElementById("sub-dialog-title").textContent')) === 'Новая категория');

await evalJs('document.querySelector("dialog.dialog-sub .dialog-footer .primary-btn").click()');
await sleep(500);
check('пустое имя категории отклонено', (await evalJs('document.getElementById("sub-dialog-error").textContent')).includes('пустым'));
check('вложенный диалог остаётся открытым при ошибке', await evalJs('Boolean(document.querySelector("dialog.dialog-sub")?.open)'));

await evalJs(`(() => {
  document.querySelector('dialog.dialog-sub [name="name"]').value = 'Продукты';
  document.querySelector('dialog.dialog-sub .dialog-footer .primary-btn').click();
  return true;
})()`);
await sleep(700);
check('дубликат названия категории отклонён', (await evalJs('document.getElementById("sub-dialog-error").textContent')).includes('уже есть'));

await evalJs(`(() => {
  document.querySelector('dialog.dialog-sub [name="name"]').value = 'Тестовые расходы';
  document.querySelector('dialog.dialog-sub .dialog-footer .primary-btn').click();
  return true;
})()`);
await wait('window.familyGrossDebug.getState().categories.some((c) => c.name === "Тестовые расходы")', 10000, 'категория создана');
await wait('!document.querySelector("dialog.dialog-sub")', 5000, 'вложенный диалог закрыт');
check('категория создана через быстрое добавление', true);
check('новая категория автоматически выбрана в окне записи', await evalJs(`(() => {
  const id = window.familyGrossDebug.getState().categories.find((c) => c.name === 'Тестовые расходы').id;
  return document.querySelector('#app-dialog [name="category"]').value === id;
})()`));
await evalJs(`(() => {
  document.querySelector('#app-dialog [name="amount"]').value = '1234,50';
  document.querySelector('#app-dialog .dialog-footer .primary-btn').click();
  return true;
})()`);
await wait('window.familyGrossDebug.getState().entries.length === 1', 10000, 'запись добавлена');
check('расход добавлен из пустого бюджета', true);
check('сумма с запятой распознана', (await evalJs('window.familyGrossDebug.getState().entries.at(-1).amount')) === 1234.5);
check('запись использует только что созданную категорию', await evalJs(`(() => {
  const s = window.familyGrossDebug.getState();
  const id = s.categories.find((c) => c.name === 'Тестовые расходы').id;
  return s.entries.at(-1).categoryId === id;
})()`));

// 3. Член семьи создаётся тем же способом; доход добавляется с этим членом семьи.
await evalJs('document.querySelector(".side-income .ghost-btn").click()');
await wait('document.getElementById("app-dialog").open', 5000, 'диалог открыт');
await evalJs('document.querySelector(\'#app-dialog .quick-add-btn[aria-label="Добавить нового члена семьи"]\').click()');
await wait('Boolean(document.querySelector("dialog.dialog-sub"))', 5000, 'вложенный диалог открыт');
check('диалог быстрого члена семьи открыт', (await evalJs('document.getElementById("sub-dialog-title").textContent')) === 'Новый член семьи');
await evalJs('document.querySelector("dialog.dialog-sub .dialog-footer .primary-btn").click()');
await sleep(500);
check('пустое имя члена семьи отклонено', (await evalJs('document.getElementById("sub-dialog-error").textContent')).includes('Имя'));
await evalJs(`(() => {
  document.querySelector('dialog.dialog-sub [name="name"]').value = 'Папа';
  document.querySelector('dialog.dialog-sub .dialog-footer .primary-btn').click();
  return true;
})()`);
await wait('window.familyGrossDebug.getState().members.length === 1', 10000, 'член семьи создан');
await wait('!document.querySelector("dialog.dialog-sub")', 5000, 'вложенный диалог закрыт');
check('член семьи создан через быстрое добавление', true);
check('новый член семьи автоматически выбран в окне записи', await evalJs(`(() => {
  const id = window.familyGrossDebug.getState().members[0].id;
  return document.querySelector('#app-dialog [name="member"]').value === id;
})()`));
await evalJs(`(() => {
  document.querySelector('#app-dialog [name="amount"]').value = '95000';
  document.querySelector('#app-dialog .dialog-footer .primary-btn').click();
  return true;
})()`);
await wait('window.familyGrossDebug.getState().entries.length === 2', 10000, 'доход добавлен');
check('доход добавлен с новым членом семьи', await evalJs(`(() => {
  const s = window.familyGrossDebug.getState();
  const e = s.entries.at(-1);
  return e.kind === 'income' && e.amount === 95000 && e.memberId === s.members[0].id;
})()`));

// 4. Валидация: мусорная сумма не проходит, диалог остаётся открытым.
await evalJs('document.querySelector(".side-expense .ghost-btn").click()');
await wait('document.getElementById("app-dialog").open', 5000, 'диалог открыт');
await evalJs(`(() => {
  const dialog = document.getElementById('app-dialog');
  dialog.querySelector('[name="amount"]').value = 'abc';
  dialog.querySelector('.dialog-footer .primary-btn').click();
  return true;
})()`);
await sleep(600);
check('нечисловая сумма отклонена', (await evalJs('document.getElementById("dialog-error").textContent')).includes('Сумма'));
check('диалог остаётся открытым при ошибке', await evalJs('document.getElementById("app-dialog").open'));
await evalJs('document.getElementById("app-dialog").close()');

// 5. Третья запись с заметкой — для проверки фильтра и статистики.
await evalJs('document.querySelector(".side-expense .ghost-btn").click()');
await wait('document.getElementById("app-dialog").open', 5000, 'диалог открыт');
await evalJs(`(() => {
  const dialog = document.getElementById('app-dialog');
  const id = window.familyGrossDebug.getState().categories.find((c) => c.name === 'Тестовые расходы').id;
  dialog.querySelector('[name="category"]').value = id;
  dialog.querySelector('[name="amount"]').value = '250';
  dialog.querySelector('[name="note"]').value = 'Кофе';
  dialog.querySelector('.dialog-footer .primary-btn').click();
  return true;
})()`);
await wait('window.familyGrossDebug.getState().entries.length === 3', 10000, 'третья запись добавлена');
check('запись с заметкой добавлена', true);
check('категории видны в статистике месяца', await evalJs('Boolean(document.querySelector(".cat-row"))'));
check('тренд отрисован', (await evalJs('document.querySelectorAll(".trend-row").length')) === 6);

// 6. Инлайн-правка суммы двойным кликом.
await evalJs(`(() => {
  const amount = document.querySelector('.entry-row .entry-amount');
  amount.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  return true;
})()`);
await wait('Boolean(document.querySelector(".amount-edit"))', 5000, 'инлайн-поле суммы');
await evalJs(`(() => {
  const input = document.querySelector('.amount-edit');
  input.value = '777';
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  return true;
})()`);
await wait('window.familyGrossDebug.getState().entries.some((e) => e.amount === 777)', 10000, 'сумма изменена инлайн');
check('инлайн-правка суммы работает', true);

// 7. Фильтр по поиску.
await evalJs(`(() => {
  const input = document.querySelector('.filter-search');
  input.value = 'Кофе';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`);
await sleep(400);
check('фильтр сужает список', (await evalJs('document.querySelectorAll(".entry-row").length')) === 1);
await evalJs(`(() => {
  const input = document.querySelector('.filter-search');
  input.value = '';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`);
await sleep(400);

// 8. Вкладка «Семья и категории»: член семьи уже есть, добавляем категорию «Дети» и лимит.
await evalJs('document.querySelector(".tab[data-view=\\"family\\"]").click()');
await wait('window.familyGrossDebug.getView() === "family"', 5000, 'вкладка семья');
await evalJs('document.querySelectorAll(".family-view .primary-btn")[0].click()');
await wait('document.getElementById("app-dialog").open', 5000, 'диалог члена семьи');
await evalJs('document.getElementById("app-dialog").close()');
check('диалог добавления члена семьи на вкладке «Семья» работает', true);

await evalJs('document.querySelectorAll(".family-view .primary-btn")[1].click()');
await wait('document.getElementById("app-dialog").open', 5000, 'диалог категории');
await evalJs(`(() => {
  const dialog = document.getElementById('app-dialog');
  dialog.querySelector('[name="name"]').value = 'Дети';
  dialog.querySelector('.dialog-footer .primary-btn').click();
  return true;
})()`);
await wait('window.familyGrossDebug.getState().categories.some((c) => c.name === "Дети")', 10000, 'категория добавлена');
check('категория «Дети» добавлена через вкладку «Семья»', true);
check('член семьи на месте (добавлен быстрым способом)', (await evalJs('window.familyGrossDebug.getState().members.length')) === 1);

await evalJs(`(() => {
  const row = Array.from(document.querySelectorAll('.category-row')).find((r) => r.textContent.includes('Продукты'));
  const input = row.querySelector('.limit-input');
  input.value = '2000';
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  return true;
})()`);
await wait('window.familyGrossDebug.getState().budgets.length === 1', 10000, 'лимит сохранён');
check('лимит категории сохранён', (await evalJs('window.familyGrossDebug.getState().budgets[0].monthlyAmount')) === 2000);

// 9. Регулярная операция в новой категории: догенерация в текущем месяце.
await evalJs('document.querySelector(".tab[data-view=\\"rules\\"]").click()');
await wait('window.familyGrossDebug.getView() === "rules"', 5000, 'вкладка регулярные');
await evalJs('document.querySelector(".rules-view .primary-btn").click()');
await wait('document.getElementById("app-dialog").open', 5000, 'диалог правила');
await evalJs(`(() => {
  const dialog = document.getElementById('app-dialog');
  const id = window.familyGrossDebug.getState().categories.find((c) => c.name === 'Дети').id;
  dialog.querySelector('[name="category"]').value = id;
  dialog.querySelector('[name="amount"]').value = '1200';
  dialog.querySelector('.dialog-footer .primary-btn').click();
  return true;
})()`);
await wait('window.familyGrossDebug.getState().recurring.length === 1', 10000, 'правило добавлено');
await wait('window.familyGrossDebug.getState().entries.length === 4', 10000, 'материализация в текущем месяце');
check('регулярная операция добавлена и сматериализована', true);

// 10. Выключение правила отвязывает строки, но не удаляет деньги.
await evalJs('document.querySelector(".rule-row .rule-toggle").click()');
await wait('window.familyGrossDebug.getState().entries.some((e) => e.recurringId === null)', 10000, 'строки отвязаны');
check('выключенное правило отвязало строки', true);

// 11. Тема переключается и сохраняется.
await evalJs('document.getElementById("theme-toggle").click()');
await wait('["light","dark"].includes(window.familyGrossDebug.getState().settings.theme)', 10000, 'тема переключена');
check('тема переключена', true);

// 12. Удаление записи через подтверждение.
await evalJs('document.querySelector(".tab[data-view=\\"month\\"]").click()');
await wait('window.familyGrossDebug.getView() === "month"', 5000, 'вкладка месяц');
await evalJs('document.querySelector(".entry-row .danger-icon-btn").click()');
await wait('document.getElementById("app-dialog").open', 5000, 'диалог подтверждения');
await evalJs('document.querySelector(".dialog-footer .primary-btn").click()');
await wait('window.familyGrossDebug.getState().entries.length === 3', 10000, 'запись удалена');
check('запись удалена через подтверждение', true);

// 13. Бэкап и экспорт создают файлы.
await evalJs('document.getElementById("backup-btn").click()');
await sleep(1200);
const backupsDir = join(DATA_DIR, 'backups');
check('копия budget.json создана', existsSync(backupsDir) && readdirSync(backupsDir).some((name) => name.startsWith('budget-')));
await evalJs('document.getElementById("export-btn").click()');
await sleep(1200);
check('экспорт JSON создан', existsSync(EXPORT_DIR) && readdirSync(EXPORT_DIR).some((name) => name.endsWith('.json')));
check('экспорт CSV создан', existsSync(EXPORT_DIR) && readdirSync(EXPORT_DIR).some((name) => name.endsWith('.csv')));

// 14. Файл на диске содержит итоговое состояние схемы v2.
const file = JSON.parse(readFileSync(join(DATA_DIR, 'budget.json'), 'utf8'));
check('budget.json: схема v2', file.schemaVersion === 2);
check('budget.json: 3 записи', file.entries.length === 3);
check('budget.json: 1 правило', file.recurring.length === 1);
check('budget.json: 1 член семьи', file.members.length === 1);
check('budget.json: 15 категорий (13 по умолчанию + 2 новых)', file.categories.length === 15);
check('budget.json: 1 лимит', file.budgets.length === 1);
check('budget.json: тема сохранена', ['light', 'dark'].includes(file.settings.theme));
check('budget.json: записи ссылаются на категории', file.entries.every((entry) => file.categories.some((category) => category.id === entry.categoryId)));

const failed = checks.filter((c) => !c.ok);
console.log(`\nИтог: ${checks.length - failed.length}/${checks.length} проверок пройдено`);
ws.close();
process.exit(failed.length ? 1 : 0);