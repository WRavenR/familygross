use serde_json::Value;

use crate::model::*;
use crate::types::*;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct RepairReport {
    pub dropped_entries: usize,
    pub dropped_members: usize,
    pub dropped_rules: usize,
    pub dropped_limits: usize,
    pub duplicate_ids: usize,
    pub unassigned_members: usize,
}

#[derive(Clone, Debug)]
pub struct NormalizedResult {
    pub state: State,
    pub report: RepairReport,
}

pub fn repair_notice(report: &RepairReport) -> String {
    let mut parts: Vec<String> = Vec::new();
    if report.dropped_entries > 0 {
        parts.push(format!("{} битых записей", report.dropped_entries));
    }
    if report.dropped_rules > 0 {
        parts.push(format!("{} битых регулярных операций", report.dropped_rules));
    }
    if report.dropped_limits > 0 {
        parts.push(format!("{} битых лимитов", report.dropped_limits));
    }
    if report.dropped_members > 0 {
        parts.push(format!("{} битых членов семьи", report.dropped_members));
    }
    if report.duplicate_ids > 0 {
        parts.push(format!("{} повторяющихся id", report.duplicate_ids));
    }
    if report.unassigned_members > 0 {
        parts.push(format!(
            "{} ссылок на несуществующих членов",
            report.unassigned_members
        ));
    }
    if parts.is_empty() {
        return String::new();
    }
    format!(
        "Файл данных был почищен при загрузке: убрано {}. \
Оригинал сохранён в копии budget.json.repaired — её правки можно восстановить вручную.",
        parts.join(", ")
    )
}

fn as_str(value: Option<&Value>) -> Option<&str> {
    value.and_then(Value::as_str)
}

/// Заметки обрезаются, а не выбрасываются: длинная заметка не должна удалять строку с деньгами.
fn clamp_note(value: Option<&str>) -> String {
    let note = value.unwrap_or("").trim().to_string();
    if note.chars().count() > MAX_NOTE {
        note.chars().take(MAX_NOTE).collect()
    } else {
        note
    }
}

/// Целое число из JSON-поля: дроби и числа вне диапазона i32 не проходят.
fn int_field(value: &Value, key: &str) -> Option<i32> {
    let number = value.get(key)?.as_f64()?;
    if !number.is_finite() || number.fract() != 0.0 {
        return None;
    }
    if number < i32::MIN as f64 || number > i32::MAX as f64 {
        return None;
    }
    Some(number as i32)
}

fn amount_field(value: &Value) -> Option<f64> {
    let amount = value.get("amount")?.as_f64()?;
    if !amount.is_finite() || amount <= 0.0 || amount > MAX_AMOUNT {
        return None;
    }
    Some(amount)
}

fn kind_field(value: &Value) -> Option<EntryKind> {
    match as_str(value.get("kind")) {
        Some("expense") => Some(EntryKind::Expense),
        Some("income") => Some(EntryKind::Income),
        _ => None,
    }
}

fn coerce_member(value: &Value) -> Option<FamilyMember> {
    let id = value.get("id")?.as_str()?;
    if id.is_empty() {
        return None;
    }
    let name = value.get("name")?.as_str()?.trim().to_string();
    if name.is_empty() {
        return None;
    }
    Some(FamilyMember {
        id: id.to_string(),
        name,
        created_at: as_str(value.get("createdAt")).unwrap_or("").to_string(),
    })
}

fn coerce_category(value: &Value) -> Option<Category> {
    let id = value.get("id")?.as_str()?;
    if id.is_empty() {
        return None;
    }
    let name = value.get("name")?.as_str()?.trim().to_string();
    if name.is_empty() {
        return None;
    }
    let kind = kind_field(value)?;
    let color = match as_str(value.get("color")) {
        Some(color) if !color.trim().is_empty() => color.trim().to_string(),
        _ => "#8a8f98".to_string(),
    };
    Some(Category {
        id: id.to_string(),
        name,
        kind,
        color,
        archived: value.get("archived") == Some(&Value::Bool(true)),
    })
}

fn coerce_limit(value: &Value) -> Option<BudgetLimit> {
    let category_id = value.get("categoryId")?.as_str()?;
    if category_id.is_empty() {
        return None;
    }
    let monthly_amount = value.get("monthlyAmount")?.as_f64()?;
    if !monthly_amount.is_finite() || monthly_amount <= 0.0 || monthly_amount > MAX_AMOUNT {
        return None;
    }
    Some(BudgetLimit {
        category_id: category_id.to_string(),
        monthly_amount,
    })
}

