import { el, button, clear } from './dom.js';
import { makeCheckbox, makeInput, makeRadioGroup, makeSelect } from './forms.js';
import {
  MAX_YEAR,
  MIN_YEAR,
  MONTHS_RU,
  validateEntryInput,
  validateEntryPatch,
  validateMemberName,
  validateRuleInput
} from './model.js';
import { formatAmount, parseAmount } from './format.js';

const RECURRING_KIND_LABEL = {
  expense: 'Регулярный расход',
  income: 'Регулярный доход'
};

const YEAR_RANGE = Array.from({ length: MAX_YEAR - MIN_YEAR + 1 }, (_, index) => {
  const year = MIN_YEAR + index;
  return { value: String(year), label: String(year) };
});

const MONTH_OPTIONS = MONTHS_RU.map((label, index) => ({ value: String(index + 1), label }));

function memberOptions(state) {
  return [{ value: '', label: 'Не указан' }, ...state.members.map((member) => ({ value: member.id, label: member.name }))];
}

function categoryOptions(state, kind) {
  return state.categories
    .filter((category) => category.kind === kind && !category.archived)
    .map((category) => ({ value: category.id, label: category.name }));
}

function dialogElement() {
  const node = document.getElementById('app-dialog');
  if (!(node instanceof HTMLDialogElement)) {
    throw new Error('Диалог не найден');
  }
  return node;
}

let restoreFocus = null;
let closeListenerWired = false;

/**
 * Очищает состояние диалога на любом пути закрытия — кнопка «Отмена», Escape и событие
 * `close` ведут сюда, поэтому `data-open` не залипает.
 */
function resetDialog(dialog) {
  delete dialog.dataset.open;
  if (restoreFocus) {
    restoreFocus.focus();
    restoreFocus = null;
  }
}

function showDialog(spec) {
  const dialog = spec.host ?? dialogElement();
  const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (!spec.host) restoreFocus = trigger;

  if (!spec.host && !closeListenerWired) {
    dialog.addEventListener('close', () => resetDialog(dialog));
    closeListenerWired = true;
  }

  clear(dialog);
  const titleId = spec.host ? 'sub-dialog-title' : 'dialog-title';
  dialog.setAttribute('aria-labelledby', titleId);

  const title = el('h2', 'dialog-title');
  title.id = titleId;
  title.textContent = spec.title;

  const error = el('p', 'dialog-error');
  error.id = spec.host ? 'sub-dialog-error' : 'dialog-error';
  error.setAttribute('role', 'alert');
  error.hidden = true;

  const form = el('form', 'dialog-form');
  form.append(title);
  form.append(...spec.fields);
  form.append(error);

  const footer = el('div', 'dialog-footer');
  footer.append(button('Отмена', 'ghost-btn', () => dialog.close()));
  const submit = button(spec.submitLabel, 'primary-btn', () => {
    void submitForm(spec, error, form, dialog);
  });
  submit.type = 'button';
  footer.append(submit);
  form.append(footer);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void submitForm(spec, error, form, dialog);
  });

  dialog.append(form);
  dialog.showModal();
  dialog.dataset.open = 'true';

  const firstField = form.querySelector('input, select, button');
  if (firstField) firstField.focus();
}

let inFlight = false;

async function submitForm(spec, error, form, dialog) {
  if (inFlight) return;
  inFlight = true;
  clearFieldErrors(form);
  error.textContent = '';
  error.hidden = true;
  try {
    const message = await spec.onSubmit();
    if (message === null) {
      dialog.close();
      return;
    }
    error.textContent = message;
    error.hidden = false;
    markFieldErrors(form, message, error);
  } catch (submissionError) {
    const message = submissionError instanceof Error ? submissionError.message : String(submissionError);
    error.textContent = message;
    error.hidden = false;
  } finally {
    inFlight = false;
  }
}

const FIELD_BY_ERROR = [
  { test: /Сумма/, names: ['amount'] },
  { test: /Категор/, names: ['category'] },
  { test: /Год/, names: ['year', 'startYear'] },
  { test: /Месяц/, names: ['month', 'startMonth'] },
  { test: /Заметка/, names: ['note'] },
  { test: /члена семьи/, names: ['member'] },
  { test: /Имя/, names: ['name'] }
];

