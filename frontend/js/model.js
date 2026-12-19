// Отображаемая часть доменной модели — зеркало src/model.rs (значения из state приходят в camelCase).
// Валидация здесь нужна для локальной проверки в диалогах; полная валидация — в Rust.

export const MONTHS_RU = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
];

export const MIN_YEAR = 1900;
export const MAX_YEAR = 2100;
export const MAX_NOTE = 120;

export function monthLabel(year, month) {
  return `${MONTHS_RU[month - 1]} ${year}`;
}

export function roundMoney(value) {
  return Math.round(value * 100) / 100;
}

export function categoryName(state, id) {
  return state.categories.find((category) => category.id === id)?.name ?? 'Без категории';
}

export function categoryById(state, id) {
  return state.categories.find((category) => category.id === id) ?? null;
}

export function entriesFor(state, year, month, kind, filter) {
  const query = filter?.query?.trim().toLowerCase() ?? '';
  const memberId = filter?.memberId ?? '';
  return state.entries
    .filter((entry) => {
      if (entry.year !== year || entry.month !== month || entry.kind !== kind) return false;
      if (memberId && entry.memberId !== memberId) return false;
      if (query) {
        const haystack = `${categoryName(state, entry.categoryId)} ${entry.note ?? ''}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function monthTotals(state, year, month) {
  const totals = { expense: 0, income: 0 };
  for (const entry of state.entries) {
    if (entry.year !== year || entry.month !== month) continue;
    totals[entry.kind] = roundMoney(totals[entry.kind] + entry.amount);
  }
  return totals;
}

/** Суммы по категориям за месяц, от большей к меньшей. */
export function categoryTotals(state, year, month, kind) {
  const result = [];
  for (const entry of state.entries) {
    if (entry.year !== year || entry.month !== month || entry.kind !== kind) continue;
    const found = result.find((item) => item.categoryId === entry.categoryId);
    if (found) found.amount = roundMoney(found.amount + entry.amount);
    else result.push({ categoryId: entry.categoryId, amount: roundMoney(entry.amount) });
  }
  result.sort((a, b) => b.amount - a.amount);
  return result;
}

/** Тренд за `count` месяцев, заканчивая (endYear, endMonth), от старого к новому. */
export function trend(state, endYear, endMonth, count) {
  const points = [];
  let year = endYear;
  let month = endMonth;
  for (let i = 0; i < count; i += 1) {
    points.push({ year, month, expense: 0, income: 0 });
    month -= 1;
    if (month < 1) {
      month = 12;
      year -= 1;
    }
  }
  points.reverse();
  for (const entry of state.entries) {
    for (const point of points) {
      if (point.year === entry.year && point.month === entry.month) {
        point[entry.kind] = roundMoney(point[entry.kind] + entry.amount);
        break;
      }
    }
  }
  return points;
}

export function limitFor(state, categoryId) {
  const limit = state.budgets.find((item) => item.categoryId === categoryId);
  return limit ? limit.monthlyAmount : null;
}

/** Месяцы, в которых есть записи (для маркеров навигации). */
export function monthsWithData(state) {
  const set = new Set();
  for (const entry of state.entries) set.add(`${entry.year}-${entry.month}`);
  return set;
}

export function rulePatchFromInput(input) {
  return {
    kind: input.kind,
    categoryId: input.categoryId,
    amount: input.amount,
    memberId: input.memberId ?? null,
    startYear: input.startYear,
    startMonth: input.startMonth,
    active: input.active,
    note: input.note
  };
}

function validateYear(year) {
  if (!Number.isInteger(year)) return 'Год должен быть целым числом';
  if (year < MIN_YEAR || year > MAX_YEAR) return `Год должен быть от ${MIN_YEAR} до ${MAX_YEAR}`;
  return null;
}

function validateMonth(month) {
  if (!Number.isInteger(month)) return 'Месяц должен быть целым числом от 1 до 12';
  if (month < 1 || month > 12) return 'Месяц должен быть от 1 до 12';
  return null;
}

function validateAmount(amount) {
  if (!Number.isFinite(amount)) return 'Сумма должна быть числом';
  if (amount <= 0) return 'Сумма должна быть больше нуля';
  if (amount > 1_000_000_000) return 'Сумма слишком большая';
  return null;
}

function checkCategory(state, categoryId, kind) {
  const category = categoryById(state, categoryId);
  if (!category) return 'Категория не найдена';
  if (category.kind !== kind) return 'Категория не подходит по типу записи';
  return null;
}

export function validateNote(note) {
  if (note.trim().length > MAX_NOTE) return `Заметка слишком длинная (максимум ${MAX_NOTE} символов)`;
  return null;
}

export function validateMemberName(name) {
  const value = name.trim();
  if (value.length === 0) return 'Имя не может быть пустым';
  if (value.length > 40) return 'Имя слишком длинное (максимум 40 символов)';
  return null;
}

function memberExists(state, memberId) {
  if (memberId === null || memberId === undefined) return true;
  return state.members.some((member) => member.id === memberId);
}

export function validateEntryInput(input, state) {
  return (
    validateYear(input.year) ??
    validateMonth(input.month) ??
    checkCategory(state, input.categoryId, input.kind) ??
    validateAmount(input.amount) ??
    validateNote(input.note) ??
    (memberExists(state, input.memberId) ? null : 'Такого члена семьи нет')
  );
}

export function validateRuleInput(input, state) {
  return (
    checkCategory(state, input.categoryId, input.kind) ??
    validateAmount(input.amount) ??
    validateYear(input.startYear) ??
    validateMonth(input.startMonth) ??
    validateNote(input.note) ??
    (memberExists(state, input.memberId) ? null : 'Такого члена семьи нет')
  );
}

export function validateEntryPatch(state, entry, patch) {
  const year = patch.year ?? entry.year;
  const month = patch.month ?? entry.month;
  const kind = patch.kind ?? entry.kind;
  const categoryId = patch.categoryId !== undefined ? patch.categoryId : entry.categoryId;
  const amount = patch.amount !== undefined ? patch.amount : entry.amount;
  const note = patch.note !== undefined ? patch.note.trim() : entry.note;
  const memberId = patch.memberId !== undefined ? patch.memberId : entry.memberId;
  if (entry.recurringId !== null && (patch.year !== undefined || patch.month !== undefined)) {
    return 'Год и месяц регулярной записи менять нельзя';
  }
  return (
    validateYear(year) ??
    validateMonth(month) ??
    checkCategory(state, categoryId, kind) ??
    validateAmount(amount) ??
    validateNote(note) ??
    (memberExists(state, memberId) ? null : 'Такого члена семьи нет')
  );
}