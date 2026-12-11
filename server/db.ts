import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const DB_PATH = path.join(DATA_DIR, 'focus_far.sqlite');

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

function ensureSessionPomodoroColumns(): void {
  const cols = db.prepare('PRAGMA table_info(focus_sessions)').all() as Array<{ name: string }>;
  const existing = new Set(cols.map((c) => c.name));

  const additions: Array<[string, string]> = [
    ['mode', "TEXT NOT NULL DEFAULT 'standard'"],
    ['pomodoro_work_minutes', 'INTEGER NOT NULL DEFAULT 25'],
    ['pomodoro_break_minutes', 'INTEGER NOT NULL DEFAULT 5'],
    ['pomodoro_cycles', 'INTEGER NOT NULL DEFAULT 1'],
    ['current_cycle', 'INTEGER NOT NULL DEFAULT 1'],
    ['pomodoro_phase', "TEXT NOT NULL DEFAULT 'focus'"],
    ['phase_ends_at', 'TEXT'],
    ['mission_id', 'TEXT'],
  ];

  for (const [col, def] of additions) {
    if (!existing.has(col)) {
      db.exec(`ALTER TABLE focus_sessions ADD COLUMN ${col} ${def};`);
    }
  }
}

export function runMigrations(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      name_ar TEXT NOT NULL,
      description TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS blocked_domains (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      domain TEXT NOT NULL UNIQUE,
      category_id TEXT NOT NULL,
      match_type TEXT NOT NULL DEFAULT 'subdomain',
      enabled INTEGER NOT NULL DEFAULT 1,
      rule_scope TEXT NOT NULL DEFAULT 'persistent',
      group_id TEXT,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS allowed_domains (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      domain TEXT NOT NULL UNIQUE,
      notes TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS application_groups (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      name_ar TEXT NOT NULL,
      description TEXT NOT NULL,
      is_predefined INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS blocked_applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      executable TEXT NOT NULL UNIQUE,
      install_path TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Custom',
      group_id TEXT,
      enabled INTEGER NOT NULL DEFAULT 1,
      is_custom INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS focus_missions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      xp_reward INTEGER NOT NULL DEFAULT 50,
      target_minutes INTEGER NOT NULL DEFAULT 45,
      completed INTEGER NOT NULL DEFAULT 0,
      completed_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS focus_sessions (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'standard',
      duration_minutes INTEGER NOT NULL,
      remaining_seconds INTEGER NOT NULL,
      pomodoro_work_minutes INTEGER NOT NULL DEFAULT 25,
      pomodoro_break_minutes INTEGER NOT NULL DEFAULT 5,
      pomodoro_cycles INTEGER NOT NULL DEFAULT 1,
      current_cycle INTEGER NOT NULL DEFAULT 1,
      pomodoro_phase TEXT NOT NULL DEFAULT 'focus',
      phase_ends_at TEXT,
      status TEXT NOT NULL,
      strict_mode INTEGER NOT NULL DEFAULT 1,
      allow_pause INTEGER NOT NULL DEFAULT 0,
      group_id TEXT,
      mission_id TEXT,
      blocked_domains_json TEXT NOT NULL,
      blocked_apps_json TEXT NOT NULL,
      allowed_domains_json TEXT NOT NULL,
      started_at TEXT,
      paused_at TEXT,
      ends_at TEXT,
      completed_at TEXT,
      schedule_id TEXT,
      recovery_code_hash TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS schedules (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      recurrence TEXT NOT NULL,
      days_json TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      strict_mode INTEGER NOT NULL DEFAULT 1,
      group_id TEXT,
      enabled INTEGER NOT NULL DEFAULT 1,
      last_triggered_date TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS block_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      target TEXT NOT NULL,
      source_context TEXT NOT NULL,
      session_id TEXT,
      action_taken TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS session_history (
      id TEXT PRIMARY KEY,
      session_name TEXT NOT NULL,
      planned_minutes INTEGER NOT NULL,
      actual_minutes INTEGER NOT NULL,
      status TEXT NOT NULL,
      strict_mode INTEGER NOT NULL,
      blocked_attempts INTEGER NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL,
      ended_at TEXT NOT NULL
    );
  `);

  ensureSessionPomodoroColumns();
  seedInitialData();
}

function seedInitialData(): void {
  const now = new Date().toISOString();

  const defaultSettings: Record<string, string> = {
    language: 'en',
    numeral_system: 'en',
    render_quality: 'auto',
    island_lighting: 'auto',
    notifications_enabled: 'true',
    sound_alerts_enabled: 'true',
    ambient_sound: 'off',
    ambient_volume: '0.35',
    daily_goal_minutes: '120',
    block_short_form_feeds: 'true',
    youtube_edu_mode: 'false',
    block_doh_endpoints: 'true',
    launch_on_startup: 'false',
    minimize_to_tray: 'true',
    dns_proxy_port: '53',
    ipv6_blocking: 'true',
    flush_dns_on_start: 'true',
    process_poll_interval_ms: '1500',
    strict_prevent_close: 'true',
    backup_dns_primary: '1.1.1.1',
    backup_dns_secondary: '8.8.8.8',
  };

  const insertSetting = db.prepare(
    'INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)'
  );
  for (const [key, val] of Object.entries(defaultSettings)) {
    insertSetting.run(key, val, now);
  }

  const catCount = (db.prepare('SELECT COUNT(*) as c FROM categories').get() as { c: number }).c;
  if (catCount === 0) {
    const insertCat = db.prepare(
      'INSERT INTO categories (id, name, name_ar, description, enabled, sort_order) VALUES (?, ?, ?, ?, ?, ?)'
    );
    insertCat.run('social', 'Social Media', 'وسائل التواصل الاجتماعي', 'Social networks, feeds, and short-form social timelines', 1, 1);
    insertCat.run('video', 'Video Platforms', 'منصات الفيديو', 'Video streaming hubs and companion clip domains', 1, 2);
    insertCat.run('gaming', 'Gaming Websites', 'مواقع الألعاب', 'Game storefronts, streaming portals, and web arcades', 1, 3);
    insertCat.run('adult', 'Adult Content', 'المحتوى غير اللائق', 'Explicit content portals and adult domains', 1, 4);
    insertCat.run('entertainment', 'Entertainment', 'الترفيه', 'Movies, memes, and casual entertainment portals', 1, 5);
    insertCat.run('custom', 'Custom Websites', 'مواقع مخصصة', 'User-added domains and custom wildcard rules', 1, 6);
  }

  const groupCount = (db.prepare('SELECT COUNT(*) as c FROM application_groups').get() as { c: number }).c;
  if (groupCount === 0) {
    const insertGroup = db.prepare(
      'INSERT INTO application_groups (id, name, name_ar, description, is_predefined, enabled) VALUES (?, ?, ?, ?, ?, ?)'
    );
    insertGroup.run('study_mode', 'Study Mode', 'وضع الدراسة', 'Blocks social media, video distractions, and game launchers while preserving search & academic tools', 1, 1);
    insertGroup.run('deep_work', 'Deep Work', 'العمل العميق', 'Maximum distraction perimeter across video, social, chat, and entertainment apps', 1, 1);
    insertGroup.run('no_social', 'No Social Media', 'حظر التواصل الاجتماعي', 'Restricts social feeds and messaging clients only', 1, 1);
    insertGroup.run('no_entertainment', 'No Entertainment', 'حظر الترفيه', 'Blocks video streaming, gaming stores, and entertainment platforms', 1, 1);
    insertGroup.run('custom_mode', 'Custom Mode', 'وضع مخصص', 'Flexible operator-curated ruleset', 1, 1);
  }

  const domainCount = (db.prepare('SELECT COUNT(*) as c FROM blocked_domains').get() as { c: number }).c;
  if (domainCount === 0) {
    const insertDomain = db.prepare(
      'INSERT OR IGNORE INTO blocked_domains (domain, category_id, match_type, enabled, rule_scope, group_id, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const seedDomains: Array<[string, string, string, number, string, string | null, string, string]> = [
      ['youtube.com', 'video', 'subdomain', 1, 'persistent', 'study_mode', 'Covers www, m, music, and studio subdomains without blocking google.com', now],
      ['youtu.be', 'video', 'subdomain', 1, 'persistent', 'study_mode', 'YouTube short-link redirect domain', now],
      ['youtube-nocookie.com', 'video', 'subdomain', 1, 'persistent', 'study_mode', 'Embedded YouTube privacy domain', now],
      ['facebook.com', 'social', 'subdomain', 1, 'persistent', 'no_social', 'Covers www, m, and web.facebook.com', now],
      ['fb.watch', 'social', 'subdomain', 1, 'persistent', 'no_social', 'Facebook Watch video portal', now],
      ['fb.com', 'social', 'subdomain', 1, 'persistent', 'no_social', 'Facebook short redirect domain', now],
      ['instagram.com', 'social', 'subdomain', 1, 'persistent', 'no_social', 'Instagram web & mobile endpoints', now],
      ['tiktok.com', 'social', 'subdomain', 1, 'persistent', 'no_social', 'TikTok web feeds', now],
      ['x.com', 'social', 'subdomain', 1, 'persistent', 'no_social', 'X / Twitter timeline', now],
      ['twitter.com', 'social', 'subdomain', 1, 'persistent', 'no_social', 'Legacy Twitter host', now],
      ['reddit.com', 'social', 'subdomain', 1, 'persistent', 'deep_work', 'Reddit forums & feeds', now],
      ['twitch.tv', 'gaming', 'subdomain', 1, 'persistent', 'no_entertainment', 'Live game streams', now],
      ['store.steampowered.com', 'gaming', 'exact', 1, 'persistent', 'no_entertainment', 'Steam web store', now],
      ['netflix.com', 'entertainment', 'subdomain', 1, 'persistent', 'no_entertainment', 'Streaming entertainment', now],
      ['9gag.com', 'entertainment', 'subdomain', 1, 'persistent', 'no_entertainment', 'Meme & entertainment feed', now],
    ];
    for (const row of seedDomains) {
      insertDomain.run(...row);
    }
  }

  const allowCount = (db.prepare('SELECT COUNT(*) as c FROM allowed_domains').get() as { c: number }).c;
  const insertAllow = db.prepare(
    'INSERT OR IGNORE INTO allowed_domains (domain, notes, enabled, created_at) VALUES (?, ?, ?, ?)'
  );
  if (allowCount === 0) {
    const defaults: Array<[string, string]> = [
      ['google.com', 'Core search engine kept accessible by default'],
      ['scholar.google.com', 'Academic research index'],
      ['wikipedia.org', 'Reference encyclopedia'],
      ['khanacademy.org', 'Educational courses'],
      ['github.com', 'Software engineering & docs'],
      ['stackoverflow.com', 'Developer Q&A reference'],
    ];
    for (const [domain, notes] of defaults) {
      insertAllow.run(domain, notes, 1, now);
    }
  }

  // Explicitly ensure WhatsApp is excluded and accessible across existing and new databases
  const whatsappFlag = db
    .prepare("SELECT value FROM settings WHERE key = 'whatsapp_excluded_seeded'")
    .get() as { value: string } | undefined;
  if (!whatsappFlag) {
    for (const waDomain of ['whatsapp.com', 'web.whatsapp.com', 'wa.me', 'whatsapp.net']) {
      insertAllow.run(waDomain, 'WhatsApp kept accessible by default', 1, now);
    }
    db.prepare('DELETE FROM blocked_domains WHERE domain IN (?, ?, ?, ?)')
      .run('whatsapp.com', 'web.whatsapp.com', 'wa.me', 'whatsapp.net');
    insertSetting.run('whatsapp_excluded_seeded', 'true', now);
  }

  const appCount = (db.prepare('SELECT COUNT(*) as c FROM blocked_applications').get() as { c: number }).c;
  if (appCount === 0) {
    const insertApp = db.prepare(
      'INSERT OR IGNORE INTO blocked_applications (name, executable, install_path, category, group_id, enabled, is_custom, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const defaultApps: Array<[string, string, string, string, string, number]> = [
      ['Discord', 'Discord.exe', '%LocalAppData%\\Discord\\app\\Discord.exe', 'Communication', 'study_mode', 1],
      ['Steam Client', 'steam.exe', 'C:\\Program Files (x86)\\Steam\\steam.exe', 'Gaming', 'no_entertainment', 1],
      ['GameLoop Emulator', 'AppMarket.exe', 'C:\\Program Files\\TxGameAssistant\\AppMarket\\AppMarket.exe', 'Gaming', 'no_entertainment', 1],
      ['Epic Games Launcher', 'EpicGamesLauncher.exe', 'C:\\Program Files (x86)\\Epic Games\\Launcher\\Portal\\Binaries\\Win64\\EpicGamesLauncher.exe', 'Gaming', 'no_entertainment', 1],
      ['Spotify Desktop', 'Spotify.exe', '%AppData%\\Spotify\\Spotify.exe', 'Entertainment', 'deep_work', 0],
      ['Telegram Desktop', 'Telegram.exe', '%AppData%\\Telegram Desktop\\Telegram.exe', 'Communication', 'no_social', 0],
    ];
    for (const [name, exe, installPath, category, groupId, enabled] of defaultApps) {
      insertApp.run(name, exe, installPath, category, groupId, enabled, 0, now);
    }
  }

  const missionCount = (db.prepare('SELECT COUNT(*) as c FROM focus_missions').get() as { c: number }).c;
  if (missionCount === 0) {
    const insertMission = db.prepare(
      'INSERT INTO focus_missions (id, title, xp_reward, target_minutes, completed, completed_at, created_at) VALUES (?, ?, ?, ?, 0, NULL, ?)'
    );
    insertMission.run('mis_deep_chapter', 'Complete 1 distraction-free study sprint', 75, 45, now);
    insertMission.run('mis_zero_shorts', 'Keep Shorts & Reels blocked for a full session', 90, 60, now);
    insertMission.run('mis_quick_review', 'Review notes and finish daily recap', 50, 25, now);
  }
}

runMigrations();
