use crate::types::*;
use crate::util::{new_id, now_iso};

pub const MIN_YEAR: i32 = 1900;
pub const MAX_YEAR: i32 = 2100;
pub const MAX_AMOUNT: f64 = 1_000_000_000.0;
pub const MAX_NOTE: usize = 120;

/// Потолок месяцев при догенерации регулярных строк (защита от «правила из 1900 года»).
pub const BACKFILL_MAX_MONTHS: i32 = 360;

pub const MONTHS_RU: [&str; 12] = [
    "Январь",
    "Февраль",
    "Март",
    "Апрель",
    "Май",
    "Июнь",
    "Июль",
    "Август",
    "Сентябрь",
    "Октябрь",
    "Ноябрь",
    "Декабрь",
];

/// Палитра для новых категорий (по кругу).
pub const CATEGORY_PALETTE: [&str; 8] = [
    "#d9705c", "#7a9cc6", "#e0b64f", "#7fb069", "#c77dae", "#8fa876", "#d78fb0", "#5bb0a6",
];

pub fn month_key(year: i32, month: i32) -> String {
    format!("{year}-{month}")
}

pub fn month_label(year: i32, month: i32) -> String {
    format!("{} {}", MONTHS_RU[(month - 1) as usize], year)
}

pub fn round_money(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

pub fn generated_entry_id(rule_id: &str, year: i32, month: i32) -> String {
    format!("gen:{rule_id}:{}", month_key(year, month))
}

pub fn rule_applies_to(rule: &RecurringRule, year: i32, month: i32) -> bool {
    if !rule.active {
        return false;
    }
    if year < MIN_YEAR || year > MAX_YEAR {
        return false;
    }
    if year < rule.start_year {
        return false;
    }
    if year == rule.start_year && month < rule.start_month {
        return false;
    }
    true
}

pub fn validate_year(year: i32) -> Option<String> {
    if year < MIN_YEAR || year > MAX_YEAR {
        Some(format!("Год должен быть от {MIN_YEAR} до {MAX_YEAR}"))
    } else {
        None
    }
}

pub fn validate_month(month: i32) -> Option<String> {
    if month < 1 || month > 12 {
        Some("Месяц должен быть от 1 до 12".to_string())
    } else {
        None
    }
}

pub fn validate_amount(amount: f64) -> Option<String> {
    if !amount.is_finite() {
        Some("Сумма должна быть числом".to_string())
    } else if amount <= 0.0 {
        Some("Сумма должна быть больше нуля".to_string())
    } else if amount > MAX_AMOUNT {
        Some("Сумма слишком большая".to_string())
    } else {
        None
    }
}

pub fn validate_category_name(name: &str) -> Option<String> {
    let value = name.trim();
    if value.is_empty() {
        Some("Категория не может быть пустой".to_string())
    } else if value.chars().count() > 40 {
        Some("Категория слишком длинная (максимум 40 символов)".to_string())
    } else {
        None
    }
}

pub fn validate_note(note: &str) -> Option<String> {
    if note.trim().chars().count() > MAX_NOTE {
        Some(format!(
            "Заметка слишком длинная (максимум {MAX_NOTE} символов)"
        ))
    } else {
        None
    }
}

pub fn validate_member_name(name: &str) -> Option<String> {
    let value = name.trim();
    if value.is_empty() {
        Some("Имя не может быть пустым".to_string())
    } else if value.chars().count() > 40 {
        Some("Имя слишком длинное (максимум 40 символов)".to_string())
    } else {
        None
    }
}

pub fn member_exists(state: &State, member_id: Option<&str>) -> bool {
    match member_id {
        None => true,
        Some(id) => state.members.iter().any(|member| member.id == id),
    }
}

pub fn find_category<'a>(state: &'a State, id: &str) -> Option<&'a Category> {
    state.categories.iter().find(|category| category.id == id)
}

pub fn category_name(state: &State, id: &str) -> String {
    find_category(state, id)
        .map(|category| category.name.clone())
        .unwrap_or_else(|| "Без категории".to_string())
}

