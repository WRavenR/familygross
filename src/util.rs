use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

const ALPHABET: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";

fn base36(mut value: u128) -> String {
    if value == 0 {
        return String::from("0");
    }
    let mut out = Vec::new();
    while value > 0 {
        out.push(ALPHABET[(value % 36) as usize] as char);
        value /= 36;
    }
    out.reverse();
    out.into_iter().collect()
}

/// Аналог `newId(prefix)` из TypeScript-версии: `prefix_<время base36>_<6 случайных символов>`.
pub fn new_id(prefix: &str) -> String {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("системные часы не сбиты");
    let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
    let mut value = (now.subsec_nanos() as u128) ^ ((seq as u128) << 17) ^ (now.as_millis() << 3);
    let mut buf = [b'0'; 6];
    for byte in buf.iter_mut().rev() {
        *byte = ALPHABET[(value % 36) as usize];
        value /= 36;
    }
    format!(
        "{}_{}_{}",
        prefix,
        base36(now.as_millis()),
        String::from_utf8_lossy(&buf)
    )
}

/// ISO-строка с миллисекундами и Z, как `Date.prototype.toISOString()` в TypeScript-версии.
pub fn now_iso() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

/// Текущий год и месяц по локальному времени пользователя.
pub fn current_ym() -> (i32, i32) {
    use chrono::Datelike;
    let now = chrono::Local::now();
    (now.year(), now.month() as i32)
}