import { describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const registry = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, payload: unknown) => unknown>()
}));

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, listener: (event: unknown, payload: unknown) => unknown) => {
      registry.handlers.set(channel, listener);
    }
  }
}));

import { Store } from '../../src/main/store';
import { registerIpc } from '../../src/main/ipc';
import { CHANNELS } from '../../src/shared/channels';
import { IpcResult, SCHEMA_VERSION, State } from '../../src/shared/types';
import { monthTotals } from '../../src/shared/model';

function call(channel: string, payload: unknown = {}): IpcResult {
  const listener = registry.handlers.get(channel);
  if (!listener) throw new Error(`канал ${channel} не зарегистрирован`);
  const result = listener({}, payload);
  if (typeof result !== 'object' || result === null) throw new Error('IPC вернул не объект');
  return result as IpcResult;
}

function freshIpc(): { dir: string; store: Store; read: () => State } {
  const dir = mkdtempSync(join(tmpdir(), 'family-gross-ipc-'));
  const store = new Store(dir);
  registerIpc(store);
  return { dir, store, read: () => new Store(dir).load().state };
}

function withIpc(run: (ctx: { dir: string; store: Store; read: () => State }) => void): void {
  const ctx = freshIpc();
  try {
    run(ctx);
  } finally {
    rmSync(ctx.dir, { recursive: true, force: true });
  }
}

const VIEW = { year: 2026, month: 11 };

