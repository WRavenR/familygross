#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::Manager;
use familygross::commands;

fn main() {
    let data_dir = familygross::store::data_dir().expect("каталог данных определён");
    let store = familygross::store::Store::new(data_dir);

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_focus();
            }
        }))
        .manage(store)
        .invoke_handler(tauri::generate_handler![
            commands::budget_load,
            commands::budget_materialize,
            commands::entry_add,
            commands::entry_update,
            commands::entry_delete,
            commands::member_add,
            commands::member_rename,
            commands::member_delete,
            commands::rule_add,
            commands::rule_update,
            commands::rule_set_active,
            commands::rule_delete,
            commands::category_add,
            commands::category_rename,
            commands::category_set_archived,
            commands::budgets_set,
            commands::backup_create,
            commands::export_data,
            commands::settings_set_theme
        ])
        .run(tauri::generate_context!())
        .expect("не удалось запустить приложение");
}