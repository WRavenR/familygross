use familygross::model::MAX_NOTE;
use familygross::state::*;
use familygross::types::*;
use serde_json::json;

/// Чистый файл схемы v2: категории — каталог, записи ссылаются на них по id.
fn clean_state_json() -> serde_json::Value {
    json!({
        "schemaVersion": 2,
        "settings": { "theme": "dark" },
        "categories": [
            { "id": "c_products", "name": "Продукты", "kind": "expense", "color": "#d9705c", "archived": false },
            { "id": "c_salary", "name": "Зарплата", "kind": "income", "color": "#5b9e7b", "archived": false }
        ],
        "budgets": [
            { "categoryId": "c_products", "monthlyAmount": 20000 }
        ],
        "members": [
            { "id": "m1", "name": "Папа", "createdAt": "2026-01-01T00:00:00.000Z" }
        ],
        "entries": [
            {
                "id": "e1", "year": 2026, "month": 11, "kind": "expense",
                "categoryId": "c_products", "amount": 100.5, "memberId": "m1", "recurringId": null,
                "edited": false, "note": "у дома", "createdAt": "2026-01-01T00:00:00.000Z"
            }
        ],
        "recurring": [],
        "dismissedGenerations": []
    })
}

fn v1_rule(id: &str, category: &str, period: &str) -> serde_json::Value {
    json!({
        "id": id, "kind": "expense", "category": category, "amount": 3000.0, "period": period,
        "memberId": null, "startYear": 2026, "startMonth": 1, "active": true, "note": ""
    })
}

#[test]
fn clean_file_passes_without_repair() {
    let result = normalize_state_with_report(&clean_state_json()).unwrap();
    assert_eq!(result.report, RepairReport::default());
    assert_eq!(result.state.settings.theme, ThemeSetting::Dark);
    assert_eq!(result.state.entries.len(), 1);
    assert_eq!(result.state.entries[0].member_id.as_deref(), Some("m1"));
    assert_eq!(result.state.entries[0].category_id, "c_products");
    assert_eq!(result.state.budgets.len(), 1);
    assert_eq!(result.state.budgets[0].monthly_amount, 20000.0);
    assert_eq!(result.state.schema_version, SCHEMA_VERSION);
}

#[test]
fn migration_v1_to_v2_moves_string_categories_and_drops_periods() {
    let input = json!({
        "schemaVersion": 1,
        "settings": { "theme": "system" },
        "members": [
            { "id": "m1", "name": "Папа", "createdAt": "2026-01-01T00:00:00.000Z" }
        ],
        "entries": [
            {
                "id": "e1", "year": 2026, "month": 11, "period": "salary", "kind": "expense",
                "category": "Продукты", "amount": 100.5, "memberId": "m1", "recurringId": null,
                "edited": false, "note": "у дома", "createdAt": "2026-01-01T00:00:00.000Z"
            },
            {
                "id": "e2", "year": 2026, "month": 11, "period": "advance", "kind": "income",
                "category": "Зарплата", "amount": 50000.0, "memberId": null, "recurringId": null,
                "edited": false, "note": "", "createdAt": "2026-01-01T00:00:00.000Z"
            },
            {
                "id": "e3", "year": 2026, "month": 12, "period": "salary", "kind": "expense",
                "category": "Велосипед", "amount": 15000.0, "memberId": null, "recurringId": null,
                "edited": false, "note": "", "createdAt": "2026-01-01T00:00:00.000Z"
            }
        ],
        "recurring": [ v1_rule("r1", "Кафе", "salary") ],
        "dismissedGenerations": []
    });
    let result = normalize_state_with_report(&input).unwrap();
    assert_eq!(result.report, RepairReport::default());
    let state = result.state;
    assert_eq!(state.schema_version, SCHEMA_VERSION);

    // известные имена переиспользуют id и цвет дефолтного каталога
    let products = state.categories.iter().find(|c| c.id == "c_products").expect("каталог содержит c_products");
    assert_eq!(products.name, "Продукты");
    assert_eq!(products.color, "#d9705c");
    let salary = state.categories.iter().find(|c| c.id == "c_salary").expect("каталог содержит c_salary");
    assert_eq!(salary.color, "#5b9e7b");

    // кастомные строки стали категориями: id вида cat_mN, цвет из палитры
    let bike = state.categories.iter().find(|c| c.name == "Велосипед").expect("кастомная категория есть");
    assert!(bike.id.starts_with("cat_m"));
    assert_eq!(bike.kind, EntryKind::Expense);
    let cafe = state.categories.iter().find(|c| c.name == "Кафе").expect("категория из правила есть");
    assert!(cafe.id.starts_with("cat_m"));

    // записи целы и перепривязаны по id
    assert_eq!(state.entries.len(), 3);
    assert_eq!(state.entries[0].category_id, "c_products");
    assert_eq!(state.entries[0].amount, 100.5);
    assert_eq!(state.entries[0].member_id.as_deref(), Some("m1"));
    assert_eq!(state.entries[1].category_id, "c_salary");
    assert_eq!(state.entries[1].amount, 50000.0);
    assert_eq!(state.entries[2].category_id, bike.id);
    // правило перепривязано на категорию «Кафе»
    assert_eq!(state.recurring.len(), 1);
    assert_eq!(state.recurring[0].category_id, cafe.id);

    // период исчез из сериализованного состояния
    let text = serialize_state(&state);
    assert!(!text.contains("\"period\""));
    assert!(text.contains("\"schemaVersion\": 2"));
}

