pub mod applications;
pub mod blocking;
pub mod commands;
pub mod database;
pub mod protection;
pub mod scheduler;
pub mod sessions;
pub mod windows;

use applications::ApplicationBlockingEngine;
use blocking::{restore_windows_dns, restore_windows_hosts, WebsiteBlockingEngine};
use commands::AppState;
use database::init_database;
use scheduler::{engage_protection, spawn_scheduler_loop};
use sessions::reconcile_active_session;
use tauri::Manager;
use windows::{handle_window_close_to_tray, setup_system_tray};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let app_data = app.path().app_data_dir()?;
            let db_pool = init_database(app_data).map_err(|error| {
                eprintln!("Focus Far database initialization failed: {error}");
                std::io::Error::other(format!("Database initialization failed: {error}"))
            })?;
            let web_blocker = WebsiteBlockingEngine::new();
            let app_blocker = ApplicationBlockingEngine::new();

            // Reboot & Restart Recovery: immediately resume all DNS, hosts, HTTP shield, and app blocks
            // if a focus session was running before reboot, or restore clean DNS if timer expired while off.
            if let Some(session) = reconcile_active_session(&db_pool) {
                let enforcing = session.status == "active"
                    && !(session.mode == "pomodoro" && session.pomodoro_phase == "break");
                if enforcing {
                    engage_protection(&db_pool, &web_blocker, &app_blocker);
                }
            } else {
                let _ = restore_windows_hosts();
                let _ = restore_windows_dns(&db_pool);
            }

            spawn_scheduler_loop(db_pool.clone(), web_blocker.clone(), app_blocker.clone());

            let state = AppState {
                db: db_pool,
                web_blocker,
                app_blocker,
            };
            app.manage(state);

            setup_system_tray(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| {
            handle_window_close_to_tray(window, event);
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_runtime_state,
            commands::start_focus_session,
            commands::pause_focus_session,
            commands::resume_focus_session,
            commands::get_session_history,
            commands::get_categories,
            commands::get_blocked_domains,
            commands::get_settings,
            commands::update_settings,
            commands::get_allowed_domains,
            commands::get_app_groups,
            commands::get_blocked_applications,
            commands::get_schedules,
            commands::get_statistics,
            commands::complete_focus_session,
            commands::cancel_focus_session,
            commands::evaluate_domain_rule,
            commands::check_doh_status,
            commands::scan_installed_applications,
            commands::toggle_windows_startup,
            commands::emergency_restore_network,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Focus Far");
}
