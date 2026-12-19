// Не все тестовые бинарники используют все хелперы — это нормально.
#![allow(dead_code)]

use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};

static DIR_COUNTER: AtomicUsize = AtomicUsize::new(0);

/// Уникальный временный каталог для одного теста; удаляется в конце прогона.
pub fn temp_dir(name: &str) -> PathBuf {
    let seq = DIR_COUNTER.fetch_add(1, Ordering::Relaxed);
    let dir = std::env::temp_dir().join(format!(
        "fg-rs-test-{}-{}-{}",
        std::process::id(),
        name,
        seq
    ));
    std::fs::create_dir_all(&dir).expect("каталог создаётся");
    dir
}

pub fn cleanup(dir: &PathBuf) {
    let _ = std::fs::remove_dir_all(dir);
}

use familygross::types::*;

/// Тестовая запись схемы v2: категория — ссылка на каталог.
pub fn entry(
    id: &str,
    year: i32,
    month: i32,
    kind: EntryKind,
    category_id: &str,
    amount: f64,
) -> BudgetEntry {
    BudgetEntry {
        id: id.to_string(),
        year,
        month,
        kind,
        category_id: category_id.to_string(),
        amount,
        member_id: None,
        recurring_id: None,
        edited: false,
        note: String::new(),
        created_at: "2026-01-01T00:00:00.000Z".to_string(),
    }
}

/// Тестовое правило схемы v2.
pub fn rule(
    id: &str,
    kind: EntryKind,
    category_id: &str,
    amount: f64,
    start_year: i32,
    start_month: i32,
    active: bool,
) -> RecurringRule {
    RecurringRule {
        id: id.to_string(),
        kind,
        category_id: category_id.to_string(),
        amount,
        member_id: None,
        start_year,
        start_month,
        active,
        note: String::new(),
        created_at: "2026-01-01T00:00:00.000Z".to_string(),
    }
}