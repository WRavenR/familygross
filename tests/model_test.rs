mod common;

use common::{entry, rule};
use familygross::model::*;
use familygross::types::*;

fn state_with(entries: Vec<BudgetEntry>) -> State {
    let mut state = create_empty_state();
    state.entries = entries;
    state
}

fn entry_input(year: i32, month: i32, amount: f64) -> EntryInput {
    EntryInput {
        year,
        month,
        kind: EntryKind::Expense,
        category_id: "c_products".to_string(),
        amount,
        member_id: None,
        note: String::new(),
    }
}

fn rule_input(
    kind: EntryKind,
    category_id: &str,
    amount: f64,
    start_year: i32,
    start_month: i32,
) -> RuleInput {
    RuleInput {
        kind,
        category_id: category_id.to_string(),
        amount,
        member_id: None,
        start_year,
        start_month,
        active: true,
        note: String::new(),
    }
}

#[test]
fn add_entry_trims_note_and_rounds_amount() {
    let state = state_with(vec![]);
    let input = EntryInput {
        amount: 100.005,
        note: "  у дома ".to_string(),
        ..entry_input(2026, 11, 0.0)
    };
    let next = add_entry(state, &input);
    assert_eq!(next.entries.len(), 1);
    let e = &next.entries[0];
    assert_eq!(e.category_id, "c_products");
    assert_eq!(e.amount, 100.01);
    assert_eq!(e.note, "у дома");
    assert!(e.id.starts_with("e_"));
    assert!(!e.created_at.is_empty());
}

#[test]
fn validate_entry_input_rejects_bad_values() {
    let state = state_with(vec![]);
    assert_eq!(
        validate_entry_input(&EntryInput { amount: 0.0, ..entry_input(2026, 11, 0.0) }, &state),
        Some("Сумма должна быть больше нуля".to_string())
    );
    assert_eq!(
        validate_entry_input(&EntryInput { year: 1899, ..entry_input(0, 11, 0.0) }, &state),
        Some("Год должен быть от 1900 до 2100".to_string())
    );
    assert_eq!(
        validate_entry_input(&EntryInput { month: 13, ..entry_input(2026, 0, 0.0) }, &state),
        Some("Месяц должен быть от 1 до 12".to_string())
    );
    assert_eq!(
        validate_entry_input(
            &EntryInput { category_id: "c_ghost".to_string(), ..entry_input(2026, 11, 100.0) },
            &state
        ),
        Some("Категория не найдена".to_string())
    );
    // категория есть, но не подходит по типу записи
    assert_eq!(
        validate_entry_input(
            &EntryInput { category_id: "c_salary".to_string(), ..entry_input(2026, 11, 100.0) },
            &state
        ),
        Some("Категория не подходит по типу записи".to_string())
    );
    let long_note = "я".repeat(121);
    assert_eq!(
        validate_entry_input(&EntryInput { note: long_note, ..entry_input(2026, 11, 100.0) }, &state),
        Some("Заметка слишком длинная (максимум 120 символов)".to_string())
    );
    assert!(validate_entry_input(&entry_input(2026, 11, 100.0), &state).is_none());
}

#[test]
fn entry_requires_existing_member() {
    let state = state_with(vec![]);
    let input = EntryInput {
        member_id: Some("m_nobody".to_string()),
        ..entry_input(2026, 11, 10.0)
    };
    assert_eq!(
        validate_entry_input(&input, &state),
        Some("Такого члена семьи нет".to_string())
    );
}