/// Запись схемы v2: категория — ссылка на каталог.
fn coerce_entry_v2(value: &Value) -> Option<BudgetEntry> {
    let id = value.get("id")?.as_str()?;
    if id.is_empty() {
        return None;
    }
    let year = {
        let y = int_field(value, "year")?;
        if validate_year(y).is_some() {
            return None;
        }
        y
    };
    let month = {
        let m = int_field(value, "month")?;
        if validate_month(m).is_some() {
            return None;
        }
        m
    };
    let amount = round_money(amount_field(value)?);
    let kind = kind_field(value)?;
    let category_id = value.get("categoryId")?.as_str()?;
    if category_id.is_empty() {
        return None;
    }
    Some(BudgetEntry {
        id: id.to_string(),
        year,
        month,
        kind,
        category_id: category_id.to_string(),
        amount,
        member_id: as_str(value.get("memberId")).map(String::from),
        recurring_id: as_str(value.get("recurringId")).map(String::from),
        edited: value.get("edited") == Some(&Value::Bool(true)),
        note: clamp_note(as_str(value.get("note"))),
        created_at: as_str(value.get("createdAt")).unwrap_or("").to_string(),
    })
}

fn coerce_rule_v2(value: &Value) -> Option<RecurringRule> {
    let id = value.get("id")?.as_str()?;
    if id.is_empty() {
        return None;
    }
    let amount = round_money(amount_field(value)?);
    let start_year = {
        let y = int_field(value, "startYear")?;
        if validate_year(y).is_some() {
            return None;
        }
        y
    };
    let start_month = {
        let m = int_field(value, "startMonth")?;
        if validate_month(m).is_some() {
            return None;
        }
        m
    };
    let kind = kind_field(value)?;
    let category_id = value.get("categoryId")?.as_str()?;
    if category_id.is_empty() {
        return None;
    }
    Some(RecurringRule {
        id: id.to_string(),
        kind,
        category_id: category_id.to_string(),
        amount,
        member_id: as_str(value.get("memberId")).map(String::from),
        start_year,
        start_month,
        active: value.get("active") == Some(&Value::Bool(true)),
        note: clamp_note(as_str(value.get("note"))),
        created_at: as_str(value.get("createdAt")).unwrap_or("").to_string(),
    })
}

/// Сборка каталога категорий при миграции со схемы v1 (категория — свободная строка).
/// Совпадения по имени с готовым каталогом переиспользуют его id и цвет.
#[derive(Default)]
struct Migrator {
    categories: Vec<Category>,
    map: std::collections::HashMap<(EntryKind, String), String>,
}

impl Migrator {
    fn id_for(&mut self, kind: EntryKind, category: &str) -> Option<String> {
        let trimmed = category.trim();
        if trimmed.is_empty() {
            return None;
        }
        let key = (kind, trimmed.to_lowercase());
        if let Some(id) = self.map.get(&key) {
            return Some(id.clone());
        }
        let default = DEFAULT_CATEGORIES
            .iter()
            .find(|(_, name, k, _)| *k == kind && name.to_lowercase() == trimmed.to_lowercase());
        let (id, name, color) = match default {
            Some((id, name, _, color)) => ((*id).to_string(), (*name).to_string(), (*color).to_string()),
            None => {
                let id = format!("cat_m{}", self.categories.len() + 1);
                let color =
                    CATEGORY_PALETTE[self.categories.len() % CATEGORY_PALETTE.len()].to_string();
                (id, trimmed.to_string(), color)
            }
        };
        if !self.categories.iter().any(|item| item.id == id) {
            self.categories.push(Category {
                id: id.clone(),
                name,
                kind,
                color,
                archived: false,
            });
        }
        self.map.insert(key, id.clone());
        Some(id)
    }
}

