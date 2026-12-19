//! Домен и хранилище «Семейного бюджета» — прямой порт `src/shared` и `src/main/store.ts`
//! из Electron-версии. Формат `budget.json` совместим со старой версией.

pub mod commands;
pub mod model;
pub mod state;
pub mod store;
pub mod types;
pub mod util;