#[test]
fn validate_rule_input_rejects_bad_values() {
    let state = state_with(vec![]);
    assert_eq!(
        validate_rule_input(&rule_input(EntryKind::Expense, "c_ghost", 100.0, 2026, 1), &state),
        Some("Категория не найдена".to_string())
    );
    assert_eq!(
        validate_rule_input(&rule_input(EntryKind::Expense, "c_products", 0.0, 2026, 1), &state),
        Some("Сумма должна быть больше нуля".to_string())
    );
    assert_eq!(
        validate_rule_input(&rule_input(EntryKind::Expense, "c_products", 100.0, 1899, 1), &state),
        Some("Год должен быть от 1900 до 2100".to_string())
    );
    assert_eq!(
        validate_rule_input(&rule_input(EntryKind::Expense, "c_products", 100.0, 2026, 0), &state),
        Some("Месяц должен быть от 1 до 12".to_string())
    );
    let input = RuleInput {
        member_id: Some("m_nobody".to_string()),
        ..rule_input(EntryKind::Expense, "c_products", 100.0, 2026, 1)
    };
    assert_eq!(
        validate_rule_input(&input, &state),
        Some("Такого члена семьи нет".to_string())
    );
    assert!(validate_rule_input(&rule_input(EntryKind::Income, "c_salary", 100.0, 2026, 1), &state).is_none());
}

#[test]
fn update_entry_cannot_move_generated_row_months() {
    let state = state_with(vec![BudgetEntry {
        recurring_id: Some("r1".to_string()),
        ..entry("gen:r1:2026-11", 2026, 11, EntryKind::Expense, "c_housing", 3000.0)
    }]);
    let mut patch = EntryPatch::default();
    patch.month = Some(12);
    assert_eq!(
        update_entry(state, "gen:r1:2026-11", &patch),
        Err("Год и месяц регулярной записи менять нельзя".to_string())
    );
}

#[test]
fn update_entry_validates_patch_category_and_kind() {
    let state = state_with(vec![entry("e1", 2026, 11, EntryKind::Expense, "c_products", 100.0)]);
    let mut patch = EntryPatch::default();
    patch.category_id = Some("c_ghost".to_string());
    assert_eq!(
        update_entry(state.clone(), "e1", &patch),
        Err("Категория не найдена".to_string())
    );
    let mut patch = EntryPatch::default();
    patch.category_id = Some("c_salary".to_string());
    assert_eq!(
        update_entry(state, "e1", &patch),
        Err("Категория не подходит по типу записи".to_string())
    );
}

#[test]
fn update_entry_sets_edited_only_on_real_change() {
    let base = BudgetEntry {
        recurring_id: Some("r1".to_string()),
        edited: false,
        ..entry("gen:r1:2026-11", 2026, 11, EntryKind::Expense, "c_housing", 3000.0)
    };
    let state = state_with(vec![base]);

    // правка «сам в себя» — edited не ставится
    let mut noop = EntryPatch::default();
    noop.category_id = Some("c_housing".to_string());
    let next = update_entry(state.clone(), "gen:r1:2026-11", &noop).unwrap();
    assert!(!next.entries[0].edited);

    let mut patch = EntryPatch::default();
    patch.amount = Some(3100.0);
    let next = update_entry(state, "gen:r1:2026-11", &patch).unwrap();
    assert!(next.entries[0].edited);
    assert_eq!(next.entries[0].amount, 3100.0);
}

#[test]
fn update_entry_can_unlink_member_with_null() {
    let state = state_with(vec![BudgetEntry {
        member_id: Some("m1".to_string()),
        ..entry("e1", 2026, 11, EntryKind::Expense, "c_products", 100.0)
    }]);
    let mut patch = EntryPatch::default();
    patch.member_id = Some(None);
    let next = update_entry(state, "e1", &patch).unwrap();
    assert_eq!(next.entries[0].member_id, None);
}

#[test]
fn update_missing_entry_is_error() {
    assert_eq!(
        update_entry(state_with(vec![]), "нет", &EntryPatch::default()),
        Err("Запись не найдена".to_string())
    );
    assert_eq!(
        delete_entry(state_with(vec![]), "нет"),
        Err("Запись не найдена".to_string())
    );
}

#[test]
fn delete_generated_entry_records_dismissed() {
    let state = state_with(vec![BudgetEntry {
        recurring_id: Some("r1".to_string()),
        ..entry("gen:r1:2026-11", 2026, 11, EntryKind::Expense, "c_housing", 3000.0)
    }]);
    let next = delete_entry(state, "gen:r1:2026-11").unwrap();
    assert!(next.entries.is_empty());
    assert_eq!(next.dismissed_generations, vec!["gen:r1:2026-11".to_string()]);

    // повторное удаление не плодит дублей в dismissed
    let state2 = add_entry(create_empty_state(), &entry_input(2026, 11, 5.0));
    let id = state2.entries[0].id.clone();
    let next = delete_entry(state2, &id).unwrap();
    assert!(next.dismissed_generations.is_empty());
}

