use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::state::{normalize_state_with_report, repair_notice, serialize_state};
use crate::types::{create_empty_state, State};

pub const DATA_FILE_NAME: &str = "budget.json";

pub struct LoadResult {
    pub state: State,
    /// Заполняется, если файл был нечитаем или потребовал починки, — UI сообщает, что случилось.
    pub notice: Option<String>,
}

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

pub struct Store {
    dir: PathBuf,
}

impl Store {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Store { dir: dir.into() }
    }

    pub fn file_path(&self) -> PathBuf {
        self.dir.join(DATA_FILE_NAME)
    }

    pub fn load(&self) -> Result<LoadResult, String> {
        let path = self.file_path();
        let raw = match fs::read_to_string(&path) {
            Ok(text) => text,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Ok(LoadResult {
                    state: create_empty_state(),
                    notice: None,
                })
            }
            Err(error) => return Err(format!("Не удалось прочитать файл данных: {error}")),
        };

        let parsed: serde_json::Value = match serde_json::from_str(&raw) {
            Ok(value) => value,
            Err(_error) => {
                self.preserve_raw(".corrupt");
                return Ok(LoadResult {
                    state: create_empty_state(),
                    notice: Some(
                        "Файл данных был повреждён и прочитан как пустой бюджет. \
Оригинал сохранён в budget.json.corrupt."
                            .to_string(),
                    ),
                });
            }
        };

        let normalized = normalize_state_with_report(&parsed)?;
        let notice = repair_notice(&normalized.report);
        if !notice.is_empty() {
            self.preserve_raw(".repaired");
            return Ok(LoadResult {
                state: normalized.state,
                notice: Some(notice),
            });
        }
        Ok(LoadResult {
            state: normalized.state,
            notice: None,
        })
    }

    /// Пишет через уникальный временный файл и делает fsync перед rename,
    /// чтобы сбой не оставил половину файла.
    pub fn save(&self, state: &State) -> Result<(), String> {
        fs::create_dir_all(&self.dir).map_err(|error| format!("Не удалось создать каталог данных: {error}"))?;
        let path = self.file_path();
        let seq = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let temp_path = self.dir.join(format!("{}.tmp-{}-{}", DATA_FILE_NAME, std::process::id(), seq));
        {
            let mut file = fs::File::create(&temp_path)
                .map_err(|error| format!("Не удалось создать временный файл: {error}"))?;
            file.write_all(serialize_state(state).as_bytes())
                .map_err(|error| {
                    let _ = fs::remove_file(&temp_path);
                    format!("Не удалось записать данные: {error}")
                })?;
            file.sync_all().map_err(|error| {
                let _ = fs::remove_file(&temp_path);
                format!("Не удалось сбросить данные на диск: {error}")
            })?;
        }
        fs::rename(&temp_path, &path).map_err(|error| {
            let _ = fs::remove_file(&temp_path);
            format!("Не удалось заменить файл данных: {error}")
        })
    }

    fn backup_path(&self, suffix: &str) -> PathBuf {
        let millis = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        PathBuf::from(format!(
            "{}{}-{}",
            self.file_path().to_string_lossy(),
            suffix,
            millis
        ))
    }

    /// Копирует оригинальные байты в сторону до замены файла починенным (или пустым) состоянием.
    /// Неудачная копия оставляет оригинал нетронутым — ничего не уничтожается молча.
    fn preserve_raw(&self, suffix: &str) {
        let backup = self.backup_path(suffix);
        if let Err(error) = fs::copy(self.file_path(), &backup) {
            eprintln!(
                "Не удалось сохранить копию файла данных {}: {error}",
                backup.to_string_lossy()
            );
        }
    }

    /// Копия текущего budget.json в `<dir>\backups`, хранится последних 10 копий.
    pub fn create_backup(&self) -> Result<PathBuf, String> {
        let source = self.file_path();
        if !source.exists() {
            return Err("Нет файла данных для копии".to_string());
        }
        let backups = self.dir.join("backups");
        fs::create_dir_all(&backups).map_err(|error| format!("Не удалось создать каталог копий: {error}"))?;
        let millis = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let name = format!("budget-{millis}.json");
        let target = backups.join(&name);
        fs::copy(&source, &target).map_err(|error| format!("Не удалось сделать копию: {error}"))?;
        prune_backups(&backups, 10);
        Ok(target)
    }

    /// Экспорт в каталог документов: JSON-копия и CSV для таблиц. Возвращает каталог экспорта.
    pub fn export_data(&self, state: &State) -> Result<PathBuf, String> {
        let dir = export_dir()?;
        fs::create_dir_all(&dir).map_err(|error| format!("Не удалось создать каталог экспорта: {error}"))?;
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let stamp = format!("{now}");
        let json_path = dir.join(format!("budget-export-{stamp}.json"));
        fs::write(&json_path, serialize_state(state))
            .map_err(|error| format!("Не удалось записать JSON-экспорт: {error}"))?;
        let csv_path = dir.join(format!("budget-export-{stamp}.csv"));
        fs::write(&csv_path, entries_csv(state))
            .map_err(|error| format!("Не удалось записать CSV-экспорт: {error}"))?;
        Ok(dir)
    }
}