/// Категория существует и подходит по типу записи.
fn check_category(state: &State, category_id: &str, kind: EntryKind) -> Option<String> {
    match find_category(state, category_id) {
        None => Some("Категория не найдена".to_string()),
        Some(category) if category.kind != kind => {
            Some("Категория не подходит по типу записи".to_string())
        }
        Some(_) => None,
    }
}

#[derive(Clone, Debug)]
pub struct EntryInput {
    pub year: i32,
    pub month: i32,
    pub kind: EntryKind,
    pub category_id: String,
    pub amount: f64,
    pub member_id: Option<String>,
    pub note: String,
}

/// Три-state поля: `None` — поле не передано, `Some(None)` — передан null (отвязка).
#[derive(Clone, Debug, Default)]
pub struct EntryPatch {
    pub year: Option<i32>,
    pub month: Option<i32>,
    pub kind: Option<EntryKind>,
    pub category_id: Option<String>,
    pub amount: Option<f64>,
    pub member_id: Option<Option<String>>,
    pub note: Option<String>,
}

#[derive(Clone, Debug)]
pub struct RuleInput {
    pub kind: EntryKind,
    pub category_id: String,
    pub amount: f64,
    pub member_id: Option<String>,
    pub start_year: i32,
    pub start_month: i32,
    pub active: bool,
    pub note: String,
}

#[derive(Clone, Debug, Default)]
pub struct RulePatch {
    pub kind: Option<EntryKind>,
    pub category_id: Option<String>,
    pub amount: Option<f64>,
    pub member_id: Option<Option<String>>,
    pub start_year: Option<i32>,
    pub start_month: Option<i32>,
    pub active: Option<bool>,
    pub note: Option<String>,
}

pub fn validate_entry_input(input: &EntryInput, state: &State) -> Option<String> {
    validate_year(input.year)
        .or_else(|| validate_month(input.month))
        .or_else(|| check_category(state, &input.category_id, input.kind))
        .or_else(|| validate_amount(input.amount))
        .or_else(|| validate_note(&input.note))
        .or_else(|| {
            if member_exists(state, input.member_id.as_deref()) {
                None
            } else {
                Some("Такого члена семьи нет".to_string())
            }
        })
}

pub fn validate_rule_input(input: &RuleInput, state: &State) -> Option<String> {
    check_category(state, &input.category_id, input.kind)
        .or_else(|| validate_amount(input.amount))
        .or_else(|| validate_year(input.start_year))
        .or_else(|| validate_month(input.start_month))
        .or_else(|| validate_note(&input.note))
        .or_else(|| {
            if member_exists(state, input.member_id.as_deref()) {
                None
            } else {
                Some("Такого члена семьи нет".to_string())
            }
        })
}

/// Проверка патча правки против самой записи — для локальной валидации в диалоге.
pub fn validate_entry_patch(state: &State, entry: &BudgetEntry, patch: &EntryPatch) -> Option<String> {
    let year = patch.year.unwrap_or(entry.year);
    let month = patch.month.unwrap_or(entry.month);
    let kind = patch.kind.unwrap_or(entry.kind);
    let category_id = match &patch.category_id {
        Some(value) => value.clone(),
        None => entry.category_id.clone(),
    };
    let amount = patch.amount.unwrap_or(entry.amount);
    let note = match &patch.note {
        Some(value) => value.trim().to_string(),
        None => entry.note.clone(),
    };
    let member_id = match &patch.member_id {
        Some(value) => value.clone(),
        None => entry.member_id.clone(),
    };
    if entry.recurring_id.is_some() && (patch.year.is_some() || patch.month.is_some()) {
        return Some("Год и месяц регулярной записи менять нельзя".to_string());
    }
    validate_year(year)
        .or_else(|| validate_month(month))
        .or_else(|| check_category(state, &category_id, kind))
        .or_else(|| validate_amount(amount))
        .or_else(|| validate_note(&note))
        .or_else(|| {
            if member_exists(state, member_id.as_deref()) {
                None
            } else {
                Some("Такого члена семьи нет".to_string())
            }
        })
}

pub fn find_entry<'a>(state: &'a State, id: &str) -> Option<&'a BudgetEntry> {
    state.entries.iter().find(|entry| entry.id == id)
}