function clearFieldErrors(form) {
  for (const control of form.querySelectorAll('[aria-invalid]')) {
    control.removeAttribute('aria-invalid');
    control.removeAttribute('aria-describedby');
  }
}

function markFieldErrors(form, message, error) {
  for (const rule of FIELD_BY_ERROR) {
    if (!rule.test.test(message)) continue;
    for (const name of rule.names) {
      const control = form.querySelector(`[name="${name}"]`);
      if (!control) continue;
      control.setAttribute('aria-invalid', 'true');
      control.setAttribute('aria-describedby', error.id);
    }
    return;
  }
}

/** Подпись поля с кнопкой быстрого добавления сущности. */
function captionWithAdd(text, ariaLabel, onAdd) {
  const row = el('div', 'caption-row');
  row.append(el('span', 'field-caption', text));
  row.append(button('+', 'quick-add-btn', onAdd, ariaLabel));
  return row;
}

/**
 * Выпадающий список категорий. Состояние читается через stateOf() при каждом перестроении,
 * поэтому список сразу отражает категории, добавленные прямо из окна записи.
 */
function makeCategorySelect(stateOf, kind, selectedId, name, quickAdd) {
  const holder = el('div', 'field-label');
  holder.append(
    quickAdd
      ? captionWithAdd('Категория', 'Добавить новую категорию', quickAdd)
      : el('span', 'field-caption', 'Категория')
  );
  const select = el('select', 'field-input');
  if (name) select.name = name;
  holder.append(select);

  const fill = (currentKind, preferred) => {
    const wanted = preferred !== undefined ? preferred : select.value;
    clear(select);
    const options = categoryOptions(stateOf(), currentKind);
    if (options.length === 0) {
      const option = el(
        'option',
        undefined,
        quickAdd ? 'Нет категорий — добавьте кнопкой «+»' : 'Нет категорий — добавьте во вкладке «Семья»'
      );
      option.value = '';
      select.append(option);
      return;
    }
    for (const option of options) {
      const optionEl = el('option', undefined, option.label);
      optionEl.value = option.value;
      select.append(optionEl);
    }
    const known = options.some((option) => option.value === wanted);
    select.value = known ? wanted : options[0].value;
  };

  fill(kind, selectedId);
  return { wrap: holder, select, refill: fill };
}

/** Выпадающий список членов семьи с тем же обновляемым поведением, что и у категорий. */
function makeMemberSelect(stateOf, selectedId, name, quickAdd) {
  const holder = el('div', 'field-label');
  holder.append(
    quickAdd
      ? captionWithAdd('Член семьи', 'Добавить нового члена семьи', quickAdd)
      : el('span', 'field-caption', 'Член семьи')
  );
  const select = el('select', 'field-input');
  if (name) select.name = name;
  holder.append(select);

  const fill = (preferred) => {
    const wanted = preferred !== undefined ? preferred : select.value;
    clear(select);
    const options = memberOptions(stateOf());
    for (const option of options) {
      const optionEl = el('option', undefined, option.label);
      optionEl.value = option.value;
      select.append(optionEl);
    }
    const known = options.some((option) => option.value === wanted);
    select.value = known ? wanted : '';
  };

  fill(selectedId);
  return { wrap: holder, select, refill: fill };
}

/**
 * Вложенный модальный диалог поверх основного (например, быстрое добавление категории
 * или члена семьи из окна записи). После закрытия зовёт onClosed, чтобы родительский
 * список мог выбрать только что созданную сущность.
 */
function subDialog(spec) {
  const dialog = el('dialog', 'dialog dialog-sub');
  document.body.append(dialog);
  let cleaned = false;
  dialog.addEventListener('close', () => {
    if (cleaned) return;
    cleaned = true;
    dialog.remove();
    if (spec.onClosed) spec.onClosed();
  });
  showDialog({ ...spec, host: dialog });
  return dialog;
}

