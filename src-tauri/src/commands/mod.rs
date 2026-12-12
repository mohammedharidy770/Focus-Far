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


fn read_setting(conn: &rusqlite::Connection, key: &str, fallback: &str) -> String {
    conn.query_row("SELECT value FROM settings WHERE key = ?1", [key], |row| row.get(0))
        .unwrap_or_else(|_| fallback.to_string())
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let bool_value = |key: &str, fallback: bool| -> bool {
        read_setting(&conn, key, if fallback { "true" } else { "false" }) == "true"
    };
    let int_value = |key: &str, fallback: i64| -> i64 {
        read_setting(&conn, key, &fallback.to_string()).parse().unwrap_or(fallback)
    };
    let float_value = |key: &str, fallback: f64| -> f64 {
        read_setting(&conn, key, &fallback.to_string()).parse().unwrap_or(fallback)
    };
    Ok(serde_json::json!({
        "language": read_setting(&conn, "language", "en"),
        "numeral_system": read_setting(&conn, "numeral_system", "en"),
        "render_quality": read_setting(&conn, "render_quality", "auto"),
        "island_lighting": read_setting(&conn, "island_lighting", "auto"),
        "notifications_enabled": bool_value("notifications_enabled", true),
        "sound_alerts_enabled": bool_value("sound_alerts_enabled", true),
        "ambient_sound": read_setting(&conn, "ambient_sound", "off"),
        "ambient_volume": float_value("ambient_volume", 0.35),
        "daily_goal_minutes": int_value("daily_goal_minutes", 120),
        "block_short_form_feeds": bool_value("block_short_form_feeds", true),
        "youtube_edu_mode": bool_value("youtube_edu_mode", false),
        "block_doh_endpoints": bool_value("block_doh_endpoints", true),
        "launch_on_startup": bool_value("launch_on_startup", false),
        "minimize_to_tray": bool_value("minimize_to_tray", true),
        "dns_proxy_port": int_value("dns_proxy_port", 53),
        "ipv6_blocking": bool_value("ipv6_blocking", true),
        "flush_dns_on_start": bool_value("flush_dns_on_start", true),
        "process_poll_interval_ms": int_value("process_poll_interval_ms", 1500),
        "strict_prevent_close": bool_value("strict_prevent_close", true),
        "backup_dns_primary": read_setting(&conn, "backup_dns_primary", "1.1.1.1"),
        "backup_dns_secondary": read_setting(&conn, "backup_dns_secondary", "8.8.8.8")
    }))
}

#[tauri::command]
pub fn update_settings(
    state: State<'_, AppState>,
    patch: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let object = patch.as_object().ok_or("Settings patch must be an object")?;
    let now = chrono::Utc::now().to_rfc3339();
    for (key, value) in object {
        let encoded = match value {
            serde_json::Value::String(v) => v.clone(),
            serde_json::Value::Bool(v) => v.to_string(),
            serde_json::Value::Number(v) => v.to_string(),
            _ => continue,
        };
        conn.execute(
            "INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            rusqlite::params![key, encoded, now],
        ).map_err(|e| e.to_string())?;
    }
    drop(conn);
    get_settings(state)
}

