use crate::database::DbPool;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FocusSession {
    pub id: String,
    pub name: String,
    pub mode: String,
    pub duration_minutes: i64,
    pub remaining_seconds: i64,
    pub phase_remaining_seconds: i64,
    pub pomodoro_work_minutes: i64,
    pub pomodoro_break_minutes: i64,
    pub pomodoro_cycles: i64,
    pub current_cycle: i64,
    pub pomodoro_phase: String,
    pub phase_ends_at: Option<String>,
    pub status: String,
    pub strict_mode: bool,
    pub allow_pause: bool,
    pub started_at: Option<String>,
    pub ends_at: Option<String>,
}

pub fn reconcile_active_session(db: &DbPool) -> Option<FocusSession> {
    let conn = db.lock().expect("SQLite lock");
    let mut row = conn
        .query_row(
            "SELECT id, name, mode, duration_minutes, remaining_seconds, pomodoro_work_minutes, pomodoro_break_minutes, pomodoro_cycles, current_cycle, pomodoro_phase, phase_ends_at, status, strict_mode, allow_pause, started_at, ends_at FROM focus_sessions WHERE status IN ('active', 'paused') ORDER BY created_at DESC LIMIT 1",
            [],
            |r| {
                Ok(FocusSession {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    mode: r.get::<_, Option<String>>(2)?.unwrap_or_else(|| "standard".into()),
                    duration_minutes: r.get(3)?,
                    remaining_seconds: r.get(4)?,
                    phase_remaining_seconds: r.get(4)?,
                    pomodoro_work_minutes: r.get::<_, Option<i64>>(5)?.unwrap_or(25),
                    pomodoro_break_minutes: r.get::<_, Option<i64>>(6)?.unwrap_or(5),
                    pomodoro_cycles: r.get::<_, Option<i64>>(7)?.unwrap_or(1),
                    current_cycle: r.get::<_, Option<i64>>(8)?.unwrap_or(1),
                    pomodoro_phase: r.get::<_, Option<String>>(9)?.unwrap_or_else(|| "focus".into()),
                    phase_ends_at: r.get(10)?,
                    status: r.get(11)?,
                    strict_mode: r.get::<_, i64>(12)? == 1,
                    allow_pause: r.get::<_, i64>(13)? == 1,
                    started_at: r.get(14)?,
                    ends_at: r.get(15)?,
                })
            },
        )
        .ok()?;

    if row.status == "active" {
        if let Some(ref ends_at) = row.ends_at {
            if let Ok(end_dt) = chrono::DateTime::parse_from_rfc3339(ends_at) {
                let now = chrono::Utc::now();
                let end_utc = end_dt.with_timezone(&chrono::Utc);
                let diff = (end_utc - now).num_seconds();
                if diff <= 0 {
                    let _ = conn.execute(
                        "UPDATE focus_sessions SET status = 'completed', remaining_seconds = 0, completed_at = ?1 WHERE id = ?2",
                        rusqlite::params![now.to_rfc3339(), row.id],
                    );
                    return None;
                }

                let mut phase_diff = diff;
                if row.mode == "pomodoro" {
                    if let Some(ref phase_end_str) = row.phase_ends_at {
                        if let Ok(mut phase_end_dt) = chrono::DateTime::parse_from_rfc3339(phase_end_str).map(|d| d.with_timezone(&chrono::Utc)) {
                            let mut mutated = false;
                            while now >= phase_end_dt && phase_end_dt < end_utc {
                                mutated = true;
                                if row.pomodoro_phase == "focus" {
                                    if row.current_cycle < row.pomodoro_cycles {
                                        row.pomodoro_phase = "break".into();
                                        phase_end_dt += chrono::Duration::minutes(row.pomodoro_break_minutes);
                                    } else {
                                        phase_end_dt = end_utc;
                                        break;
                                    }
                                } else {
                                    row.pomodoro_phase = "focus".into();
                                    row.current_cycle += 1;
                                    phase_end_dt += chrono::Duration::minutes(row.pomodoro_work_minutes);
                                }
                            }
                            if phase_end_dt > end_utc {
                                phase_end_dt = end_utc;
                            }
                            if mutated {
                                let new_phase_end = phase_end_dt.to_rfc3339();
                                let _ = conn.execute(
                                    "UPDATE focus_sessions SET current_cycle = ?1, pomodoro_phase = ?2, phase_ends_at = ?3 WHERE id = ?4",
                                    rusqlite::params![row.current_cycle, row.pomodoro_phase, new_phase_end, row.id],
                                );
                                row.phase_ends_at = Some(new_phase_end);
                            }
                            phase_diff = (phase_end_dt - now).num_seconds().max(0);
                        }
                    }
                }

                return Some(FocusSession {
                    remaining_seconds: diff.max(0),
                    phase_remaining_seconds: phase_diff,
                    ..row
                });
            }
        }
    }
    Some(row)
}