#[test]
fn month_totals_sums_expense_and_income() {
    let state = state_with(vec![
        entry("e1", 2026, 11, EntryKind::Income, "c_salary", 100_000.0),
        entry("e2", 2026, 11, EntryKind::Expense, "c_products", 1_500.5),
        entry("e3", 2026, 11, EntryKind::Expense, "c_fun", 499.5),
        entry("e4", 2026, 12, EntryKind::Expense, "c_other_exp", 700.0),
    ]);
    let totals = month_totals(&state, 2026, 11);
    assert_eq!(totals.expense, 2_000.0);
    assert_eq!(totals.income, 100_000.0);

    let december = month_totals(&state, 2026, 12);
    assert_eq!(december.expense, 700.0);
    assert_eq!(december.income, 0.0);

    let empty = month_totals(&state, 2025, 1);
    assert_eq!(empty, MonthTotals::default());
}

#[test]
fn entries_for_sorted_by_created_then_category() {
    let mut a = entry("e1", 2026, 11, EntryKind::Expense, "c_products", 10.0);
    a.created_at = "2026-11-02T00:00:00.000Z".to_string();
    // категория «Развлечения» алфавитно раньше «Продуктов», но создан раньше обоих
    let b = entry("e2", 2026, 11, EntryKind::Expense, "c_fun", 20.0);
    let state = state_with(vec![
        a.clone(),
        b.clone(),
        entry("e3", 2026, 11, EntryKind::Income, "c_salary", 5.0),
    ]);
    let items = entries_for(&state, 2026, 11, EntryKind::Expense);
    assert_eq!(items.len(), 2);
    // обе created_at из хелпера одинаковые у b и… у a — 2026-11-02; b раньше
    assert_eq!(items[0].id, "e2");
    assert_eq!(items[1].id, "e1");
    // другой тип записи не попадает
    let income = entries_for(&state, 2026, 11, EntryKind::Income);
    assert_eq!(income.len(), 1);
}

#[test]
fn category_totals_sorted_descending() {
    let state = state_with(vec![
        entry("e1", 2026, 11, EntryKind::Expense, "c_products", 100.0),
        entry("e2", 2026, 11, EntryKind::Expense, "c_transport", 300.0),
        entry("e3", 2026, 11, EntryKind::Expense, "c_products", 250.0),
        entry("e4", 2026, 11, EntryKind::Income, "c_salary", 500.0),
        entry("e5", 2026, 12, EntryKind::Expense, "c_products", 999.0),
    ]);
    let totals = category_totals(&state, 2026, 11, EntryKind::Expense);
    assert_eq!(totals.len(), 2);
    assert_eq!(totals[0].category_id, "c_products");
    assert_eq!(totals[0].amount, 350.0);
    assert_eq!(totals[1].category_id, "c_transport");
    assert_eq!(totals[1].amount, 300.0);
    // другой месяц и другой тип — пустые списки
    assert!(category_totals(&state, 2026, 12, EntryKind::Income).is_empty());
    assert_eq!(category_totals(&state, 2026, 11, EntryKind::Income).len(), 1);
}

#[test]
fn trend_goes_oldest_to_newest_with_zero_gaps() {
    let state = state_with(vec![
        entry("e1", 2026, 11, EntryKind::Expense, "c_products", 100.0),
        entry("e2", 2027, 1, EntryKind::Income, "c_salary", 50.0),
        entry("e3", 2026, 9, EntryKind::Expense, "c_fun", 7.0), // вне окна
    ]);
    let points = trend(&state, 2027, 1, 3);
    assert_eq!(points.len(), 3);
    assert_eq!((points[0].year, points[0].month), (2026, 11));
    assert_eq!((points[1].year, points[1].month), (2026, 12));
    assert_eq!((points[2].year, points[2].month), (2027, 1));
    assert_eq!(points[0].expense, 100.0);
    assert_eq!(points[1].expense, 0.0);
    assert_eq!(points[1].income, 0.0);
    assert_eq!(points[2].income, 50.0);
    // переход через границу года
    let points = trend(&state, 2026, 2, 3);
    assert_eq!((points[0].year, points[0].month), (2025, 12));
    assert_eq!((points[2].year, points[2].month), (2026, 2));
}

