import {
  BudgetEntry,
  EntryKind,
  FamilyMember,
  Period,
  RecurringRule,
  SCHEMA_VERSION,
  Settings,
  State,
  ThemeSetting
} from './types';
import {
  MAX_AMOUNT,
  MAX_NOTE,
  roundMoney,
  unlinkGeneratedEntriesFromUnclaimedRules,
  validateCategory,
  validateMonth,
  validateYear
} from './model';

const PERIOD_VALUES: string[] = ['salary', 'advance'];
const KIND_VALUES: string[] = ['expense', 'income'];
const THEME_VALUES: string[] = ['light', 'dark', 'system'];

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Notes are clamped rather than dropped: a long note must not delete a money row. */
function clampNote(value: unknown): string {
  const note = asString(value).trim();
  return note.length > MAX_NOTE ? note.slice(0, MAX_NOTE) : note;
}

function asString(value: unknown, fallback = ''): string {
  return isString(value) ? value : fallback;
}

function coerceMember(value: unknown): FamilyMember | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  if (!isString(raw.id) || raw.id.length === 0) return null;
  if (!isString(raw.name) || raw.name.trim().length === 0) return null;
  return { id: raw.id, name: raw.name.trim(), createdAt: asString(raw.createdAt) };
}

function coerceEntry(value: unknown): BudgetEntry | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  if (!isString(raw.id) || raw.id.length === 0) return null;
  if (!isFiniteNumber(raw.year) || validateYear(raw.year) !== null) return null;
  if (!isFiniteNumber(raw.month) || validateMonth(raw.month) !== null) return null;
  if (!isFiniteNumber(raw.amount) || raw.amount <= 0 || raw.amount > MAX_AMOUNT) return null;
  if (!PERIOD_VALUES.includes(String(raw.period))) return null;
  if (!KIND_VALUES.includes(String(raw.kind))) return null;
  if (!isString(raw.category) || validateCategory(raw.category) !== null) return null;
  return {
    id: raw.id,
    year: raw.year,
    month: raw.month,
    period: raw.period as Period,
    kind: raw.kind as EntryKind,
    category: raw.category.trim(),
    amount: roundMoney(raw.amount),
    memberId: isString(raw.memberId) ? raw.memberId : null,
    recurringId: isString(raw.recurringId) ? raw.recurringId : null,
    edited: raw.edited === true,
    note: clampNote(raw.note),
    createdAt: asString(raw.createdAt)
  };
}

function coerceRule(value: unknown): RecurringRule | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  if (!isString(raw.id) || raw.id.length === 0) return null;
  if (!isFiniteNumber(raw.amount) || raw.amount <= 0 || raw.amount > MAX_AMOUNT) return null;
  if (!isFiniteNumber(raw.startYear) || validateYear(raw.startYear) !== null) return null;
  if (!isFiniteNumber(raw.startMonth) || validateMonth(raw.startMonth) !== null) return null;
  if (!PERIOD_VALUES.includes(String(raw.period))) return null;
  if (!KIND_VALUES.includes(String(raw.kind))) return null;
  if (!isString(raw.category) || validateCategory(raw.category) !== null) return null;
  return {
    id: raw.id,
    kind: raw.kind as EntryKind,
    category: raw.category.trim(),
    amount: roundMoney(raw.amount),
    period: raw.period as Period,
    memberId: isString(raw.memberId) ? raw.memberId : null,
    startYear: raw.startYear,
    startMonth: raw.startMonth,
    active: raw.active === true,
    note: clampNote(raw.note),
    createdAt: asString(raw.createdAt)
  };
}

export interface RepairReport {
  droppedEntries: number;
  droppedMembers: number;
  droppedRules: number;
  duplicateIds: number;
  unassignedMembers: number;
}

export interface NormalizedResult {
  state: State;
  report: RepairReport;
}

