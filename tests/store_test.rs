mod common;

use common::{cleanup, temp_dir};
use familygross::model::*;
use familygross::store::{entries_csv, Store};
use familygross::types::*;

#[test]
fn first_run_without_file_is_empty() {
    let dir = temp_dir("first-run");
    let store = Store::new(&dir);
    let result = store.load().unwrap();
    assert_eq!(result.state, create_empty_state());
    assert_eq!(result.notice, None);
    cleanup(&dir);
}

#[test]
fn save_load_roundtrip() {
    let dir = temp_dir("roundtrip");
    let store = Store::new(&dir);
    let state = add_entry(create_empty_state(), &EntryInput {
        year: 2026,
        month: 11,
        kind: EntryKind::Expense,
        category_id: "c_products".to_string(),
        amount: 1234.56,
        member_id: None,
        note: "ежедневный".to_string(),
    });
    store.save(&state).unwrap();
    let loaded = store.load().unwrap();
    assert_eq!(loaded.notice, None);
    assert_eq!(loaded.state, state);
    cleanup(&dir);
}

#[test]
fn save_leaves_no_temp_files() {
    let dir = temp_dir("atomic");
    let store = Store::new(&dir);
    store.save(&create_empty_state()).unwrap();
    let leftovers: Vec<_> = std::fs::read_dir(&dir)
        .unwrap()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_name().to_string_lossy().contains(".tmp"))
        .collect();
    assert!(leftovers.is_empty());
    cleanup(&dir);
}

#[test]
fn corrupt_json_is_quarantined_and_read_as_empty() {
    let dir = temp_dir("corrupt");
    let store = Store::new(&dir);
    std::fs::write(store.file_path(), "{ это не json").unwrap();
    let result = store.load().unwrap();
    assert_eq!(result.state, create_empty_state());
    let notice = result.notice.expect("уведомление есть");
    assert!(notice.contains("budget.json.corrupt"));
    let backups: Vec<_> = std::fs::read_dir(&dir)
        .unwrap()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_name().to_string_lossy().starts_with("budget.json.corrupt-"))
        .collect();
    assert_eq!(backups.len(), 1);
    assert_eq!(std::fs::read_to_string(backups[0].path()).unwrap(), "{ это не json");
    cleanup(&dir);
}

#[test]
fn repaired_file_keeps_copy_and_notice() {
    let dir = temp_dir("repaired");
    let store = Store::new(&dir);
    // файл схемы v1 с битой записью: год вне диапазона
    let broken = serde_json::json!({
        "schemaVersion": 1,
        "settings": { "theme": "system" },
        "members": [],
        "entries": [
            { "id": "e1", "year": 2026, "month": 11, "period": "salary", "kind": "expense",
              "category": "Продукты", "amount": 100.0, "memberId": null, "recurringId": null,
              "edited": false, "note": "", "createdAt": "2026-01-01T00:00:00.000Z" },
            { "id": "e2", "year": 3000, "month": 11, "period": "salary", "kind": "expense",
              "category": "Битая", "amount": 100.0, "memberId": null, "recurringId": null,
              "edited": false, "note": "", "createdAt": "2026-01-01T00:00:00.000Z" }
        ],
        "recurring": [],
        "dismissedGenerations": []
    });
    std::fs::write(store.file_path(), serde_json::to_string(&broken).unwrap()).unwrap();
    let result = store.load().unwrap();
    // v1-запись мигрирует, битая выбрасывается
    assert_eq!(result.state.entries.len(), 1);
    assert_eq!(result.state.entries[0].category_id, "c_products");
    let notice = result.notice.expect("уведомление о починке есть");
    assert!(notice.contains("1 битых записей"));
    let backups: Vec<_> = std::fs::read_dir(&dir)
        .unwrap()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_name().to_string_lossy().starts_with("budget.json.repaired-"))
        .collect();
    assert_eq!(backups.len(), 1);
    cleanup(&dir);
}

