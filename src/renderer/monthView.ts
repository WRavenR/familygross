import { BudgetEntry, EntryKind, Period, State } from '../shared/types';
import { PERIODS, PERIOD_LABEL, entriesForPeriod, monthLabel, monthTotals } from '../shared/model';
import { button, el } from './dom';
import { formatAmount } from './format';

export interface MonthHandlers {
  onAdd: (period: Period, kind: EntryKind) => void;
  onEdit: (entry: BudgetEntry) => void;
  onDelete: (entry: BudgetEntry) => void;
}

function memberName(state: State, memberId: string | null): string | null {
  if (memberId === null) return null;
  return state.members.find((member) => member.id === memberId)?.name ?? null;
}

function buildRow(state: State, entry: BudgetEntry, handlers: MonthHandlers): HTMLElement {
  const row = el('li', 'entry-row');

  const main = el('button', 'entry-main');
  main.type = 'button';
  main.title = `Изменить: ${entry.category} · ${formatAmount(entry.amount)} ₽`;
  main.addEventListener('click', () => handlers.onEdit(entry));

  main.append(el('span', 'entry-category', entry.category));
  const assigned = memberName(state, entry.memberId);
  if (assigned) main.append(el('span', 'entry-member', assigned));
  if (entry.recurringId !== null) {
    main.append(
      el('span', 'entry-badge', entry.edited ? '⟳ изменена вручную' : '⟳ регулярная')
    );
  }

  row.append(main);
  row.append(el('span', 'entry-amount', formatAmount(entry.amount)));

  const remove = button('✕', 'danger-icon-btn', () => handlers.onDelete(entry), `Удалить запись: ${entry.category}`);
  remove.type = 'button';
  row.append(remove);

  return row;
}

function buildSide(
  state: State,
  year: number,
  month: number,
  period: Period,
  kind: EntryKind,
  totals: ReturnType<typeof monthTotals>,
  handlers: MonthHandlers
): HTMLElement {
  const side = el('div', `side side-${kind}`);

  const head = el('div', 'side-head');
  head.append(el('span', 'side-title', kind === 'expense' ? 'Расход' : 'Доход'));
  const add = button('+ добавить', 'ghost-btn', () => handlers.onAdd(period, kind));
  add.type = 'button';
  head.append(add);
  side.append(head);

  const entries = entriesForPeriod(state, year, month, period, kind);
  const list = el('ul', 'entry-list');
  if (entries.length === 0) {
    list.append(el('li', 'entry-empty', 'Нет записей в этом периоде'));
  } else {
    for (const entry of entries) list.append(buildRow(state, entry, handlers));
  }
  side.append(list);

  const total = el('div', 'side-total');
  total.append(el('span', 'total-label', 'Итого:'));
  total.append(el('span', 'total-value', formatAmount(totals.periods[period][kind])));
  side.append(total);

  return side;
}

function buildPeriod(
  state: State,
  year: number,
  month: number,
  period: Period,
  totals: ReturnType<typeof monthTotals>,
  handlers: MonthHandlers
): HTMLElement {
  const section = el('section', 'period-block');
  const title = el('div', 'period-title', PERIOD_LABEL[period]);
  title.dataset.period = period;

  const columns = el('div', 'period-columns');
  columns.append(buildSide(state, year, month, period, 'expense', totals, handlers));
  columns.append(buildSide(state, year, month, period, 'income', totals, handlers));

  section.append(title, columns);
  return section;
}

function buildSummary(year: number, month: number, totals: ReturnType<typeof monthTotals>): HTMLElement {
  const balance = totals.month.income - totals.month.expense;

  const summary = el('section', 'summary');
  summary.append(el('h2', 'summary-title', monthLabel(year, month)));

  const cards = el('div', 'summary-cards');
  cards.append(buildStat('Расход за месяц', formatAmount(totals.month.expense), 'expense'));
  cards.append(buildStat('Доход за месяц', formatAmount(totals.month.income), 'income'));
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

function buildStat(label: string, value: string, tone: string): HTMLElement {
  const card = el('div', `stat stat-${tone}`);
  card.append(el('span', 'stat-label', label));
  card.append(el('span', 'stat-value', value));
  return card;
}

export function buildMonthView(state: State, year: number, month: number, handlers: MonthHandlers): HTMLElement {
  const root = el('div', 'view month-view');
  const totals = monthTotals(state, year, month);
  root.append(buildSummary(year, month, totals));
  if (state.entries.length === 0) {
    root.append(
      el(
        'p',
        'empty-note',
        'Бюджет пока пустой: добавьте первую запись в период ЗП или Аванс, либо заведите регулярную операцию — она будет появляться сама каждый месяц.'
      )
    );
  }
  for (const period of PERIODS) {
    root.append(buildPeriod(state, year, month, period, totals, handlers));
  }
  return root;
}