export function repairNotice(report: RepairReport): string {
  const parts: string[] = [];
  if (report.droppedEntries > 0) parts.push(`${report.droppedEntries} битых записей`);
  if (report.droppedRules > 0) parts.push(`${report.droppedRules} битых регулярных операций`);
  if (report.droppedMembers > 0) parts.push(`${report.droppedMembers} битых членов семьи`);
  if (report.duplicateIds > 0) parts.push(`${report.duplicateIds} повторяющихся id`);
  if (report.unassignedMembers > 0) parts.push(`${report.unassignedMembers} ссылок на несуществующих членов`);
  if (parts.length === 0) return '';
  return `Файл данных был почищен при загрузке: убрано ${parts.join(', ')}. ` +
    'Оригинал сохранён в копии budget.json.repaired — её правки можно восстановить вручную.';
}

/**
 * Repairs a state read from disk: drops broken records, drops duplicate ids, drops member
 * references that point nowhere, and unlinks generated entries whose rule no longer exists.
 */
export function normalizeStateWithReport(input: unknown): NormalizedResult {
  if (typeof input !== 'object' || input === null) {
    throw new Error('Файл данных повреждён: ожидался объект');
  }
  const raw = input as Record<string, unknown>;
  const version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : SCHEMA_VERSION;
  if (version > SCHEMA_VERSION) {
    throw new Error('Файл данных создан более новой версией программы');
  }
  if (!Array.isArray(raw.members) || !Array.isArray(raw.entries) || !Array.isArray(raw.recurring)) {
    throw new Error('Файл данных повреждён: отсутствуют списки членов семьи, записей или регулярных операций');
  }

  const report: RepairReport = {
    droppedEntries: 0,
    droppedMembers: 0,
    droppedRules: 0,
    duplicateIds: 0,
    unassignedMembers: 0
  };

  const members = dedupeById(raw.members.map(coerceMember), report);
  const memberIds = new Set(members.map((member) => member.id));

  const ruleIds = new Set<string>();
  const recurring = dedupeById(raw.recurring.map(coerceRule), report).map((rule) => {
    ruleIds.add(rule.id);
    if (rule.memberId !== null && !memberIds.has(rule.memberId)) {
      report.unassignedMembers += 1;
      return { ...rule, memberId: null };
    }
    return rule;
  });

  const entries = dedupeById(raw.entries.map(coerceEntry), report).map((entry) => {
    let next = entry;
    if (next.memberId !== null && !memberIds.has(next.memberId)) {
      report.unassignedMembers += 1;
      next = { ...next, memberId: null };
    }
    if (next.recurringId !== null && !ruleIds.has(next.recurringId)) {
      next = { ...next, recurringId: null, edited: false };
    }
    return next;
  });

  report.droppedEntries = raw.entries.length - entries.length;
  report.droppedMembers = raw.members.length - members.length;
  report.droppedRules = raw.recurring.length - recurring.length;

  const theme = (raw.settings as Record<string, unknown> | undefined)?.theme;
  const settings: Settings = {
    theme: THEME_VALUES.includes(String(theme)) ? (theme as ThemeSetting) : 'system'
  };

  const dismissedGenerations = Array.isArray(raw.dismissedGenerations)
    ? raw.dismissedGenerations.filter((id): id is string => {
        if (typeof id !== 'string') return false;
        const ruleId = generationRuleId(id);
        return ruleId !== null && ruleIds.has(ruleId);
      })
    : [];

  return {
    state: unlinkGeneratedEntriesFromUnclaimedRules({
      schemaVersion: SCHEMA_VERSION,
      settings,
      members,
      entries,
      recurring,
      dismissedGenerations
    }),
    report
  };
}

/** Keeps the first record per id; repeated ids are counted in the report. */
function dedupeById<T extends { id: string }>(items: Array<T | null>, report: RepairReport): T[] {
  const result: T[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (item === null) continue;
    if (seen.has(item.id)) {
      report.duplicateIds += 1;
      continue;
    }
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

export function normalizeState(input: unknown): State {
  return normalizeStateWithReport(input).state;
}

/** `gen:<ruleId>:<year>-<month>` -> `<ruleId>`; null for anything malformed. */
export function generationRuleId(entryId: string): string | null {
  if (!entryId.startsWith('gen:')) return null;
  const rest = entryId.slice(4);
  const separator = rest.lastIndexOf(':');
  if (separator <= 0) return null;
  return rest.slice(0, separator);
}

export function serializeState(state: State): string {
  return JSON.stringify(state, null, 2);
}
