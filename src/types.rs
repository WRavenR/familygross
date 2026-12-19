use serde::{Deserialize, Serialize};

pub const SCHEMA_VERSION: i64 = 2;

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum EntryKind {
    Expense,
    Income,
}

impl EntryKind {
    pub fn as_str(self) -> &'static str {
        match self {
            EntryKind::Expense => "expense",
            EntryKind::Income => "income",
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ThemeSetting {
    Light,
    Dark,
    System,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FamilyMember {
    pub id: String,
    pub name: String,
    pub created_at: String,
}

/// Категория из каталога: записи и правила ссылаются на неё по id.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Category {
    pub id: String,
    pub name: String,
    pub kind: EntryKind,
    /// Цвет для полос статистики (hex).
    pub color: String,
    /// Архивная: скрыта из выпадающих списков, но история остаётся видимой.
    #[serde(default)]
    pub archived: bool,
}

/// Лимит месяца на категорию (monthlyAmount <= 0 означает «лимит снят»).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BudgetLimit {
    pub category_id: String,
    pub monthly_amount: f64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BudgetEntry {
    pub id: String,
    pub year: i32,
    pub month: i32,
    pub kind: EntryKind,
    pub category_id: String,
    pub amount: f64,
    pub member_id: Option<String>,
    pub recurring_id: Option<String>,
    /// true, если сгенерированная (регулярная) запись была отредактирована вручную
    pub edited: bool,
    pub note: String,
    pub created_at: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RecurringRule {
    pub id: String,
    pub kind: EntryKind,
    pub category_id: String,
    pub amount: f64,
    pub member_id: Option<String>,
    pub start_year: i32,
    pub start_month: i32,
    pub active: bool,
    pub note: String,
    pub created_at: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub theme: ThemeSetting,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct State {
    pub schema_version: i64,
    pub settings: Settings,
    pub categories: Vec<Category>,
    pub budgets: Vec<BudgetLimit>,
    pub members: Vec<FamilyMember>,
    pub entries: Vec<BudgetEntry>,
    pub recurring: Vec<RecurringRule>,
    /// Сгенерированные записи, удалённые пользователем вручную.
    /// Материализация месяца их пропускает, чтобы удалённая регулярная строка не вернулась.
    pub dismissed_generations: Vec<String>,
}

/// Стартовый каталог категорий (id, имя, тип, цвет).
pub const DEFAULT_CATEGORIES: &[(&str, &str, EntryKind, &str)] = &[
    ("c_products", "Продукты", EntryKind::Expense, "#d9705c"),
    ("c_housing", "Жильё", EntryKind::Expense, "#7a9cc6"),
    ("c_transport", "Транспорт", EntryKind::Expense, "#e0b64f"),
    ("c_health", "Здоровье", EntryKind::Expense, "#7fb069"),
    ("c_fun", "Развлечения", EntryKind::Expense, "#c77dae"),
    ("c_home", "Дом", EntryKind::Expense, "#8fa876"),
    ("c_clothes", "Одежда", EntryKind::Expense, "#d78fb0"),
    ("c_gifts", "Подарки", EntryKind::Expense, "#c98a5e"),
    ("c_other_exp", "Прочее", EntryKind::Expense, "#8a8f98"),
    ("c_salary", "Зарплата", EntryKind::Income, "#5b9e7b"),
    ("c_bonus", "Премия", EntryKind::Income, "#5bb0a6"),
    ("c_help", "Помощь", EntryKind::Income, "#7fa6c9"),
    ("c_other_inc", "Прочие доходы", EntryKind::Income, "#8a8f98"),
];

pub fn default_categories() -> Vec<Category> {
    DEFAULT_CATEGORIES
        .iter()
        .map(|(id, name, kind, color)| Category {
            id: id.to_string(),
            name: (*name).to_string(),
            kind: *kind,
            color: (*color).to_string(),
            archived: false,
        })
        .collect()
}

pub fn create_empty_state() -> State {
    State {
        schema_version: SCHEMA_VERSION,
        settings: Settings {
            theme: ThemeSetting::System,
        },
        categories: default_categories(),
        budgets: Vec::new(),
        members: Vec::new(),
        entries: Vec::new(),
        recurring: Vec::new(),
        dismissed_generations: Vec::new(),
    }
}