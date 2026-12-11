use crate::applications::{discover_installed_windows_apps, ApplicationBlockingEngine, InstalledAppInfo};
use crate::blocking::{
    apply_windows_doh_policies, apply_windows_hosts_block, backup_and_apply_windows_dns,
    inspect_windows_doh_policies, restore_windows_dns, restore_windows_hosts, DohDiagnosticsResult,
    DomainDecision, WebsiteBlockingEngine,
};
use crate::database::DbPool;
use crate::sessions::{reconcile_active_session, FocusSession};
use crate::windows::{is_process_elevated, set_windows_startup};
use serde::{Deserialize, Serialize};
use std::sync::atomic::Ordering;
use tauri::State;

pub struct AppState {
    pub db: DbPool,
    pub web_blocker: WebsiteBlockingEngine,
    pub app_blocker: ApplicationBlockingEngine,
}

#[derive(Serialize)]
pub struct RuntimeStateDto {
    pub runtime: String,
    pub is_admin: bool,
    pub protection_active: bool,
    pub dns_proxy_running: bool,
    pub process_guard_running: bool,
    pub original_dns_backed_up: bool,
    pub active_session: Option<FocusSession>,
    pub blocked_websites_count: i64,
    pub blocked_apps_count: i64,
}

#[derive(Deserialize)]
pub struct StartSessionInput {
    pub name: String,
    pub mode: Option<String>,
    pub duration_minutes: i64,
    pub pomodoro_work_minutes: Option<i64>,
    pub pomodoro_break_minutes: Option<i64>,
    pub pomodoro_cycles: Option<i64>,
    pub strict_mode: bool,
    pub allow_pause: bool,
    pub group_id: Option<String>,
    pub blocked_domains: Vec<String>,
    pub blocked_apps: Vec<String>,
    pub allowed_domains: Vec<String>,
}

#[derive(Serialize)]
pub struct StartSessionOutput {
    pub session: FocusSession,
    pub recovery_code: Option<String>,
}

#[tauri::command]
pub fn get_runtime_state(state: State<'_, AppState>) -> RuntimeStateDto {
    let active_session = reconcile_active_session(&state.db);
    let conn = state.db.lock().expect("SQLite lock");
    let web_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM blocked_domains WHERE enabled = 1", [], |r| r.get(0))
        .unwrap_or(0);
    let app_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM blocked_applications WHERE enabled = 1", [], |r| r.get(0))
        .unwrap_or(0);

    let enforcing = active_session
        .as_ref()
        .map(|s| s.status == "active" && !(s.mode == "pomodoro" && s.pomodoro_phase == "break"))
        .unwrap_or(false);

    RuntimeStateDto {
        runtime: "tauri_windows".into(),
        is_admin: is_process_elevated(),
        protection_active: enforcing,
        dns_proxy_running: state.web_blocker.proxy_running.load(Ordering::SeqCst),
        process_guard_running: state.app_blocker.active.load(Ordering::SeqCst),
        original_dns_backed_up: true,
        active_session,
        blocked_websites_count: web_count,
        blocked_apps_count: app_count,
    }
}

#[tauri::command]
pub fn start_focus_session(
    state: State<'_, AppState>,
    payload: StartSessionInput,
) -> Result<StartSessionOutput, String> {
    if reconcile_active_session(&state.db).is_some() {
        return Err("Another focus session is already locked and active.".into());
    }

    let id = format!("ses_{}", &uuid::Uuid::new_v4().to_string()[..12]);
    let now = chrono::Utc::now();
    let mode = if payload.mode.as_deref() == Some("pomodoro") {
        "pomodoro"
    } else {
        "standard"
    };
    let work_mins = payload.pomodoro_work_minutes.unwrap_or(25).clamp(5, 120);
    let break_mins = payload.pomodoro_break_minutes.unwrap_or(5).clamp(1, 30);
    let cycles = payload.pomodoro_cycles.unwrap_or(4).clamp(1, 12);

    let total_minutes = if mode == "pomodoro" {
        (cycles * work_mins + (cycles - 1).max(0) * break_mins).clamp(1, 720)
    } else {
        payload.duration_minutes.clamp(1, 720)
    };
    let phase_minutes = if mode == "pomodoro" { work_mins } else { total_minutes };

    let ends_at = (now + chrono::Duration::minutes(total_minutes)).to_rfc3339();
    let phase_ends_at = (now + chrono::Duration::minutes(phase_minutes)).to_rfc3339();

    {
        let conn = state.db.lock().expect("SQLite lock");
        conn.execute(
            "INSERT INTO focus_sessions (id, name, mode, duration_minutes, remaining_seconds, pomodoro_work_minutes, pomodoro_break_minutes, pomodoro_cycles, current_cycle, pomodoro_phase, phase_ends_at, status, strict_mode, allow_pause, group_id, blocked_domains_json, blocked_apps_json, allowed_domains_json, started_at, ends_at, recovery_code_hash, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, 'focus', ?9, 'active', 1, 0, ?10, ?11, ?12, ?13, ?14, ?15, NULL, ?14)",
            rusqlite::params![
                id,
                payload.name,
                mode,
                total_minutes,
                total_minutes * 60,
                work_mins,
                break_mins,
                cycles,
                phase_ends_at,
                payload.group_id,
                serde_json::to_string(&payload.blocked_domains).unwrap_or_else(|_| "[]".into()),
                serde_json::to_string(&payload.blocked_apps).unwrap_or_else(|_| "[]".into()),
                serde_json::to_string(&payload.allowed_domains).unwrap_or_else(|_| "[]".into()),
                now.to_rfc3339(),
                ends_at,
            ],
        )
        .map_err(|e| e.to_string())?;
    }

    let _ = set_windows_startup(true);
    let _ = backup_and_apply_windows_dns(&state.db);
    let _ = apply_windows_hosts_block(&state.db);
    let _ = apply_windows_doh_policies(&state.db);
    state.web_blocker.start_block_page_server(state.db.clone());
    state.web_blocker.start_dns_proxy(state.db.clone(), "1.1.1.1".into(), true);
    state.app_blocker.start_process_guard(state.db.clone(), 1500);

    let session = reconcile_active_session(&state.db).ok_or("Failed reading created session")?;
    Ok(StartSessionOutput {
        session,
        recovery_code: None,
    })
}