pub fn find_rule<'a>(state: &'a State, id: &str) -> Option<&'a RecurringRule> {
    state.recurring.iter().find(|rule| rule.id == id)
}

pub fn find_member<'a>(state: &'a State, id: &str) -> Option<&'a FamilyMember> {
    state.members.iter().find(|member| member.id == id)
}

pub fn add_entry(state: State, input: &EntryInput) -> State {
    let entry = BudgetEntry {
        id: new_id("e"),
        year: input.year,
        month: input.month,
        kind: input.kind,
        category_id: input.category_id.clone(),
        amount: round_money(input.amount),
        member_id: input.member_id.clone(),
        recurring_id: None,
        edited: false,
        note: input.note.trim().to_string(),
        created_at: now_iso(),
    };
    let mut next = state;
    next.entries.push(entry);
    next
}

pub fn update_entry(state: State, id: &str, patch: &EntryPatch) -> Result<State, String> {
    let index = state
        .entries
        .iter()
        .position(|entry| entry.id == id)
        .ok_or_else(|| "Запись не найдена".to_string())?;
    let entry = state.entries[index].clone();
    if let Some(error) = validate_entry_patch(&state, &entry, patch) {
        return Err(error);
    }

    let year = patch.year.unwrap_or(entry.year);
    let month = patch.month.unwrap_or(entry.month);
    let kind = patch.kind.unwrap_or(entry.kind);
    let category_id = match &patch.category_id {
        Some(value) => value.clone(),
        None => entry.category_id.clone(),
    };
    let amount = match patch.amount {
        Some(value) => round_money(value),
        None => entry.amount,
    };
    let member_id = match &patch.member_id {
        Some(value) => value.clone(),
        None => entry.member_id.clone(),
    };
    let note = match &patch.note {
        Some(value) => value.trim().to_string(),
        None => entry.note.clone(),
    };

    let changed = year != entry.year
        || month != entry.month
        || kind != entry.kind
        || category_id != entry.category_id
        || amount != entry.amount
        || member_id != entry.member_id
        || note != entry.note;

    let mut next = entry.clone();
    next.year = year;
    next.month = month;
    next.kind = kind;
    next.category_id = category_id;
    next.amount = amount;
    next.member_id = member_id;
    next.note = note;
    if next.recurring_id.is_some() {
        next.edited = entry.edited || changed;
    }

    let mut next_state = state;
    next_state.entries[index] = next;
    Ok(next_state)
}

pub fn delete_entry(state: State, id: &str) -> Result<State, String> {
    let target = find_entry(&state, id).ok_or_else(|| "Запись не найдена".to_string())?;
    let is_generated = target.recurring_id.is_some();
    let mut next = state;
    if is_generated && !next.dismissed_generations.iter().any(|item| item == id) {
        next.dismissed_generations.push(id.to_string());
    }
    next.entries.retain(|item| item.id != id);
    Ok(next)
}

