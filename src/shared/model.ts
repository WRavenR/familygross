import {
  BudgetEntry,
  EntryKind,
  FamilyMember,
  Period,
  RecurringRule,
  SCHEMA_VERSION,
  State,
  newId
} from './types';

export const PERIODS: Period[] = ['salary', 'advance'];
export const PERIOD_LABEL: Record<Period, string> = { salary: 'ЗП', advance: 'Аванс' };
export const ENTRY_KIND_LABEL: Record<EntryKind, string> = { expense: 'Расход', income: 'Доход' };
export const RECURRING_KIND_LABEL: Record<EntryKind, string> = {
  expense: 'Регулярный расход',
  income: 'Регулярный доход'
};
export const MONTHS_RU = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь'
];

export const MIN_YEAR = 1900;
export const MAX_YEAR = 2100;
export const MAX_AMOUNT = 1_000_000_000;
export const MAX_NOTE = 120;

export function monthKey(year: number, month: number): string {
  return `${year}-${month}`;
}

export function monthLabel(year: number, month: number): string {
  return `${MONTHS_RU[month - 1]} ${year}`;
}

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function generatedEntryId(ruleId: string, year: number, month: number): string {
  return `gen:${ruleId}:${monthKey(year, month)}`;
}

export function ruleAppliesTo(rule: RecurringRule, year: number, month: number): boolean {
  if (!rule.active) return false;
  if (year < MIN_YEAR || year > MAX_YEAR) return false;
  if (year < rule.startYear) return false;
  if (year === rule.startYear && month < rule.startMonth) return false;
  return true;
}

export function validateYear(year: number): string | null {
  if (!Number.isInteger(year)) return 'Год должен быть целым числом';
  if (year < MIN_YEAR || year > MAX_YEAR) return `Год должен быть от ${MIN_YEAR} до ${MAX_YEAR}`;
  return null;
}

export function validateMonth(month: number): string | null {
  if (!Number.isInteger(month)) return 'Месяц должен быть целым числом от 1 до 12';
  if (month < 1 || month > 12) return 'Месяц должен быть от 1 до 12';
  return null;
}

export function validateAmount(amount: number): string | null {
  if (!Number.isFinite(amount)) return 'Сумма должна быть числом';
  if (amount <= 0) return 'Сумма должна быть больше нуля';
  if (amount > MAX_AMOUNT) return 'Сумма слишком большая';
  return null;
}

export function validateCategory(category: string): string | null {
  const value = category.trim();
  if (value.length === 0) return 'Категория не может быть пустой';
  if (value.length > 40) return 'Категория слишком длинная (максимум 40 символов)';
  return null;
}

export function validateNote(note: string): string | null {
  if (note.trim().length > MAX_NOTE) return `Заметка слишком длинная (максимум ${MAX_NOTE} символов)`;
  return null;
}

export function validateMemberName(name: string): string | null {
  const value = name.trim();
  if (value.length === 0) return 'Имя не может быть пустым';
  if (value.length > 40) return 'Имя слишком длинное (максимум 40 символов)';
  return null;
}

export function memberExists(state: State, memberId: string | null): boolean {
  if (memberId === null) return true;
  return state.members.some((member) => member.id === memberId);
}

export interface EntryInput {
  year: number;
  month: number;
  period: Period;
  kind: EntryKind;
  category: string;
  amount: number;
  memberId: string | null;
  note: string;
}

export interface EntryPatch {
  year?: number;
  month?: number;
  period?: Period;
  kind?: EntryKind;
  category?: string;
  amount?: number;
  memberId?: string | null;
  note?: string;
}

export interface RuleInput {
  kind: EntryKind;
  category: string;
  amount: number;
  period: Period;
  memberId: string | null;
  startYear: number;
  startMonth: number;
  active: boolean;
  note: string;
}

export interface RulePatch {
  kind?: EntryKind;
  category?: string;
  amount?: number;
  period?: Period;
  memberId?: string | null;
  startYear?: number;
  startMonth?: number;
  active?: boolean;
  note?: string;
}

export function validateEntryInput(input: EntryInput, state: State): string | null {
  return (
    validateYear(input.year) ??
    validateMonth(input.month) ??
    validateCategory(input.category) ??
    validateAmount(input.amount) ??
    validateNote(input.note) ??
    (memberExists(state, input.memberId) ? null : 'Такого члена семьи нет')
  );
}