#[test]
fn v1_file_is_migrated_on_load_and_saved_as_v2() {
    let dir = temp_dir("migrate-load");
    let store = Store::new(&dir);
    let old = serde_json::json!({
        "schemaVersion": 1,
        "settings": { "theme": "dark" },
        "members": [],
        "entries": [
            { "id": "e1", "year": 2026, "month": 11, "period": "salary", "kind": "expense",
              "category": "Продукты", "amount": 100.0, "memberId": null, "recurringId": null,
              "edited": false, "note": "", "createdAt": "2026-01-01T00:00:00.000Z" }
        ],
        "recurring": [],
        "dismissedGenerations": []
    });
    std::fs::write(store.file_path(), serde_json::to_string(&old).unwrap()).unwrap();
    let loaded = store.load().unwrap();
    assert_eq!(loaded.notice, None);
    assert_eq!(loaded.state.schema_version, SCHEMA_VERSION);
    assert_eq!(loaded.state.entries[0].category_id, "c_products");

    // после сохранения файл уже v2 и перечитывается без миграции
    store.save(&loaded.state).unwrap();
    let again = store.load().unwrap();
    assert_eq!(again.notice, None);
    assert_eq!(again.state, loaded.state);
    cleanup(&dir);
}

#[test]
fn future_version_file_fails_load() {
    let dir = temp_dir("future");
    let store = Store::new(&dir);
    let future = serde_json::json!({
        "schemaVersion": 99,
        "settings": { "theme": "system" },
        "members": [], "entries": [], "recurring": [], "dismissedGenerations": []
    });
    std::fs::write(store.file_path(), serde_json::to_string(&future).unwrap()).unwrap();
    assert!(store.load().is_err());
    cleanup(&dir);
}

#[test]
fn recurring_rule_survives_restart() {
    let dir = temp_dir("restart");
    let store = Store::new(&dir);
    let state = add_rule(create_empty_state(), &RuleInput {
        kind: EntryKind::Income,
        category_id: "c_other_inc".to_string(),
        amount: 15_000.0,
        member_id: None,
        start_year: 2026,
        start_month: 1,
        active: true,
        note: String::new(),
    });
    let (state, _) = materialize_month(state, 2026, 11).unwrap();
    store.save(&state).unwrap();

    let loaded = store.load().unwrap();
    assert_eq!(loaded.state, state);
    assert_eq!(loaded.state.entries[0].recurring_id.as_deref(), Some(loaded.state.recurring[0].id.as_str()));
    cleanup(&dir);
}

#[test]
fn create_backup_without_file_is_error() {
    let dir = temp_dir("backup-empty");
    let store = Store::new(&dir);
    assert_eq!(
        store.create_backup(),
        Err("Нет файла данных для копии".to_string())
    );
    cleanup(&dir);
}

#[test]
fn create_backup_copies_file_and_prunes_to_ten() {
    let dir = temp_dir("backup");
    let store = Store::new(&dir);
    store.save(&create_empty_state()).unwrap();

    // 12 старых копий с гарантированным порядком имён
    let backups = dir.join("backups");
    std::fs::create_dir_all(&backups).unwrap();
    for i in 1..=12 {
        std::fs::write(backups.join(format!("budget-{i:04}.json")), "старая копия").unwrap();
    }

    let target = store.create_backup().unwrap();
    assert!(target.starts_with(&backups));
    let name = target.file_name().unwrap().to_string_lossy().to_string();
    assert!(name.starts_with("budget-") && name.ends_with(".json"));
    assert_eq!(
        std::fs::read_to_string(&target).unwrap(),
        familygross::state::serialize_state(&create_empty_state())
    );

    // всего стало 13, остались newest 10: две старые удалены
    let files: Vec<String> = std::fs::read_dir(&backups)
        .unwrap()
        .filter_map(|e| e.ok())
        .map(|e| e.file_name().to_string_lossy().to_string())
        .collect();
    assert_eq!(files.len(), 10);
    assert!(files.contains(&name));
    assert!(!files.contains(&"budget-0001.json".to_string()));
    assert!(!files.contains(&"budget-0002.json".to_string()));
    assert!(files.contains(&"budget-0012.json".to_string()));
    cleanup(&dir);
}



