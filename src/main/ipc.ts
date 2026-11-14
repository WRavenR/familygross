import { ipcMain } from 'electron';
import { Store } from './store';
import {
  addEntry,
  addMember,
  addRule,
  deleteEntry,
  deleteMember,
  deleteRule,
  materializeMonth,
  renameMember,
  setRuleActive,
  updateEntry,
  updateRule,
  validateEntryInput,
  validateMemberName,
  validateNote,
  validateRuleInput,
  EntryInput,
  EntryPatch,
  RuleInput,
  RulePatch
} from '../shared/model';
import { CHANNELS } from '../shared/channels';
import { EntryKind, IpcResult, Period, State, ThemeSetting } from '../shared/types';

const PERIOD_VALUES: string[] = ['salary', 'advance'];
const KIND_VALUES: string[] = ['expense', 'income'];
const THEME_VALUES: string[] = ['light', 'dark', 'system'];

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return {};
  return value as Record<string, unknown>;
}

/**
 * Strict field reads: a value of the wrong type is an error, never a coerced string.
 * Coercion here would turn `{}` into `[object Object]` and store it as a category or name.
 */
function stringField(raw: Record<string, unknown>, key: string): string | null {
  const value = raw[key];
  if (typeof value !== 'string') return null;
  return value;
}

