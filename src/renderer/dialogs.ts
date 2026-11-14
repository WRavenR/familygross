import { el, button, clear } from './dom';
import { makeCheckbox, makeInput, makeRadioGroup, makeSelect } from './forms';
import {
  ENTRY_KIND_LABEL,
  MAX_YEAR,
  MIN_YEAR,
  MONTHS_RU,
  PERIOD_LABEL,
  RECURRING_KIND_LABEL,
  validateEntryInput,
  validateEntryPatch,
  validateMemberName,
  validateRuleInput,
  EntryInput,
  EntryPatch,
  RuleInput
} from '../shared/model';
import { BudgetEntry, Period, RecurringRule, State } from '../shared/types';
import { formatAmount, parseAmount } from './format';

const YEAR_RANGE: Array<{ value: string; label: string }> = Array.from(
  { length: MAX_YEAR - MIN_YEAR + 1 },
  (_, index) => {
    const year = MIN_YEAR + index;
    return { value: String(year), label: String(year) };
  }
);

const MONTH_OPTIONS = MONTHS_RU.map((label, index) => ({ value: String(index + 1), label }));

function memberOptions(state: State): Array<{ value: string; label: string }> {
  return [{ value: '', label: 'Не указан' }, ...state.members.map((member) => ({ value: member.id, label: member.name }))];
}

function dialogElement(): HTMLDialogElement {
  const node = document.getElementById('app-dialog');
  if (!(node instanceof HTMLDialogElement)) {
    throw new Error('Диалог не найден');
  }
  return node;
}

interface DialogSpec {
  title: string;
  fields: HTMLElement[];
  submitLabel: string;
  onSubmit: () => Promise<string | null>;
}

let restoreFocus: HTMLElement | null = null;
let closeListenerWired = false;

/**
 * Clears dialog state on any close path — the «Отмена» button, Escape, and the native
 * `close` event all end up here, so `data-open` never sticks around.
 */
function resetDialog(dialog: HTMLDialogElement): void {
  delete dialog.dataset.open;
  if (restoreFocus) {
    restoreFocus.focus();
    restoreFocus = null;
  }
}

function showDialog(spec: DialogSpec): void {
  const dialog = dialogElement();
  const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  restoreFocus = trigger;

  if (!closeListenerWired) {
    dialog.addEventListener('close', () => resetDialog(dialog));
    closeListenerWired = true;
  }

  clear(dialog);
  dialog.setAttribute('aria-labelledby', 'dialog-title');

  const title = el('h2', 'dialog-title');
  title.id = 'dialog-title';
  title.textContent = spec.title;

  const error = el('p', 'dialog-error');
  error.id = 'dialog-error';
  error.setAttribute('role', 'alert');
  error.hidden = true;

  const form = el('form', 'dialog-form');
  form.append(title);
  form.append(...spec.fields);
  form.append(error);

  const footer = el('div', 'dialog-footer');
  footer.append(button('Отмена', 'ghost-btn', () => closeDialog(dialog)));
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

  const firstField = form.querySelector<HTMLElement>('input, select, button');
  if (firstField) firstField.focus();
}

let inFlight = false;

async function submitForm(spec: DialogSpec, error: HTMLElement, form: HTMLElement, dialog: HTMLDialogElement): Promise<void> {
  if (inFlight) return;
  inFlight = true;
  clearFieldErrors(form);
  error.textContent = '';
  error.hidden = true;
  try {
    const message = await spec.onSubmit();
    if (message === null) {
      closeDialog(dialog);
      return;
    }
    error.textContent = message;
    error.hidden = false;
    markFieldErrors(form, message);
  } catch (submissionError) {
    const message = submissionError instanceof Error ? submissionError.message : String(submissionError);
    error.textContent = message;
    error.hidden = false;
  } finally {
    inFlight = false;
  }
}

const FIELD_BY_ERROR: Array<{ test: RegExp; names: string[] }> = [
  { test: /Сумма/, names: ['amount'] },
  { test: /Категория/, names: ['category'] },
  { test: /Год/, names: ['year', 'startYear'] },
  { test: /Месяц/, names: ['month', 'startMonth'] },
  { test: /Заметка/, names: ['note'] },
  { test: /члена семьи/, names: ['member'] },
  { test: /Имя/, names: ['name'] }
];

function clearFieldErrors(form: HTMLElement): void {
  for (const control of form.querySelectorAll<HTMLElement>('[aria-invalid]')) {
    control.removeAttribute('aria-invalid');
    control.removeAttribute('aria-describedby');
  }
}

function markFieldErrors(form: HTMLElement, message: string): void {
  for (const rule of FIELD_BY_ERROR) {
    if (!rule.test.test(message)) continue;
    for (const name of rule.names) {
      const control = form.querySelector<HTMLElement>(`[name="${name}"]`);
      if (!control) continue;
      control.setAttribute('aria-invalid', 'true');
      control.setAttribute('aria-describedby', 'dialog-error');
    }
    return;
  }
}

function closeDialog(dialog: HTMLDialogElement): void {
  dialog.close();
}

