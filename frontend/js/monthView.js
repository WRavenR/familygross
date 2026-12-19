import {
  categoryById,
  categoryTotals,
  categoryName,
  entriesFor,
  limitFor,
  monthLabel,
  monthTotals,
  trend
} from './model.js';
import { button, el } from './dom.js';
import { formatAmount, parseAmount } from './format.js';

const TREND_MONTHS = 6;

function memberName(state, memberId) {
  if (memberId === null || memberId === undefined) return null;
  return state.members.find((member) => member.id === memberId)?.name ?? null;
}

/** Сумма, редактируемая двойным кликом прямо в строке; Enter — сохранить, Esc — отмена. */
function attachInlineAmount(state, row, entry, handlers) {
  const amountEl = row.querySelector('.entry-amount');
  if (!amountEl) return;
  amountEl.title = 'Двойной клик — изменить сумму';
  amountEl.addEventListener('dblclick', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (row.querySelector('.amount-edit')) return;
    const input = el('input', 'amount-edit');
    input.type = 'text';
    input.value = String(entry.amount).replace('.', ',');
    input.setAttribute('aria-label', 'Новая сумма');
    amountEl.replaceWith(input);
    input.focus();
    input.select();

    let settled = false;
    const finish = async (save) => {
      if (settled) return;
      settled = true;
      if (save) {
        const value = parseAmount(input.value);
        if (value !== null && value > 0) {
          await handlers.onEditAmount(entry, value);
          return;
        }
      }
      renderRow();
    };
    const renderRow = () => handlers.onRefresh();
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        void finish(true);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        void finish(false);
      }
    });
    input.addEventListener('blur', () => void finish(false));
  });
}

function buildRow(state, entry, handlers) {
  const row = el('li', 'entry-row');

  const main = el('button', 'entry-main');
  main.type = 'button';
  main.title = `Изменить: ${categoryName(state, entry.categoryId)} · ${formatAmount(entry.amount)} ₽`;
  main.addEventListener('click', () => handlers.onEdit(entry));

  main.append(el('span', 'entry-category', categoryName(state, entry.categoryId)));
  const assigned = memberName(state, entry.memberId);
  if (assigned) main.append(el('span', 'entry-member', assigned));
  if (entry.recurringId !== null) {
    main.append(el('span', 'entry-badge', entry.edited ? '⟳ изменена вручную' : '⟳ регулярная'));
  }

  row.append(main);
  row.append(el('span', 'entry-amount', formatAmount(entry.amount)));
  attachInlineAmount(state, row, entry, handlers);

  const remove = button(
    '✕',
    'danger-icon-btn',
    () => handlers.onDelete(entry),
    `Удалить запись: ${categoryName(state, entry.categoryId)}`
  );
  remove.type = 'button';
  row.append(remove);

  return row;
}

function buildSide(state, year, month, kind, filter, handlers) {
  const side = el('div', `side side-${kind}`);

  const head = el('div', 'side-head');
  head.append(el('span', 'side-title', kind === 'expense' ? 'Расход' : 'Доход'));
  const add = button('+ добавить', 'ghost-btn', () => handlers.onAdd(kind));
  add.type = 'button';
  head.append(add);
  side.append(head);

  const entries = entriesFor(state, year, month, kind, filter);
  const list = el('ul', 'entry-list');
  if (entries.length === 0) {
    list.append(el('li', 'entry-empty', 'Нет записей'));
  } else {
    for (const entry of entries) list.append(buildRow(state, entry, handlers));
  }
  side.append(list);

  return side;
}

/** Строка категории: цвет, имя, сумма и полоса лимита. */
function buildCategoryRow(state, total, kind) {
  const category = categoryById(state, total.categoryId);
  const row = el('li', 'cat-row');
  const dot = el('span', 'cat-dot');
  dot.style.background = category?.color ?? '#8a8f98';
  row.append(dot);
  row.append(el('span', 'cat-name', category?.name ?? 'Без категории'));

  const limit = kind === 'expense' ? limitFor(state, total.categoryId) : null;
  if (limit && limit > 0) {
    const ratio = Math.min(1, total.amount / limit);
    const bar = el('span', 'cat-bar');
    const fill = el('span', 'cat-bar-fill');
    fill.style.width = `${Math.round(ratio * 100)}%`;
    if (ratio >= 1) fill.classList.add('over');
    else if (ratio >= 0.8) fill.classList.add('near');
    bar.append(fill);
    row.append(bar);
    row.append(el('span', 'cat-values', `${formatAmount(total.amount)} из ${formatAmount(limit)}`));
  } else {
    row.append(el('span', 'cat-values', formatAmount(total.amount)));
  }
  return row;
}