function numberField(raw: Record<string, unknown>, key: string): number | null {
  const value = raw[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return value;
}

function optionalMemberId(raw: Record<string, unknown>): string | null | undefined {
  const value = raw.memberId;
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') return undefined;
  return value;
}

function optionalString(raw: Record<string, unknown>, key: string): string | undefined {
  const value = raw[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') return undefined;
  return value;
}

function optionalNumber(raw: Record<string, unknown>, key: string): number | undefined {
  const value = raw[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return value;
}

function toEntryInput(raw: Record<string, unknown>): EntryInput | { error: string } {
  const period = stringField(raw, 'period');
  const kind = stringField(raw, 'kind');
  if (period === null || !PERIOD_VALUES.includes(period)) return { error: 'Некорректный период' };
  if (kind === null || !KIND_VALUES.includes(kind)) return { error: 'Некорректный тип записи' };

  const category = stringField(raw, 'category');
  if (category === null) return { error: 'Категория должна быть текстом' };
  const note = stringField(raw, 'note');
  if (note === null) return { error: 'Заметка должна быть текстом' };

  const year = numberField(raw, 'year');
  const month = numberField(raw, 'month');
  const amount = numberField(raw, 'amount');
  if (year === null || month === null || amount === null) return { error: 'Год, месяц и сумма должны быть числами' };

  const memberId = optionalMemberId(raw);
  if (memberId === undefined && raw.memberId !== undefined && raw.memberId !== null) {
    return { error: 'Некорректный идентификатор члена семьи' };
  }

  return {
    year,
    month,
    period: period as Period,
    kind: kind as EntryKind,
    category,
    amount,
    memberId: memberId ?? null,
    note
  };
}

function isEntryInput(value: EntryInput | { error: string }): value is EntryInput {
  return !('error' in value);
}

function toRuleInput(raw: Record<string, unknown>): RuleInput | { error: string } {
  const period = stringField(raw, 'period');
  const kind = stringField(raw, 'kind');
  if (period === null || !PERIOD_VALUES.includes(period)) return { error: 'Некорректный период' };
  if (kind === null || !KIND_VALUES.includes(kind)) return { error: 'Некорректный тип операции' };

  const category = stringField(raw, 'category');
  if (category === null) return { error: 'Категория должна быть текстом' };
  const note = stringField(raw, 'note');
  if (note === null) return { error: 'Заметка должна быть текстом' };

  const startYear = numberField(raw, 'startYear');
  const startMonth = numberField(raw, 'startMonth');
  const amount = numberField(raw, 'amount');
  if (startYear === null || startMonth === null || amount === null) {
    return { error: 'Год, месяц и сумма должны быть числами' };
  }
  if (raw.active !== undefined && typeof raw.active !== 'boolean') {
    return { error: 'Некорректный флаг активности' };
  }

  const memberId = optionalMemberId(raw);
  if (memberId === undefined && raw.memberId !== undefined && raw.memberId !== null) {
    return { error: 'Некорректный идентификатор члена семьи' };
  }

  return {
    kind: kind as EntryKind,
    category,
    amount,
    period: period as Period,
    memberId: memberId ?? null,
    startYear,
    startMonth,
    active: raw.active === undefined ? true : raw.active,
    note
  };
}

function isRuleInput(value: RuleInput | { error: string }): value is RuleInput {
  return !('error' in value);
}

function asEntryPatch(raw: unknown): { patch: EntryPatch; error: string | null } {
  const record = asRecord(raw);
  const patch: EntryPatch = {};
  const year = optionalNumber(record, 'year');
  if (record.year !== undefined && year === undefined) return { patch, error: 'Год должен быть числом' };
  if (year !== undefined) patch.year = year;

  const month = optionalNumber(record, 'month');
  if (record.month !== undefined && month === undefined) return { patch, error: 'Месяц должен быть числом' };
  if (month !== undefined) patch.month = month;

  if (record.period !== undefined) {
    const period = optionalString(record, 'period');
    if (period === undefined || !PERIOD_VALUES.includes(period)) return { patch, error: 'Некорректный период' };
    patch.period = period as Period;
  }
  if (record.kind !== undefined) {
    const kind = optionalString(record, 'kind');
    if (kind === undefined || !KIND_VALUES.includes(kind)) return { patch, error: 'Некорректный тип записи' };
    patch.kind = kind as EntryKind;
  }

  const category = optionalString(record, 'category');
  if (record.category !== undefined && category === undefined) return { patch, error: 'Категория должна быть текстом' };
  if (category !== undefined) patch.category = category;

  const amount = optionalNumber(record, 'amount');
  if (record.amount !== undefined && amount === undefined) return { patch, error: 'Сумма должна быть числом' };
  if (amount !== undefined) patch.amount = amount;

  if (record.memberId !== undefined) {
    const memberId = optionalMemberId(record);
    if (memberId === undefined) return { patch, error: 'Некорректный идентификатор члена семьи' };
    patch.memberId = memberId;
  }

  const note = optionalString(record, 'note');
  if (record.note !== undefined && note === undefined) return { patch, error: 'Заметка должна быть текстом' };
  if (note !== undefined) {
    const noteError = validateNote(note);
    if (noteError) return { patch, error: noteError };
    patch.note = note;
  }
  return { patch, error: null };
}

function asRulePatch(raw: unknown): { patch: RulePatch; error: string | null } {
  const record = asRecord(raw);
  const patch: RulePatch = {};

  if (record.kind !== undefined) {
    const kind = optionalString(record, 'kind');
    if (kind === undefined || !KIND_VALUES.includes(kind)) return { patch, error: 'Некорректный тип операции' };
    patch.kind = kind as EntryKind;
  }
  if (record.period !== undefined) {
    const period = optionalString(record, 'period');
    if (period === undefined || !PERIOD_VALUES.includes(period)) return { patch, error: 'Некорректный период' };
    patch.period = period as Period;
  }

  const category = optionalString(record, 'category');
  if (record.category !== undefined && category === undefined) return { patch, error: 'Категория должна быть текстом' };
  if (category !== undefined) patch.category = category;

  const amount = optionalNumber(record, 'amount');
  if (record.amount !== undefined && amount === undefined) return { patch, error: 'Сумма должна быть числом' };
  if (amount !== undefined) patch.amount = amount;

  const startYear = optionalNumber(record, 'startYear');
  if (record.startYear !== undefined && startYear === undefined) return { patch, error: 'Год должен быть числом' };
  if (startYear !== undefined) patch.startYear = startYear;

  const startMonth = optionalNumber(record, 'startMonth');
  if (record.startMonth !== undefined && startMonth === undefined) return { patch, error: 'Месяц должен быть числом' };
  if (startMonth !== undefined) patch.startMonth = startMonth;

  if (record.memberId !== undefined) {
    const memberId = optionalMemberId(record);
    if (memberId === undefined) return { patch, error: 'Некорректный идентификатор члена семьи' };
    patch.memberId = memberId;
  }

  if (record.active !== undefined) {
    if (typeof record.active !== 'boolean') return { patch, error: 'Некорректный флаг активности' };
    patch.active = record.active;
  }

  const note = optionalString(record, 'note');
  if (record.note !== undefined && note === undefined) return { patch, error: 'Заметка должна быть текстом' };
  if (note !== undefined) {
    const noteError = validateNote(note);
    if (noteError) return { patch, error: noteError };
    patch.note = note;
  }
  return { patch, error: null };
}

/** The month the renderer is looking at; rule changes materialize rows for that month. */
function viewMonth(raw: Record<string, unknown>): { year: number; month: number } | { error: string } {
  const year = numberField(raw, 'year');
  const month = numberField(raw, 'month');
  if (year === null || month === null) return { error: 'Не передан месяц, который видит пользователь' };
  return { year, month };
}

export interface IpcHooks {
  onThemeChange?: (theme: ThemeSetting) => void;
}

export function registerIpc(store: Store, hooks: IpcHooks = {}): void {
  /** One load per operation: validation happens inside fn, so the file is read once. */
  const mutate = (fn: (state: State) => State): IpcResult => {
    try {
      const { state } = store.load();
      const next = fn(state);
      store.save(next);
      return { ok: true, state: next };
    } catch (error) {
      return { ok: false, error: errorMessage(error) };
    }
  };

  ipcMain.handle(CHANNELS.load, (): IpcResult => {
    try {
      const result = store.load();
      return result.notice ? { ok: true, state: result.state, notice: result.notice } : { ok: true, state: result.state };
    } catch (error) {
      return { ok: false, error: errorMessage(error) };
    }
  });

  ipcMain.handle(CHANNELS.materialize, (_event, payload: unknown): IpcResult => {
    const month = viewMonth(asRecord(payload));
    if ('error' in month) return { ok: false, error: month.error };
    return mutate((state) => materializeMonth(state, month.year, month.month).state);
  });

  ipcMain.handle(CHANNELS.entryAdd, (_event, payload: unknown): IpcResult => {
    const input = toEntryInput(asRecord(payload));
    if (!isEntryInput(input)) return { ok: false, error: input.error };
    return mutate((state) => {
      const error = validateEntryInput(input, state);
      if (error) throw new Error(error);
      return addEntry(state, input);
    });
  });

  ipcMain.handle(CHANNELS.entryUpdate, (_event, payload: unknown): IpcResult => {
    const raw = asRecord(payload);
    const id = stringField(raw, 'id');
    if (!id) return { ok: false, error: 'Не передан идентификатор записи' };
    const patched = asEntryPatch(raw.patch);
    if (patched.error) return { ok: false, error: patched.error };
    return mutate((state) => updateEntry(state, id, patched.patch));
  });

  ipcMain.handle(CHANNELS.entryDelete, (_event, payload: unknown): IpcResult => {
    const id = stringField(asRecord(payload), 'id');
    if (!id) return { ok: false, error: 'Не передан идентификатор записи' };
    return mutate((state) => deleteEntry(state, id));
  });

  ipcMain.handle(CHANNELS.memberAdd, (_event, payload: unknown): IpcResult => {
    const name = stringField(asRecord(payload), 'name');
    if (name === null) return { ok: false, error: 'Имя должно быть текстом' };
    const error = validateMemberName(name);
    if (error) return { ok: false, error };
    return mutate((state) => addMember(state, name));
  });

  ipcMain.handle(CHANNELS.memberRename, (_event, payload: unknown): IpcResult => {
    const raw = asRecord(payload);
    const id = stringField(raw, 'id');
    if (!id) return { ok: false, error: 'Не передан идентификатор члена семьи' };
    const name = stringField(raw, 'name');
    if (name === null) return { ok: false, error: 'Имя должно быть текстом' };
    const error = validateMemberName(name);
    if (error) return { ok: false, error };
    return mutate((state) => renameMember(state, id, name));
  });

  ipcMain.handle(CHANNELS.memberDelete, (_event, payload: unknown): IpcResult => {
    const id = stringField(asRecord(payload), 'id');
    if (!id) return { ok: false, error: 'Не передан идентификатор члена семьи' };
    return mutate((state) => deleteMember(state, id));
  });

  ipcMain.handle(CHANNELS.ruleAdd, (_event, payload: unknown): IpcResult => {
    const raw = asRecord(payload);
    const input = toRuleInput(raw);
    if (!isRuleInput(input)) return { ok: false, error: input.error };
    const month = viewMonth(raw);
    if ('error' in month) return { ok: false, error: month.error };
    return mutate((state) => {
      const error = validateRuleInput(input, state);
      if (error) throw new Error(error);
      const withRule = addRule(state, input);
      return materializeMonth(withRule, month.year, month.month).state;
    });
  });

  ipcMain.handle(CHANNELS.ruleUpdate, (_event, payload: unknown): IpcResult => {
    const raw = asRecord(payload);
    const id = stringField(raw, 'id');
    if (!id) return { ok: false, error: 'Не передан идентификатор регулярной операции' };
    const patched = asRulePatch(raw.patch);
    if (patched.error) return { ok: false, error: patched.error };
    const month = viewMonth(raw);
    if ('error' in month) return { ok: false, error: month.error };
    return mutate((state) => materializeMonth(updateRule(state, id, patched.patch), month.year, month.month).state);
  });

  ipcMain.handle(CHANNELS.ruleSetActive, (_event, payload: unknown): IpcResult => {
    const raw = asRecord(payload);
    const id = stringField(raw, 'id');
    if (!id) return { ok: false, error: 'Не передан идентификатор регулярной операции' };
    const active = raw.active;
    if (typeof active !== 'boolean') return { ok: false, error: 'Некорректный флаг активности' };
    const month = viewMonth(raw);
    if ('error' in month) return { ok: false, error: month.error };
    return mutate((state) => materializeMonth(setRuleActive(state, id, active), month.year, month.month).state);
  });

  ipcMain.handle(CHANNELS.ruleDelete, (_event, payload: unknown): IpcResult => {
    const raw = asRecord(payload);
    const id = stringField(raw, 'id');
    if (!id) return { ok: false, error: 'Не передан идентификатор регулярной операции' };
    const month = viewMonth(raw);
    if ('error' in month) return { ok: false, error: month.error };
    return mutate((state) => materializeMonth(deleteRule(state, id), month.year, month.month).state);
  });

  ipcMain.handle(CHANNELS.setTheme, (_event, payload: unknown): IpcResult => {
    const theme = stringField(asRecord(payload), 'theme');
    if (theme === null || !THEME_VALUES.includes(theme)) return { ok: false, error: 'Некорректная тема' };
    const result = mutate((state) => ({ ...state, settings: { ...state.settings, theme: theme as ThemeSetting } }));
    if (result.ok) hooks.onThemeChange?.(theme as ThemeSetting);
    return result;
  });
}
