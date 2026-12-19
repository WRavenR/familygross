import { categoryName, monthLabel } from './model.js';
import { button, el } from './dom.js';
import { formatAmount } from './format.js';

const RECURRING_KIND_LABEL = {
  expense: 'Регулярный расход',
  income: 'Регулярный доход'
};

function lowerFirst(value) {
  return value.charAt(0).toLowerCase() + value.slice(1);
}

function memberName(state, memberId) {
  if (memberId === null || memberId === undefined) return null;
  return state.members.find((member) => member.id === memberId)?.name ?? null;
}

function buildRuleRow(state, rule, handlers) {
  const row = el('li', 'rule-row');
  row.dataset.active = rule.active ? 'true' : 'false';

  const toggle = el('input', 'rule-toggle');
  toggle.type = 'checkbox';
  toggle.checked = rule.active;
  toggle.setAttribute('aria-label', `${rule.active ? 'Выключить' : 'Включить'}: ${categoryName(state, rule.categoryId)}`);
  toggle.addEventListener('change', () => handlers.onToggleActive(rule, toggle.checked));

  const main = el('button', 'rule-main');
  main.type = 'button';
  main.title = `Изменить регулярную операцию: ${categoryName(state, rule.categoryId)} · ${formatAmount(rule.amount)} ₽`;
  main.addEventListener('click', () => handlers.onEdit(rule));
  main.append(el('span', 'rule-category', categoryName(state, rule.categoryId)));
  main.append(el('span', 'rule-meta', RECURRING_KIND_LABEL[rule.kind]));
  main.append(el('span', 'rule-meta', `с ${lowerFirst(monthLabel(rule.startYear, rule.startMonth))}`));
  const assigned = memberName(state, rule.memberId);
  if (assigned) main.append(el('span', 'entry-member', assigned));
  if (rule.note) main.append(el('span', 'rule-note', rule.note));

  row.append(toggle, main, el('span', 'entry-amount', formatAmount(rule.amount)));

  const remove = button(
    '✕',
    'danger-icon-btn',
    () => handlers.onDelete(rule),
    `Удалить регулярную операцию: ${categoryName(state, rule.categoryId)}`
  );
  remove.type = 'button';
  row.append(remove);

  return row;
}

export function buildRulesView(state, handlers) {
  const root = el('div', 'view rules-view');

  const head = el('div', 'view-head');
  const headMain = el('div', 'view-head-main');
  headMain.append(el('h2', 'view-title', 'Регулярные операции'));
  headMain.append(
    el(
      'p',
      'view-hint',
      'Активные операции сами добавляются в каждый месяц начиная с указанной даты. Правка суммы и даты влияет только на будущие месяцы.'
    )
  );
  head.append(headMain);
  const create = button('+ новая регулярная операция', 'primary-btn', handlers.onCreate);
  create.type = 'button';
  head.append(create);
  root.append(head);

  if (state.recurring.length === 0) {
    root.append(el('p', 'empty-note', 'Пока нет регулярных операций. Например: зарплата или аренда квартиры, которая появляется сама каждый месяц.'));
    return root;
  }

  const expenses = state.recurring.filter((rule) => rule.kind === 'expense');
  const incomes = state.recurring.filter((rule) => rule.kind === 'income');

  for (const [title, rules] of [
    ['Регулярные расходы', expenses],
    ['Регулярные доходы', incomes]
  ]) {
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