export function validateRuleInput(input: RuleInput, state: State): string | null {
  return (
    validateCategory(input.category) ??
    validateAmount(input.amount) ??
    validateYear(input.startYear) ??
    validateMonth(input.startMonth) ??
    validateNote(input.note) ??
    (memberExists(state, input.memberId) ? null : 'Такого члена семьи нет')
  );
}

/** Checks an edit patch against the entry it applies to, so the dialog can fail before an IPC round trip. */
export function validateEntryPatch(state: State, entry: BudgetEntry, patch: EntryPatch): string | null {
  const year = patch.year ?? entry.year;
  const month = patch.month ?? entry.month;
  const category = patch.category !== undefined ? patch.category.trim() : entry.category;
  const amount = patch.amount !== undefined ? patch.amount : entry.amount;
  const note = patch.note !== undefined ? patch.note.trim() : entry.note;
  const memberId = patch.memberId !== undefined ? patch.memberId : entry.memberId;
  if (entry.recurringId !== null && (patch.year !== undefined || patch.month !== undefined)) {
    return 'Год и месяц регулярной записи менять нельзя';
  }
  return (
    checkEntryFields(year, month, category, amount) ??
    validateNote(note) ??
    (memberExists(state, memberId) ? null : 'Такого члена семьи нет')
  );
}

function checkEntryFields(year: number, month: number, category: string, amount: number): string | null {
  return (
    validateYear(year) ??
    validateMonth(month) ??
    validateCategory(category) ??
    validateAmount(amount)
  );
}

export function findEntry(state: State, id: string): BudgetEntry | undefined {
  return state.entries.find((entry) => entry.id === id);
}

export function findRule(state: State, id: string): RecurringRule | undefined {
  return state.recurring.find((rule) => rule.id === id);
}

export function findMember(state: State, id: string): FamilyMember | undefined {
  return state.members.find((member) => member.id === id);
}

export function addEntry(state: State, input: EntryInput, now: Date = new Date()): State {
  const entry: BudgetEntry = {
    id: newId('e'),
    year: input.year,
    month: input.month,
    period: input.period,
    kind: input.kind,
    category: input.category.trim(),
    amount: roundMoney(input.amount),
    memberId: input.memberId,
    recurringId: null,
    edited: false,
    note: input.note.trim(),
    createdAt: now.toISOString()
  };
  return { ...state, entries: [...state.entries, entry] };
}

export function updateEntry(state: State, id: string, patch: EntryPatch, now: Date = new Date()): State {
  const entry = findEntry(state, id);
  if (!entry) throw new Error('Запись не найдена');
  const error = validateEntryPatch(state, entry, patch);
  if (error) throw new Error(error);

  const year = patch.year ?? entry.year;
  const month = patch.month ?? entry.month;
  const period = patch.period ?? entry.period;
  const kind = patch.kind ?? entry.kind;
  const category = patch.category !== undefined ? patch.category.trim() : entry.category;
  const amount = patch.amount !== undefined ? roundMoney(patch.amount) : entry.amount;
  const memberId = patch.memberId !== undefined ? patch.memberId : entry.memberId;
  const note = patch.note !== undefined ? patch.note.trim() : entry.note;

  const changed =
    year !== entry.year ||
    month !== entry.month ||
    period !== entry.period ||
    kind !== entry.kind ||
    category !== entry.category ||
    amount !== entry.amount ||
    memberId !== entry.memberId ||
    note !== entry.note;

  const next: BudgetEntry = {
    ...entry,
    year,
    month,
    period,
    kind,
    category,
    amount,
    memberId,
    note,
    edited: entry.recurringId !== null ? entry.edited || changed : entry.edited
  };
  return {
    ...state,
    entries: state.entries.map((item) => (item.id === id ? { ...next, createdAt: entry.createdAt } : item))
  };
}

export function deleteEntry(state: State, id: string): State {
  const entry = findEntry(state, id);
  if (!entry) throw new Error('Запись не найдена');
  const dismissed =
    entry.recurringId !== null && !state.dismissedGenerations.includes(id)
      ? [...state.dismissedGenerations, id]
      : state.dismissedGenerations;
  return {
    ...state,
    entries: state.entries.filter((item) => item.id !== id),
    dismissedGenerations: dismissed
  };
}