#[test]
fn set_limit_sets_and_removes() {
    let state = create_empty_state();
    let state = set_limit(state, "c_products", 5000.0).unwrap();
    assert_eq!(limit_for(&state, "c_products"), Some(5000.0));
    assert_eq!(limit_for(&state, "c_transport"), None);

    // amount <= 0 снимает лимит
    let state = set_limit(state, "c_products", 0.0).unwrap();
    assert_eq!(limit_for(&state, "c_products"), None);
    let state = set_limit(state, "c_transport", 1000.0).unwrap();
    let state = set_limit(state, "c_transport", -10.0).unwrap();
    assert_eq!(limit_for(&state, "c_transport"), None);

    // повторная установка заменяет прежнее значение
    let state = set_limit(state, "c_fun", 300.0).unwrap();
    let state = set_limit(state, "c_fun", 450.0).unwrap();
    assert_eq!(state.budgets.len(), 1);
    assert_eq!(limit_for(&state, "c_fun"), Some(450.0));

    // чужая категория — ошибка
    assert_eq!(
        set_limit(create_empty_state(), "c_ghost", 100.0),
        Err("Категория не найдена".to_string())
    );
}

#[test]
fn empty_state_has_default_catalog() {
    let state = create_empty_state();
    assert_eq!(state.categories.len(), DEFAULT_CATEGORIES.len());
    assert_eq!(state.categories[0].id, "c_products");
    assert_eq!(state.categories[0].name, "Продукты");
    assert!(state.categories.iter().all(|c| !c.archived));
    assert_eq!(state.schema_version, SCHEMA_VERSION);
    assert!(state.budgets.is_empty());
}

#[test]
fn category_crud_and_duplicate_names() {
    let state = create_empty_state();

    // дубликат имени запрещен, регистр игнорируется
    assert_eq!(
        add_category(state.clone(), "  продукты  ", EntryKind::Expense),
        Err("Категория с таким названием уже есть".to_string())
    );
    // то же имя, но другой тип — допустимо
    let state = add_category(state, "Продукты", EntryKind::Income).unwrap();
    assert_eq!(state.categories.len(), DEFAULT_CATEGORIES.len() + 1);
    assert_eq!(state.categories.last().unwrap().name, "Продукты");
    assert_eq!(state.categories.last().unwrap().kind, EntryKind::Income);
    assert_eq!(
        add_category(state.clone(), "", EntryKind::Expense),
        Err("Категория не может быть пустой".to_string())
    );
    assert_eq!(
        add_category(state.clone(), "я".repeat(41).as_str(), EntryKind::Expense),
        Err("Категория слишком длинная (максимум 40 символов)".to_string())
    );

    let state = add_category(state, "  Кафе  ", EntryKind::Expense).unwrap();
    let new_id = state.categories.last().unwrap().id.clone();
    assert!(new_id.starts_with("cat_"));
    assert_eq!(state.categories.last().unwrap().name, "Кафе");
    // после добавления дубликат в любом регистре уже ловится
    assert!(add_category(state.clone(), "кафе", EntryKind::Expense).is_err());

    // переименование: дубликат запрещен, неизвестная категория — ошибка
    assert_eq!(
        rename_category(state.clone(), &new_id, "Продукты"),
        Err("Категория с таким названием уже есть".to_string())
    );
    assert!(rename_category(state.clone(), "cat_ghost", "Х").is_err());
    let state = rename_category(state, &new_id, "Кофейни").unwrap();
    assert_eq!(state.categories.last().unwrap().name, "Кофейни");
}