export function openEntryDialog(options) {
  const entry = options.entry;
  const stateOf = options.getState ?? (() => options.state);
  const amount = makeInput('Сумма, ₽', 'amount', entry ? formatAmount(entry.amount) : '');
  const note = makeInput('Заметка (необязательно)', 'note', entry?.note ?? '');
  const initialKind = entry?.kind ?? options.defaultKind ?? 'expense';
  const kind = makeRadioGroup('kind', [
    { value: 'expense', label: 'Расход', checked: initialKind === 'expense' },
    { value: 'income', label: 'Доход', checked: initialKind === 'income' }
  ]);

  const quickAddCategory = options.onQuickAddCategory
    ? () => {
        const kindValue = kind.selected();
        const name = makeInput('Название категории', 'name', '');
        let created = null;
        subDialog({
          title: 'Новая категория',
          fields: [name.wrap],
          submitLabel: 'Добавить',
          onSubmit: async () => {
            const value = name.input.value.trim();
            if (value.length === 0) return 'Название не может быть пустым';
            if (value.length > 40) return 'Название слишком длинное (максимум 40 символов)';
            const result = await options.onQuickAddCategory(value, kindValue);
            if (!result.ok) return result.error;
            created = result.category;
            return null;
          },
          onClosed: () => {
            if (created) category.refill(kindValue, created.id);
          }
        });
      }
    : null;

  const category = makeCategorySelect(stateOf, initialKind, entry?.categoryId ?? '', 'category', quickAddCategory);

  const quickAddMember = options.onQuickAddMember
    ? () => {
        const name = makeInput('Имя', 'name', '');
        let created = null;
        subDialog({
          title: 'Новый член семьи',
          fields: [name.wrap],
          submitLabel: 'Добавить',
          onSubmit: async () => {
            const error = validateMemberName(name.input.value);
            if (error) return error;
            const result = await options.onQuickAddMember(name.input.value.trim());
            if (!result.ok) return result.error;
            created = result.member;
            return null;
          },
          onClosed: () => {
            if (created) member.refill(created.id);
          }
        });
      }
    : null;

  const member = makeMemberSelect(stateOf, entry?.memberId ?? '', 'member', quickAddMember);
  const monthSelect = makeSelect('Месяц', MONTH_OPTIONS, String(entry?.month ?? options.month), 'month');
  const yearSelect = makeSelect('Год', YEAR_RANGE, String(entry?.year ?? options.year), 'year');

  for (const input of kind.wrap.querySelectorAll('input')) {
    input.addEventListener('change', () => category.refill(kind.selected()));
  }

  showDialog({
    title: entry ? 'Изменить запись' : 'Новая запись',
    fields: [
      groupField('Тип', kind.wrap),
      category.wrap,
      amount.wrap,
      member.wrap,
      monthSelect.wrap,
      yearSelect.wrap,
      note.wrap
    ],
    submitLabel: entry ? 'Сохранить' : 'Добавить',
    onSubmit: async () => {
      if (entry) {
        const patch = {
          year: Number(yearSelect.select.value),
          month: Number(monthSelect.select.value),
          kind: kind.selected(),
          categoryId: category.select.value,
          amount: parseAmount(amount.input.value) ?? Number.NaN,
          memberId: member.select.value === '' ? null : member.select.value,
          note: note.input.value
        };
        const error = validateEntryPatch(stateOf(), entry, patch);
        if (error) return error;
        return options.onUpdate(patch);
      }
      const input = {
        year: Number(yearSelect.select.value),
        month: Number(monthSelect.select.value),
        kind: kind.selected(),
        categoryId: category.select.value,
        amount: parseAmount(amount.input.value) ?? Number.NaN,
        memberId: member.select.value === '' ? null : member.select.value,
        note: note.input.value
      };
      const error = validateEntryInput(input, stateOf());
      if (error) return error;
      return options.onSubmit(input);
    }
  });
}