#[tauri::command]
pub fn get_allowed_domains(state: State<'_, AppState>) -> Result<Vec<serde_json::Value>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn.prepare("SELECT id, domain, notes, enabled, created_at FROM allowed_domains ORDER BY domain ASC")
        .map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], |r| Ok(serde_json::json!({
        "id": r.get::<_, i64>(0)?,
        "domain": r.get::<_, String>(1)?,
        "notes": r.get::<_, String>(2)?,
        "enabled": r.get::<_, i64>(3)? == 1,
        "created_at": r.get::<_, String>(4)?
    }))).map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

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
            "INSERT INTO focus_sessions (id, name, mode, duration_minutes, remaining_seconds, pomodoro_work_minutes, pomodoro_break_minutes, pomodoro_cycles, current_cycle, pomodoro_phase, phase_ends_at, status, strict_mode, allow_pause, group_id, blocked_domains_json, blocked_apps_json, allowed_domains_json, started_at, ends_at, recovery_code_hash, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, 'focus', ?9, 'active', ?16, ?17, ?10, ?11, ?12, ?13, ?14, ?15, NULL, ?14)",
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
                if payload.strict_mode { 1_i64 } else { 0_i64 },
                if payload.allow_pause { 1_i64 } else { 0_i64 },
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

    let (session_name, planned_minutes, started_at, strict_mode): (String, i64, Option<String>, i64) = conn.query_row(
        "SELECT name, duration_minutes, started_at, strict_mode FROM focus_sessions WHERE id = ?1",
        rusqlite::params![id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    ).map_err(|e| e.to_string())?;
    let now = chrono::Utc::now();
    let started = started_at.as_deref().and_then(|v| chrono::DateTime::parse_from_rfc3339(v).ok()).map(|v| v.with_timezone(&chrono::Utc)).unwrap_or(now);
    let actual_minutes = ((now - started).num_seconds().max(0) / 60).min(planned_minutes);
    let blocked_attempts: i64 = conn.query_row(
        "SELECT COUNT(*) FROM block_events WHERE session_id = ?1",
        rusqlite::params![id], |r| r.get(0)
    ).unwrap_or(0);
    conn.execute(
        "INSERT OR REPLACE INTO session_history (id, session_name, planned_minutes, actual_minutes, status, strict_mode, blocked_attempts, started_at, ended_at) VALUES (?1, ?2, ?3, ?4, 'completed', ?5, ?6, ?7, ?8)",
        rusqlite::params![id, session_name, planned_minutes, actual_minutes, strict_mode, blocked_attempts, started.to_rfc3339(), now.to_rfc3339()],
    ).map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE focus_sessions SET status = 'completed', remaining_seconds = 0, completed_at = ?1 WHERE id = ?2",
        rusqlite::params![now.to_rfc3339(), id],
    ).map_err(|e| e.to_string())?;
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
    let conn = state.db.lock().map_err(|_| "Database lock unavailable".to_string())?;
    let (name, planned, started_at, strict_mode): (String, i64, Option<String>, i64) = conn.query_row(
        "SELECT name, duration_minutes, started_at, strict_mode FROM focus_sessions WHERE id = ?1 AND status IN ('active', 'paused')",
        rusqlite::params![id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
    ).map_err(|_| "Active or paused session not found".to_string())?;
    let now = chrono::Utc::now();
    let started = started_at.as_deref().and_then(|v| chrono::DateTime::parse_from_rfc3339(v).ok()).map(|v| v.with_timezone(&chrono::Utc)).unwrap_or(now);
    let actual = ((now - started).num_seconds().max(0) / 60).min(planned);
    let attempts: i64 = conn.query_row("SELECT COUNT(*) FROM block_events WHERE session_id = ?1", rusqlite::params![id], |r| r.get(0)).unwrap_or(0);
    conn.execute(
        "INSERT OR REPLACE INTO session_history (id, session_name, planned_minutes, actual_minutes, status, strict_mode, blocked_attempts, started_at, ended_at) VALUES (?1, ?2, ?3, ?4, 'interrupted', ?5, ?6, ?7, ?8)",
        rusqlite::params![id, name, planned, actual, strict_mode, attempts, started.to_rfc3339(), now.to_rfc3339()],
    ).map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE focus_sessions SET status = 'cancelled', remaining_seconds = 0, completed_at = ?1 WHERE id = ?2",
        rusqlite::params![now.to_rfc3339(), id],
    ).map_err(|e| e.to_string())?;
    drop(conn);
    state.web_blocker.stop_dns_proxy();
    state.app_blocker.stop_process_guard();
    let _ = restore_windows_hosts();
    restore_windows_dns(&state.db)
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
pub fn pause_focus_session(state: State<'_, AppState>, id: String) -> Result<FocusSession, String> {
    let conn = state.db.lock().map_err(|_| "Database lock unavailable".to_string())?;
    let (allow_pause, ends_at): (i64, String) = conn.query_row(
        "SELECT allow_pause, ends_at FROM focus_sessions WHERE id = ?1 AND status = 'active'",
        rusqlite::params![id], |r| Ok((r.get(0)?, r.get(1)?))
    ).map_err(|_| "Active session not found".to_string())?;
    if allow_pause != 1 { return Err("Pause is disabled for this session.".into()); }
    let end = chrono::DateTime::parse_from_rfc3339(&ends_at).map_err(|e| e.to_string())?.with_timezone(&chrono::Utc);
    let remaining = (end - chrono::Utc::now()).num_seconds().max(0);
    conn.execute(
        "UPDATE focus_sessions SET status = 'paused', remaining_seconds = ?1, paused_at = ?2 WHERE id = ?3",
        rusqlite::params![remaining, chrono::Utc::now().to_rfc3339(), id]
    ).map_err(|e| e.to_string())?;
    drop(conn);
    state.web_blocker.stop_dns_proxy();
    state.app_blocker.stop_process_guard();
    let _ = restore_windows_hosts();
    let _ = restore_windows_dns(&state.db);
    reconcile_active_session(&state.db).ok_or_else(|| "Unable to read paused session".into())
}

