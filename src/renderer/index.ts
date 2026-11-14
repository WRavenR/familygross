import {
  MAX_YEAR,
  MIN_YEAR,
  MONTHS_RU,
  PERIOD_LABEL,
  rulePatchFromInput,
  EntryInput,
  EntryPatch,
  RuleInput
} from '../shared/model';
import { BudgetEntry, IpcResult, State } from '../shared/types';
import { api, MonthContext } from './api';
import { clear, el } from './dom';
import { formatAmount } from './format';
import { buildMonthView, MonthHandlers } from './monthView';
import { buildFamilyView, FamilyHandlers } from './familyView';
import { buildRulesView, RuleHandlers } from './rulesView';
import { openConfirmDialog, openEntryDialog, openMemberDialog, openRuleDialog } from './dialogs';
import { applyTheme } from './theme';
import { showToast } from './toast';

type ViewName = 'month' | 'rules' | 'family';

let state: State | null = null;
let view: ViewName = 'month';
let year: number;
let month: number;
/** Guards against a slow month load landing after a newer one. */
let loadToken = 0;

function ctx(): MonthContext {
  return { year, month };
}

function requiredState(): State {
  if (!state) throw new Error('Данные ещё не загружены');
  return state;
}

function commit(result: IpcResult, message?: string): string | null {
  if (!result.ok) return result.error;
  state = result.state;
  applyTheme(state.settings.theme);
  syncThemeButton();
  render();
  if (message) showToast(message, 'ok');
  return null;
}

/** Runs an IPC action, turns a rejected promise into a visible message, and keeps the UI consistent. */
async function run(action: () => Promise<IpcResult>, message?: string): Promise<string | null> {
  try {
    return commit(await action(), message);
  } catch (error) {
    showToast(error instanceof Error ? error.message : String(error));
    render();
    return error instanceof Error ? error.message : String(error);
  }
}

function describeEntry(entry: BudgetEntry): string {
  const parts = [
    `«${entry.category}»`,
    `${PERIOD_LABEL[entry.period]}`,
    `${formatAmount(entry.amount)} ₽`,
    entry.kind === 'expense' ? 'расход' : 'доход'
  ];
  if (entry.recurringId !== null) {
    parts.push('строка из регулярной операции — после удаления она не вернётся в этот месяц');
  }
  return parts.join(' · ');
}

async function loadMonth(): Promise<void> {
  const token = ++loadToken;
  try {
    const loaded = await api.load();
    if (token !== loadToken) return;
    if (!loaded.ok) {
      showToast(loaded.error);
      return;
    }
    state = loaded.state;
    if (loaded.notice) showToast(loaded.notice);

    const materialized = await api.materialize(year, month);
    if (token !== loadToken) return;
    if (materialized.ok) {
      state = materialized.state;
    } else {
      showToast(materialized.error);
    }

    applyTheme(state.settings.theme);
    syncThemeButton();
    syncMonthNav();
    render();
  } catch (error) {
    if (token !== loadToken) return;
    showToast(error instanceof Error ? error.message : String(error));
    if (state) render();
  }
}

async function setMonth(nextYear: number, nextMonth: number): Promise<void> {
  year = nextYear;
  month = nextMonth;
  syncMonthNav();
  await loadMonth();
}

function shiftMonth(delta: number): void {
  const index = year * 12 + (month - 1) + delta;
  const nextYear = Math.floor(index / 12);
  const nextMonth = (index % 12) + 1;
  if (nextYear < MIN_YEAR || nextYear > MAX_YEAR) return;
  void setMonth(nextYear, nextMonth);
}

function syncMonthNav(): void {
  const yearSelect = document.getElementById('year-select') as HTMLSelectElement | null;
  const monthSelect = document.getElementById('month-select') as HTMLSelectElement | null;
  if (yearSelect) yearSelect.value = String(year);
  if (monthSelect) monthSelect.value = String(month);
}

function syncThemeButton(): void {
  const resolved = applyTheme(requiredState().settings.theme);
  const button = document.getElementById('theme-toggle');
  if (button) {
    button.textContent = resolved === 'dark' ? '☀' : '☾';
    button.setAttribute('aria-label', resolved === 'dark' ? 'Перейти в светлую тему' : 'Перейти в тёмную тему');
  }
}

async function toggleTheme(): Promise<void> {
  const current = requiredState().settings.theme;
  const next = applyTheme(current) === 'dark' ? 'light' : 'dark';
  await run(() => api.setTheme(next));
}

function monthHandlers(): MonthHandlers {
  return {
    onAdd: (period, kind) => {
      openEntryDialog({
        state: requiredState(),
        year,
        month,
        defaultPeriod: period,
        defaultKind: kind,
        onSubmit: async (input: EntryInput) => run(() => api.addEntry(input), 'Запись добавлена'),
        onUpdate: async () => null
      });
    },
    onEdit: (entry) => {
      openEntryDialog({
        state: requiredState(),
        year,
        month,
        entry,
        defaultPeriod: entry.period,
        defaultKind: entry.kind,
        onSubmit: async () => null,
        onUpdate: async (patch: EntryPatch) => run(() => api.updateEntry(entry.id, patch), 'Запись обновлена')
      });
    },
    onDelete: (entry) => {
      openConfirmDialog('Удалить запись?', describeEntry(entry), 'Удалить', async () =>
        run(() => api.deleteEntry(entry.id), 'Запись удалена')
      );
    }
  };
}