export function openRuleDialog(options) {
  const rule = options.rule;
  const amount = makeInput('Сумма, ₽', 'amount', rule ? formatAmount(rule.amount) : '');
  const note = makeInput('Заметка (необязательно)', 'note', rule?.note ?? '');
  const initialKind = rule?.kind ?? 'expense';
  const kind = makeRadioGroup('kind', [
    { value: 'expense', label: RECURRING_KIND_LABEL.expense, checked: initialKind === 'expense' },
    { value: 'income', label: RECURRING_KIND_LABEL.income, checked: initialKind === 'income' }
  ]);
  const category = makeCategorySelect(() => options.state, initialKind, rule?.categoryId ?? '', 'category');
  const member = makeSelect('Член семьи', memberOptions(options.state), rule?.memberId ?? '', 'member');
  const startMonth = makeSelect(
    'Начинается с месяца',
    MONTH_OPTIONS,
    String(rule?.startMonth ?? new Date().getMonth() + 1),
    'startMonth'
  );
  const startYear = makeSelect(
    'Начинается с года',
    YEAR_RANGE,
    String(rule?.startYear ?? new Date().getFullYear()),
    'startYear'
  );
  const active = makeCheckbox('Учитывается каждый месяц', rule?.active ?? true);

  for (const input of kind.wrap.querySelectorAll('input')) {
    input.addEventListener('change', () => category.refill(kind.selected()));
  }

  showDialog({
    title: rule ? 'Изменить регулярную операцию' : 'Новая регулярная операция',
    fields: [
      groupField('Тип', kind.wrap),
      category.wrap,
      amount.wrap,
      member.wrap,
      startMonth.wrap,
      startYear.wrap,
      active.wrap,
      note.wrap
    ],
    submitLabel: rule ? 'Сохранить' : 'Добавить',
    onSubmit: async () => {
      const input = {
        kind: kind.selected(),
        categoryId: category.select.value,
        amount: parseAmount(amount.input.value) ?? Number.NaN,
        memberId: member.select.value === '' ? null : member.select.value,
        startYear: Number(startYear.select.value),
        startMonth: Number(startMonth.select.value),
        active: active.input.checked,
        note: note.input.value
      };
      return validateRuleInput(input, options.state) ?? options.onSubmit(input);
    }
  });
}

export function openCategoryDialog(options) {
  const name = makeInput('Название', 'name', '');
  const kind = makeRadioGroup('catkind', [
    { value: 'expense', label: 'Расход', checked: true },
    { value: 'income', label: 'Доход', checked: false }
  ]);
  showDialog({
    title: 'Новая категория',
    fields: [groupField('Тип', kind.wrap), name.wrap],
    submitLabel: 'Добавить',
    onSubmit: async () => {
      if (name.input.value.trim().length === 0) return 'Название не может быть пустым';
      return options.onSubmit(name.input.value.trim(), kind.selected());
    }
  });
}

export function openCategoryRenameDialog(options) {
  const name = makeInput('Название', 'name', options.category.name);
  showDialog({
    title: 'Переименовать категорию',
    fields: [name.wrap],
    submitLabel: 'Сохранить',
    onSubmit: async () => {
      if (name.input.value.trim().length === 0) return 'Название не может быть пустым';
      return options.onSubmit(name.input.value.trim());
    }
  });
}

export function openMemberDialog(options) {
  const name = makeInput('Имя', 'name', options.member?.name ?? '');
  showDialog({
    title: options.member ? 'Переименовать члена семьи' : 'Новый член семьи',
    fields: [name.wrap],
    submitLabel: options.member ? 'Сохранить' : 'Добавить',
    onSubmit: async () => {
      const error = validateMemberName(name.input.value);
      if (error) return error;
      return options.onSubmit(name.input.value.trim());
    }
  });
}

export function openConfirmDialog(title, message, confirmLabel, onSubmit) {
  const body = el('p', 'dialog-message', message);
  showDialog({
    title,
    fields: [body],
    submitLabel: confirmLabel,
    onSubmit
  });
}

function groupField(label, control) {
  const wrap = el('div', 'field-label');
  const caption = el('span', 'field-caption', label);
  wrap.append(caption, control);
  return wrap;
}