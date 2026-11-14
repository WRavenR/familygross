import { describe, expect, it } from 'vitest';
import { createEmptyState, State } from '../../src/shared/types';
import {
  MAX_NOTE,
  EntryInput,
  addEntry,
  addMember,
  addRule,
  deleteEntry,
  deleteMember,
  deleteRule,
  entriesForPeriod,
  generatedEntryId,
  materializeMonth,
  monthTotals,
  roundMoney,
  ruleAppliesTo,
  rulePatchFromInput,
  setRuleActive,
  updateEntry,
  updateRule,
  validateEntryInput,
  validateEntryPatch,
  validateNote,
  validateRuleInput
} from '../../src/shared/model';

const NOW = new Date('2026-11-10T12:00:00.000Z');
const YEAR = 2026;
const MONTH = 11;

function entryInput(overrides: Partial<EntryInput> = {}): EntryInput {
  return {
    year: YEAR,
    month: MONTH,
    period: 'salary',
    kind: 'expense',
    category: 'Яндекс Плюс (Е)',
    amount: 108829,
    memberId: null,
    note: '',
    ...overrides
  };
}

function withMember(name = 'Мама'): State {
  return addMember(createEmptyState(), name, NOW);
}

function firstMemberId(state: State): string {
  const member = state.members[0];
  if (!member) throw new Error('нет члена семьи');
  return member.id;
}

function ruleIdOf(state: State): string {
  const rule = state.recurring[0];
  if (!rule) throw new Error('нет регулярной операции');
  return rule.id;
}

describe('записи месяца', () => {
  it('добавляет запись с округлённой суммой и очищенными пробелами', () => {
    const state = addEntry(createEmptyState(), entryInput({ amount: 100.999, category: '  Художка (Л)  ' }), NOW);
    const entry = state.entries[0];
    if (!entry) throw new Error('запись не добавлена');
    expect(entry.amount).toBe(101);
    expect(entry.category).toBe('Художка (Л)');
    expect(entry.recurringId).toBeNull();
    expect(entry.edited).toBe(false);
  });

  it('итог считается по периодам ЗП/Аванс и по месяцу целиком, чужие месяцы не трогает', () => {
    let state = createEmptyState();
    state = addEntry(state, entryInput({ period: 'salary', kind: 'expense', amount: 100 }), NOW);
    state = addEntry(state, entryInput({ period: 'salary', kind: 'income', amount: 123000 }), NOW);
    state = addEntry(state, entryInput({ period: 'advance', kind: 'expense', amount: 89550 }), NOW);
    state = addEntry(state, entryInput({ year: 2026, month: 12, amount: 500 }), NOW);

    const totals = monthTotals(state, YEAR, MONTH);
    expect(totals.periods.salary).toEqual({ expense: 100, income: 123000 });
    expect(totals.periods.advance).toEqual({ expense: 89550, income: 0 });
    expect(totals.month).toEqual({ expense: 89650, income: 123000 });
    expect(monthTotals(state, 2026, 12).month.expense).toBe(500);
  });

  it('список периода фильтрует по периоду, типу и месяцу', () => {
    let state = createEmptyState();
    state = addEntry(state, entryInput({ amount: 10 }), NOW);
    state = addEntry(state, entryInput({ period: 'advance', amount: 20 }), NOW);
    state = addEntry(state, entryInput({ kind: 'income', amount: 30 }), NOW);
    expect(entriesForPeriod(state, YEAR, MONTH, 'salary', 'expense').map((entry) => entry.amount)).toEqual([10]);
    expect(entriesForPeriod(state, YEAR, MONTH, 'advance', 'expense').map((entry) => entry.amount)).toEqual([20]);
    expect(entriesForPeriod(state, YEAR, MONTH, 'salary', 'income').map((entry) => entry.amount)).toEqual([30]);
    expect(entriesForPeriod(state, YEAR, 12, 'salary', 'expense')).toEqual([]);
  });

  it('отвязывает члена семьи, когда memberId передаётся как null', () => {
    let state = withMember();
    const memberId = firstMemberId(state);
    state = addEntry(state, entryInput({ memberId }), NOW);
    const id = state.entries[0]?.id;
    if (!id) throw new Error('запись не добавлена');

    state = updateEntry(state, id, { memberId: null }, NOW);
    expect(state.entries[0]?.memberId).toBeNull();
  });

  it('удаление члена семьи не удаляет деньги, только отвязывает строки', () => {
    let state = withMember();
    const memberId = firstMemberId(state);
    state = addEntry(state, entryInput({ memberId, amount: 250 }), NOW);

    state = deleteMember(state, memberId);
    expect(state.members).toHaveLength(0);
    expect(state.entries).toHaveLength(1);
    expect(state.entries[0]?.memberId).toBeNull();
    expect(monthTotals(state, YEAR, MONTH).month.expense).toBe(250);
  });
});