#[test]
fn migration_reuses_ids_for_same_name_within_kind() {
    // совпадение с дефолтным каталогом ищется в пределах типа записи:
    // «Прочее» (расход) и «Прочие доходы» (доход) — разные дефолтные категории
    let input = json!({
        "schemaVersion": 1,
        "members": [],
        "entries": [
            { "id": "e1", "year": 2026, "month": 1, "period": "salary", "kind": "expense",
              "category": "Прочее", "amount": 10.0 },
            { "id": "e2", "year": 2026, "month": 1, "period": "salary", "kind": "income",
              "category": "Прочие доходы", "amount": 20.0 }
        ],
        "recurring": [],
        "dismissedGenerations": []
    });
    let state = normalize_state(&input).unwrap();
    assert_eq!(state.entries[0].category_id, "c_other_exp");
    assert_eq!(state.entries[1].category_id, "c_other_inc");

    // доходное «Прочее» дефолту не совпадает — становится кастомной категорией,
    // а расходная «Прочее» остаётся общей для переиспользования
    let mut input2 = input.clone();
    input2["entries"][1]["category"] = json!("Прочее");
    let state2 = normalize_state(&input2).unwrap();
    assert_eq!(state2.entries[0].category_id, "c_other_exp");
    assert_ne!(state2.entries[1].category_id, "c_other_exp");
    let custom = state2.categories.iter().find(|c| c.id == state2.entries[1].category_id).unwrap();
    assert_eq!(custom.name, "Прочее");
    assert_eq!(custom.kind, EntryKind::Income);
}

#[test]
fn broken_records_are_dropped_and_counted() {
    let mut input = clean_state_json();
    input["entries"] = json!([
        input["entries"][0],
        { "id": "e2", "year": 2026, "month": 13, "kind": "expense", "categoryId": "c_products", "amount": 10.0 },
        { "id": "e3", "year": 2026, "month": 11, "kind": "expense", "categoryId": "", "amount": 10.0 },
        { "id": "e4", "year": 2026, "month": 11, "kind": "expense", "categoryId": "c_products", "amount": -5.0 },
        "сорок семь"
    ]);
    let result = normalize_state_with_report(&input).unwrap();
    assert_eq!(result.report.dropped_entries, 4);
    assert_eq!(result.state.entries.len(), 1);
}