describe('IPC-каналы', () => {
  it('зарегистрированы все 13 каналов', () => {
    withIpc(() => {
      expect(registry.handlers.size).toBe(13);
    });
  });

  it('load отдаёт пустой бюджет и notice про повреждённый файл', () => {
    withIpc(({ dir }) => {
      expect(call(CHANNELS.load)).toEqual({ ok: true, state: expect.objectContaining({ entries: [] }) });

      writeFileSync(join(dir, 'budget.json'), 'не json', 'utf8');
      const loaded = call(CHANNELS.load);
      if (!loaded.ok) throw new Error('load должен быть ok');
      expect(loaded.notice).toMatch(/corrupt/);
      expect(loaded.state.entries).toEqual([]);
    });
  });

  it('entryAdd сохраняет запись на диске и отклоняет мусор в payload', () => {
    withIpc(({ read }) => {
      const added = call(CHANNELS.entryAdd, {
        ...VIEW,
        period: 'salary',
        kind: 'expense',
        category: 'Яндекс Плюс (Е)',
        amount: 219.999,
        note: ''
      });
      if (!added.ok) throw new Error(added.error);
      expect(added.state.entries[0]?.amount).toBe(220);
      expect(read().entries[0]?.category).toBe('Яндекс Плюс (Е)');

      expect(call(CHANNELS.entryAdd, { ...VIEW, period: 'salary', kind: 'expense', category: 'X', amount: 'abc', note: '' }).ok).toBe(false);
      expect(call(CHANNELS.entryAdd, { ...VIEW, period: 'salary', kind: 'expense', amount: 100, note: '' }).ok).toBe(false);
      expect(call(CHANNELS.entryAdd, { ...VIEW, period: 'loan', kind: 'expense', category: 'X', amount: 100, note: '' }).ok).toBe(false);
      expect(call(CHANNELS.entryAdd, { period: 'salary', kind: 'expense', category: 'X', amount: 100, note: '' }).ok).toBe(false);
      expect(call(CHANNELS.entryAdd, { ...VIEW, period: 'salary', kind: 'expense', category: 'X', amount: 100, note: '   ' }).ok).toBe(true);
    });
  });

  it('entryUpdate и entryDelete правят сохранённый бюджет', () => {
    withIpc(({ read }) => {
      const added = call(CHANNELS.entryAdd, {
        ...VIEW,
        period: 'advance',
        kind: 'income',
        category: 'Аванс',
        amount: 96000,
        note: ''
      });
      if (!added.ok) throw new Error(added.error);
      const id = added.state.entries[0]?.id;
      if (!id) throw new Error('запись не создана');

      const updated = call(CHANNELS.entryUpdate, { id, patch: { amount: 89550 }, ...VIEW });
      if (!updated.ok) throw new Error(updated.error);
      expect(updated.state.entries[0]?.amount).toBe(89550);
      expect(monthTotals(read(), 2026, 11).periods.advance.income).toBe(89550);

      expect(call(CHANNELS.entryUpdate, { id: 'нет-такой', patch: { amount: 5 } }).ok).toBe(false);
      expect(call(CHANNELS.entryUpdate, { id, patch: { amount: 'много' } }).ok).toBe(false);
      expect(call(CHANNELS.entryUpdate, { patch: { amount: 5 } }).ok).toBe(false);

      const deleted = call(CHANNELS.entryDelete, { id });
      if (!deleted.ok) throw new Error(deleted.error);
      expect(read().entries).toEqual([]);
    });
  });

  it('члены семьи: добавление, переименование, удаление отвязывает строки', () => {
    withIpc(({ read }) => {
      const added = call(CHANNELS.memberAdd, { name: 'Папа' });
      if (!added.ok) throw new Error(added.error);
      const memberId = added.state.members[0]?.id;
      if (!memberId) throw new Error('член не создан');

      const entry = call(CHANNELS.entryAdd, {
        ...VIEW,
        period: 'salary',
        kind: 'expense',
        category: 'Художка (Л)',
        amount: 300,
        memberId,
        note: ''
      });
      if (!entry.ok) throw new Error(entry.error);
      expect(entry.state.entries[0]?.memberId).toBe(memberId);

      const renamed = call(CHANNELS.memberRename, { id: memberId, name: 'Папа ' });
      if (!renamed.ok) throw new Error(renamed.error);
      expect(renamed.state.members[0]?.name).toBe('Папа');

      expect(call(CHANNELS.memberAdd, { name: '   ' }).ok).toBe(false);
      expect(call(CHANNELS.memberAdd, { name: 42 }).ok).toBe(false);

      const removed = call(CHANNELS.memberDelete, { id: memberId });
      if (!removed.ok) throw new Error(removed.error);
      expect(read().members).toEqual([]);
      expect(read().entries[0]?.memberId).toBeNull();
      expect(read().entries[0]?.amount).toBe(300);
    });
  });

  it('ruleAdd создаёт правило и строку в месяце, который видит пользователь', () => {
    withIpc(({ read }) => {
      const created = call(CHANNELS.ruleAdd, {
        kind: 'income',
        category: 'Зарплата',
        amount: 123000,
        period: 'salary',
        startYear: 2026,
        startMonth: 11,
        active: true,
        note: '',
        ...VIEW
      });
      if (!created.ok) throw new Error(created.error);
      expect(created.state.recurring).toHaveLength(1);
      expect(created.state.entries).toHaveLength(1);
      expect(created.state.entries[0]?.recurringId).toBe(created.state.recurring[0]?.id);
      expect(monthTotals(read(), 2026, 11).periods.salary.income).toBe(123000);

      expect(call(CHANNELS.ruleAdd, { kind: 'income', category: 'Зарплата', amount: 100, period: 'salary', startYear: 2026, startMonth: 11, active: true, note: '' }).ok).toBe(false);
    });
  });

  it('выключение и удаление правила оставляет деньги в месяце', () => {
    withIpc(({ read }) => {
      const created = call(CHANNELS.ruleAdd, {
        kind: 'expense',
        category: 'Яндекс Плюс (Е)',
        amount: 219,
        period: 'salary',
        startYear: 2026,
        startMonth: 11,
        active: true,
        note: '',
        ...VIEW
      });
      if (!created.ok) throw new Error(created.error);
      const ruleId = created.state.recurring[0]?.id;
      if (!ruleId) throw new Error('правило не создано');
      const before = monthTotals(read(), 2026, 11).periods.salary.expense;

      const off = call(CHANNELS.ruleSetActive, { id: ruleId, active: false, ...VIEW });
      if (!off.ok) throw new Error(off.error);
      expect(off.state.entries[0]?.recurringId).toBeNull();
      expect(monthTotals(read(), 2026, 11).periods.salary.expense).toBe(before);

      const on = call(CHANNELS.ruleSetActive, { id: ruleId, active: true, ...VIEW });
      if (!on.ok) throw new Error(on.error);
      expect(on.state.entries).toHaveLength(1);
      expect(on.state.entries[0]?.amount).toBe(before);
      expect(on.state.entries[0]?.recurringId).toBeNull();

      expect(call(CHANNELS.ruleSetActive, { id: ruleId, active: 'да', ...VIEW }).ok).toBe(false);

      const removed = call(CHANNELS.ruleDelete, { id: ruleId, ...VIEW });
      if (!removed.ok) throw new Error(removed.error);
      expect(removed.state.recurring).toEqual([]);
      expect(removed.state.entries).toHaveLength(1);
      expect(removed.state.entries[0]?.recurringId).toBeNull();
      expect(monthTotals(read(), 2026, 11).periods.salary.expense).toBe(before);
    });
  });

  it('updateRule правит зеркальные строки и отклоняет битый патч', () => {
    withIpc(({ read }) => {
      const created = call(CHANNELS.ruleAdd, {
        kind: 'income',
        category: 'Зарплата',
        amount: 123000,
        period: 'salary',
        startYear: 2026,
        startMonth: 11,
        active: true,
        note: '',
        ...VIEW
      });
      if (!created.ok) throw new Error(created.error);
      const ruleId = created.state.recurring[0]?.id;
      if (!ruleId) throw new Error('правило не создано');

      const updated = call(CHANNELS.ruleUpdate, { id: ruleId, patch: { amount: 130000 }, ...VIEW });
      if (!updated.ok) throw new Error(updated.error);
      expect(updated.state.entries[0]?.amount).toBe(130000);
      expect(monthTotals(read(), 2026, 11).periods.salary.income).toBe(130000);

      expect(call(CHANNELS.ruleUpdate, { id: ruleId, patch: { amount: 'x' }, ...VIEW }).ok).toBe(false);
      expect(call(CHANNELS.ruleUpdate, { id: ruleId, patch: { note: 'a'.repeat(121) }, ...VIEW }).ok).toBe(false);
      expect(call(CHANNELS.ruleUpdate, { id: ruleId, patch: { amount: 100 } }).ok).toBe(false);
      expect(call(CHANNELS.ruleUpdate, { patch: { amount: 100 }, ...VIEW }).ok).toBe(false);
    });
  });

  it('materialize идемпотентен и требует месяца', () => {
    withIpc(({ read }) => {
      call(CHANNELS.ruleAdd, {
        kind: 'income',
        category: 'Зарплата',
        amount: 123000,
        period: 'salary',
        startYear: 2026,
        startMonth: 10,
        active: true,
        note: '',
        ...VIEW
      });
      const first = call(CHANNELS.materialize, VIEW);
      if (!first.ok) throw new Error(first.error);
      expect(first.state.entries).toHaveLength(1);

      const second = call(CHANNELS.materialize, VIEW);
      if (!second.ok) throw new Error(second.error);
      expect(second.state.entries).toHaveLength(1);

      expect(call(CHANNELS.materialize, { year: 2026 }).ok).toBe(false);
      expect(read().entries).toHaveLength(1);
    });
  });

  it('setTheme сохраняется и уведомляет main-процесс', () => {
    withIpc(({ dir }) => {
      const store = new Store(dir);
      const seen: string[] = [];
      registerIpc(store, { onThemeChange: (theme) => seen.push(theme) });

      const dark = call(CHANNELS.setTheme, { theme: 'dark' });
      if (!dark.ok) throw new Error(dark.error);
      expect(dark.state.settings.theme).toBe('dark');
      expect(seen).toEqual(['dark']);

      expect(call(CHANNELS.setTheme, { theme: 'nebo' }).ok).toBe(false);
      expect(call(CHANNELS.setTheme, {}).ok).toBe(false);
      expect(seen).toEqual(['dark']);
      expect(new Store(dir).load().state.settings.theme).toBe('dark');
    });
  });

  it('старый файл с future-версией даёт понятную ошибку', () => {
    withIpc(({ dir }) => {
      writeFileSync(join(dir, 'budget.json'), JSON.stringify({ schemaVersion: SCHEMA_VERSION + 2, members: [], entries: [], recurring: [] }), 'utf8');
      const loaded = call(CHANNELS.load);
      if (loaded.ok) throw new Error('ожидалась ошибка: файл из более новой версии');
      expect(loaded.error).toMatch(/более новой версией/);

      writeFileSync(join(dir, 'budget.json'), JSON.stringify({ members: 'не список' }), 'utf8');
      const broken = call(CHANNELS.load);
      if (broken.ok) throw new Error('ожидалась ошибка чтения');
      expect(broken.error).toMatch(/повреждён|отсутствуют/);
    });
  });
});