/// Оставляет newest `keep` копий вида budget-<millis>.json.
fn prune_backups(backups: &Path, keep: usize) {
    let mut names: Vec<String> = match fs::read_dir(backups) {
        Ok(entries) => entries
            .filter_map(|entry| entry.ok())
            .map(|entry| entry.file_name().to_string_lossy().to_string())
            .filter(|name| name.starts_with("budget-") && name.ends_with(".json"))
            .collect(),
        Err(_) => return,
    };
    names.sort();
    while names.len() > keep {
        let oldest = names.remove(0);
        let _ = fs::remove_file(backups.join(oldest));
    }
}

/// Каталог экспорта: FAMILY_GROSS_EXPORT_DIR (тесты) или %USERPROFILE%\Documents\FamilyGross.
pub fn export_dir() -> Result<PathBuf, String> {
    match std::env::var_os("FAMILY_GROSS_EXPORT_DIR") {
        Some(value) => {
            let path = PathBuf::from(&value);
            if !path.is_absolute() {
                return Err("FAMILY_GROSS_EXPORT_DIR должен быть абсолютным путём".to_string());
            }
            Ok(path)
        }
        None => {
            let home = std::env::var_os("USERPROFILE")
                .ok_or_else(|| "Переменная USERPROFILE не задана".to_string())?;
            Ok(Path::new(&home).join("Documents").join("FamilyGross"))
        }
    }
}

/// CSV для Excel: точка с запятой, BOM, кавычки по правилам CSV.
pub fn entries_csv(state: &State) -> String {
    let mut rows: Vec<&crate::types::BudgetEntry> = state.entries.iter().collect();
    rows.sort_by(|a, b| {
        (a.year, a.month, &a.created_at).cmp(&(b.year, b.month, &b.created_at))
    });
    let mut out = String::from("\u{feff}");
    out.push_str("Дата;Категория;Тип;Сумма;Кто;Заметка\n");
    for entry in rows {
        let kind = match entry.kind {
            crate::types::EntryKind::Expense => "Расход",
            crate::types::EntryKind::Income => "Доход",
        };
        let category = crate::model::category_name(state, &entry.category_id);
        let member = entry
            .member_id
            .as_deref()
            .and_then(|id| crate::model::find_member(state, id))
            .map(|member| member.name.clone())
            .unwrap_or_default();
        let date = format!("{:04}-{:02}", entry.year, entry.month);
        out.push_str(&csv_field(&date));
        out.push(';');
        out.push_str(&csv_field(&category));
        out.push(';');
        out.push_str(&csv_field(kind));
        out.push(';');
        out.push_str(&format!("{:.2}", entry.amount));
        out.push(';');
        out.push_str(&csv_field(&member));
        out.push(';');
        out.push_str(&csv_field(&entry.note));
        out.push('\n');
    }
    out
}

fn csv_field(value: &str) -> String {
    if value.contains(';') || value.contains('"') || value.contains('\n') {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value.to_string()
    }
}

/// Каталог данных по умолчанию: `%APPDATA%\Family Gross` — тот же файл, что у Electron-версии.
pub fn default_data_dir() -> Result<PathBuf, String> {
    let app_data = std::env::var_os("APPDATA")
        .ok_or_else(|| "Переменная APPDATA не задана".to_string())?;
    Ok(Path::new(&app_data).join("Family Gross"))
}

/// Каталог данных с учётом переменной окружения `FAMILY_GROSS_DATA_DIR` (для тестов).
pub fn data_dir() -> Result<PathBuf, String> {
    match std::env::var_os("FAMILY_GROSS_DATA_DIR") {
        Some(value) => {
            let path = PathBuf::from(&value);
            if !path.is_absolute() {
                return Err("FAMILY_GROSS_DATA_DIR должен быть абсолютным путём".to_string());
            }
            Ok(path)
        }
        None => default_data_dir(),
    }
}