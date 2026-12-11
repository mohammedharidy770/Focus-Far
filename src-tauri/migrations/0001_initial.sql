-- Focus Far Initial SQLite Schema (v1.0.0)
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
  strict_mode INTEGER NOT NULL DEFAULT 0,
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

CREATE TABLE IF NOT EXISTS dns_backup (
  interface_name TEXT PRIMARY KEY,
  original_dns_json TEXT NOT NULL,
  dhcp_enabled INTEGER NOT NULL,
  backed_up_at TEXT NOT NULL
);
