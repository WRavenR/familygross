import { IpcResult, State, ThemeSetting } from '../shared/types';
import { EntryInput, EntryPatch, RuleInput, RulePatch } from '../shared/model';

/** Month the renderer is viewing; rule operations add/remove rows for that month. */
export interface MonthContext {
  year: number;
  month: number;
}

export interface BudgetApi {
  load(): Promise<IpcResult>;
  materialize(year: number, month: number): Promise<IpcResult>;
  addEntry(input: EntryInput): Promise<IpcResult>;
  updateEntry(id: string, patch: EntryPatch): Promise<IpcResult>;
  deleteEntry(id: string): Promise<IpcResult>;
  addMember(name: string): Promise<IpcResult>;
  renameMember(id: string, name: string): Promise<IpcResult>;
  deleteMember(id: string): Promise<IpcResult>;
  addRule(input: RuleInput, ctx: MonthContext): Promise<IpcResult>;
  updateRule(id: string, patch: RulePatch, ctx: MonthContext): Promise<IpcResult>;
  setRuleActive(id: string, active: boolean, ctx: MonthContext): Promise<IpcResult>;
  deleteRule(id: string, ctx: MonthContext): Promise<IpcResult>;
  setTheme(theme: ThemeSetting): Promise<IpcResult>;
}

declare global {
  interface Window {
    budgetApi: BudgetApi;
  }
}

export const api: BudgetApi = window.budgetApi;