function ruleHandlers(): RuleHandlers {
  return {
    onCreate: () => {
      openRuleDialog({
        state: requiredState(),
        onSubmit: async (input: RuleInput) => run(() => api.addRule(input, ctx()), 'Регулярная операция добавлена')
      });
    },
    onEdit: (rule) => {
      openRuleDialog({
        state: requiredState(),
        rule,
        onSubmit: async (input: RuleInput) =>
          run(() => api.updateRule(rule.id, rulePatchFromInput(input), ctx()), 'Регулярная операция обновлена')
      });
    },
    onToggleActive: async (rule, active) => {
      const error = await run(() => api.setRuleActive(rule.id, active, ctx()));
      if (error) showToast(error);
    },
    onDelete: (rule) => {
      openConfirmDialog(
        'Удалить регулярную операцию?',
        `«${rule.category}» · ${formatAmount(rule.amount)} ₽ · её строки останутся в месяцах как обычные записи, деньги не удаляются`,
        'Удалить',
        async () => run(() => api.deleteRule(rule.id, ctx()), 'Регулярная операция удалена')
      );
    }
  };
}

function familyHandlers(): FamilyHandlers {
  return {
    onCreate: () => {
      openMemberDialog({
        onSubmit: async (name) => run(() => api.addMember(name), 'Член семьи добавлен')
      });
    },
    onRename: (member) => {
      openMemberDialog({
        member,
        onSubmit: async (name) => run(() => api.renameMember(member.id, name), 'Имя обновлено')
      });
    },
    onDelete: (member) => {
      openConfirmDialog(
        'Удалить члена семьи?',
        `«${member.name}» останется в записях как «без привязки» — деньги не удаляются.`,
        'Удалить',
        async () => run(() => api.deleteMember(member.id), 'Член семьи удалён')
      );
    }
  };
}

function render(): void {
  const host = document.getElementById('view');
  if (!host || !state) return;
  clear(host);

  if (view === 'month') host.append(buildMonthView(state, year, month, monthHandlers()));
  else if (view === 'rules') host.append(buildRulesView(state, ruleHandlers()));
  else host.append(buildFamilyView(state, familyHandlers()));

  for (const tab of document.querySelectorAll<HTMLButtonElement>('.tab')) {
    const selected = tab.dataset.view === view;
    tab.setAttribute('aria-selected', selected ? 'true' : 'false');
    tab.tabIndex = selected ? 0 : -1;
  }
}

function populateSelects(): void {
  const yearSelect = document.getElementById('year-select');
  const monthSelect = document.getElementById('month-select');
  if (yearSelect) {
    for (let value = MIN_YEAR; value <= MAX_YEAR; value += 1) {
      const option = el('option', undefined, String(value));
      option.value = String(value);
      yearSelect.append(option);
    }
  }
  if (monthSelect) {
    MONTHS_RU.forEach((label, index) => {
      const option = el('option', undefined, label);
      option.value = String(index + 1);
      monthSelect.append(option);
    });
  }
}

function selectValue(select: HTMLSelectElement | null): number | null {
  if (!select) return null;
  const value = Number(select.value);
  if (!Number.isInteger(value)) return null;
  return value;
}

function wireControls(): void {
  for (const tab of document.querySelectorAll<HTMLButtonElement>('.tab')) {
    tab.addEventListener('click', () => {
      view = (tab.dataset.view as ViewName) ?? 'month';
      render();
    });
  }

  const yearSelect = document.getElementById('year-select') as HTMLSelectElement | null;
  yearSelect?.addEventListener('change', () => {
    const value = selectValue(yearSelect);
    if (value === null) {
      syncMonthNav();
      return;
    }
    void setMonth(value, month);
  });

  const monthSelect = document.getElementById('month-select') as HTMLSelectElement | null;
  monthSelect?.addEventListener('change', () => {
    const value = selectValue(monthSelect);
    if (value === null) {
      syncMonthNav();
      return;
    }
    void setMonth(year, value);
  });

  document.getElementById('prev-month')?.addEventListener('click', () => shiftMonth(-1));
  document.getElementById('next-month')?.addEventListener('click', () => shiftMonth(1));
  document.getElementById('today-btn')?.addEventListener('click', () => {
    const now = new Date();
    void setMonth(
      Math.min(Math.max(now.getFullYear(), MIN_YEAR), MAX_YEAR),
      now.getMonth() + 1
    );
  });

  document.getElementById('theme-toggle')?.addEventListener('click', () => void toggleTheme());

  // With theme = 'system' the OS can change the palette while the app is open.
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (state) syncThemeButton();
  });

  document.addEventListener('keydown', (event) => {
    const dialog = document.getElementById('app-dialog');
    if (dialog instanceof HTMLDialogElement && dialog.open) return;
    if (event.ctrlKey || !event.altKey) return;
    const target = event.target;
    if (target instanceof HTMLElement && target.matches('input, select, textarea')) return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      shiftMonth(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      shiftMonth(1);
    } else if (event.key === 'm') {
      event.preventDefault();
      view = 'month';
      render();
    } else if (event.key === 'r') {
      event.preventDefault();
      view = 'rules';
      render();
    } else if (event.key === 'f') {
      event.preventDefault();
      view = 'family';
      render();
    } else if (event.key === 't') {
      event.preventDefault();
      void toggleTheme();
    }
  });
}

/** Read-only snapshot for automated tests. */
declare global {
  interface Window {
    familyGrossDebug: {
      getState: () => State | null;
      getMonth: () => { year: number; month: number };
      getView: () => ViewName;
    };
  }
}

window.familyGrossDebug = {
  getState: () => state,
  getMonth: () => ({ year, month }),
  getView: () => view
};

function start(): void {
  const now = new Date();
  year = Math.min(Math.max(now.getFullYear(), MIN_YEAR), MAX_YEAR);
  month = now.getMonth() + 1;
  populateSelects();
  syncMonthNav();
  wireControls();
  void loadMonth();
}

start();