#[test]
fn archive_category_keeps_entries_and_history() {
    let state = state_with(vec![entry("e1", 2026, 11, EntryKind::Expense, "c_products", 100.0)]);
    let state = set_category_archived(state, "c_products", true).unwrap();
    assert!(state.categories.iter().find(|c| c.id == "c_products").unwrap().archived);
    // записи и суммы не тронуты
    assert_eq!(state.entries.len(), 1);
    assert_eq!(month_totals(&state, 2026, 11).expense, 100.0);
    assert_eq!(category_totals(&state, 2026, 11, EntryKind::Expense).len(), 1);

    let state = set_category_archived(state, "c_products", false).unwrap();
    assert!(!state.categories.iter().find(|c| c.id == "c_products").unwrap().archived);
    assert!(set_category_archived(create_empty_state(), "cat_ghost", true).is_err());
}

#[test]
fn materialize_is_idempotent_and_respects_start_month() {
    let mut state = create_empty_state();
    state.recurring.push(rule("r1", EntryKind::Expense, "c_housing", 3000.0, 2026, 11, true));

    // ноябрь — генерируется
    let (next, added) = materialize_month(state.clone(), 2026, 11).unwrap();
    assert_eq!(added.len(), 1);
    assert_eq!(added[0].id, "gen:r1:2026-11");
    assert_eq!(added[0].recurring_id.as_deref(), Some("r1"));
    assert_eq!(added[0].category_id, "c_housing");

    // повторная материализация того же месяца — ничего не добавляется
    let (next2, added2) = materialize_month(next.clone(), 2026, 11).unwrap();
    assert!(added2.is_empty());
    assert_eq!(next2.entries.len(), next.entries.len());

    // октябрь — правило ещё не действует
    let (_, added3) = materialize_month(state, 2026, 10).unwrap();
    assert!(added3.is_empty());

    // декабрь — генерируется, даже если ноябрь не открывали
    let (_, added4) = materialize_month(next, 2026, 12).unwrap();
    assert_eq!(added4.len(), 1);
    assert_eq!(added4[0].id, "gen:r1:2026-12");
}

#[test]
fn materialize_skips_dismissed_rows() {
    let mut state = create_empty_state();
    state.recurring.push(rule("r1", EntryKind::Income, "c_other_inc", 5000.0, 2026, 1, true));
    state.dismissed_generations.push("gen:r1:2026-11".to_string());
    let (next, added) = materialize_month(state, 2026, 11).unwrap();
    assert!(added.is_empty());
    assert!(next.entries.is_empty());

    // соседние месяцы генерируются как обычно
    let (_, added) = materialize_month(next, 2026, 12).unwrap();
    assert_eq!(added.len(), 1);
}

#[test]
fn materialize_rejects_bad_month() {
    let state = create_empty_state();
    assert!(materialize_month(state.clone(), 2026, 0).is_err());
    assert!(materialize_month(state, 1899, 5).is_err());
}

#[test]
fn backfill_generates_past_months_once() {
    let mut state = create_empty_state();
    state.recurring.push(rule("r1", EntryKind::Expense, "c_housing", 3000.0, 2026, 9, true));

    // догенерировать сентябрь–ноябрь включительно
    let (next, added) = backfill_rule(state.clone(), "r1", 2026, 11).unwrap();
    assert_eq!(added, 3);
    assert_eq!(next.entries.len(), 3);
    // month_key не дополняет месяц нулём — получается «2026-9»
    let ids: Vec<&str> = next.entries.iter().map(|e| e.id.as_str()).collect();
    assert!(ids.contains(&"gen:r1:2026-9"));
    assert!(ids.contains(&"gen:r1:2026-10"));
    assert!(ids.contains(&"gen:r1:2026-11"));

    // повторный backfill ничего не добавляет
    let (next2, added2) = backfill_rule(next.clone(), "r1", 2026, 11).unwrap();
    assert_eq!(added2, 0);
    assert_eq!(next2.entries.len(), next.entries.len());

    // backfill до месяца, предшествующего старту, ничего не создаёт
    let (_, added3) = backfill_rule(state, "r1", 2026, 8).unwrap();
    assert_eq!(added3, 0);

    assert_eq!(
        backfill_rule(create_empty_state(), "r_ghost", 2026, 11),
        Err("Регулярная операция не найдена".to_string())
    );
}

