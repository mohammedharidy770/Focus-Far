use crate::applications::ApplicationBlockingEngine;
use crate::blocking::{
    apply_windows_doh_policies, apply_windows_hosts_block, backup_and_apply_windows_dns,
    restore_windows_dns, restore_windows_hosts, WebsiteBlockingEngine,
};
use crate::database::DbPool;
use crate::sessions::reconcile_active_session;
use crate::windows::set_windows_startup;
use chrono::{Datelike, Local, Timelike};
use std::sync::atomic::Ordering;

pub fn spawn_scheduler_loop(
    db: DbPool,
    web_blocker: WebsiteBlockingEngine,
    app_blocker: ApplicationBlockingEngine,
) {
    tokio::spawn(async move {
        loop {
            sync_runtime_protection(&db, &web_blocker, &app_blocker);
            if evaluate_due_schedules(&db) {
                sync_runtime_protection(&db, &web_blocker, &app_blocker);
            }
            tokio::time::sleep(std::time::Duration::from_secs(15)).await;
        }
    });
}

pub fn engage_protection(
    db: &DbPool,
    web_blocker: &WebsiteBlockingEngine,
    app_blocker: &ApplicationBlockingEngine,
) {
    let _ = set_windows_startup(true);
    let _ = backup_and_apply_windows_dns(db);
    let _ = apply_windows_hosts_block(db);
    let _ = apply_windows_doh_policies(db);
    web_blocker.start_block_page_server(db.clone());
    web_blocker.start_dns_proxy(db.clone(), "1.1.1.1".into(), true);
    app_blocker.start_process_guard(db.clone(), 1500);
}

pub fn disengage_protection(
    db: &DbPool,
    web_blocker: &WebsiteBlockingEngine,
    app_blocker: &ApplicationBlockingEngine,
) {
    web_blocker.stop_dns_proxy();
    app_blocker.stop_process_guard();
    let _ = restore_windows_hosts();
    let _ = restore_windows_dns(db);
}

fn sync_runtime_protection(
    db: &DbPool,
    web_blocker: &WebsiteBlockingEngine,
    app_blocker: &ApplicationBlockingEngine,
) {
    match reconcile_active_session(db) {
        Some(session) => {
            let enforcing =
                session.status == "active" && !(session.mode == "pomodoro" && session.pomodoro_phase == "break");
            if enforcing {
                if !web_blocker.active.load(Ordering::SeqCst) || !app_blocker.active.load(Ordering::SeqCst) {
                    engage_protection(db, web_blocker, app_blocker);
                }
            } else if web_blocker.active.load(Ordering::SeqCst) || app_blocker.active.load(Ordering::SeqCst) {
                disengage_protection(db, web_blocker, app_blocker);
            }
        }
        None => {
            if web_blocker.active.load(Ordering::SeqCst) || app_blocker.active.load(Ordering::SeqCst) {
                disengage_protection(db, web_blocker, app_blocker);
            }
        }
    }
}

pub fn evaluate_due_schedules(db: &DbPool) -> bool {
    let conn = db.lock().expect("SQLite lock");
    let has_active: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM focus_sessions WHERE status IN ('active', 'paused')",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    if has_active > 0 {
        return false;
    }

    let now = Local::now();
    let weekday = now.weekday().num_days_from_sunday();
    let today_date = now.format("%Y-%m-%d").to_string();
    let current_hhmm = format!("{:02}:{:02}", now.hour(), now.minute());

    let mut stmt = match conn.prepare(
        "SELECT id, name, recurrence, days_json, start_time, end_time, strict_mode, group_id, last_triggered_date FROM schedules WHERE enabled = 1",
    ) {
        Ok(s) => s,
        Err(_) => return false,
    };

    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, i64>(6)?,
                r.get::<_, Option<String>>(7)?,
                r.get::<_, Option<String>>(8)?,
            ))
        })
        .ok();

    let mut triggered = false;
    if let Some(iter) = rows {
        for item in iter.flatten() {
            let (id, name, recurrence, days_json, start_time, end_time, _strict_mode, group_id, last_triggered) = item;
            if last_triggered.as_deref() == Some(today_date.as_str()) {
                continue;
            }
            let days: Vec<u32> = serde_json::from_str(&days_json).unwrap_or_default();
            let day_match = recurrence == "daily" || recurrence == "once" || days.contains(&weekday);
            if !day_match {
                continue;
            }
            if current_hhmm >= start_time && current_hhmm < end_time {
                let end_parts: Vec<i64> = end_time.split(':').filter_map(|p| p.parse().ok()).collect();
                let remaining_mins = if end_parts.len() == 2 {
                    let end_total = end_parts[0] * 60 + end_parts[1];
                    let now_total = (now.hour() as i64) * 60 + (now.minute() as i64);
                    (end_total - now_total).clamp(1, 720)
                } else {
                    60
                };

                let session_id = format!("ses_{}", &uuid::Uuid::new_v4().to_string()[..12]);
                let now_utc = chrono::Utc::now();
                let ends_at = (now_utc + chrono::Duration::minutes(remaining_mins)).to_rfc3339();
                let _ = conn.execute(
                    "INSERT INTO focus_sessions (id, name, duration_minutes, remaining_seconds, status, strict_mode, allow_pause, group_id, blocked_domains_json, blocked_apps_json, allowed_domains_json, started_at, ends_at, schedule_id, created_at) VALUES (?1, ?2, ?3, ?4, 'active', 1, 0, ?5, '[]', '[]', '[]', ?6, ?7, ?8, ?6)",
                    rusqlite::params![
                        session_id,
                        name,
                        remaining_mins,
                        remaining_mins * 60,
                        group_id,
                        now_utc.to_rfc3339(),
                        ends_at,
                        id,
                    ],
                );
                let _ = conn.execute(
                    "UPDATE schedules SET last_triggered_date = ?1 WHERE id = ?2",
                    rusqlite::params![today_date, id],
                );
                triggered = true;
                break;
            }
        }
    }
    triggered
}