#[test]
fn entry_with_unknown_category_is_dropped() {
    let mut input = clean_state_json();
    input["entries"].as_array_mut().unwrap().push(json!({
        "id": "e2", "year": 2026, "month": 11, "kind": "expense",
        "categoryId": "cat_ghost", "amount": 10.0
    }));
    input["recurring"] = json!([
        {
            "id": "r1", "kind": "income", "categoryId": "cat_ghost", "amount": 3000.0,
            "memberId": null, "startYear": 2026, "startMonth": 1, "active": true, "note": ""
        }
    ]);
    let result = normalize_state_with_report(&input).unwrap();
    assert_eq!(result.report.dropped_entries, 1);
    assert_eq!(result.report.dropped_rules, 1);
    assert_eq!(result.state.entries.len(), 1);
    assert!(result.state.recurring.is_empty());
}

#[test]
fn limit_with_unknown_category_is_dropped_and_counted() {
    let mut input = clean_state_json();
    input["budgets"] = json!([
        { "categoryId": "c_products", "monthlyAmount": 20000 },
        { "categoryId": "cat_ghost", "monthlyAmount": 5000 },
        { "categoryId": "c_salary", "monthlyAmount": 0 }
    ]);
    let result = normalize_state_with_report(&input).unwrap();
    assert_eq!(result.report.dropped_limits, 2);
    assert_eq!(result.state.budgets.len(), 1);
    assert_eq!(result.state.budgets[0].category_id, "c_products");

    // уведомление упоминает лимиты
    let notice = repair_notice(&result.report);
    assert!(notice.contains("2 битых лимитов"));
}

#[test]
fn archived_category_passes_normalization() {
    let mut input = clean_state_json();
    input["categories"][0]["archived"] = json!(true);
    let result = normalize_state_with_report(&input).unwrap();
    assert_eq!(result.report, RepairReport::default());
    assert!(result.state.categories[0].archived);
    // запись на архивную категорию остаётся
    assert_eq!(result.state.entries.len(), 1);
}

#[test]
fn category_without_color_gets_default() {
    let mut input = clean_state_json();
    input["categories"].as_array_mut().unwrap().push(json!({
        "id": "c_custom", "name": "Кафе", "kind": "expense"
    }));
    let state = normalize_state(&input).unwrap();
    let custom = state.categories.iter().find(|c| c.id == "c_custom").unwrap();
    assert_eq!(custom.color, "#8a8f98");
}

#[test]
fn duplicate_ids_keep_first_and_count() {
    let mut input = clean_state_json();
    input["entries"] = json!([
        input["entries"][0],
        {
            "id": "e1", "year": 2026, "month": 12, "kind": "expense",
            "categoryId": "c_products", "amount": 999.0
        }
    ]);
    let result = normalize_state_with_report(&input).unwrap();
    assert_eq!(result.report.duplicate_ids, 1);
    assert_eq!(result.state.entries.len(), 1);
    assert_eq!(result.state.entries[0].month, 11);
}

#[test]
fn dangling_member_references_are_unassigned() {
    let mut input = clean_state_json();
    input["entries"][0]["memberId"] = json!("m_ghost");
    input["recurring"] = json!([
        {
            "id": "r1", "kind": "expense", "categoryId": "c_products", "amount": 3000.0,
            "memberId": "m_ghost", "startYear": 2026, "startMonth": 1, "active": true, "note": ""
        }
    ]);
    let result = normalize_state_with_report(&input).unwrap();
    assert_eq!(result.report.unassigned_members, 2);
    assert_eq!(result.state.entries[0].member_id, None);
    assert_eq!(result.state.recurring[0].member_id, None);
}

