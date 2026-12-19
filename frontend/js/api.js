// Тонкий слой над Tauri IPC: форма результата { ok, state, notice, info } | { ok, error }.
const tauri = window.__TAURI__;

async function call(command, payload) {
  try {
    const outcome = payload === undefined
      ? await tauri.core.invoke(command)
      : await tauri.core.invoke(command, { payload });
    return { ok: true, state: outcome.state, notice: outcome.notice, info: outcome.info };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export const api = {
  load: () => call('budget_load'),
  materialize: (year, month) => call('budget_materialize', { year, month }),
  addEntry: (input) => call('entry_add', {
    year: input.year,
    month: input.month,
    kind: input.kind,
    categoryId: input.categoryId,
    amount: input.amount,
    memberId: input.memberId ?? null,
    note: input.note
  }),
  updateEntry: (id, patch) => call('entry_update', { id, patch }),
  deleteEntry: (id) => call('entry_delete', { id }),
  addMember: (name) => call('member_add', { name }),
  renameMember: (id, name) => call('member_rename', { id, name }),
  deleteMember: (id) => call('member_delete', { id }),
  addRule: (input) => call('rule_add', {
    kind: input.kind,
    categoryId: input.categoryId,
    amount: input.amount,
    memberId: input.memberId ?? null,
    startYear: input.startYear,
    startMonth: input.startMonth,
    active: input.active,
    note: input.note
  }),
  updateRule: (id, patch) => call('rule_update', { id, patch }),
  setRuleActive: (id, active) => call('rule_set_active', { id, active }),
  deleteRule: (id) => call('rule_delete', { id }),
  addCategory: (name, kind) => call('category_add', { name, kind }),
  renameCategory: (id, name) => call('category_rename', { id, name }),
  setCategoryArchived: (id, archived) => call('category_set_archived', { id, archived }),
  setBudget: (categoryId, monthlyAmount) => call('budgets_set', { categoryId, monthlyAmount }),
  backup: () => call('backup_create'),
  exportData: () => call('export_data'),
  setTheme: (theme) => call('settings_set_theme', { theme })
};