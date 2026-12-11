use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WindowEvent,
};

#[cfg(windows)]
pub fn is_process_elevated() -> bool {
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::Security::{GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY};
    use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

    unsafe {
        let mut token: HANDLE = HANDLE::default();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).is_err() {
            return false;
        }
        let mut elevation = TOKEN_ELEVATION::default();
        let mut size = 0u32;
        let ok = GetTokenInformation(
            token,
            TokenElevation,
            Some(&mut elevation as *mut _ as *mut _),
            std::mem::size_of::<TOKEN_ELEVATION>() as u32,
            &mut size,
        )
        .is_ok();
        let _ = CloseHandle(token);
        ok && elevation.TokenIsElevated != 0
    }
}

#[cfg(not(windows))]
pub fn is_process_elevated() -> bool {
    false
}

#[cfg(windows)]
pub fn set_windows_startup(enabled: bool) -> Result<(), String> {
    use winreg::enums::*;
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let (run_key, _) = hkcu
        .create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Run")
        .map_err(|e| format!("Failed opening HKCU Run key: {e}"))?;

    if enabled {
        let exe_path = std::env::current_exe().map_err(|e| e.to_string())?;
        run_key
            .set_value("FocusFar", &exe_path.to_string_lossy().to_string())
            .map_err(|e| format!("Failed registering startup entry: {e}"))?;
    } else {
        let _ = run_key.delete_value("FocusFar");
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn set_windows_startup(_enabled: bool) -> Result<(), String> {
    Ok(())
}

pub fn setup_system_tray(app: &AppHandle) -> tauri::Result<()> {
    let open_item = MenuItem::with_id(app, "open", "Open Focus Far", true, None::<&str>)?;
    let quick_focus = MenuItem::with_id(app, "quick_focus", "Start Quick Focus (25m)", true, None::<&str>)?;
    let exit_item = MenuItem::with_id(app, "exit", "Exit Focus Far", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open_item, &quick_focus, &exit_item])?;

    TrayIconBuilder::new()
        .menu(&menu)
        .tooltip("Focus Far")
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }
            "quick_focus" => {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }
            "exit" => {
                if let Some(state) = app.try_state::<crate::commands::AppState>() {
                    if crate::sessions::reconcile_active_session(&state.db).is_some() {
                        let conn = state.db.lock().expect("SQLite lock");
                        let _ = conn.execute(
                            "INSERT INTO block_events (event_type, target, source_context, session_id, action_taken, created_at) VALUES ('tamper_attempt', 'tray_exit', 'Windows Tray', NULL, 'Prevented tray exit during active focus session', ?1)",
                            rusqlite::params![chrono::Utc::now().to_rfc3339()],
                        );
                        return;
                    }
                }
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }
        })
        .build(app)?;

    Ok(())
}

pub fn handle_window_close_to_tray(window: &tauri::Window, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event {
        api.prevent_close();
        let _ = window.hide();
    }
}
