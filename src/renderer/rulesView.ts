import { RecurringRule, State } from '../shared/types';
import { PERIOD_LABEL, RECURRING_KIND_LABEL, monthLabel } from '../shared/model';
import { button, el } from './dom';
import { formatAmount } from './format';

export interface RuleHandlers {
  onCreate: () => void;
  onEdit: (rule: RecurringRule) => void;
  onToggleActive: (rule: RecurringRule, active: boolean) => void;
  onDelete: (rule: RecurringRule) => void;
}

function lowerFirst(value: string): string {
  return value.charAt(0).toLowerCase() + value.slice(1);
}

function memberName(state: State, memberId: string | null): string | null {
  if (memberId === null) return null;
  return state.members.find((member) => member.id === memberId)?.name ?? null;
}

function buildRuleRow(state: State, rule: RecurringRule, handlers: RuleHandlers): HTMLElement {
  const row = el('li', 'rule-row');
  row.dataset.active = rule.active ? 'true' : 'false';

  const toggle = el('input', 'rule-toggle');
  toggle.type = 'checkbox';
  toggle.checked = rule.active;
  toggle.setAttribute('aria-label', `${rule.active ? 'Выключить' : 'Включить'}: ${rule.category}`);
  toggle.addEventListener('change', () => handlers.onToggleActive(rule, toggle.checked));

  const main = el('button', 'rule-main');
  main.type = 'button';
  main.title = `Изменить регулярную операцию: ${rule.category} · ${formatAmount(rule.amount)} ₽`;
  main.addEventListener('click', () => handlers.onEdit(rule));
  main.append(el('span', 'rule-category', rule.category));
  main.append(el('span', 'rule-meta', `${RECURRING_KIND_LABEL[rule.kind]} · ${PERIOD_LABEL[rule.period]}`));
  main.append(el('span', 'rule-meta', `с ${lowerFirst(monthLabel(rule.startYear, rule.startMonth))}`));
  const assigned = memberName(state, rule.memberId);
  if (assigned) main.append(el('span', 'entry-member', assigned));
  if (rule.note) main.append(el('span', 'rule-note', rule.note));

  row.append(toggle, main, el('span', 'entry-amount', formatAmount(rule.amount)));

  const remove = button('✕', 'danger-icon-btn', () => handlers.onDelete(rule), `Удалить регулярную операцию: ${rule.category}`);
  remove.type = 'button';
  row.append(remove);

  return row;
}

export function buildRulesView(state: State, handlers: RuleHandlers): HTMLElement {
  const root = el('div', 'view rules-view');

  const head = el('div', 'view-head');
  const headMain = el('div', 'view-head-main');
  headMain.append(el('h2', 'view-title', 'Регулярные операции'));
  headMain.append(
    el(
      'p',
      'view-hint',
      'Активные операции сами добавляются в каждый месяц начиная с указанной даты и в тот же период (ЗП или Аванс).'
    )
  );
  head.append(headMain);
  const create = button('+ новая регулярная операция', 'primary-btn', handlers.onCreate);
  create.type = 'button';
  head.append(create);
  root.append(head);

  if (state.recurring.length === 0) {
    root.append(el('p', 'empty-note', 'Пока нет регулярных операций. Например: зарплата в период ЗП или аренда квартиры в период Аванс.'));
    return root;
  }

  const expenses = state.recurring.filter((rule) => rule.kind === 'expense');
  const incomes = state.recurring.filter((rule) => rule.kind === 'income');

  for (const [title, rules] of [
    ['Регулярные расходы', expenses],
    ['Регулярные доходы', incomes]
  ] as Array<[string, RecurringRule[]]>) {
    const section = el('section', 'rule-group');
    section.append(el('h3', 'group-title', title));
    if (rules.length === 0) {
      section.append(el('p', 'empty-note', 'Нет операций этого типа'));
    } else {
      const list = el('ul', 'rule-list');
      for (const rule of rules) list.append(buildRuleRow(state, rule, handlers));
      section.append(list);
    }
    root.append(section);
  }

  return root;
}
