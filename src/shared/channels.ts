export const CHANNELS = {
  load: 'budget:load',
  materialize: 'budget:materialize',
  entryAdd: 'entry:add',
  entryUpdate: 'entry:update',
  entryDelete: 'entry:delete',
  memberAdd: 'member:add',
  memberRename: 'member:rename',
  memberDelete: 'member:delete',
  ruleAdd: 'rule:add',
  ruleUpdate: 'rule:update',
  ruleSetActive: 'rule:set-active',
  ruleDelete: 'rule:delete',
  setTheme: 'settings:set-theme'
} as const;