#[tauri::command]
pub fn complete_focus_session(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let conn = state.db.lock().expect("SQLite lock");
    let ends_at: String = conn
        .query_row(
            "SELECT ends_at FROM focus_sessions WHERE id = ?1",
            rusqlite::params![id],
            |r| r.get(0),
        )
        .map_err(|_| "Session not found".to_string())?;

    if let Ok(end_dt) = chrono::DateTime::parse_from_rfc3339(&ends_at) {
        if chrono::Utc::now() + chrono::Duration::seconds(2) < end_dt.with_timezone(&chrono::Utc) {
            return Err("Cannot complete session before wall-clock timer expires.".into());
        }
    }

    conn.execute(
        "UPDATE focus_sessions SET status = 'completed', remaining_seconds = 0, completed_at = ?1 WHERE id = ?2",
        rusqlite::params![chrono::Utc::now().to_rfc3339(), id],
    )
    .map_err(|e| e.to_string())?;
    drop(conn);

    state.web_blocker.stop_dns_proxy();
    state.app_blocker.stop_process_guard();
    let _ = restore_windows_hosts();
    let _ = restore_windows_dns(&state.db);
    Ok(())
}

#[tauri::command]
pub fn cancel_focus_session(
    state: State<'_, AppState>,
    id: String,
    _recovery_code: Option<String>,
) -> Result<(), String> {
    let conn = state.db.lock().expect("SQLite lock");
    let _ = conn.execute(
        "INSERT INTO block_events (event_type, target, source_context, session_id, action_taken, created_at) VALUES ('tamper_attempt', 'session_cancel', 'Tauri IPC', ?1, 'Blocked session cancel under Unbreakable Lock', ?2)",
        rusqlite::params![id, chrono::Utc::now().to_rfc3339()],
    );
    Err("Unbreakable lock active: focus sessions cannot be cancelled early.".into())
}

#[tauri::command]
pub fn evaluate_domain_rule(state: State<'_, AppState>, domain: String) -> DomainDecision {
    WebsiteBlockingEngine::evaluate_domain(&state.db, &domain, &[], &[], true)
}

#[tauri::command]
pub fn check_doh_status(state: State<'_, AppState>) -> DohDiagnosticsResult {
    let conn = state.db.lock().expect("SQLite lock");
    let block_doh: bool = conn
        .query_row("SELECT value FROM settings WHERE key = 'block_doh_endpoints'", [], |r| r.get::<_, String>(0))
        .map(|v| v != "false")
        .unwrap_or(true);
    drop(conn);
    inspect_windows_doh_policies(block_doh)
}

#[tauri::command]
pub fn scan_installed_applications() -> Vec<InstalledAppInfo> {
    discover_installed_windows_apps()
}

#[tauri::command]
pub fn toggle_windows_startup(state: State<'_, AppState>, enabled: bool) -> Result<(), String> {
    if !enabled && reconcile_active_session(&state.db).is_some() {
        let conn = state.db.lock().expect("SQLite lock");
        let _ = conn.execute(
            "INSERT INTO block_events (event_type, target, source_context, session_id, action_taken, created_at) VALUES ('tamper_attempt', 'windows_startup', 'Tauri IPC', NULL, 'Blocked disabling Windows auto-startup during active session', ?1)",
            rusqlite::params![chrono::Utc::now().to_rfc3339()],
        );
        return Err("Cannot disable Windows auto-startup while a focus session is active.".into());
    }
    set_windows_startup(enabled)
}

#[tauri::command]
pub fn emergency_restore_network(state: State<'_, AppState>) -> Result<(), String> {
    if reconcile_active_session(&state.db).is_some() {
        return Err("Cannot restore network DNS while a focus session is locked and active.".into());
    }
    state.web_blocker.stop_dns_proxy();
    state.app_blocker.stop_process_guard();
    let _ = restore_windows_hosts();
    restore_windows_dns(&state.db)
}