pub fn entries_for(state: &State, year: i32, month: i32, kind: EntryKind) -> Vec<BudgetEntry> {
    let mut items: Vec<BudgetEntry> = state
        .entries
        .iter()
        .filter(|entry| {
            entry.year == year && entry.month == month && entry.kind == kind
        })
        .cloned()
        .collect();
    items.sort_by(|a, b| {
        a.created_at
            .cmp(&b.created_at)
            .then_with(|| category_name(state, &a.category_id).cmp(&category_name(state, &b.category_id)))
    });
    items
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct MonthTotals {
    pub expense: f64,
    pub income: f64,
}

pub fn month_totals(state: &State, year: i32, month: i32) -> MonthTotals {
    let mut result = MonthTotals::default();
    for entry in &state.entries {
        if entry.year != year || entry.month != month {
            continue;
        }
        match entry.kind {
            EntryKind::Expense => result.expense = round_money(result.expense + entry.amount),
            EntryKind::Income => result.income = round_money(result.income + entry.amount),
        }
    }
    result
}

#[derive(Clone, Debug, PartialEq)]
pub struct CategoryTotal {
    pub category_id: String,
    pub amount: f64,
}

/// Суммы по категориям за месяц, от большей к меньшей.
pub fn category_totals(state: &State, year: i32, month: i32, kind: EntryKind) -> Vec<CategoryTotal> {
    let mut result: Vec<CategoryTotal> = Vec::new();
    for entry in &state.entries {
        if entry.year != year || entry.month != month || entry.kind != kind {
            continue;
        }
        match result
            .iter_mut()
            .find(|item| item.category_id == entry.category_id)
        {
            Some(item) => item.amount = round_money(item.amount + entry.amount),
            None => result.push(CategoryTotal {
                category_id: entry.category_id.clone(),
                amount: round_money(entry.amount),
            }),
        }
    }
    result.sort_by(|a, b| b.amount.partial_cmp(&a.amount).unwrap_or(std::cmp::Ordering::Equal));
    result
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct MonthPoint {
    pub year: i32,
    pub month: i32,
    pub expense: f64,
    pub income: f64,
}

/// Тренд: `count` месяцев, заканчивая `(end_year, end_month)`, от старого к новому.
pub fn trend(state: &State, end_year: i32, end_month: i32, count: i32) -> Vec<MonthPoint> {
    let mut result = Vec::new();
    let mut year = end_year;
    let mut month = end_month;
    for _ in 0..count {
        result.push(MonthPoint {
            year,
            month,
            expense: 0.0,
            income: 0.0,
        });
        month -= 1;
        if month < 1 {
            month = 12;
            year -= 1;
        }
    }
    result.reverse();
    for entry in &state.entries {
        for point in result.iter_mut() {
            if point.year == entry.year && point.month == entry.month {
                match entry.kind {
                    EntryKind::Expense => point.expense = round_money(point.expense + entry.amount),
                    EntryKind::Income => point.income = round_money(point.income + entry.amount),
                }
                break;
            }
        }
    }
    result
}

/// Лимит категории: Some(сумма) или None, если лимита нет.
pub fn limit_for(state: &State, category_id: &str) -> Option<f64> {
    state
        .budgets
        .iter()
        .find(|limit| limit.category_id == category_id)
        .map(|limit| limit.monthly_amount)
}

pub fn add_category(state: State, name: &str, kind: EntryKind) -> Result<State, String> {
    if let Some(error) = validate_category_name(name) {
        return Err(error);
    }
    let trimmed = name.trim().to_string();
    let duplicate = state.categories.iter().any(|category| {
        category.name.to_lowercase() == trimmed.to_lowercase() && category.kind == kind
    });
    if duplicate {
        return Err("Категория с таким названием уже есть".to_string());
    }
    let color = CATEGORY_PALETTE[state.categories.len() % CATEGORY_PALETTE.len()].to_string();
    let mut next = state;
    next.categories.push(Category {
        id: new_id("cat"),
        name: trimmed,
        kind,
        color,
        archived: false,
    });
    Ok(next)
}

pub fn rename_category(state: State, id: &str, name: &str) -> Result<State, String> {
    if find_category(&state, id).is_none() {
        return Err("Категория не найдена".to_string());
    }
    if let Some(error) = validate_category_name(name) {
        return Err(error);
    }
    let trimmed = name.trim().to_string();
    let kind = find_category(&state, id).unwrap().kind;
    let duplicate = state.categories.iter().any(|category| {
        category.id != id
            && category.name.to_lowercase() == trimmed.to_lowercase()
            && category.kind == kind
    });
    if duplicate {
        return Err("Категория с таким названием уже есть".to_string());
    }
    let mut next = state;
    for category in &mut next.categories {
        if category.id == id {
            category.name = trimmed.clone();
        }
    }
    Ok(next)
}

/// Архивирование скрывает категорию из выпадающих списков; история и статистика остаются.
pub fn set_category_archived(state: State, id: &str, archived: bool) -> Result<State, String> {
    if find_category(&state, id).is_none() {
        return Err("Категория не найдена".to_string());
    }
    let mut next = state;
    for category in &mut next.categories {
        if category.id == id {
            category.archived = archived;
        }
    }
    Ok(next)
}

/// Лимит месяца на категорию; amount <= 0 снимает лимит.
pub fn set_limit(state: State, category_id: &str, amount: f64) -> Result<State, String> {
    if find_category(&state, category_id).is_none() {
        return Err("Категория не найдена".to_string());
    }
    let mut next = state;
    next.budgets.retain(|limit| limit.category_id != category_id);
    if amount > 0.0 {
        if let Some(error) = validate_amount(amount) {
            return Err(error);
        }
        next.budgets.push(BudgetLimit {
            category_id: category_id.to_string(),
            monthly_amount: round_money(amount),
        });
    }
    Ok(next)
}

/// Добавляет по одной записи на каждое активное правило, действующее в указанном месяце.
/// Идемпотентна; удалённые вручную строки (`dismissed_generations`) остаются удалёнными.
pub fn materialize_month(state: State, year: i32, month: i32) -> Result<(State, Vec<BudgetEntry>), String> {
    if let Some(error) = validate_year(year) {
        return Err(error);
    }
    if let Some(error) = validate_month(month) {
        return Err(error);
    }

    let dismissed: std::collections::HashSet<&str> =
        state.dismissed_generations.iter().map(String::as_str).collect();
    let mut added: Vec<BudgetEntry> = Vec::new();
    for rule in &state.recurring {
        if !rule_applies_to(rule, year, month) {
            continue;
        }
        let id = generated_entry_id(&rule.id, year, month);
        if dismissed.contains(id.as_str()) || find_entry(&state, &id).is_some() {
            continue;
        }
        added.push(BudgetEntry {
            id,
            year,
            month,
            kind: rule.kind,
            category_id: rule.category_id.clone(),
            amount: rule.amount,
            member_id: rule.member_id.clone(),
            recurring_id: Some(rule.id.clone()),
            edited: false,
            note: rule.note.clone(),
            created_at: now_iso(),
        });
    }
    if added.is_empty() {
        return Ok((state, added));
    }
    let mut next = state;
    next.entries.extend(added.iter().cloned());
    Ok((next, added))
}

/// Дополняет пропущенные месяцы от даты начала правила до включительно переданного месяца.
/// Используется после добавления/правки/включения правила, чтобы история не пустовала.
pub fn backfill_rule(
    state: State,
    rule_id: &str,
    until_year: i32,
    until_month: i32,
) -> Result<(State, usize), String> {
    let rule = match find_rule(&state, rule_id) {
        Some(rule) => rule.clone(),
        None => return Err("Регулярная операция не найдена".to_string()),
    };
    let mut next = state;
    let mut added_total = 0usize;
    let mut year = rule.start_year;
    let mut month = rule.start_month;
    let mut guard = 0;
    while (year < until_year) || (year == until_year && month <= until_month) {
        if guard >= BACKFILL_MAX_MONTHS {
            break;
        }
        guard += 1;
        let (next_state, added) = materialize_month(next, year, month)?;
        next = next_state;
        added_total += added.len();
        month += 1;
        if month > 12 {
            month = 1;
            year += 1;
        }
    }
    Ok((next, added_total))
}

pub fn add_member(state: State, name: &str) -> State {
    let member = FamilyMember {
        id: new_id("m"),
        name: name.trim().to_string(),
        created_at: now_iso(),
    };
    let mut next = state;
    next.members.push(member);
    next
}

pub fn rename_member(state: State, id: &str, name: &str) -> Result<State, String> {
    if find_member(&state, id).is_none() {
        return Err("Член семьи не найден".to_string());
    }
    let mut next = state;
    for member in &mut next.members {
        if member.id == id {
            member.name = name.trim().to_string();
        }
    }
    Ok(next)
}

/// Удаление члена семьи отвязывает его от записей и правил, а не удаляет строки с деньгами.
pub fn delete_member(state: State, id: &str) -> Result<State, String> {
    if find_member(&state, id).is_none() {
        return Err("Член семьи не найден".to_string());
    }
    let mut next = state;
    next.members.retain(|member| member.id != id);
    for entry in &mut next.entries {
        if entry.member_id.as_deref() == Some(id) {
            entry.member_id = None;
        }
    }
    for rule in &mut next.recurring {
        if rule.member_id.as_deref() == Some(id) {
            rule.member_id = None;
        }
    }
    Ok(next)
}

pub fn add_rule(state: State, input: &RuleInput) -> State {
    let rule = RecurringRule {
        id: new_id("r"),
        kind: input.kind,
        category_id: input.category_id.clone(),
        amount: round_money(input.amount),
        member_id: input.member_id.clone(),
        start_year: input.start_year,
        start_month: input.start_month,
        active: input.active,
        note: input.note.trim().to_string(),
        created_at: now_iso(),
    };
    let mut next = state;
    next.recurring.push(rule);
    next
}

/// Обновляет правило. Изменения применяются только к будущим месяцам:
/// уже созданные строки не переписываются; строки, выпавшие из диапазона дат
/// правила, отвязываются (остаются обычными), а не удаляются.
pub fn update_rule(state: State, id: &str, patch: &RulePatch) -> Result<State, String> {
    let index = state
        .recurring
        .iter()
        .position(|rule| rule.id == id)
        .ok_or_else(|| "Регулярная операция не найдена".to_string())?;
    let rule = state.recurring[index].clone();
    let mut next = rule.clone();
    next.kind = patch.kind.unwrap_or(rule.kind);
    if let Some(value) = &patch.category_id {
        next.category_id = value.clone();
    }
    if let Some(value) = patch.amount {
        next.amount = round_money(value);
    }
    if let Some(value) = &patch.member_id {
        next.member_id = value.clone();
    }
    next.start_year = patch.start_year.unwrap_or(rule.start_year);
    next.start_month = patch.start_month.unwrap_or(rule.start_month);
    next.active = patch.active.unwrap_or(rule.active);
    if let Some(value) = &patch.note {
        next.note = value.trim().to_string();
    }

    if let Some(error) = check_category(&state, &next.category_id, next.kind)
        .or_else(|| validate_amount(next.amount))
        .or_else(|| validate_year(next.start_year))
        .or_else(|| validate_month(next.start_month))
        .or_else(|| validate_note(&next.note))
    {
        return Err(error);
    }
    if !member_exists(&state, next.member_id.as_deref()) {
        return Err("Такого члена семьи нет".to_string());
    }

    let mut entries = state.entries.clone();
    for entry in &mut entries {
        if entry.recurring_id.as_deref() != Some(id) {
            continue;
        }
        if !rule_applies_to(&next, entry.year, entry.month) {
            entry.recurring_id = None;
        }
    }

    let mut next_state = state;
    next_state.recurring[index] = next;
    next_state.entries = entries;
    Ok(next_state)
}

/// Освобождает сгенерированную строку от правила, не удаляя денежную запись.
pub fn set_rule_active(state: State, id: &str, active: bool) -> Result<State, String> {
    let mut patch = RulePatch::default();
    patch.active = Some(active);
    let next = update_rule(state, id, &patch)?;
    Ok(unlink_generated_entries_from_unclaimed_rules(next))
}

/// Сгенерированные строки, которые больше не признаёт ни одно активное правило
/// (правило выключено или удалено, дата уехала), остаются в месяце обычными строками.
pub fn unlink_generated_entries_from_unclaimed_rules(state: State) -> State {
    let claimed: std::collections::HashSet<String> = state
        .recurring
        .iter()
        .filter(|rule| rule.active)
        .map(|rule| rule.id.clone())
        .collect();
    let mut next = state;
    for entry in &mut next.entries {
        if let Some(recurring_id) = &entry.recurring_id {
            if !claimed.contains(recurring_id) {
                entry.recurring_id = None;
            }
        }
    }
    next
}

pub fn delete_rule(state: State, id: &str) -> Result<State, String> {
    if find_rule(&state, id).is_none() {
        return Err("Регулярная операция не найдена".to_string());
    }
    let prefix = format!("gen:{id}:");
    let mut next = state;
    next.recurring.retain(|rule| rule.id != id);
    next.dismissed_generations.retain(|entry_id| !entry_id.starts_with(&prefix));
    Ok(unlink_generated_entries_from_unclaimed_rules(next))
}