export interface EntryDialogOptions {
  state: State;
  year: number;
  month: number;
  entry?: BudgetEntry;
  defaultPeriod: Period;
  defaultKind: BudgetEntry['kind'];
  onSubmit: (input: EntryInput) => Promise<string | null>;
  onUpdate: (patch: EntryPatch) => Promise<string | null>;
}

export function openEntryDialog(options: EntryDialogOptions): void {
  const entry = options.entry;
  const category = makeInput('Категория', 'category', entry?.category ?? '');
  const amount = makeInput('Сумма, ₽', 'amount', entry ? formatAmount(entry.amount) : '');
  const note = makeInput('Заметка (необязательно)', 'note', entry?.note ?? '');
  const kind = makeRadioGroup('kind', [
    { value: 'expense', label: 'Расход', checked: (entry?.kind ?? options.defaultKind) === 'expense' },
    { value: 'income', label: 'Доход', checked: (entry?.kind ?? options.defaultKind) === 'income' }
  ]);
  const period = makeRadioGroup('period', [
    { value: 'salary', label: PERIOD_LABEL.salary, checked: (entry?.period ?? options.defaultPeriod) === 'salary' },
    { value: 'advance', label: PERIOD_LABEL.advance, checked: (entry?.period ?? options.defaultPeriod) === 'advance' }
  ]);
  const member = makeSelect('Член семьи', memberOptions(options.state), entry?.memberId ?? '', 'member');
  const monthSelect = makeSelect('Месяц', MONTH_OPTIONS, String(entry?.month ?? options.month), 'month');
  const yearSelect = makeSelect('Год', YEAR_RANGE, String(entry?.year ?? options.year), 'year');

  showDialog({
    title: entry ? 'Изменить запись' : 'Новая запись',
    fields: [
      groupField('Тип', kind.wrap),
      groupField('Период', period.wrap),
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
        const patch: EntryPatch = {
          year: Number(yearSelect.select.value),
          month: Number(monthSelect.select.value),
          period: period.selected() as Period,
          kind: kind.selected() as BudgetEntry['kind'],
          category: category.input.value,
          amount: parseAmount(amount.input.value) ?? Number.NaN,
          memberId: member.select.value === '' ? null : member.select.value,
          note: note.input.value
        };
        const error = validateEntryPatch(options.state, entry, patch);
        if (error) return error;
        return options.onUpdate(patch);
      }
      const input: EntryInput = {
        year: Number(yearSelect.select.value),
        month: Number(monthSelect.select.value),
        period: period.selected() as Period,
        kind: kind.selected() as BudgetEntry['kind'],
        category: category.input.value,
        amount: parseAmount(amount.input.value) ?? Number.NaN,
        memberId: member.select.value === '' ? null : member.select.value,
        note: note.input.value
      };
      const error = validateEntryInput(input, options.state);
      if (error) return error;
      return options.onSubmit(input);
    }
  });
}

export interface RuleDialogOptions {
  state: State;
  rule?: RecurringRule;
  onSubmit: (input: RuleInput) => Promise<string | null>;
}

export function openRuleDialog(options: RuleDialogOptions): void {
  const rule = options.rule;
  const category = makeInput('Категория', 'category', rule?.category ?? '');
  const amount = makeInput('Сумма, ₽', 'amount', rule ? formatAmount(rule.amount) : '');
  const note = makeInput('Заметка (необязательно)', 'note', rule?.note ?? '');
  const kind = makeRadioGroup('kind', [
    { value: 'expense', label: RECURRING_KIND_LABEL.expense, checked: (rule?.kind ?? 'expense') === 'expense' },
    { value: 'income', label: RECURRING_KIND_LABEL.income, checked: (rule?.kind ?? 'expense') === 'income' }
  ]);
  const period = makeRadioGroup('period', [
    { value: 'salary', label: PERIOD_LABEL.salary, checked: (rule?.period ?? 'salary') === 'salary' },
    { value: 'advance', label: PERIOD_LABEL.advance, checked: (rule?.period ?? 'salary') === 'advance' }
  ]);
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

  showDialog({
    title: rule ? 'Изменить регулярную операцию' : 'Новая регулярная операция',
    fields: [
      groupField('Тип', kind.wrap),
      groupField('Период месяца', period.wrap),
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
      const input: RuleInput = {
        kind: kind.selected() as BudgetEntry['kind'],
        category: category.input.value,
        amount: parseAmount(amount.input.value) ?? Number.NaN,
        period: period.selected() as Period,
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

export interface MemberDialogOptions {
  member?: { id: string; name: string };
  onSubmit: (name: string) => Promise<string | null>;
}

export function openMemberDialog(options: MemberDialogOptions): void {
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

export function openConfirmDialog(title: string, message: string, confirmLabel: string, onSubmit: () => Promise<string | null>): void {
  const body = el('p', 'dialog-message', message);
  showDialog({
    title,
    fields: [body],
    submitLabel: confirmLabel,
    onSubmit
  });
}

function groupField(label: string, control: HTMLElement): HTMLElement {
  const wrap = el('div', 'field-label');
  const caption = el('span', 'field-caption', label);
  wrap.append(caption, control);
  return wrap;
}