export function entriesForPeriod(
  state: State,
  year: number,
  month: number,
  period: Period,
  kind: EntryKind
): BudgetEntry[] {
  return state.entries
    .filter((entry) => entry.year === year && entry.month === month && entry.period === period && entry.kind === kind)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.category.localeCompare(b.category, 'ru'));
}

export interface PeriodTotals {
  expense: number;
  income: number;
}

export interface MonthTotals {
  periods: Record<Period, PeriodTotals>;
  month: PeriodTotals;
}

export function monthTotals(state: State, year: number, month: number): MonthTotals {
  const periods: Record<Period, PeriodTotals> = {
    salary: { expense: 0, income: 0 },
    advance: { expense: 0, income: 0 }
  };
  const monthTotalsValue: PeriodTotals = { expense: 0, income: 0 };
  for (const entry of state.entries) {
    if (entry.year !== year || entry.month !== month) continue;
    const bucket = periods[entry.period];
    if (!bucket) continue;
    bucket[entry.kind] = roundMoney((bucket[entry.kind] ?? 0) + entry.amount);
    monthTotalsValue[entry.kind] = roundMoney((monthTotalsValue[entry.kind] ?? 0) + entry.amount);
  }
  return { periods, month: monthTotalsValue };
}

export interface MaterializeResult {
  state: State;
  added: BudgetEntry[];
}

/**
 * Adds one entry per active recurring rule that applies to the given month.
 * Idempotent: a rule never generates a second entry for the same year+month, and
 * rows the user deleted by hand (dismissedGenerations) stay deleted.
 */
export function materializeMonth(state: State, year: number, month: number, now: Date = new Date()): MaterializeResult {
  const yearError = validateYear(year);
  const monthError = validateMonth(month);
  if (yearError) throw new Error(yearError);
  if (monthError) throw new Error(monthError);

  const dismissed = new Set(state.dismissedGenerations);
  const added: BudgetEntry[] = [];
  for (const rule of state.recurring) {
    if (!ruleAppliesTo(rule, year, month)) continue;
    const id = generatedEntryId(rule.id, year, month);
    if (dismissed.has(id) || findEntry(state, id)) continue;
    added.push({
      id,
      year,
      month,
      period: rule.period,
      kind: rule.kind,
      category: rule.category,
      amount: rule.amount,
      memberId: rule.memberId,
      recurringId: rule.id,
      edited: false,
      note: rule.note,
      createdAt: now.toISOString()
    });
  }
  if (added.length === 0) return { state, added };
  return { state: { ...state, entries: [...state.entries, ...added] }, added };
}

export function addMember(state: State, name: string, now: Date = new Date()): State {
  const member: FamilyMember = {
    id: newId('m'),
    name: name.trim(),
    createdAt: now.toISOString()
  };
  return { ...state, members: [...state.members, member] };
}

export function renameMember(state: State, id: string, name: string): State {
  if (!findMember(state, id)) throw new Error('Член семьи не найден');
  return {
    ...state,
    members: state.members.map((member) => (member.id === id ? { ...member, name: name.trim() } : member))
  };
}

/** Removing a member unassigns them from entries and rules instead of deleting money rows. */
export function deleteMember(state: State, id: string): State {
  if (!findMember(state, id)) throw new Error('Член семьи не найден');
  return {
    ...state,
    members: state.members.filter((member) => member.id !== id),
    entries: state.entries.map((entry) => (entry.memberId === id ? { ...entry, memberId: null } : entry)),
    recurring: state.recurring.map((rule) => (rule.memberId === id ? { ...rule, memberId: null } : rule))
  };
}

export function addRule(state: State, input: RuleInput, now: Date = new Date()): State {
  const rule: RecurringRule = {
    id: newId('r'),
    kind: input.kind,
    category: input.category.trim(),
    amount: roundMoney(input.amount),
    period: input.period,
    memberId: input.memberId,
    startYear: input.startYear,
    startMonth: input.startMonth,
    active: input.active,
    note: input.note.trim(),
    createdAt: now.toISOString()
  };
  return { ...state, recurring: [...state.recurring, rule] };
}