function buildCategoryBlock(state, year, month, kind) {
  const totals = categoryTotals(state, year, month, kind);
  if (totals.length === 0) return null;
  const section = el('section', 'cat-block');
  section.append(el('h3', 'group-title', kind === 'expense' ? 'Расходы по категориям' : 'Доходы по категориям'));
  const list = el('ul', 'cat-list');
  for (const total of totals) list.append(buildCategoryRow(state, total, kind));
  section.append(list);
  return section;
}

function buildTrend(state, year, month) {
  const points = trend(state, year, month, TREND_MONTHS);
  const max = Math.max(1, ...points.map((point) => Math.max(point.expense, point.income)));
  const section = el('section', 'trend-block');
  section.append(el('h3', 'group-title', 'Динамика за полгода'));
  const list = el('ul', 'trend-list');
  for (const point of points) {
    const row = el('li', 'trend-row');
    row.append(el('span', 'trend-label', `${point.month === 1 ? point.year % 100 : point.month} `));
    const bars = el('span', 'trend-bars');
    const exp = el('span', 'trend-bar trend-bar-exp');
    exp.style.width = `${Math.round((point.expense / max) * 100)}%`;
    exp.title = `Расход: ${formatAmount(point.expense)}`;
    const inc = el('span', 'trend-bar trend-bar-inc');
    inc.style.width = `${Math.round((point.income / max) * 100)}%`;
    inc.title = `Доход: ${formatAmount(point.income)}`;
    bars.append(exp, inc);
    row.append(bars);
    list.append(row);
  }
  section.append(list);
  return section;
}

function buildFilters(state, filter, handlers) {
  const row = el('div', 'filter-row');
  const search = el('input', 'field-input filter-search');
  search.type = 'search';
  search.placeholder = 'Поиск по категории и заметке';
  search.value = filter.query;
  search.setAttribute('aria-label', 'Поиск записей');
  search.addEventListener('input', () => handlers.onFilter({ query: search.value, memberId: filter.memberId }));
  row.append(search);

  const member = el('select', 'field-input filter-member');
  member.setAttribute('aria-label', 'Фильтр по члену семьи');
  const all = el('option', undefined, 'Все члены семьи');
  all.value = '';
  member.append(all);
  for (const item of state.members) {
    const option = el('option', undefined, item.name);
    option.value = item.id;
    member.append(option);
  }
  member.value = filter.memberId;
  member.addEventListener('change', () => handlers.onFilter({ query: filter.query, memberId: member.value }));
  row.append(member);
  return row;
}

function buildSummary(year, month, totals) {
  const balance = totals.income - totals.expense;

  const summary = el('section', 'summary');
  summary.append(el('h2', 'summary-title', monthLabel(year, month)));

  const cards = el('div', 'summary-cards');
  cards.append(buildStat('Расход за месяц', formatAmount(totals.expense), 'expense'));
  cards.append(buildStat('Доход за месяц', formatAmount(totals.income), 'income'));
  cards.append(
    buildStat(
      'Остаток',
      `${balance < 0 ? '−' : ''}${formatAmount(Math.abs(balance))}`,
      balance < 0 ? 'negative' : 'positive'
    )
  );
  summary.append(cards);

  return summary;
}

function buildStat(label, value, tone) {
  const card = el('div', `stat stat-${tone}`);
  card.append(el('span', 'stat-label', label));
  card.append(el('span', 'stat-value', value));
  return card;
}

export function buildMonthView(state, year, month, handlers, filter) {
  const root = el('div', 'view month-view');
  const totals = monthTotals(state, year, month);
  root.append(buildSummary(year, month, totals));

  // Пустой месяц не блокирует работу: колонки с кнопками «+ добавить» видны всегда,
  // первая запись добавляется прямо отсюда.
  if (state.entries.length === 0) {
    root.append(
      el(
        'p',
        'empty-note',
        'Бюджет пока пустой: нажмите «+ добавить» в нужной колонке, чтобы внести первую запись. ' +
          'Если операция повторяется каждый месяц — заведите регулярную операцию, она будет появляться сама.'
      )
    );
  }

  const expenseBlock = buildCategoryBlock(state, year, month, 'expense');
  if (expenseBlock) root.append(expenseBlock);

  if (state.entries.length > 0) root.append(buildFilters(state, filter, handlers));

  const columns = el('div', 'month-columns');
  columns.append(buildSide(state, year, month, 'expense', filter, handlers));
  columns.append(buildSide(state, year, month, 'income', filter, handlers));
  root.append(columns);

  const incomeBlock = buildCategoryBlock(state, year, month, 'income');
  if (incomeBlock) root.append(incomeBlock);

  if (state.entries.length > 0) root.append(buildTrend(state, year, month));

  return root;
}