#[test]
fn generated_entry_without_rule_becomes_ordinary() {
    let mut input = clean_state_json();
    input["entries"][0]["recurringId"] = json!("r_ghost");
    input["entries"][0]["edited"] = json!(true);
    let result = normalize_state_with_report(&input).unwrap();
    assert_eq!(result.state.entries[0].recurring_id, None);
    assert!(!result.state.entries[0].edited);
}

#[test]
fn inactive_rule_unlinks_its_rows() {
    let mut input = clean_state_json();
    input["recurring"] = json!([
        {
            "id": "r1", "kind": "expense", "categoryId": "c_products", "amount": 3000.0,
            "memberId": null, "startYear": 2026, "startMonth": 1, "active": false, "note": ""
        }
    ]);
    input["entries"][0]["recurringId"] = json!("r1");
    let result = normalize_state_with_report(&input).unwrap();
    assert_eq!(result.state.entries[0].recurring_id, None);
}

#[test]
fn long_note_is_clamped_not_dropped() {
    let mut input = clean_state_json();
    let long = "я".repeat(300);
    input["entries"][0]["note"] = json!(long);
    let result = normalize_state_with_report(&input).unwrap();
    assert_eq!(result.state.entries.len(), 1);
    assert_eq!(result.state.entries[0].note.chars().count(), MAX_NOTE);
}

#[test]
fn dismissed_rows_of_unknown_rules_are_cleaned() {
    let mut input = clean_state_json();
    input["dismissedGenerations"] = json!([
        "gen:r1:2026-11",
        "gen:ghost:2026-11",
        "e_ordinary",
        42
    ]);
    let result = normalize_state_with_report(&input).unwrap();
    assert!(result.state.dismissed_generations.is_empty());

    input["recurring"] = json!([
        {
            "id": "r1", "kind": "expense", "categoryId": "c_products", "amount": 3000.0,
            "memberId": null, "startYear": 2026, "startMonth": 1, "active": true, "note": ""
        }
    ]);
    let result = normalize_state_with_report(&input).unwrap();
    assert_eq!(result.state.dismissed_generations, vec!["gen:r1:2026-11".to_string()]);
}

#[test]
fn theme_outside_list_falls_back_to_system() {
    let mut input = clean_state_json();
    input["settings"]["theme"] = json!("neon");
    let result = normalize_state_with_report(&input).unwrap();
    assert_eq!(result.state.settings.theme, ThemeSetting::System);
}

#[test]
fn future_schema_version_is_an_error() {
    let mut input = clean_state_json();
    input["schemaVersion"] = json!(SCHEMA_VERSION + 1);
    assert_eq!(
        normalize_state_with_report(&input).unwrap_err(),
        "Файл данных создан более новой версией программы"
    );
}

#[test]
fn missing_lists_are_an_error() {
    // v2 без каталога категорий — ошибка
    let mut input = clean_state_json();
    input.as_object_mut().unwrap().remove("categories");
    assert!(normalize_state_with_report(&input).is_err());
    // v1 без списков — ошибка
    let input = json!({ "schemaVersion": 1 });
    assert!(normalize_state_with_report(&input).is_err());
    assert!(normalize_state_with_report(&json!("строка")).is_err());
}

#[test]
fn repair_notice_lists_only_nonzero_parts() {
    let report = RepairReport {
        dropped_entries: 2,
        ..RepairReport::default()
    };
    let notice = repair_notice(&report);
    assert!(notice.contains("2 битых записей"));
    assert!(!notice.contains("битых членов семьи"));
    assert!(!notice.contains("битых лимитов"));
    assert_eq!(repair_notice(&RepairReport::default()), "");
}

#[test]
fn serialization_roundtrip() {
    let original = normalize_state(&clean_state_json()).unwrap();
    let text = serialize_state(&original);
    let reparsed: serde_json::Value = serde_json::from_str(&text).unwrap();
    let again = normalize_state_with_report(&reparsed).unwrap();
    assert_eq!(again.state, original);
    assert_eq!(again.report, RepairReport::default());
}