#[test]
fn backfill_respects_dismissed_and_spans_years() {
    let mut state = create_empty_state();
    state.recurring.push(rule("r1", EntryKind::Expense, "c_housing", 3000.0, 2025, 11, true));
    let (state, _) = materialize_month(state.clone(), 2026, 1).unwrap();
    let state = delete_entry(state, "gen:r1:2026-1").unwrap();

    // backfill через границу года: ноябрь 2025 … январь 2026, минус удалённая вручную строка
    let (next, added) = backfill_rule(state.clone(), "r1", 2026, 1).unwrap();
    assert_eq!(added, 2); // 2025-11 и 2025-12; январь удалён вручную
    assert_eq!(next.entries.len(), 2);
    assert_eq!(next.dismissed_generations, vec!["gen:r1:2026-1".to_string()]);
}

#[test]
fn backfill_stops_at_month_cap() {
    let mut state = create_empty_state();
    state.recurring.push(rule("r1", EntryKind::Expense, "c_housing", 100.0, 1900, 1, true));
    // правило «из 1900 года» не должно генерировать тысяч строк
    let (_, added) = backfill_rule(state, "r1", 2026, 12).unwrap();
    assert_eq!(added as usize, BACKFILL_MAX_MONTHS as usize);
}

#[test]
fn member_lifecycle_unlinks_instead_of_deleting() {
    let state = create_empty_state();
    let state = add_member(state, "Мама");
    let member_id = state.members[0].id.clone();

    let state = rename_member(state, &member_id, "Мама Л.").unwrap();
    assert_eq!(state.members[0].name, "Мама Л.");
    assert!(rename_member(state.clone(), "нет", "х").is_err());

    let state = add_entry(state, &EntryInput {
        member_id: Some(member_id.clone()),
        ..entry_input(2026, 11, 100.0)
    });
    let state = add_rule(state, &RuleInput {
        member_id: Some(member_id.clone()),
        ..rule_input(EntryKind::Expense, "c_transport", 500.0, 2026, 1)
    });

    let state = delete_member(state, &member_id).unwrap();
    assert!(state.members.is_empty());
    assert_eq!(state.entries[0].member_id, None);
    assert_eq!(state.recurring[0].member_id, None);
    assert_eq!(state.entries[0].amount, 100.0);
    assert!(delete_member(create_empty_state(), "нет").is_err());
}

#[test]
fn disable_rule_unlinks_generated_rows_but_keeps_money() {
    let mut state = create_empty_state();
    state.recurring.push(rule("r1", EntryKind::Expense, "c_housing", 3000.0, 2026, 1, true));
    let (state, _) = materialize_month(state, 2026, 11).unwrap();
    let (state, _) = materialize_month(state, 2026, 12).unwrap();

    let state = set_rule_active(state, "r1", false).unwrap();
    assert!(!state.recurring[0].active);
    assert_eq!(state.entries.len(), 2);
    assert!(state.entries.iter().all(|e| e.recurring_id.is_none()));

    // повторное включение не создаёт дубликаты: строки сохранили свои gen-id
    let state = set_rule_active(state, "r1", true).unwrap();
    let (state, added) = materialize_month(state, 2026, 11).unwrap();
    assert!(added.is_empty());
    assert_eq!(state.entries.len(), 2);
}

#[test]
fn delete_rule_unlinks_rows_and_clears_their_dismissed() {
    let mut state = create_empty_state();
    state.recurring.push(rule("r1", EntryKind::Expense, "c_housing", 3000.0, 2026, 1, true));
    let (state, _) = materialize_month(state, 2026, 11).unwrap();
    let state = delete_entry(state, "gen:r1:2026-11").unwrap();
    assert_eq!(state.dismissed_generations.len(), 1);

    let state = delete_rule(state, "r1").unwrap();
    assert!(state.recurring.is_empty());
    assert!(state.dismissed_generations.is_empty());
    // удалённая строка осталась удалённой; правило больше ничего не генерирует
    let (_, added) = materialize_month(state, 2026, 11).unwrap();
    assert!(added.is_empty());
    assert!(delete_rule(create_empty_state(), "нет").is_err());
}

