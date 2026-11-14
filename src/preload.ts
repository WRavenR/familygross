import { contextBridge, ipcRenderer } from 'electron';
import { CHANNELS } from './shared/channels';

/** Month the renderer is viewing; rule operations materialize rows for it. */
interface MonthContext {
  year: number;
  month: number;
}

const api = {
  load: () => ipcRenderer.invoke(CHANNELS.load),
  materialize: (year: number, month: number) => ipcRenderer.invoke(CHANNELS.materialize, { year, month }),
  addEntry: (input: unknown) => ipcRenderer.invoke(CHANNELS.entryAdd, input),
  updateEntry: (id: string, patch: unknown) => ipcRenderer.invoke(CHANNELS.entryUpdate, { id, patch }),
  deleteEntry: (id: string) => ipcRenderer.invoke(CHANNELS.entryDelete, { id }),
  addMember: (name: string) => ipcRenderer.invoke(CHANNELS.memberAdd, { name }),
  renameMember: (id: string, name: string) => ipcRenderer.invoke(CHANNELS.memberRename, { id, name }),
  deleteMember: (id: string) => ipcRenderer.invoke(CHANNELS.memberDelete, { id }),
  addRule: (input: unknown, ctx: MonthContext) =>
    ipcRenderer.invoke(CHANNELS.ruleAdd, { ...(input as object), year: ctx.year, month: ctx.month }),
  updateRule: (id: string, patch: unknown, ctx: MonthContext) =>
    ipcRenderer.invoke(CHANNELS.ruleUpdate, { id, patch, year: ctx.year, month: ctx.month }),
  setRuleActive: (id: string, active: boolean, ctx: MonthContext) =>
    ipcRenderer.invoke(CHANNELS.ruleSetActive, { id, active, year: ctx.year, month: ctx.month }),
  deleteRule: (id: string, ctx: MonthContext) =>
    ipcRenderer.invoke(CHANNELS.ruleDelete, { id, year: ctx.year, month: ctx.month }),
  setTheme: (theme: string) => ipcRenderer.invoke(CHANNELS.setTheme, { theme })
};

contextBridge.exposeInMainWorld('budgetApi', api);
