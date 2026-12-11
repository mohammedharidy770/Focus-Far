use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

pub type DbPool = Arc<Mutex<Connection>>;

pub fn init_database(app_data_dir: PathBuf) -> Result<DbPool, String> {
    std::fs::create_dir_all(&app_data_dir).map_err(|e| format!("Failed creating app data dir: {e}"))?;
    let db_path = app_data_dir.join("focus_far.sqlite");
    let conn = Connection::open(&db_path).map_err(|e| format!("Failed opening SQLite: {e}"))?;

    conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;")
        .map_err(|e| format!("Failed configuring SQLite pragmas: {e}"))?;

    let migration_sql = include_str!("../../migrations/0001_initial.sql");
    conn.execute_batch(migration_sql)
        .map_err(|e| format!("Migration 0001_initial failed: {e}"))?;

    seed_defaults(&conn)?;
    Ok(Arc::new(Mutex::new(conn)))
}

fn seed_defaults(conn: &Connection) -> Result<(), String> {
    let now = chrono::Utc::now().to_rfc3339();
    let default_settings = [
        ("language", "en"),
        ("numeral_system", "en"),
        ("render_quality", "auto"),
        ("notifications_enabled", "true"),
        ("sound_alerts_enabled", "true"),
        ("ambient_sound", "off"),
        ("ambient_volume", "0.35"),
        ("daily_goal_minutes", "120"),
        ("block_doh_endpoints", "true"),
        ("launch_on_startup", "false"),
        ("minimize_to_tray", "true"),
        ("dns_proxy_port", "53"),
        ("ipv6_blocking", "true"),
        ("flush_dns_on_start", "true"),
        ("process_poll_interval_ms", "1500"),
        ("strict_prevent_close", "true"),
        ("backup_dns_primary", "1.1.1.1"),
        ("backup_dns_secondary", "8.8.8.8"),
    ];

    for (key, value) in default_settings {
        conn.execute(
            "INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3)",
            rusqlite::params![key, value, now],
        )
        .map_err(|e| e.to_string())?;
    }

    let cat_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM categories", [], |row| row.get(0))
        .unwrap_or(0);
    if cat_count == 0 {
        let cats = [
            ("social", "Social Media", "وسائل التواصل الاجتماعي", "Social networks and feeds", 1),
            ("video", "Video Platforms", "منصات الفيديو", "Video streaming hubs", 2),
            ("gaming", "Gaming Websites", "مواقع الألعاب", "Game storefronts and arcades", 3),
            ("adult", "Adult Content", "المحتوى غير اللائق", "Explicit portals", 4),
            ("entertainment", "Entertainment", "الترفيه", "Streaming and entertainment", 5),
            ("custom", "Custom Websites", "مواقع مخصصة", "Custom domain rules", 6),
        ];
        for (id, name, name_ar, desc, order) in cats {
            conn.execute(
                "INSERT INTO categories (id, name, name_ar, description, enabled, sort_order) VALUES (?1, ?2, ?3, ?4, 1, ?5)",
                rusqlite::params![id, name, name_ar, desc, order],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    let whatsapp_domains = [
        ("whatsapp.com", "WhatsApp kept accessible by default"),
        ("web.whatsapp.com", "WhatsApp Web kept accessible by default"),
        ("wa.me", "WhatsApp short links kept accessible by default"),
        ("whatsapp.net", "WhatsApp media & CDN kept accessible by default"),
    ];
    for (domain, note) in whatsapp_domains {
        conn.execute(
            "INSERT OR IGNORE INTO allowed_domains (domain, notes, enabled, created_at) VALUES (?1, ?2, 1, ?3)",
            rusqlite::params![domain, note, now],
        )
        .map_err(|e| e.to_string())?;
    }

    Ok(())
}
