//! Tauri-команды: каждое чтение-изменение-запись файла целиком, валидация внутри мутации.
//! Регулярные операции после изменения догенерируются от даты начала до текущего месяца.

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::model::*;
use crate::store::Store;
use crate::types::*;
use crate::util::current_ym;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Outcome {
    pub state: State_,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notice: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub info: Option<String>,
}

// алиас, чтобы не путать с tauri::State
use crate::types::State as State_;

fn mutate(
    store: &Store,
    f: impl FnOnce(crate::types::State) -> Result<crate::types::State, String>,
) -> Result<Outcome, String> {
    let loaded = store.load()?;
    let next = f(loaded.state)?;
    store.save(&next)?;
    Ok(Outcome {
        state: next,
        notice: None,
        info: None,
    })
}

fn load(store: &Store) -> Result<Outcome, String> {
    let result = store.load()?;
    Ok(Outcome {
        state: result.state,
        notice: result.notice,
        info: None,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterializePayload {
    pub year: i32,
    pub month: i32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryAddPayload {
    pub year: i32,
    pub month: i32,
    pub kind: EntryKind,
    pub category_id: String,
    pub amount: f64,
    #[serde(default)]
    pub member_id: Option<String>,
    pub note: String,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(untagged)]
pub enum MemberIdPatch {
    Null,
    Value(String),
}

#[derive(Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct EntryPatchPayload {
    pub year: Option<i32>,
    pub month: Option<i32>,
    pub kind: Option<EntryKind>,
    pub category_id: Option<String>,
    pub amount: Option<f64>,
    pub member_id: Option<MemberIdPatch>,
    pub note: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryUpdatePayload {
    pub id: String,
    pub patch: EntryPatchPayload,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IdPayload {
    pub id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemberNamePayload {
    pub name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemberRenamePayload {
    pub id: String,
    pub name: String,
}

#[derive(Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct RulePatchPayload {
    pub kind: Option<EntryKind>,
    pub category_id: Option<String>,
    pub amount: Option<f64>,
    pub member_id: Option<MemberIdPatch>,
    pub start_year: Option<i32>,
    pub start_month: Option<i32>,
    pub active: Option<bool>,
    pub note: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleAddPayload {
    pub kind: EntryKind,
    pub category_id: String,
    pub amount: f64,
    #[serde(default)]
    pub member_id: Option<String>,
    pub start_year: i32,
    pub start_month: i32,
    #[serde(default = "default_active")]
    pub active: bool,
    pub note: String,
}

fn default_active() -> bool {
    true
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleUpdatePayload {
    pub id: String,
    pub patch: RulePatchPayload,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleSetActivePayload {
    pub id: String,
    pub active: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryAddPayload {
    pub name: String,
    pub kind: EntryKind,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryRenamePayload {
    pub id: String,
    pub name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryArchivedPayload {
    pub id: String,
    pub archived: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BudgetsSetPayload {
    pub category_id: String,
    pub monthly_amount: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetThemePayload {
    pub theme: ThemeSetting,
}

fn entry_patch_from(payload: EntryPatchPayload) -> EntryPatch {
    EntryPatch {
        year: payload.year,
        month: payload.month,
        kind: payload.kind,
        category_id: payload.category_id,
        amount: payload.amount,
        member_id: payload.member_id.map(|value| match value {
            MemberIdPatch::Null => None,
            MemberIdPatch::Value(id) => Some(id),
        }),
        note: payload.note,
    }
}

fn rule_patch_from(payload: RulePatchPayload) -> RulePatch {
    RulePatch {
        kind: payload.kind,
        category_id: payload.category_id,
        amount: payload.amount,
        member_id: payload.member_id.map(|value| match value {
            MemberIdPatch::Null => None,
            MemberIdPatch::Value(id) => Some(id),
        }),
        start_year: payload.start_year,
        start_month: payload.start_month,
        active: payload.active,
        note: payload.note,
    }
}

#[tauri::command]
pub fn budget_load(store: State<'_, Store>) -> Result<Outcome, String> {
    load(&store)
}

#[tauri::command]
pub fn budget_materialize(store: State<'_, Store>, payload: MaterializePayload) -> Result<Outcome, String> {
    mutate(&store, move |state| Ok(materialize_month(state, payload.year, payload.month)?.0))
}

#[tauri::command]
pub fn entry_add(store: State<'_, Store>, payload: EntryAddPayload) -> Result<Outcome, String> {
    let input = EntryInput {
        year: payload.year,
        month: payload.month,
        kind: payload.kind,
        category_id: payload.category_id,
        amount: payload.amount,
        member_id: payload.member_id,
        note: payload.note,
    };
    mutate(&store, move |state| {
        if let Some(error) = validate_entry_input(&input, &state) {
            return Err(error);
        }
        Ok(add_entry(state, &input))
    })
}

#[tauri::command]
pub fn entry_update(store: State<'_, Store>, payload: EntryUpdatePayload) -> Result<Outcome, String> {
    let id = payload.id;
    let patch = entry_patch_from(payload.patch);
    mutate(&store, move |state| update_entry(state, &id, &patch))
}

#[tauri::command]
pub fn entry_delete(store: State<'_, Store>, payload: IdPayload) -> Result<Outcome, String> {
    let id = payload.id;
    mutate(&store, move |state| delete_entry(state, &id))
}

#[tauri::command]
pub fn member_add(store: State<'_, Store>, payload: MemberNamePayload) -> Result<Outcome, String> {
    if let Some(error) = validate_member_name(&payload.name) {
        return Err(error);
    }
    let name = payload.name;
    mutate(&store, move |state| Ok(add_member(state, &name)))
}

#[tauri::command]
pub fn member_rename(store: State<'_, Store>, payload: MemberRenamePayload) -> Result<Outcome, String> {
    if let Some(error) = validate_member_name(&payload.name) {
        return Err(error);
    }
    let id = payload.id;
    let name = payload.name;
    mutate(&store, move |state| rename_member(state, &id, &name))
}

#[tauri::command]
pub fn member_delete(store: State<'_, Store>, payload: IdPayload) -> Result<Outcome, String> {
    let id = payload.id;
    mutate(&store, move |state| delete_member(state, &id))
}

/// После изменения правила догенерируем пропущенные месяцы от его начала до текущего.
fn with_backfill(state: State_, rule_id: &str) -> Result<State_, String> {
    let (year, month) = current_ym();
    let (next, _added) = backfill_rule(state, rule_id, year, month)?;
    Ok(next)
}

#[tauri::command]
pub fn rule_add(store: State<'_, Store>, payload: RuleAddPayload) -> Result<Outcome, String> {
    let input = RuleInput {
        kind: payload.kind,
        category_id: payload.category_id,
        amount: payload.amount,
        member_id: payload.member_id,
        start_year: payload.start_year,
        start_month: payload.start_month,
        active: payload.active,
        note: payload.note,
    };
    mutate(&store, move |state| {
        if let Some(error) = validate_rule_input(&input, &state) {
            return Err(error);
        }
        let with_rule = add_rule(state, &input);
        let rule_id = with_rule.recurring.last().map(|rule| rule.id.clone()).ok_or("правило не создано")?;
        with_backfill(with_rule, &rule_id)
    })
}

#[tauri::command]
pub fn rule_update(store: State<'_, Store>, payload: RuleUpdatePayload) -> Result<Outcome, String> {
    let id = payload.id;
    let patch = rule_patch_from(payload.patch);
    mutate(&store, move |state| {
        let next = update_rule(state, &id, &patch)?;
        with_backfill(next, &id)
    })
}

#[tauri::command]
pub fn rule_set_active(store: State<'_, Store>, payload: RuleSetActivePayload) -> Result<Outcome, String> {
    let id = payload.id;
    let active = payload.active;
    mutate(&store, move |state| {
        let next = set_rule_active(state, &id, active)?;
        if active {
            return with_backfill(next, &id);
        }
        Ok(next)
    })
}

#[tauri::command]
pub fn rule_delete(store: State<'_, Store>, payload: IdPayload) -> Result<Outcome, String> {
    let id = payload.id;
    mutate(&store, move |state| delete_rule(state, &id))
}

#[tauri::command]
pub fn category_add(store: State<'_, Store>, payload: CategoryAddPayload) -> Result<Outcome, String> {
    let name = payload.name;
    let kind = payload.kind;
    mutate(&store, move |state| add_category(state, &name, kind))
}

#[tauri::command]
pub fn category_rename(store: State<'_, Store>, payload: CategoryRenamePayload) -> Result<Outcome, String> {
    let id = payload.id;
    let name = payload.name;
    mutate(&store, move |state| rename_category(state, &id, &name))
}

#[tauri::command]
pub fn category_set_archived(store: State<'_, Store>, payload: CategoryArchivedPayload) -> Result<Outcome, String> {
    let id = payload.id;
    let archived = payload.archived;
    mutate(&store, move |state| set_category_archived(state, &id, archived))
}

#[tauri::command]
pub fn budgets_set(store: State<'_, Store>, payload: BudgetsSetPayload) -> Result<Outcome, String> {
    let category_id = payload.category_id;
    let amount = payload.monthly_amount;
    mutate(&store, move |state| set_limit(state, &category_id, amount))
}

#[tauri::command]
pub fn backup_create(store: State<'_, Store>) -> Result<Outcome, String> {
    let path = store.create_backup()?;
    let loaded = store.load()?;
    Ok(Outcome {
        state: loaded.state,
        notice: loaded.notice,
        info: Some(format!("Копия сохранена: {}", path.to_string_lossy())),
    })
}

#[tauri::command]
pub fn export_data(store: State<'_, Store>) -> Result<Outcome, String> {
    let loaded = store.load()?;
    let dir = store.export_data(&loaded.state)?;
    Ok(Outcome {
        state: loaded.state,
        notice: loaded.notice,
        info: Some(format!("Экспорт JSON и CSV сохранён в {}", dir.to_string_lossy())),
    })
}

#[tauri::command]
pub fn settings_set_theme(store: State<'_, Store>, payload: SetThemePayload) -> Result<Outcome, String> {
    let theme = payload.theme;
    mutate(&store, move |mut state| {
        state.settings.theme = theme;
        Ok(state)
    })
}