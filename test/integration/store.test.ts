import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../../src/main/store';
import { createEmptyState, SCHEMA_VERSION, State } from '../../src/shared/types';
import { addEntry, addMember, addRule, deleteEntry, materializeMonth, monthTotals } from '../../src/shared/model';

const NOW = new Date('2026-11-10T12:00:00.000Z');

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'family-gross-'));
  return dir;
}

function withTempDir(run: (dir: string) => void): void {
  const dir = tempDir();
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function budget(): State {
  let state = addMember(createEmptyState(), 'Мама', NOW);
  state = addEntry(state, {
    year: 2026,
    month: 11,
    period: 'salary',
    kind: 'expense',
    category: 'Яндекс Плюс (Е)',
    amount: 108829,
    memberId: null,
    note: ''
  }, NOW);
  return state;
}

function entry(id: string, amount: number): Record<string, unknown> {
  return {
    id,
    year: 2026,
    month: 11,
    period: 'salary',
    kind: 'expense',
    category: 'Художка (Л)',
    amount,
    memberId: null,
    recurringId: null,
    edited: false,
    note: '',
    createdAt: NOW.toISOString()
  };
}

describe('хранилище budget.json', () => {
  it('первый запуск даёт пустой бюджет без notice', () => {
    withTempDir((dir) => {
      const loaded = new Store(dir).load();
      expect(loaded.notice).toBeUndefined();
      expect(loaded.state.entries).toEqual([]);
      expect(loaded.state.schemaVersion).toBe(SCHEMA_VERSION);
    });
  });

  it('сохранение и перечитывание дают тот же бюджет', () => {
    withTempDir((dir) => {
      const store = new Store(dir);
      const state = budget();
      store.save(state);
      const loaded = store.load();
      expect(loaded.notice).toBeUndefined();
      expect(loaded.state.members[0]?.name).toBe('Мама');
      expect(loaded.state.entries[0]?.amount).toBe(108829);
      expect(loaded.state).toEqual(state);
    });
  });

  it('атомарная запись не оставляет временных файлов и пишет файл целиком', () => {
    withTempDir((dir) => {
      const store = new Store(dir);
      store.save(budget());
      store.save(budget());
      const files = readdirSync(dir);
      expect(files.filter((name) => name.startsWith('budget.json.tmp'))).toEqual([]);
      expect(files).toEqual(['budget.json']);
      expect(readFileSync(join(dir, 'budget.json'), 'utf8')).toContain('Яндекс Плюс');
    });
  });

  it('битый JSON сохраняется как копия .corrupt и стартует пустым бюджетом', () => {
    withTempDir((dir) => {
      writeFileSync(join(dir, 'budget.json'), '{"members": [', 'utf8');
      const loaded = new Store(dir).load();
      expect(loaded.state.entries).toEqual([]);
      expect(loaded.notice).toMatch(/corrupt/);
      expect(readdirSync(dir).some((name) => name.startsWith('budget.json.corrupt-'))).toBe(true);
    });
  });

  it('файл с битыми записями чистится, оригинал остаётся в .repaired', () => {
    withTempDir((dir) => {
      writeFileSync(
        join(dir, 'budget.json'),
        JSON.stringify({
          schemaVersion: SCHEMA_VERSION,
          settings: { theme: 'dark' },
          members: [{ id: 'm-1', name: 'Мама' }],
          entries: [entry('e-ok', 120), entry('e-bad', 0)],
          recurring: [],
          dismissedGenerations: []
        }),
        'utf8'
      );
      const loaded = new Store(dir).load();
      expect(loaded.state.entries.map((item) => item.id)).toEqual(['e-ok']);
      expect(loaded.notice).toMatch(/убрано/);
      expect(loaded.notice).toMatch(/repaired/);
      expect(readdirSync(dir).some((name) => name.startsWith('budget.json.repaired-'))).toBe(true);
    });
  });

  it('ссылка на несуществующее правило не ломает перечитывание', () => {
    withTempDir((dir) => {
      const store = new Store(dir);
      const state = budget();
      store.save({
        ...state,
        entries: [{ ...state.entries[0]!, recurringId: 'нет-правила', edited: true }]
      });
      const loaded = store.load();
      expect(loaded.state.entries[0]?.recurringId).toBeNull();
      expect(loaded.state.entries[0]?.edited).toBe(false);
      expect(loaded.state.entries[0]?.amount).toBe(108829);
    });
  });

  it('regular-операция переживает перезапуск: правило в файле, строка генерируется один раз', () => {
    withTempDir((dir) => {
      const store = new Store(dir);
      let state = addMember(createEmptyState(), 'Мама', NOW);
      state = addRule(state, {
        kind: 'income',
        category: 'Зарплата',
        amount: 123000,
        period: 'salary',
        memberId: null,
        startYear: 2026,
        startMonth: 11,
        active: true,
        note: ''
      }, NOW);
      state = materializeMonth(state, 2026, 11, NOW).state;
      store.save(state);

      const reopened = new Store(dir).load();
      expect(reopened.notice).toBeUndefined();
      expect(reopened.state.recurring).toHaveLength(1);
      expect(reopened.state.entries).toHaveLength(1);

      const again = materializeMonth(reopened.state, 2026, 11, NOW);
      expect(again.added).toHaveLength(0);
      expect(monthTotals(again.state, 2026, 11).periods.salary.income).toBe(123000);

      const december = materializeMonth(again.state, 2026, 12, NOW);
      expect(december.added).toHaveLength(1);
      expect(monthTotals(december.state, 2026, 12).periods.salary.income).toBe(123000);

      const row = december.state.entries.find((item) => item.year === 2026 && item.month === 12);
      if (!row) throw new Error('декабрьская строка не создана');
      store.save(deleteEntry(december.state, row.id));
      expect(new Store(dir).load().state.entries.some((item) => item.id === row.id)).toBe(false);
      expect(materializeMonth(new Store(dir).load().state, 2026, 12, NOW).added).toHaveLength(0);
    });
  });
});