/**
 * Updates a rule and refreshes already-generated entries that nobody edited by hand,
 * so a changed amount/category shows up in months that were already materialized.
 * Rows that fall out of the rule's date range are unlinked (kept as manual rows)
 * rather than deleted, because deleting a row would silently lose money history.
 * Materialization of the month the user is looking at is the caller's job.
 */
export function updateRule(state: State, id: string, patch: RulePatch): State {
  const rule = findRule(state, id);
  if (!rule) throw new Error('Регулярная операция не найдена');
  const next: RecurringRule = {
    ...rule,
    kind: patch.kind ?? rule.kind,
    category: patch.category !== undefined ? patch.category.trim() : rule.category,
    amount: patch.amount !== undefined ? roundMoney(patch.amount) : rule.amount,
    period: patch.period ?? rule.period,
    memberId: patch.memberId !== undefined ? patch.memberId : rule.memberId,
    startYear: patch.startYear ?? rule.startYear,
    startMonth: patch.startMonth ?? rule.startMonth,
    active: patch.active ?? rule.active,
    note: patch.note !== undefined ? patch.note.trim() : rule.note
  };
  const error =
    checkEntryFields(next.startYear, next.startMonth, next.category, next.amount) ?? validateNote(next.note);
  if (error) throw new Error(error);
  if (!memberExists(state, next.memberId)) throw new Error('Такого члена семьи нет');

  const entries = state.entries.map((entry) => {
    if (entry.recurringId !== id) return entry;
    if (entry.edited) return entry;
    if (!ruleAppliesTo(next, entry.year, entry.month)) return unlinkGeneratedEntry(entry);
    return {
      ...entry,
      kind: next.kind,
      period: next.period,
      category: next.category,
      amount: next.amount,
      memberId: next.memberId,
      note: next.note
    };
  });

  return {
    ...state,
    recurring: state.recurring.map((item) => (item.id === id ? { ...next, createdAt: rule.createdAt } : item)),
    entries
  };
}

/** Frees a generated row from its rule without removing the money record. */
function unlinkGeneratedEntry(entry: BudgetEntry): BudgetEntry {
  return { ...entry, recurringId: null };
}

/** Turns a full rule form value into a patch, so the edit dialog sends every field. */
export function rulePatchFromInput(input: RuleInput): RulePatch {
  return {
    kind: input.kind,
    category: input.category,
    amount: input.amount,
    period: input.period,
    memberId: input.memberId,
    startYear: input.startYear,
    startMonth: input.startMonth,
    active: input.active,
    note: input.note
  };
}

export function setRuleActive(state: State, id: string, active: boolean): State {
  return unlinkGeneratedEntriesFromUnclaimedRules(updateRule(state, id, { active }));
}

/**
 * Generated rows whose rule no longer claims them (rule turned off or deleted, date moved away)
 * stay in the month as ordinary rows: the money the user already counted is not thrown away,
 * and re-enabling the rule will not add a duplicate because the row keeps its generated id.
 */
export function unlinkGeneratedEntriesFromUnclaimedRules(state: State): State {
  const claimed = new Set(state.recurring.filter((rule) => rule.active).map((rule) => rule.id));
  return {
    ...state,
    entries: state.entries.map((entry) =>
      entry.recurringId !== null && !claimed.has(entry.recurringId) ? unlinkGeneratedEntry(entry) : entry
    )
  };
}

export function deleteRule(state: State, id: string): State {
  if (!findRule(state, id)) throw new Error('Регулярная операция не найдена');
  return unlinkGeneratedEntriesFromUnclaimedRules({
    ...state,
    recurring: state.recurring.filter((rule) => rule.id !== id),
    dismissedGenerations: state.dismissedGenerations.filter((entryId) => !entryId.startsWith(`gen:${id}:`))
  });
}

export function monthsInRange(fromYear: number, fromMonth: number, years: number): Array<{ year: number; month: number }> {
  const result: Array<{ year: number; month: number }> = [];
  let year = fromYear;
  let month = fromMonth;
  for (let i = 0; i < years * 12; i += 1) {
    result.push({ year, month });
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return result;
}
