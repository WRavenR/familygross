import { FamilyMember, State } from '../shared/types';
import { button, el } from './dom';
import { formatAmount, pluralRu } from './format';

export interface FamilyHandlers {
  onCreate: () => void;
  onRename: (member: FamilyMember) => void;
  onDelete: (member: FamilyMember) => void;
}

interface MemberStats {
  expense: number;
  income: number;
  rows: number;
}

const UNASSIGNED_KEY = '__unassigned__';

const EMPTY_STATS: MemberStats = { expense: 0, income: 0, rows: 0 };

/** One pass over the entries; looking up each member separately would be O(members × entries). */
function statsByMember(state: State): Map<string, MemberStats> {
  const stats = new Map<string, MemberStats>();
  let unassigned = 0;
  for (const entry of state.entries) {
    if (entry.memberId === null) {
      unassigned += 1;
      continue;
    }
    const stat = stats.get(entry.memberId) ?? { expense: 0, income: 0, rows: 0 };
    stat.rows += 1;
    if (entry.kind === 'expense') stat.expense += entry.amount;
    else stat.income += entry.amount;
    stats.set(entry.memberId, stat);
  }
  stats.set(UNASSIGNED_KEY, { expense: 0, income: 0, rows: unassigned });
  return stats;
}

function buildMemberRow(member: FamilyMember, stats: MemberStats, handlers: FamilyHandlers): HTMLElement {
  const row = el('li', 'member-row');
  row.append(el('span', 'member-name', member.name));
  row.append(
    el(
      'span',
      'member-meta',
      `${stats.rows} ${pluralRu(stats.rows, ['запись', 'записи', 'записей'])} · расход ${formatAmount(stats.expense)} · доход ${formatAmount(stats.income)}`
    )
  );

  const rename = button('Переименовать', 'ghost-btn', () => handlers.onRename(member));
  rename.type = 'button';
  const remove = button('Удалить', 'danger-btn', () => handlers.onDelete(member));
  remove.type = 'button';

  const actions = el('div', 'member-actions');
  actions.append(rename, remove);
  row.append(actions);

  return row;
}

export function buildFamilyView(state: State, handlers: FamilyHandlers): HTMLElement {
  const root = el('div', 'view family-view');

  const head = el('div', 'view-head');
  const headMain = el('div', 'view-head-main');
  headMain.append(el('h2', 'view-title', 'Члены семьи'));
  headMain.append(
    el(
      'p',
      'view-hint',
      'Каждый расход или доход можно привязать к конкретному человеку. Удаление человека не удаляет его записи — они остаются без привязки.'
    )
  );
  head.append(headMain);
  const create = button('+ добавить члена семьи', 'primary-btn', handlers.onCreate);
  create.type = 'button';
  head.append(create);
  root.append(head);

  const stats = statsByMember(state);
  const unassigned = stats.get(UNASSIGNED_KEY)?.rows ?? 0;

  if (state.members.length === 0) {
    root.append(el('p', 'empty-note', 'Пока никто не добавлен. Добавьте себя, супруга или детей, чтобы привязывать записи к людям.'));
    if (unassigned > 0) {
      root.append(
        el(
          'p',
          'empty-note',
          `${unassigned} ${pluralRu(unassigned, ['запись', 'записи', 'записей'])} без привязки к члену семьи`
        )
      );
    }
    return root;
  }

  const list = el('ul', 'member-list');
  for (const member of state.members) {
    list.append(buildMemberRow(member, stats.get(member.id) ?? EMPTY_STATS, handlers));
  }
  root.append(list);

  if (unassigned > 0) {
    root.append(
      el(
        'p',
        'empty-note',
        `${unassigned} ${pluralRu(unassigned, ['запись', 'записи', 'записей'])} без привязки к члену семьи`
      )
    );
  }

  return root;
}
