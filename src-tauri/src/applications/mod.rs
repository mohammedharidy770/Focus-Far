use crate::database::DbPool;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use sysinfo::{ProcessesToUpdate, System};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstalledAppInfo {
    pub name: String,
    pub executable: String,
    pub install_path: String,
}

#[derive(Clone)]
pub struct ApplicationBlockingEngine {
    pub active: Arc<AtomicBool>,
}

impl ApplicationBlockingEngine {
    pub fn new() -> Self {
        Self {
            active: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn start_process_guard(&self, db: DbPool, poll_ms: u64) {
        if self.active.swap(true, Ordering::SeqCst) {
            return;
        }
        let active_flag = self.active.clone();

        tokio::spawn(async move {
            let mut sys = System::new();
            while active_flag.load(Ordering::SeqCst) {
                let (session_id, blocked_exes) = {
                    let conn = db.lock().expect("SQLite lock");
                    let active_id: Option<String> = conn
                        .query_row(
                            "SELECT id FROM focus_sessions WHERE status = 'active' LIMIT 1",
                            [],
                            |r| r.get(0),
                        )
                        .ok();

                    let mut list = Vec::new();
                    if active_id.is_some() {
                        if let Ok(mut stmt) = conn.prepare(
                            "SELECT executable FROM blocked_applications WHERE enabled = 1",
                        ) {
                            if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
                                for exe in rows.flatten() {
                                    let lower = exe.to_lowercase();
                                    if !lower.contains("whatsapp") {
                                        list.push(lower);
                                    }
                                }
                            }
                        }
                    }
                    (active_id, list)
                };

                if let Some(sid) = session_id {
                    if !blocked_exes.is_empty() {
                        sys.refresh_processes(ProcessesToUpdate::All, true);
                        for (_pid, process) in sys.processes() {
                            let proc_name = process.name().to_string_lossy().to_lowercase();
                            if proc_name.contains("whatsapp") {
                                continue;
                            }
                            if blocked_exes.iter().any(|b| b == &proc_name) {
                                if process.kill() {
                                    let conn = db.lock().expect("SQLite lock");
                                    let _ = conn.execute(
                                        "INSERT INTO block_events (event_type, target, source_context, session_id, action_taken, created_at) VALUES ('application', ?1, 'Windows Process Guard', ?2, 'Terminated blocked process', ?3)",
                                        rusqlite::params![process.name().to_string_lossy().to_string(), sid, chrono::Utc::now().to_rfc3339()],
                                    );
                                }
                            }
                        }
                    }
                }

                tokio::time::sleep(std::time::Duration::from_millis(poll_ms.max(750))).await;
            }
        });
    }

    pub fn stop_process_guard(&self) {
        self.active.store(false, Ordering::SeqCst);
    }
}

#[cfg(windows)]
pub fn discover_installed_windows_apps() -> Vec<InstalledAppInfo> {
    use winreg::enums::*;
    use winreg::RegKey;

    let mut apps = Vec::new();
    let hives = [
        (HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
        (HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
        (HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
    ];

    for (hive, path) in hives {
        if let Ok(root) = RegKey::predef(hive).open_subkey(path) {
            for key_name in root.enum_keys().flatten() {
                if let Ok(sub) = root.open_subkey(&key_name) {
                    let name: String = sub.get_value("DisplayName").unwrap_or_default();
                    let install_loc: String = sub.get_value("InstallLocation").unwrap_or_default();
                    let display_icon: String = sub.get_value("DisplayIcon").unwrap_or_default();
                    if !name.is_empty() {
                        let exe = display_icon
                            .split(',')
                            .next()
                            .unwrap_or("")
                            .trim_matches('"')
                            .split('\\')
                            .last()
                            .unwrap_or("")
                            .to_string();
                        if exe.to_lowercase().ends_with(".exe") {
                            apps.push(InstalledAppInfo {
                                name,
                                executable: exe,
                                install_path: install_loc,
                            });
                        }
                    }
                }
            }
        }
    }
    apps
}

#[cfg(not(windows))]
pub fn discover_installed_windows_apps() -> Vec<InstalledAppInfo> {
    Vec::new()
}