#[test]
fn update_rule_keeps_generated_past_rows_untouched() {
    let mut state = create_empty_state();
    state.recurring.push(rule("r1", EntryKind::Expense, "c_housing", 3000.0, 2026, 1, true));
    let (state, _) = materialize_month(state, 2026, 11).unwrap();

    // сумма правила изменилась: старая строка НЕ переписывается
    let mut patch = RulePatch::default();
    patch.amount = Some(3200.0);
    let state = update_rule(state, "r1", &patch).unwrap();
    assert_eq!(state.recurring[0].amount, 3200.0);
    assert_eq!(state.entries[0].amount, 3000.0);
    assert!(!state.entries[0].edited);
    assert_eq!(state.entries[0].recurring_id.as_deref(), Some("r1"));

    // будущие месяцы используют новую сумму
    let (_, added) = materialize_month(state, 2026, 12).unwrap();
    assert_eq!(added.len(), 1);
    assert_eq!(added[0].amount, 3200.0);
}

#[test]
fn update_rule_unlinks_rows_out_of_new_range() {
    let mut state = create_empty_state();
    state.recurring.push(rule("r1", EntryKind::Expense, "c_housing", 3000.0, 2026, 11, true));
    let (state, _) = materialize_month(state, 2026, 11).unwrap();

    // правило переехало на 2027 год: ноябрьская строка отвязывается, но деньги остаются
    let mut patch = RulePatch::default();
    patch.start_year = Some(2027);
    let state = update_rule(state, "r1", &patch).unwrap();
    assert_eq!(state.entries.len(), 1);
    assert_eq!(state.entries[0].amount, 3000.0);
    assert_eq!(state.entries[0].recurring_id, None);
    assert_eq!(state.recurring[0].start_year, 2027);

    // теперь правило действует с 2027 — ноябрьская строка уже не «родная»
    let (_, added) = materialize_month(state, 2026, 11).unwrap();
    assert!(added.is_empty());
}

#[test]
fn update_rule_validates_fields_and_member() {
    let mut state = create_empty_state();
    state.recurring.push(rule("r1", EntryKind::Expense, "c_housing", 3000.0, 2026, 1, true));
    let mut patch = RulePatch::default();
    patch.amount = Some(0.0);
    assert_eq!(
        update_rule(state.clone(), "r1", &patch),
        Err("Сумма должна быть больше нуля".to_string())
    );
    let mut patch = RulePatch::default();
    patch.category_id = Some("c_ghost".to_string());
    assert_eq!(
        update_rule(state.clone(), "r1", &patch),
        Err("Категория не найдена".to_string())
    );
    let mut patch = RulePatch::default();
    patch.member_id = Some(Some("m_nobody".to_string()));
    assert_eq!(
        update_rule(state, "r1", &patch),
        Err("Такого члена семьи нет".to_string())
    );
    assert!(update_rule(create_empty_state(), "r_ghost", &RulePatch::default()).is_err());
}

#[test]
fn generated_entry_id_and_rule_id_roundtrip() {
    let id = generated_entry_id("r_1", 2026, 11);
    assert_eq!(id, "gen:r_1:2026-11");
    assert_eq!(familygross::state::generation_rule_id(&id).as_deref(), Some("r_1"));
    assert_eq!(familygross::state::generation_rule_id("e_1"), None);
    assert_eq!(familygross::state::generation_rule_id("gen::2026-11"), None);
}

#[test]
fn month_key_and_label() {
    assert_eq!(month_key(2026, 11), "2026-11");
    assert_eq!(month_label(2026, 11), "Ноябрь 2026");
    // 0.1 + 0.2 = 0.30000000000000004 — округление до копеек убирает «хвост»
    assert_eq!(round_money(0.1 + 0.2), 0.3);
    assert_eq!(round_money(1234.567), 1234.57);
}