#[tauri::command]
pub fn resume_focus_session(state: State<'_, AppState>, id: String) -> Result<FocusSession, String> {
    let conn = state.db.lock().map_err(|_| "Database lock unavailable".to_string())?;
    let remaining: i64 = conn.query_row(
        "SELECT remaining_seconds FROM focus_sessions WHERE id = ?1 AND status = 'paused'",
        rusqlite::params![id], |r| r.get(0)
    ).map_err(|_| "Paused session not found".to_string())?;
    if remaining <= 0 { return Err("Session has no remaining time.".into()); }
    let now = chrono::Utc::now();
    let ends_at = (now + chrono::Duration::seconds(remaining)).to_rfc3339();
    conn.execute(
        "UPDATE focus_sessions SET status = 'active', started_at = COALESCE(started_at, ?1), ends_at = ?2, paused_at = NULL WHERE id = ?3",
        rusqlite::params![now.to_rfc3339(), ends_at, id]
    ).map_err(|e| e.to_string())?;
    drop(conn);
    crate::scheduler::engage_protection(&state.db, &state.web_blocker, &state.app_blocker);
    reconcile_active_session(&state.db).ok_or_else(|| "Unable to read resumed session".into())
}

#[tauri::command]
pub fn get_session_history(state: State<'_, AppState>) -> Result<Vec<serde_json::Value>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock unavailable".to_string())?;
    let mut stmt = conn.prepare(
        "SELECT id, session_name, planned_minutes, actual_minutes, status, strict_mode, blocked_attempts, started_at, ended_at FROM session_history ORDER BY ended_at DESC LIMIT 500"
    ).map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], |r| Ok(serde_json::json!({
        "id": r.get::<_, String>(0)?,
        "session_name": r.get::<_, String>(1)?,
        "planned_minutes": r.get::<_, i64>(2)?,
        "actual_minutes": r.get::<_, i64>(3)?,
        "status": r.get::<_, String>(4)?,
        "strict_mode": r.get::<_, i64>(5)? == 1,
        "blocked_attempts": r.get::<_, i64>(6)?,
        "started_at": r.get::<_, String>(7)?,
        "ended_at": r.get::<_, String>(8)?
    }))).map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_categories(state: State<'_, AppState>) -> Result<Vec<serde_json::Value>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock unavailable".to_string())?;
    let mut stmt = conn.prepare("SELECT id, name, name_ar, description, enabled, sort_order FROM categories ORDER BY sort_order ASC")
        .map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], |r| Ok(serde_json::json!({
        "id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?,
        "name_ar": r.get::<_, String>(2)?, "description": r.get::<_, String>(3)?,
        "enabled": r.get::<_, i64>(4)? == 1, "sort_order": r.get::<_, i64>(5)?
    }))).map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_blocked_domains(state: State<'_, AppState>) -> Result<Vec<serde_json::Value>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock unavailable".to_string())?;
    let mut stmt = conn.prepare("SELECT id, domain, category_id, match_type, enabled, rule_scope, group_id, notes, created_at FROM blocked_domains ORDER BY created_at DESC, id DESC")
        .map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], |r| Ok(serde_json::json!({
        "id": r.get::<_, i64>(0)?, "domain": r.get::<_, String>(1)?,
        "category_id": r.get::<_, String>(2)?, "match_type": r.get::<_, String>(3)?,
        "enabled": r.get::<_, i64>(4)? == 1, "rule_scope": r.get::<_, String>(5)?,
        "group_id": r.get::<_, Option<String>>(6)?, "notes": r.get::<_, String>(7)?,
        "created_at": r.get::<_, String>(8)?
    }))).map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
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
    // Always provide a user-controlled recovery path, including during a strict session.
    let conn = state.db.lock().map_err(|_| "Database lock unavailable".to_string())?;
    let now = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE focus_sessions SET status = 'cancelled', remaining_seconds = 0, completed_at = ?1 WHERE status IN ('active', 'paused')",
        rusqlite::params![now],
    ).map_err(|e| e.to_string())?;
    drop(conn);
    state.web_blocker.stop_dns_proxy();
    state.app_blocker.stop_process_guard();
    let _ = restore_windows_hosts();
    restore_windows_dns(&state.db)
}