/// Запись схемы v1: категория — строка, period игнорируется (отказа от ЗП/Аванс).
fn coerce_entry_v1(value: &Value, migrator: &mut Migrator) -> Option<BudgetEntry> {
    let id = value.get("id")?.as_str()?;
    if id.is_empty() {
        return None;
    }
    let year = {
        let y = int_field(value, "year")?;
        if validate_year(y).is_some() {
            return None;
        }
        y
    };
    let month = {
        let m = int_field(value, "month")?;
        if validate_month(m).is_some() {
            return None;
        }
        m
    };
    let amount = round_money(amount_field(value)?);
    let kind = kind_field(value)?;
    let category = value.get("category")?.as_str()?;
    let category_id = migrator.id_for(kind, category)?;
    Some(BudgetEntry {
        id: id.to_string(),
        year,
        month,
        kind,
        category_id,
        amount,
        member_id: as_str(value.get("memberId")).map(String::from),
        recurring_id: as_str(value.get("recurringId")).map(String::from),
        edited: value.get("edited") == Some(&Value::Bool(true)),
        note: clamp_note(as_str(value.get("note"))),
        created_at: as_str(value.get("createdAt")).unwrap_or("").to_string(),
    })
}

fn coerce_rule_v1(value: &Value, migrator: &mut Migrator) -> Option<RecurringRule> {
    let id = value.get("id")?.as_str()?;
    if id.is_empty() {
        return None;
    }
    let amount = round_money(amount_field(value)?);
    let start_year = {
        let y = int_field(value, "startYear")?;
        if validate_year(y).is_some() {
            return None;
        }
        y
    };
    let start_month = {
        let m = int_field(value, "startMonth")?;
        if validate_month(m).is_some() {
            return None;
        }
        m
    };
    let kind = kind_field(value)?;
    let category = value.get("category")?.as_str()?;
    let category_id = migrator.id_for(kind, category)?;
    Some(RecurringRule {
        id: id.to_string(),
        kind,
        category_id,
        amount,
        member_id: as_str(value.get("memberId")).map(String::from),
        start_year,
        start_month,
        active: value.get("active") == Some(&Value::Bool(true)),
        note: clamp_note(as_str(value.get("note"))),
        created_at: as_str(value.get("createdAt")).unwrap_or("").to_string(),
    })
}

/// Сохраняет первую запись с данным id; повторные id считаются в отчёте.
fn dedupe_by_id<T, F, I>(items: I, mut id_of: F, report: &mut RepairReport) -> Vec<T>
where
    T: Sized,
    F: FnMut(&T) -> &str,
    I: IntoIterator<Item = Option<T>>,
{
    let mut result: Vec<T> = Vec::new();
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    for item in items.into_iter().flatten() {
        let id = id_of(&item).to_string();
        if seen.contains(&id) {
            report.duplicate_ids += 1;
            continue;
        }
        seen.insert(id);
        result.push(item);
    }
    result
}

/// `gen:<ruleId>:<year>-<month>` -> `<ruleId>`; для всего остального — null.
pub fn generation_rule_id(entry_id: &str) -> Option<String> {
    let rest = entry_id.strip_prefix("gen:")?;
    let separator = rest.rfind(':')?;
    if separator == 0 {
        return None;
    }
    rest.get(..separator).map(String::from)
}