describe('валидация', () => {
  it('отклоняет сумму <= 0, слишком большую сумму, неизвестного члена и битый год', () => {
    const state = withMember();
    expect(validateEntryInput(entryInput({ amount: 0 }), state)).toMatch(/Сумма/);
    expect(validateEntryInput(entryInput({ amount: -5 }), state)).toMatch(/Сумма/);
    expect(validateEntryInput(entryInput({ amount: 2_000_000_000 }), state)).toMatch(/Сумма/);
    expect(validateEntryInput(entryInput({ memberId: 'нет-такого' }), state)).toMatch(/члена семьи/);
    expect(validateEntryInput(entryInput({ year: 1850 }), state)).toMatch(/Год/);
    expect(validateEntryInput(entryInput({ month: 13 }), state)).toMatch(/Месяц/);
    expect(validateEntryInput(entryInput({ category: '   ' }), state)).toMatch(/Категория/);
  });

  it('обрезает заметку по MAX_NOTE', () => {
    expect(validateNote('')).toBeNull();
    expect(validateNote('a'.repeat(MAX_NOTE))).toBeNull();
    expect(validateNote('a'.repeat(MAX_NOTE + 1))).toMatch(/Заметка/);
  });

  it('не позволяет перенести регулярную строку в другой месяц или год', () => {
    let state = withMember();
    state = addRule(state, {
      kind: 'income',
      category: 'Зарплата',
      amount: 123000,
      period: 'salary',
      memberId: null,
      startYear: 2026,
      startMonth: 10,
      active: true,
      note: ''
    }, NOW);
    state = materializeMonth(state, YEAR, MONTH, NOW).state;
    const generated = state.entries.find((entry) => entry.recurringId !== null);
    if (!generated) throw new Error('регулярная строка не создана');

    expect(validateEntryPatch(state, generated, { month: 12 })).toMatch(/regular|регуляр/i);
    expect(validateEntryPatch(state, generated, { year: 2027 })).toMatch(/regular|регуляр/i);
    expect(() => updateEntry(state, generated.id, { month: 12 }, NOW)).toThrow();
    expect(validateEntryPatch(state, generated, { amount: 96000 })).toBeNull();
  });

  it('правка обычной записи не помечает её как «изменена вручную»', () => {
    let state = addEntry(createEmptyState(), entryInput({ amount: 100 }), NOW);
    const id = state.entries[0]?.id;
    if (!id) throw new Error('запись не добавлена');
    state = updateEntry(state, id, { amount: 100 }, NOW);
    expect(state.entries[0]?.edited).toBe(false);
    state = updateEntry(state, id, { amount: 105 }, NOW);
    expect(state.entries[0]?.amount).toBe(105);
    expect(state.entries[0]?.edited).toBe(false);
  });
});