#[test]
fn entries_csv_has_bom_header_and_quotes() {
    let state = familygross::model::add_entry(create_empty_state(), &EntryInput {
        year: 2026,
        month: 11,
        kind: EntryKind::Expense,
        category_id: "c_products".to_string(),
        amount: 1234.5,
        member_id: None,
        note: "мыл;машину \"внимательно\"".to_string(),
    });
    let csv = entries_csv(&state);
    assert!(csv.starts_with('\u{feff}'), "CSV начинается с BOM");
    let mut lines = csv.lines();
    assert_eq!(lines.next().unwrap(), "\u{feff}Дата;Категория;Тип;Сумма;Кто;Заметка");
    let row = lines.next().unwrap();
    assert!(row.contains("2026-11"));
    assert!(row.contains("Продукты"));
    assert!(row.contains("Расход"));
    assert!(row.contains("1234.50"));
    // кавычки по правилам CSV: поле с ';' и '"' обёрнуто, внутренние кавычки удвоены
    assert!(row.contains("\"мыл;машину \"\"внимательно\"\"\""), "кавычивание: {row}");
    assert!(lines.next().is_none());
}

#[test]
fn export_data_writes_json_and_csv_to_env_dir() {
    // FAMILY_GROSS_EXPORT_DIR только абсолютный; относительный путь — ошибка
    std::env::set_var("FAMILY_GROSS_EXPORT_DIR", "relative-dir");
    let dir = temp_dir("export");
    let store = Store::new(&dir);
    assert_eq!(
        store.export_data(&create_empty_state()),
        Err("FAMILY_GROSS_EXPORT_DIR должен быть абсолютным путём".to_string())
    );

    std::env::set_var("FAMILY_GROSS_EXPORT_DIR", dir.to_str().unwrap());
    let state = add_entry(create_empty_state(), &EntryInput {
        year: 2026,
        month: 11,
        kind: EntryKind::Income,
        category_id: "c_salary".to_string(),
        amount: 70_000.0,
        member_id: None,
        note: String::new(),
    });
    let export_dir = store.export_data(&state).unwrap();
    assert_eq!(export_dir, dir);
    let mut json_path = None;
    let mut csv_path = None;
    for entry in std::fs::read_dir(&dir).unwrap() {
        let name = entry.unwrap().file_name().to_string_lossy().to_string();
        if name.ends_with(".json") {
            json_path = Some(dir.join(&name));
        }
        if name.ends_with(".csv") {
            csv_path = Some(dir.join(&name));
        }
    }
    let json_path = json_path.expect("JSON-экспорт записан");
    let csv_path = csv_path.expect("CSV-экспорт записан");
    assert!(json_path.to_string_lossy().contains("budget-export-"));

    let reparsed: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&json_path).unwrap()).unwrap();
    assert_eq!(reparsed["schemaVersion"], SCHEMA_VERSION);
    assert_eq!(reparsed["entries"].as_array().unwrap().len(), 1);

    let csv = std::fs::read_to_string(&csv_path).unwrap();
    assert!(csv.starts_with('\u{feff}'));
    assert!(csv.contains("Дата;Категория;Тип;Сумма;Кто;Заметка"));
    assert!(csv.contains("Зарплата"));

    std::env::remove_var("FAMILY_GROSS_EXPORT_DIR");
    cleanup(&dir);
}

#[test]
fn data_dir_requires_absolute_env_path() {
    std::env::set_var("FAMILY_GROSS_DATA_DIR", "relative-dir");
    assert_eq!(
        familygross::store::data_dir(),
        Err("FAMILY_GROSS_DATA_DIR должен быть абсолютным путём".to_string())
    );
    let dir = temp_dir("data-dir");
    std::env::set_var("FAMILY_GROSS_DATA_DIR", dir.to_str().unwrap());
    assert_eq!(familygross::store::data_dir().unwrap(), dir);
    std::env::remove_var("FAMILY_GROSS_DATA_DIR");
    cleanup(&dir);
}