/// Чинит состояние, прочитанное с диска: мигрирует файлы со схемы v1 (строковые категории,
/// периоды ЗП/Аванс), выбрасывает битые записи, дубликаты id, ссылки на несуществующих
/// членов и категории, отвязывает сгенерированные записи без правила.
pub fn normalize_state_with_report(input: &Value) -> Result<NormalizedResult, String> {
    let raw = input
        .as_object()
        .ok_or_else(|| "Файл данных повреждён: ожидался объект".to_string())?;

    let version = raw.get("schemaVersion").and_then(Value::as_i64).unwrap_or(1);
    if version > SCHEMA_VERSION {
        return Err("Файл данных создан более новой версией программы".to_string());
    }
    for key in ["members", "entries", "recurring"] {
        if !raw.get(key).map(|v| v.is_array()).unwrap_or(false) {
            return Err(
                "Файл данных повреждён: отсутствуют списки членов семьи, записей или регулярных операций"
                    .to_string(),
            );
        }
    }

    let mut report = RepairReport::default();

    let raw_members = raw["members"].as_array().unwrap();
    let raw_entries = raw["entries"].as_array().unwrap();
    let raw_recurring = raw["recurring"].as_array().unwrap();

    let mut migrator = Migrator::default();
    let categories: Vec<Category>;
    let mut entries: Vec<BudgetEntry>;
    let mut recurring: Vec<RecurringRule>;
    let mut budgets: Vec<BudgetLimit> = Vec::new();

    if version < 2 {
        // Миграция v1 -> v2: строковые категории уезжают в каталог, периоды отбрасываются.
        entries = dedupe_by_id(
            raw_entries.iter().map(|value| coerce_entry_v1(value, &mut migrator)),
            |entry: &BudgetEntry| entry.id.as_str(),
            &mut report,
        );
        recurring = dedupe_by_id(
            raw_recurring.iter().map(|value| coerce_rule_v1(value, &mut migrator)),
            |rule: &RecurringRule| rule.id.as_str(),
            &mut report,
        );
        categories = migrator.categories.clone();
    } else {
        let raw_categories = raw
            .get("categories")
            .and_then(Value::as_array)
            .ok_or_else(|| {
                "Файл данных повреждён: отсутствует список категорий".to_string()
            })?;
        categories = dedupe_by_id(
            raw_categories.iter().map(coerce_category),
            |category: &Category| category.id.as_str(),
            &mut report,
        );
        entries = dedupe_by_id(
            raw_entries.iter().map(coerce_entry_v2),
            |entry: &BudgetEntry| entry.id.as_str(),
            &mut report,
        );
        recurring = dedupe_by_id(
            raw_recurring.iter().map(coerce_rule_v2),
            |rule: &RecurringRule| rule.id.as_str(),
            &mut report,
        );
        if let Some(raw_budgets) = raw.get("budgets").and_then(Value::as_array) {
            budgets = dedupe_by_id(
                raw_budgets.iter().map(coerce_limit),
                |limit: &BudgetLimit| limit.category_id.as_str(),
                &mut report,
            );
        }
    }

    let raw_budgets_len = raw
        .get("budgets")
        .and_then(Value::as_array)
        .map(|items| items.len())
        .unwrap_or(0);

    // Категории, на которые ссылаются записи и правила, обязаны существовать.
    let category_ids: std::collections::HashSet<&str> =
        categories.iter().map(|category| category.id.as_str()).collect();
    entries.retain(|entry| category_ids.contains(entry.category_id.as_str()));
    recurring.retain(|rule| category_ids.contains(rule.category_id.as_str()));
    budgets.retain(|limit| category_ids.contains(limit.category_id.as_str()));

    report.dropped_entries = raw_entries.len() - entries.len();
    report.dropped_rules = raw_recurring.len() - recurring.len();
    report.dropped_limits = raw_budgets_len - budgets.len();

    let members = dedupe_by_id(
        raw_members.iter().map(coerce_member),
        |member: &FamilyMember| member.id.as_str(),
        &mut report,
    );
    let member_ids: std::collections::HashSet<&str> =
        members.iter().map(|member| member.id.as_str()).collect();

    let mut rule_ids: std::collections::HashSet<String> = std::collections::HashSet::new();
    for rule in &recurring {
        rule_ids.insert(rule.id.clone());
    }
    for rule in &mut recurring {
        if let Some(member_id) = &rule.member_id {
            if !member_ids.contains(member_id.as_str()) {
                report.unassigned_members += 1;
                rule.member_id = None;
            }
        }
    }

    for entry in &mut entries {
        if let Some(member_id) = &entry.member_id {
            if !member_ids.contains(member_id.as_str()) {
                report.unassigned_members += 1;
                entry.member_id = None;
            }
        }
        if let Some(recurring_id) = &entry.recurring_id {
            if !rule_ids.contains(recurring_id.as_str()) {
                entry.recurring_id = None;
                entry.edited = false;
            }
        }
    }

    let theme = raw
        .get("settings")
        .and_then(|settings| settings.get("theme"))
        .and_then(Value::as_str);
    let theme = match theme {
        Some("light") => ThemeSetting::Light,
        Some("dark") => ThemeSetting::Dark,
        _ => ThemeSetting::System,
    };

    let dismissed_generations: Vec<String> = raw
        .get("dismissedGenerations")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .filter(|id| {
                    generation_rule_id(id)
                        .map(|rule_id| rule_ids.contains(rule_id.as_str()))
                        .unwrap_or(false)
                })
                .map(String::from)
                .collect()
        })
        .unwrap_or_default();

    let state = unlink_generated_entries_from_unclaimed_rules(State {
        schema_version: SCHEMA_VERSION,
        settings: Settings { theme },
        categories,
        budgets,
        members,
        entries,
        recurring,
        dismissed_generations,
    });
    Ok(NormalizedResult { state, report })
}

pub fn normalize_state(input: &Value) -> Result<State, String> {
    Ok(normalize_state_with_report(input)?.state)
}

pub fn serialize_state(state: &State) -> String {
    serde_json::to_string_pretty(state).expect("состояние сериализуется")
}