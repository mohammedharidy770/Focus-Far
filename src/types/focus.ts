export type LanguageCode = 'en' | 'ar';
export type NumeralSystem = 'en' | 'abjad';
export type RenderQuality = 'auto' | 'high' | 'eco' | 'off';
export type IslandLightingMode = 'auto' | 'dawn' | 'noon' | 'sunset' | 'night';
export type ActivePage = 'overview' | 'blocklist' | 'schedules' | 'intelligence' | 'settings';
export type AmbientSoundMode = 'off' | 'rain' | 'ocean' | 'night';

export type SessionMode = 'standard' | 'pomodoro';
export type PomodoroPhase = 'focus' | 'break';
export type SessionStatus = 'idle' | 'active' | 'paused' | 'completed' | 'cancelled';
export type RuleMatchType = 'exact' | 'subdomain' | 'wildcard';
export type RuleScope = 'persistent' | 'temporary' | 'scheduled';
export type RecurrenceType = 'daily' | 'weekly' | 'once' | 'custom';

export interface CategoryRecord {
  id: string;
  name: string;
  name_ar: string;
  description: string;
  enabled: boolean;
  sort_order: number;
}

export interface BlockedDomainRecord {
  id: number;
  domain: string;
  category_id: string;
  match_type: RuleMatchType;
  enabled: boolean;
  rule_scope: RuleScope;
  group_id: string | null;
  notes: string;
  created_at: string;
}

export interface AllowedDomainRecord {
  id: number;
  domain: string;
  notes: string;
  enabled: boolean;
  created_at: string;
}

export interface ApplicationGroupRecord {
  id: string;
  name: string;
  name_ar: string;
  description: string;
  is_predefined: boolean;
  enabled: boolean;
}

export interface BlockedApplicationRecord {
  id: number;
  name: string;
  executable: string;
  install_path: string;
  category: string;
  group_id: string | null;
  enabled: boolean;
  is_custom: boolean;
  created_at: string;
}

export interface FocusMissionRecord {
  id: string;
  title: string;
  xp_reward: number;
  target_minutes: number;
  completed: boolean;
  completed_at: string | null;
  created_at: string;
}

export interface FocusSessionRecord {
  id: string;
  name: string;
  mode: SessionMode;
  duration_minutes: number;
  remaining_seconds: number;
  phase_remaining_seconds: number;
  pomodoro_work_minutes: number;
  pomodoro_break_minutes: number;
  pomodoro_cycles: number;
  current_cycle: number;
  pomodoro_phase: PomodoroPhase;
  phase_ends_at: string | null;
  status: SessionStatus;
  strict_mode: boolean;
  allow_pause: boolean;
  group_id: string | null;
  mission_id?: string | null;
  blocked_domains: string[];
  blocked_apps: string[];
  allowed_domains: string[];
  started_at: string | null;
  paused_at: string | null;
  ends_at: string | null;
  completed_at: string | null;
  schedule_id: string | null;
  created_at: string;
}

export interface ScheduleRecord {
  id: string;
  name: string;
  recurrence: RecurrenceType;
  days: number[]; // 0 = Sun ... 6 = Sat
  start_time: string; // HH:mm
  end_time: string; // HH:mm
  strict_mode: boolean;
  group_id: string | null;
  enabled: boolean;
  last_triggered_date: string | null;
  created_at: string;
}

export interface BlockEventRecord {
  id: number;
  event_type: 'website' | 'application' | 'tamper_attempt' | 'recovery';
  target: string;
  source_context: string;
  session_id: string | null;
  action_taken: string;
  created_at: string;
}

export interface SessionHistoryRecord {
  id: string;
  session_name: string;
  planned_minutes: number;
  actual_minutes: number;
  status: 'completed' | 'interrupted';
  strict_mode: boolean;
  blocked_attempts: number;
  started_at: string;
  ended_at: string;
}

export interface AppSettings {
  language: LanguageCode;
  numeral_system: NumeralSystem;
  render_quality: RenderQuality;
  island_lighting: IslandLightingMode;
  notifications_enabled: boolean;
  sound_alerts_enabled: boolean;
  ambient_sound: AmbientSoundMode;
  ambient_volume: number;
  daily_goal_minutes: number;
  block_short_form_feeds: boolean;
  youtube_edu_mode: boolean;
  block_doh_endpoints: boolean;
  launch_on_startup: boolean;
  minimize_to_tray: boolean;
  dns_proxy_port: number;
  ipv6_blocking: boolean;
  flush_dns_on_start: boolean;
  process_poll_interval_ms: number;
  strict_prevent_close: boolean;
  backup_dns_primary: string;
  backup_dns_secondary: string;
}

export interface RuntimeProtectionState {
  runtime: 'tauri_windows' | 'web_engine_preview';
  is_admin: boolean;
  protection_active: boolean;
  dns_proxy_running: boolean;
  process_guard_running: boolean;
  original_dns_backed_up: boolean;
  active_session: FocusSessionRecord | null;
  active_schedule: ScheduleRecord | null;
  blocked_websites_count: number;
  blocked_apps_count: number;
  today_focus_minutes: number;
  total_focus_minutes: number;
  daily_goal_minutes: number;
  focus_streak_days: number;
  completed_sessions_count: number;
  xp_points: number;
  rank_key: string;
}

export interface DomainEvaluationResult {
  domain: string;
  decision: 'BLOCKED' | 'ALLOWED' | 'PASSTHROUGH';
  matched_rule: string | null;
  reason: string;
  ipv4_response: string;
  ipv6_response: string;
  short_form_blocked?: boolean;
  dns_caveats: string[];
}

export interface DohBrowserStatus {
  browser: string;
  policy_state: 'disabled' | 'unknown' | 'enabled_risk';
  detail: string;
}

export interface DohDiagnosticsResult {
  checked_at: string;
  os_dns_servers: string[];
  block_doh_endpoints_enabled: boolean;
  doh_sinkhole_domains: string[];
  browsers: DohBrowserStatus[];
  overall_status: 'hardened' | 'advisory';
  hardening_commands: string[];
}

export interface StatisticsSummary {
  total_focus_hours: number;
  total_focus_minutes: number;
  today_focus_minutes: number;
  weekly_focus_minutes: number;
  daily_goal_minutes: number;
  completed_sessions: number;
  interrupted_sessions: number;
  blocked_attempts: number;
  focus_streak_days: number;
  xp_points: number;
  rank_key: string;
  daily_series: Array<{ date: string; minutes: number; attempts: number }>;
  top_blocked_websites: Array<{ target: string; count: number }>;
  top_blocked_apps: Array<{ target: string; count: number }>;
  recent_events: BlockEventRecord[];
}

export interface StartSessionPayload {
  name: string;
  mode?: SessionMode;
  duration_minutes: number;
  pomodoro_work_minutes?: number;
  pomodoro_break_minutes?: number;
  pomodoro_cycles?: number;
  strict_mode: boolean;
  allow_pause: boolean;
  group_id: string | null;
  mission_id?: string | null;
  blocked_domains: string[];
  blocked_apps: string[];
  allowed_domains: string[];
  schedule_id?: string | null;
}

export interface StartSessionResponse {
  session: FocusSessionRecord;
  recovery_code: string | null;
}
