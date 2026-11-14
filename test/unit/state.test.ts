import { describe, expect, it } from 'vitest';
import { SCHEMA_VERSION, createEmptyState } from '../../src/shared/types';
import { normalizeState, normalizeStateWithReport, repairNotice, serializeState } from '../../src/shared/state';
import { MAX_NOTE } from '../../src/shared/model';

function base(): Record<string, unknown> {
  return { schemaVersion: SCHEMA_VERSION, settings: { theme: 'dark' }, members: [], entries: [], recurring: [] };
}

function entry(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    id: 'e-1',
    year: 2026,
    month: 11,
    period: 'salary',
    kind: 'expense',
    category: 'Яндекс Плюс (Е)',
    amount: 108829,
    memberId: null,
    recurringId: null,
    edited: false,
    note: '',
    createdAt: '2026-11-10T00:00:00.000Z',
    ...overrides
  };
}

describe('нормализация файла данных', () => {
  it('чистый файл проходит без ремонта', () => {
    const { state, report } = normalizeStateWithReport(base());
    expect(state.settings.theme).toBe('dark');
    expect(report.droppedEntries).toBe(0);
    expect(repairNotice(report)).toBe('');
  });

  it('отбрасывает битые записи и считает их в отчёте', () => {
    const input = {
      ...base(),
      entries: [
        entry({ id: 'ok' }),
        entry({ id: 'zero', amount: 0 }),
        entry({ id: 'bad-month', month: 13 }),
        entry({ id: 'bad-kind', kind: 'loan' }),
        entry({ id: 'bad-category', category: '   ' }),
        entry({ id: 'bad-year', year: 1801 }),
        'не объект'
      ]
    };
    const { state, report } = normalizeStateWithReport(input);
    expect(state.entries.map((item) => item.id)).toEqual(['ok']);
    expect(report.droppedEntries).toBe(6);
    expect(repairNotice(report)).toContain('budget.json.repaired');
  });

  it('убирает повторяющиеся id и ссылки на несуществующих членов', () => {
    const input = {
      ...base(),
      members: [{ id: 'm-1', name: 'Мама' }, { id: 'm-1', name: 'Дубликат' }],
      entries: [entry({ id: 'e-1', memberId: 'm-1' }), entry({ id: 'e-2', memberId: 'мимо' })],
      recurring: [{ id: 'r-1', kind: 'income', category: 'Зарплата', amount: 123000, period: 'salary', memberId: 'мимо', startYear: 2026, startMonth: 11, active: true, note: '' }]
    };
    const { state, report } = normalizeStateWithReport(input);
    expect(state.members).toHaveLength(1);
    expect(report.duplicateIds).toBe(1);
    expect(report.unassignedMembers).toBe(2);
    expect(state.entries.find((item) => item.id === 'e-2')?.memberId).toBeNull();
    expect(state.recurring[0]?.memberId).toBeNull();
    expect(repairNotice(report)).toContain('повторяющихся id');
  });

  it('сгенерированная строка без правила становится обычной записью', () => {
    const input = {
      ...base(),
      entries: [entry({ id: 'gen:r-9:2026-11', recurringId: 'r-9', edited: true })],
      recurring: []
    };
    const { state } = normalizeStateWithReport(input);
    const row = state.entries[0];
    if (!row) throw new Error('строка пропала');
    expect(row.recurringId).toBeNull();
    expect(row.edited).toBe(false);
    expect(row.amount).toBe(108829);
  });

  it('строки inactive-правила отвязываются, но деньги остаются', () => {
    const input = {
      ...base(),
      recurring: [{ id: 'r-1', kind: 'income', category: 'Зарплата', amount: 123000, period: 'salary', memberId: null, startYear: 2026, startMonth: 11, active: false, note: '' }],
      entries: [entry({ id: 'gen:r-1:2026-11', recurringId: 'r-1', amount: 123000, kind: 'income' })]
    };
    const { state } = normalizeStateWithReport(input);
    expect(state.entries[0]?.recurringId).toBeNull();
    expect(state.entries[0]?.amount).toBe(123000);
  });

  it('длинная заметка обрезается, а не удаляет строку с деньгами', () => {
    const input = { ...base(), entries: [entry({ note: 'a'.repeat(MAX_NOTE + 40) })] };
    const { state, report } = normalizeStateWithReport(input);
    expect(state.entries).toHaveLength(1);
    expect(state.entries[0]?.note).toHaveLength(MAX_NOTE);
    expect(report.droppedEntries).toBe(0);
  });

  it('список «удалённых генераций» чистится по несуществующим правилам', () => {
    const input = { ...base(), dismissedGenerations: ['gen:r-1:2026-11', 'gen:r-2:2026-11', 7, 'обычный-id'] };
    const { state } = normalizeStateWithReport({ ...input, recurring: [{ id: 'r-1', kind: 'income', category: 'Зарплата', amount: 100, period: 'salary', memberId: null, startYear: 2026, startMonth: 11, active: true, note: '' }] });
    expect(state.dismissedGenerations).toEqual(['gen:r-1:2026-11']);
  });

  it('неизвестная тема приводится к system', () => {
    expect(normalizeState({ ...base(), settings: { theme: 'небесная' } }).settings.theme).toBe('system');
    expect(normalizeState(base()).settings.theme).toBe('dark');
  });

  it('файл из более новой версии программы отклоняется', () => {
    expect(() => normalizeState({ ...base(), schemaVersion: SCHEMA_VERSION + 1 })).toThrow(/более новой версией/);
    expect(() => normalizeState(null)).toThrow(/повреждён/);
    expect(() => normalizeState({ members: [], entries: [] })).toThrow(/отсутствуют списки/);
  });

  it('сериализация и чтение дают один и тот же бюджет', () => {
    const state = createEmptyState();
    const text = serializeState(state);
    expect(JSON.parse(text)).toEqual(state);
    expect(normalizeState(JSON.parse(text))).toEqual(state);
  });
});
