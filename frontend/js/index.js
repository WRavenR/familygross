import { MAX_YEAR, MIN_YEAR, MONTHS_RU, categoryName, monthTotals, monthsWithData, rulePatchFromInput } from './model.js';
import { api } from './api.js';
import { clear, el } from './dom.js';
import { formatAmount } from './format.js';
import { buildMonthView } from './monthView.js';
import { buildFamilyView } from './familyView.js';
import { buildRulesView } from './rulesView.js';
import {
  openCategoryDialog,
  openCategoryRenameDialog,
  openConfirmDialog,
  openEntryDialog,
  openMemberDialog,
  openRuleDialog
} from './dialogs.js';
import { applyTheme } from './theme.js';
import { showToast } from './toast.js';

let state = null;
let view = 'month';
let year;
let month;
/** Фильтр списка записей в месячном виде: поиск и член семьи. */
let filter = { query: '', memberId: '' };
/** Защита от медленной загрузки месяца, которая приехала позже более свежей. */
let loadToken = 0;

function requiredState() {
  if (!state) throw new Error('Данные ещё не загружены');
  return state;
}

function commit(result, message) {
  if (!result.ok) return result.error;
  state = result.state;
  applyTheme(state.settings.theme);
  syncThemeButton();
  syncHeader();
  render();
  if (message) showToast(message, 'ok');
  if (result.info) showToast(result.info, 'ok');
  return null;
}

/** Запускает действие, превращает отклонённый промис в видимое сообщение и держит UI согласованным. */
async function run(action, message) {
  try {
    return commit(await action(), message);
  } catch (error) {
    showToast(error instanceof Error ? error.message : String(error));
    render();
    return error instanceof Error ? error.message : String(error);
  }
}

function describeEntry(entry) {
  const parts = [
    `«${categoryName(requiredState(), entry.categoryId)}»`,
    `${formatAmount(entry.amount)} ₽`,
    entry.kind === 'expense' ? 'расход' : 'доход'
  ];
  if (entry.recurringId !== null) {
    parts.push('строка из регулярной операции — после удаления она не вернётся в этот месяц');
  }
  return parts.join(' · ');
}

async function loadMonth() {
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
    syncHeader();
    render();
  } catch (error) {
    if (token !== loadToken) return;
    showToast(error instanceof Error ? error.message : String(error));
    if (state) render();
  }
}

async function setMonth(nextYear, nextMonth) {
  year = nextYear;
  month = nextMonth;
  syncMonthNav();
  await loadMonth();
}

function shiftMonth(delta) {
  const index = year * 12 + (month - 1) + delta;
  const nextYear = Math.floor(index / 12);
  const nextMonth = (index % 12) + 1;
  if (nextYear < MIN_YEAR || nextYear > MAX_YEAR) return;
  void setMonth(nextYear, nextMonth);
}

function syncMonthNav() {
  const yearSelect = document.getElementById('year-select');
  const monthSelect = document.getElementById('month-select');
  if (yearSelect) yearSelect.value = String(year);
  if (monthSelect) monthSelect.value = String(month);
}

/** Маркеры «в соседних месяцах есть записи» и остаток в шапке. */
function syncHeader() {
  if (state) {
    const withData = monthsWithData(state);
    const prevIndex = year * 12 + (month - 1) - 1;
    const nextIndex = year * 12 + (month - 1) + 1;
    const prevYear = Math.floor(prevIndex / 12);
    const prevMonth = (prevIndex % 12) + 1;
    const nextYear = Math.floor(nextIndex / 12);
    const nextMonth = (nextIndex % 12) + 1;
    const dotPrev = document.getElementById('dot-prev');
    const dotNext = document.getElementById('dot-next');
    if (dotPrev) dotPrev.classList.toggle('has-data', withData.has(`${prevYear}-${prevMonth}`));
    if (dotNext) dotNext.classList.toggle('has-data', withData.has(`${nextYear}-${nextMonth}`));

    const totals = monthTotals(state, year, month);
    const balance = totals.income - totals.expense;
    const chip = document.getElementById('balance-chip');
    if (chip) {
      chip.textContent = `Остаток: ${balance < 0 ? '−' : ''}${formatAmount(Math.abs(balance))} ₽`;
      chip.classList.toggle('negative', balance < 0);
      chip.title = `Расход ${formatAmount(totals.expense)} ₽ · доход ${formatAmount(totals.income)} ₽`;
    }
  }
}

function syncThemeButton() {
  const resolved = applyTheme(requiredState().settings.theme);
  const button = document.getElementById('theme-toggle');
  if (button) {
    button.textContent = resolved === 'dark' ? '☀' : '☾';
    button.setAttribute('aria-label', resolved === 'dark' ? 'Перейти в светлую тему' : 'Перейти в тёмную тему');
  }
}

async function toggleTheme() {
  const current = requiredState().settings.theme;
  const next = applyTheme(current) === 'dark' ? 'light' : 'dark';
  await run(() => api.setTheme(next));
}

/**
 * Быстрое добавление категории или члена семьи прямо из окна записи: обновляет
 * состояние и возвращает созданную сущность, чтобы список выбрал её автоматически.
 */
function quickAddHandlers() {
  return {
    onQuickAddCategory: async (name, kind) => {
      const before = new Set(requiredState().categories.map((category) => category.id));
      const result = await api.addCategory(name, kind);
      if (!result.ok) return { ok: false, error: result.error };
      commit(result);
      return { ok: true, category: state.categories.find((category) => !before.has(category.id)) };
    },
    onQuickAddMember: async (name) => {
      const before = new Set(requiredState().members.map((member) => member.id));
      const result = await api.addMember(name);
      if (!result.ok) return { ok: false, error: result.error };
      commit(result);
      return { ok: true, member: state.members.find((member) => !before.has(member.id)) };
    }
  };
}