describe('регулярные операции', () => {
  const salaryRule = {
    kind: 'income' as const,
    category: 'Зарплата',
    amount: 123000,
    period: 'salary' as const,
    memberId: null,
    startYear: 2026,
    startMonth: 10,
    active: true,
    note: ''
  };

  function stateWithRule(active = true): State {
    let state = addMember(createEmptyState(), 'Мама', NOW);
    state = addRule(state, { ...salaryRule, active }, NOW);
    return state;
  }

  it('генерирует строку на показываемый месяц и идемпотентна', () => {
    const state = stateWithRule();
    const november = materializeMonth(state, YEAR, MONTH, NOW);
    expect(november.added.map((entry) => entry.id)).toEqual([generatedEntryId(ruleIdOf(state), YEAR, MONTH)]);
    expect(november.added[0]?.recurringId).toBe(ruleIdOf(state));

    const october = materializeMonth(november.state, 2026, 10, NOW);
    expect(october.added.map((entry) => entry.id)).toEqual([generatedEntryId(ruleIdOf(state), 2026, 10)]);

    const again = materializeMonth(october.state, YEAR, MONTH, NOW);
    expect(again.added).toHaveLength(0);
    expect(again.state.entries).toHaveLength(2);
    expect(monthTotals(again.state, YEAR, MONTH).periods.salary.income).toBe(123000);
  });

  it('не генерирует строки до стартового месяца и у выключенного правила', () => {
    expect(materializeMonth(stateWithRule(), 2026, 9, NOW).added).toHaveLength(0);
    expect(materializeMonth(stateWithRule(false), YEAR, MONTH, NOW).added).toHaveLength(0);
    const inactiveRule = stateWithRule(false).recurring[0];
    if (!inactiveRule) throw new Error('правило не создано');
    expect(ruleAppliesTo(inactiveRule, YEAR, MONTH)).toBe(false);
  });

  it('удалённая пользователем регулярная строка не возвращается', () => {
    let state = stateWithRule();
    state = materializeMonth(state, YEAR, MONTH, NOW).state;
    const generated = state.entries.find((entry) => entry.year === YEAR && entry.month === MONTH);
    if (!generated) throw new Error('строка не создана');

    state = deleteEntry(state, generated.id);
    expect(state.dismissedGenerations).toContain(generated.id);
    const again = materializeMonth(state, YEAR, MONTH, NOW);
    expect(again.added).toHaveLength(0);
    expect(state.entries.some((entry) => entry.id === generated.id)).toBe(false);
  });

  it('выключение правила оставляет деньги в месяце как обычную запись', () => {
    let state = stateWithRule();
    state = materializeMonth(state, YEAR, MONTH, NOW).state;
    const before = monthTotals(state, YEAR, MONTH).periods.salary.income;

    state = setRuleActive(state, ruleIdOf(state), false);
    const row = state.entries.find((entry) => entry.year === YEAR && entry.month === MONTH);
    if (!row) throw new Error('строка пропала вместе с правилом');
    expect(row.recurringId).toBeNull();
    expect(row.amount).toBe(123000);
    expect(monthTotals(state, YEAR, MONTH).periods.salary.income).toBe(before);

    const reEnabled = materializeMonth(setRuleActive(state, ruleIdOf(state), true), YEAR, MONTH, NOW);
    expect(reEnabled.added).toHaveLength(0);
    expect(reEnabled.state.entries.filter((entry) => entry.year === YEAR && entry.month === MONTH)).toHaveLength(1);
  });

  it('удаление правила не удаляет уже учтённые строки и чистит «могильные камни»', () => {
    let state = stateWithRule();
    state = materializeMonth(state, 2026, 10, NOW).state;
    state = materializeMonth(state, YEAR, MONTH, NOW).state;
    const generatedId = generatedEntryId(ruleIdOf(state), YEAR, MONTH);
    state = deleteEntry(state, generatedId);

    state = deleteRule(state, ruleIdOf(state));
    expect(state.recurring).toHaveLength(0);
    expect(state.dismissedGenerations).toHaveLength(0);
    const october = state.entries.find((entry) => entry.year === 2026 && entry.month === 10);
    if (!october) throw new Error('октябрьская строка удалена');
    expect(october.recurringId).toBeNull();
    expect(monthTotals(state, 2026, 10).periods.salary.income).toBe(123000);
    expect(monthTotals(state, YEAR, MONTH).periods.salary.income).toBe(0);
  });

  it('правка правила обновляет зеркальные строки и бережёт правленные вручную', () => {
    let state = stateWithRule();
    state = materializeMonth(state, 2026, 10, NOW).state;
    state = materializeMonth(state, YEAR, MONTH, NOW).state;
    const generatedId = generatedEntryId(ruleIdOf(state), YEAR, MONTH);

    state = updateEntry(state, generatedId, { amount: 96000 }, NOW);
    expect(state.entries.find((entry) => entry.id === generatedId)?.edited).toBe(true);

    state = updateRule(state, ruleIdOf(state), rulePatchFromInput({ ...salaryRule, amount: 130000 }));
    expect(state.entries.find((entry) => entry.id === generatedId)?.amount).toBe(96000);
    expect(state.entries.find((entry) => entry.year === 2026 && entry.month === 10)?.amount).toBe(130000);
  });

  it('сдвиг старта правила отвязает строки вне нового диапазона, но не удаляет их', () => {
    let state = stateWithRule();
    state = materializeMonth(state, 2026, 10, NOW).state;
    state = materializeMonth(state, YEAR, MONTH, NOW).state;
    expect(state.entries).toHaveLength(2);

    state = updateRule(state, ruleIdOf(state), { startMonth: 11 });
    const october = state.entries.find((entry) => entry.year === 2026 && entry.month === 10);
    if (!october) throw new Error('октябрьская строка удалена');
    expect(october.recurringId).toBeNull();
    expect(october.amount).toBe(123000);
    expect(state.entries.find((entry) => entry.year === YEAR && entry.month === MONTH)?.recurringId).toBe(ruleIdOf(state));
  });

  it('правило с несуществующим членом семьи отклоняется', () => {
    const state = createEmptyState();
    expect(validateRuleInput({ ...salaryRule, memberId: 'нет-такого' }, state)).toMatch(/члена семьи/);
    expect(() => addRule(state, { ...salaryRule, memberId: 'нет-такого' })).not.toThrow();
    expect(() => updateRule(addRule(state, salaryRule, NOW), ruleIdOf(addRule(state, salaryRule, NOW)), { memberId: 'нет-такого' })).toThrow();
  });
});

describe('округление сумм', () => {
  it('копейки считаются без двоичного шума', () => {
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
    expect(roundMoney(123000)).toBe(123000);
    expect(roundMoney(89550.005)).toBe(89550.01);
  });
});
