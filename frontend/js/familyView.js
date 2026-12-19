import { button, el } from './dom.js';
import { formatAmount, parseAmount, pluralRu } from './format.js';

const UNASSIGNED_KEY = '__unassigned__';

const EMPTY_STATS = { expense: 0, income: 0, rows: 0 };

/** Один проход по записям; поиск статистики по каждому члену отдельно был бы O(члены × записи). */
function statsByMember(state) {
  const stats = new Map();
  let unassigned = 0;
  for (const entry of state.entries) {
    if (entry.memberId === null || entry.memberId === undefined) {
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

function buildMemberRow(member, stats, handlers) {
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

function buildCategoryRow(state, category, handlers) {
  const row = el('li', 'category-row');
  row.dataset.archived = category.archived ? 'true' : 'false';

  const dot = el('span', 'cat-dot');
  dot.style.background = category.color;
  row.append(dot);

  const main = el('div', 'category-main');
  main.append(el('span', 'cat-name', category.name));
  main.append(el('span', 'cat-kind', category.kind === 'expense' ? 'расход' : 'доход'));
  row.append(main);

  if (category.kind === 'expense') {
    const limit = state.budgets.find((item) => item.categoryId === category.id);
    const input = el('input', 'field-input limit-input');
    input.type = 'text';
    input.placeholder = 'лимит ₽/мес';
    input.value = limit ? String(limit.monthlyAmount).replace('.', ',') : '';
    input.setAttribute('aria-label', `Лимит месяца для категории ${category.name}`);
    input.title = 'Лимит на месяц для этой категории; пусто — без лимита';
    const commit = () => {
      const raw = input.value.trim();
      if (raw === '') {
        if (limit) void handlers.onCategoryLimit(category, 0);
        return;
      }
      const value = parseAmount(raw);
      if (value === null || value <= 0) {
        input.value = limit ? String(limit.monthlyAmount).replace('.', ',') : '';
        return;
      }
      void handlers.onCategoryLimit(category, value);
    };
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        commit();
      }
    });
    input.addEventListener('blur', commit);
    row.append(input);
  }

  const rename = button('Переименовать', 'ghost-btn', () => handlers.onCategoryRename(category));
  rename.type = 'button';
  const archive = button(
    category.archived ? 'Вернуть' : 'В архив',
    'ghost-btn',
    () => handlers.onCategoryArchive(category, !category.archived)
  );
  archive.type = 'button';

  const actions = el('div', 'member-actions');
  actions.append(rename, archive);
  row.append(actions);

  return row;
}

export function buildFamilyView(state, handlers) {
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
  } else {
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
  }

  // Категории и лимиты — отдельный раздел той же вкладки.
  const catHead = el('div', 'view-head');
  const catHeadMain = el('div', 'view-head-main');
  catHeadMain.append(el('h2', 'view-title', 'Категории и лимиты'));
  catHeadMain.append(
    el(
      'p',
      'view-hint',
      'Категории нужны для выпадающих списков и статистики. Лимит месяца показывается полосой в месячном виде. Архивные категории не предлагаются при вводе, но история остаётся.'
    )
  );
  catHead.append(catHeadMain);
  const createCategory = button('+ категория', 'primary-btn', handlers.onCategoryCreate);
  createCategory.type = 'button';
  catHead.append(createCategory);
  root.append(catHead);

  const active = state.categories.filter((category) => !category.archived);
  const archived = state.categories.filter((category) => category.archived);
  const list = el('ul', 'category-list');
  for (const category of active) list.append(buildCategoryRow(state, category, handlers));
  root.append(list);
  if (archived.length > 0) {
    root.append(el('h3', 'group-title', 'В архиве'));
    const archivedList = el('ul', 'category-list');
    for (const category of archived) archivedList.append(buildCategoryRow(state, category, handlers));
    root.append(archivedList);
  }

  return root;
}