function monthHandlers() {
  return {
    onAdd: (kind) => {
      openEntryDialog({
        state: requiredState(),
        getState: () => state,
        year,
        month,
        defaultKind: kind,
        ...quickAddHandlers(),
        onSubmit: async (input) => run(() => api.addEntry(input), 'Запись добавлена'),
        onUpdate: async () => null
      });
    },
    onEdit: (entry) => {
      openEntryDialog({
        state: requiredState(),
        getState: () => state,
        year,
        month,
        entry,
        defaultKind: entry.kind,
        ...quickAddHandlers(),
        onSubmit: async () => null,
        onUpdate: async (patch) => run(() => api.updateEntry(entry.id, patch), 'Запись обновлена')
      });
    },
    onEditAmount: async (entry, value) => {
      const error = await run(() => api.updateEntry(entry.id, { amount: value }), 'Сумма обновлена');
      if (error) showToast(error);
    },
    onDelete: (entry) => {
      openConfirmDialog('Удалить запись?', describeEntry(entry), 'Удалить', async () =>
        run(() => api.deleteEntry(entry.id), 'Запись удалена')
      );
    },
    onFilter: (next) => {
      filter = { query: next.query ?? '', memberId: next.memberId ?? '' };
      render();
    },
    onRefresh: () => render()
  };
}

function ruleHandlers() {
  return {
    onCreate: () => {
      openRuleDialog({
        state: requiredState(),
        onSubmit: async (input) => run(() => api.addRule(input), 'Регулярная операция добавлена')
      });
    },
    onEdit: (rule) => {
      openRuleDialog({
        state: requiredState(),
        rule,
        onSubmit: async (input) =>
          run(() => api.updateRule(rule.id, rulePatchFromInput(input)), 'Регулярная операция обновлена')
      });
    },
    onToggleActive: async (rule, active) => {
      const error = await run(() => api.setRuleActive(rule.id, active));
      if (error) showToast(error);
    },
    onDelete: (rule) => {
      openConfirmDialog(
        'Удалить регулярную операцию?',
        `«${categoryName(requiredState(), rule.categoryId)}» · ${formatAmount(rule.amount)} ₽ · её строки останутся в месяцах как обычные записи, деньги не удаляются`,
        'Удалить',
        async () => run(() => api.deleteRule(rule.id), 'Регулярная операция удалена')
      );
    }
  };
}

function familyHandlers() {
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
    },
    onCategoryCreate: () => {
      openCategoryDialog({
        onSubmit: async (name, kind) => run(() => api.addCategory(name, kind), 'Категория добавлена')
      });
    },
    onCategoryRename: (category) => {
      openCategoryRenameDialog({
        category,
        onSubmit: async (name) => run(() => api.renameCategory(category.id, name), 'Категория переименована')
      });
    },
    onCategoryArchive: async (category, archived) => {
      const error = await run(() => api.setCategoryArchived(category.id, archived));
      if (error) showToast(error);
    },
    onCategoryLimit: async (category, amount) => {
      const error = await run(
        () => api.setBudget(category.id, amount),
        amount > 0 ? 'Лимит сохранён' : 'Лимит снят'
      );
      if (error) showToast(error);
    }
  };
}

function render() {
  const host = document.getElementById('view');
  if (!host || !state) return;
  clear(host);

  if (view === 'month') host.append(buildMonthView(state, year, month, monthHandlers(), filter));
  else if (view === 'rules') host.append(buildRulesView(state, ruleHandlers()));
  else host.append(buildFamilyView(state, familyHandlers()));

  for (const tab of document.querySelectorAll('.tab')) {
    const selected = tab.dataset.view === view;
    tab.setAttribute('aria-selected', selected ? 'true' : 'false');
    tab.tabIndex = selected ? 0 : -1;
  }
}

function populateSelects() {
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

function selectValue(select) {
  if (!select) return null;
  const value = Number(select.value);
  if (!Number.isInteger(value)) return null;
  return value;
}

function wireControls() {
  for (const tab of document.querySelectorAll('.tab')) {
    tab.addEventListener('click', () => {
      view = tab.dataset.view ?? 'month';
      render();
    });
  }

  const yearSelect = document.getElementById('year-select');
  yearSelect?.addEventListener('change', () => {
    const value = selectValue(yearSelect);
    if (value === null) {
      syncMonthNav();
      return;
    }
    void setMonth(value, month);
  });

  const monthSelect = document.getElementById('month-select');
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
  document.getElementById('backup-btn')?.addEventListener('click', () => {
    void run(() => api.backup(), 'Копия создана');
  });
  document.getElementById('export-btn')?.addEventListener('click', () => {
    void run(() => api.exportData(), 'Экспорт готов');
  });

  // При теме «системная» ОС может сменить палитру, пока приложение открыто.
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
    } else if (event.key === 'n') {
      event.preventDefault();
      if (state) {
        openEntryDialog({
          state,
          getState: () => state,
          year,
          month,
          defaultKind: 'expense',
          ...quickAddHandlers(),
          onSubmit: async (input) => run(() => api.addEntry(input), 'Запись добавлена'),
          onUpdate: async () => null
        });
      }
    }
  });
}

/** Только для чтения — снимок состояния для автотестов. */
window.familyGrossDebug = {
  getState: () => state,
  getMonth: () => ({ year, month }),
  getView: () => view
};

function start() {
  const now = new Date();
  year = Math.min(Math.max(now.getFullYear(), MIN_YEAR), MAX_YEAR);
  month = now.getMonth() + 1;
  populateSelects();
  syncMonthNav();
  wireControls();
  void loadMonth();
}

start();