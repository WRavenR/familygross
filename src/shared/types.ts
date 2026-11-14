export type Period = 'salary' | 'advance';
export type EntryKind = 'expense' | 'income';
export type ThemeSetting = 'light' | 'dark' | 'system';

export interface FamilyMember {
  id: string;
  name: string;
  createdAt: string;
}

export interface BudgetEntry {
  id: string;
  year: number;
  month: number;
  period: Period;
  kind: EntryKind;
  category: string;
  amount: number;
  memberId: string | null;
  recurringId: string | null;
  /** true if a generated (recurring) entry was edited by hand */
  edited: boolean;
  note: string;
  createdAt: string;
}

export interface RecurringRule {
  id: string;
  kind: EntryKind;
  category: string;
  amount: number;
  period: Period;
  memberId: string | null;
  startYear: number;
  startMonth: number;
  active: boolean;
  note: string;
  createdAt: string;
}

export interface Settings {
  theme: ThemeSetting;
}

export interface State {
  schemaVersion: number;
  settings: Settings;
  members: FamilyMember[];
  entries: BudgetEntry[];
  recurring: RecurringRule[];
  /**
   * Generated entries the user deleted by hand. Materializing a month skips them,
   * so a removed recurring row does not silently come back.
   */
  dismissedGenerations: string[];
}

export const SCHEMA_VERSION = 1;

export function createEmptyState(): State {
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: { theme: 'system' },
    members: [],
    entries: [],
    recurring: [],
    dismissedGenerations: []
  };
}

export type IpcResult =
  | { ok: true; state: State; notice?: string }
  | { ok: false; error: string };

export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