#[tauri::command]
pub fn get_app_groups(state: State<'_, AppState>) -> Result<Vec<serde_json::Value>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn.prepare("SELECT id, name, name_ar, description, is_predefined, enabled FROM application_groups ORDER BY is_predefined DESC, name ASC")
        .map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], |r| Ok(serde_json::json!({
        "id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?,
        "name_ar": r.get::<_, String>(2)?, "description": r.get::<_, String>(3)?,
        "is_predefined": r.get::<_, i64>(4)? == 1, "enabled": r.get::<_, i64>(5)? == 1
    }))).map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_blocked_applications(state: State<'_, AppState>) -> Result<Vec<serde_json::Value>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn.prepare("SELECT id, name, executable, install_path, category, group_id, enabled, is_custom, created_at FROM blocked_applications ORDER BY name COLLATE NOCASE ASC")
        .map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], |r| Ok(serde_json::json!({
        "id": r.get::<_, i64>(0)?, "name": r.get::<_, String>(1)?,
        "executable": r.get::<_, String>(2)?, "install_path": r.get::<_, String>(3)?,
        "category": r.get::<_, String>(4)?, "group_id": r.get::<_, Option<String>>(5)?,
        "enabled": r.get::<_, i64>(6)? == 1, "is_custom": r.get::<_, i64>(7)? == 1,
        "created_at": r.get::<_, String>(8)?
    }))).map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_schedules(state: State<'_, AppState>) -> Result<Vec<serde_json::Value>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn.prepare("SELECT id, name, recurrence, days_json, start_time, end_time, strict_mode, group_id, enabled, last_triggered_date, created_at FROM schedules ORDER BY created_at DESC")
        .map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], |r| {
        let days: String = r.get(3)?;
        Ok(serde_json::json!({
            "id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?,
            "recurrence": r.get::<_, String>(2)?,
            "days": serde_json::from_str::<Vec<i64>>(&days).unwrap_or_default(),
            "start_time": r.get::<_, String>(4)?, "end_time": r.get::<_, String>(5)?,
            "strict_mode": r.get::<_, i64>(6)? == 1, "group_id": r.get::<_, Option<String>>(7)?,
            "enabled": r.get::<_, i64>(8)? == 1, "last_triggered_date": r.get::<_, Option<String>>(9)?,
            "created_at": r.get::<_, String>(10)?
        }))
    }).map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_statistics(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let total_minutes: i64 = conn.query_row("SELECT COALESCE(SUM(actual_minutes), 0) FROM session_history", [], |r| r.get(0)).unwrap_or(0);
    let completed: i64 = conn.query_row("SELECT COUNT(*) FROM session_history WHERE status = 'completed'", [], |r| r.get(0)).unwrap_or(0);
    let interrupted: i64 = conn.query_row("SELECT COUNT(*) FROM session_history WHERE status = 'interrupted'", [], |r| r.get(0)).unwrap_or(0);
    let blocked_attempts: i64 = conn.query_row("SELECT COUNT(*) FROM block_events", [], |r| r.get(0)).unwrap_or(0);
    let today = chrono::Utc::now().format("%Y-%m-%d").to_string();
    let today_minutes: i64 = conn.query_row("SELECT COALESCE(SUM(actual_minutes), 0) FROM session_history WHERE substr(ended_at, 1, 10) = ?1", [&today], |r| r.get(0)).unwrap_or(0);
    let goal: i64 = read_setting(&conn, "daily_goal_minutes", "120").parse().unwrap_or(120);
    Ok(serde_json::json!({
        "total_focus_hours": total_minutes as f64 / 60.0,
        "total_focus_minutes": total_minutes,
        "today_focus_minutes": today_minutes,
        "weekly_focus_minutes": total_minutes,
        "daily_goal_minutes": goal,
        "completed_sessions": completed,
        "interrupted_sessions": interrupted,
        "blocked_attempts": blocked_attempts,
        "focus_streak_days": 0,
        "xp_points": completed * 50,
        "rank_key": "recruit",
        "daily_series": [],
        "top_blocked_websites": [],
        "top_blocked_apps": [],
        "recent_events": []
    }))
}
