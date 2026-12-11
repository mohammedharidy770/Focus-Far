import crypto from 'node:crypto';
import { db } from '../db.js';
import type {
  FocusSessionRecord,
  PomodoroPhase,
  ScheduleRecord,
  SessionHistoryRecord,
  SessionMode,
  StartSessionPayload,
  StartSessionResponse,
} from '../../src/types/focus.js';

function isArabicSetting(): boolean {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'language'").get() as { value: string } | undefined;
  return row?.value === 'ar';
}

interface RawSessionRow {
  id: string;
  name: string;
  mode: string;
  duration_minutes: number;
  remaining_seconds: number;
  pomodoro_work_minutes: number;
  pomodoro_break_minutes: number;
  pomodoro_cycles: number;
  current_cycle: number;
  pomodoro_phase: string;
  phase_ends_at: string | null;
  status: string;
  strict_mode: number;
  allow_pause: number;
  group_id: string | null;
  mission_id: string | null;
  blocked_domains_json: string;
  blocked_apps_json: string;
  allowed_domains_json: string;
  started_at: string | null;
  paused_at: string | null;
  ends_at: string | null;
  completed_at: string | null;
  schedule_id: string | null;
  recovery_code_hash: string | null;
  created_at: string;
}

function parseSessionRow(row: RawSessionRow): FocusSessionRecord {
  const nowMs = Date.now();
  let remaining = row.remaining_seconds;
  let phaseRemaining = row.remaining_seconds;

  // Wall-clock calculation so closing/reopening never loses elapsed time
  if (row.status === 'active' && row.ends_at) {
    const endsMs = Date.parse(row.ends_at);
    remaining = Math.max(0, Math.ceil((endsMs - nowMs) / 1000));
  }
  if (row.status === 'active' && row.phase_ends_at) {
    const phaseEndMs = Date.parse(row.phase_ends_at);
    phaseRemaining = Math.max(0, Math.ceil((phaseEndMs - nowMs) / 1000));
  } else {
    phaseRemaining = remaining;
  }

  return {
    id: row.id,
    name: row.name,
    mode: (row.mode === 'pomodoro' ? 'pomodoro' : 'standard') as SessionMode,
    duration_minutes: row.duration_minutes,
    remaining_seconds: remaining,
    phase_remaining_seconds: phaseRemaining,
    pomodoro_work_minutes: row.pomodoro_work_minutes ?? 25,
    pomodoro_break_minutes: row.pomodoro_break_minutes ?? 5,
    pomodoro_cycles: row.pomodoro_cycles ?? 1,
    current_cycle: row.current_cycle ?? 1,
    pomodoro_phase: (row.pomodoro_phase === 'break' ? 'break' : 'focus') as PomodoroPhase,
    phase_ends_at: row.phase_ends_at,
    status: row.status as FocusSessionRecord['status'],
    strict_mode: row.strict_mode === 1,
    allow_pause: row.allow_pause === 1,
    group_id: row.group_id,
    mission_id: row.mission_id ?? null,
    blocked_domains: JSON.parse(row.blocked_domains_json) as string[],
    blocked_apps: JSON.parse(row.blocked_apps_json) as string[],
    allowed_domains: JSON.parse(row.allowed_domains_json) as string[],
    started_at: row.started_at,
    paused_at: row.paused_at,
    ends_at: row.ends_at,
    completed_at: row.completed_at,
    schedule_id: row.schedule_id,
    created_at: row.created_at,
  };
}

export function reconcileActiveSession(): FocusSessionRecord | null {
  const row = db
    .prepare("SELECT * FROM focus_sessions WHERE status IN ('active', 'paused') ORDER BY created_at DESC LIMIT 1")
    .get() as RawSessionRow | undefined;

  if (!row) return null;

  const nowMs = Date.now();
  if (row.status === 'active' && row.ends_at) {
    const endsMs = Date.parse(row.ends_at);
    if (nowMs >= endsMs) {
      finalizeCompletedSession(row);
      return null;
    }

    // Advance Pomodoro phases sequentially based on wall-clock time
    if (row.mode === 'pomodoro' && row.phase_ends_at) {
      let phase: PomodoroPhase = row.pomodoro_phase === 'break' ? 'break' : 'focus';
      let cycle = row.current_cycle || 1;
      let phaseEndMs = Date.parse(row.phase_ends_at);
      let mutated = false;

      while (nowMs >= phaseEndMs && phaseEndMs < endsMs) {
        mutated = true;
        if (phase === 'focus') {
          if (cycle < row.pomodoro_cycles) {
            phase = 'break';
            phaseEndMs += row.pomodoro_break_minutes * 60 * 1000;
          } else {
            phaseEndMs = endsMs;
            break;
          }
        } else {
          phase = 'focus';
          cycle += 1;
          phaseEndMs += row.pomodoro_work_minutes * 60 * 1000;
        }
      }

      if (phaseEndMs > endsMs) phaseEndMs = endsMs;

      if (mutated) {
        const nextPhaseEndsAt = new Date(phaseEndMs).toISOString();
        db.prepare(
          'UPDATE focus_sessions SET current_cycle = ?, pomodoro_phase = ?, phase_ends_at = ? WHERE id = ?'
        ).run(cycle, phase, nextPhaseEndsAt, row.id);

        row.current_cycle = cycle;
        row.pomodoro_phase = phase;
        row.phase_ends_at = nextPhaseEndsAt;
      }
    }
  }

  return parseSessionRow(row);
}

export function startFocusSession(payload: StartSessionPayload): StartSessionResponse {
  const existing = reconcileActiveSession();
  if (existing) {
    throw new Error(
      isArabicSetting()
        ? 'توجد جلسة تركيز أخرى نشطة ومقفلة حاليًا.'
        : 'Another focus session is already locked and active.'
    );
  }

  const now = new Date();
  const mode: SessionMode = payload.mode === 'pomodoro' ? 'pomodoro' : 'standard';

  let workMins = 25;
  let breakMins = 5;
  let cycles = 1;
  let durationMinutes: number;
  let phaseEndsAt: string;

  if (mode === 'pomodoro') {
    workMins = Math.max(5, Math.min(120, Math.round(payload.pomodoro_work_minutes ?? 25)));
    breakMins = Math.max(1, Math.min(30, Math.round(payload.pomodoro_break_minutes ?? 5)));
    cycles = Math.max(1, Math.min(12, Math.round(payload.pomodoro_cycles ?? 4)));
    durationMinutes = Math.min(720, cycles * workMins + Math.max(0, cycles - 1) * breakMins);
    phaseEndsAt = new Date(now.getTime() + workMins * 60 * 1000).toISOString();
  } else {
    durationMinutes = Math.max(1, Math.min(720, Math.round(payload.duration_minutes)));
    phaseEndsAt = new Date(now.getTime() + durationMinutes * 60 * 1000).toISOString();
  }

  const totalSeconds = durationMinutes * 60;
  const endsAt = new Date(now.getTime() + totalSeconds * 1000).toISOString();
  const id = `ses_${crypto.randomUUID().slice(0, 12)}`;

  // Unbreakable session lock: strict_mode=1 and allow_pause=0 are enforced unconditionally
  db.prepare(`
    INSERT INTO focus_sessions (
      id, name, mode, duration_minutes, remaining_seconds,
      pomodoro_work_minutes, pomodoro_break_minutes, pomodoro_cycles, current_cycle, pomodoro_phase, phase_ends_at,
      status, strict_mode, allow_pause,
      group_id, mission_id, blocked_domains_json, blocked_apps_json, allowed_domains_json,
      started_at, paused_at, ends_at, completed_at, schedule_id, recovery_code_hash, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'focus', ?, 'active', 1, 0, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, NULL, ?)
  `).run(
    id,
    String(payload.name ?? '').trim().slice(0, 80) || 'Tactical Focus Block',
    mode,
    durationMinutes,
    totalSeconds,
    workMins,
    breakMins,
    cycles,
    phaseEndsAt,
    payload.group_id ?? null,
    payload.mission_id ?? null,
    JSON.stringify(Array.isArray(payload.blocked_domains) ? payload.blocked_domains : []),
    JSON.stringify(Array.isArray(payload.blocked_apps) ? payload.blocked_apps : []),
    JSON.stringify(Array.isArray(payload.allowed_domains) ? payload.allowed_domains : []),
    now.toISOString(),
    endsAt,
    payload.schedule_id ?? null,
    now.toISOString()
  );

  const created = db.prepare('SELECT * FROM focus_sessions WHERE id = ?').get(id) as unknown as RawSessionRow;
  return {
    session: parseSessionRow(created),
    recovery_code: null,
  };
}

export function pauseFocusSession(sessionId: string): FocusSessionRecord {
  recordBlockEvent('tamper_attempt', 'session_pause', 'API/UI', sessionId, 'Blocked pause attempt under Unbreakable Lock');
  throw new Error(
    isArabicSetting()
      ? 'القفل المحكم مفعل: الإيقاف المؤقت للجلسة معطّل.'
      : 'Unbreakable lock active: manual pause is disabled.'
  );
}

export function resumeFocusSession(_sessionId: string): FocusSessionRecord {
  throw new Error(
    isArabicSetting()
      ? 'القفل المحكم مفعل: الجلسة تعمل بشكل متواصل حتى نهايتها.'
      : 'Unbreakable lock active: sessions run continuously without manual pause.'
  );
}

function finalizeCompletedSession(row: RawSessionRow): void {
  if (row.status === 'completed' || row.status === 'cancelled') return;

  const nowIso = new Date().toISOString();
  db.prepare("UPDATE focus_sessions SET status = 'completed', remaining_seconds = 0, completed_at = ? WHERE id = ?")
    .run(nowIso, row.id);

  const attempts = (
    db.prepare("SELECT COUNT(*) as c FROM block_events WHERE session_id = ? AND event_type IN ('website', 'application')").get(row.id) as { c: number }
  ).c;

  const focusedMinutes =
    row.mode === 'pomodoro'
      ? Math.min(row.duration_minutes, row.pomodoro_work_minutes * row.pomodoro_cycles)
      : row.duration_minutes;

  db.prepare(`
    INSERT OR IGNORE INTO session_history (
      id, session_name, planned_minutes, actual_minutes, status, strict_mode, blocked_attempts, started_at, ended_at
    ) VALUES (?, ?, ?, ?, 'completed', 1, ?, ?, ?)
  `).run(
    row.id,
    row.name,
    row.duration_minutes,
    focusedMinutes,
    attempts,
    row.started_at ?? row.created_at,
    nowIso
  );

  if (row.mission_id) {
    db.prepare('UPDATE focus_missions SET completed = 1, completed_at = ? WHERE id = ? AND completed = 0')
      .run(nowIso, row.mission_id);
  }
}

export function completeSession(sessionId: string): void {
  const row = db.prepare('SELECT * FROM focus_sessions WHERE id = ?').get(sessionId) as RawSessionRow | undefined;
  if (!row) throw new Error(isArabicSetting() ? 'الجلسة غير موجودة.' : 'Session not found.');
  if (row.status === 'completed' || row.status === 'cancelled') return;

  // Enforce strict wall-clock completion: reject premature completion API calls
  if (row.ends_at) {
    const endsMs = Date.parse(row.ends_at);
    if (Date.now() + 1500 < endsMs) {
      recordBlockEvent(
        'tamper_attempt',
        'early_complete',
        'API',
        sessionId,
        'Rejected premature session completion request before timer expiry'
      );
      throw new Error(
        isArabicSetting()
          ? 'لا يمكن إنهاء الجلسة قبل انتهاء المؤقت بالكامل.'
          : 'Cannot complete session before wall-clock timer expires.'
      );
    }
  }

  finalizeCompletedSession(row);
}

export function cancelFocusSession(sessionId: string, _recoveryCode?: string): void {
  recordBlockEvent(
    'tamper_attempt',
    'session_cancel',
    'API/UI',
    sessionId,
    'Rejected early cancellation under Unbreakable Lock'
  );
  throw new Error(
    isArabicSetting()
      ? 'القفل المحكم مفعل: لا يمكن إلغاء جلسة التركيز قبل انتهائها.'
      : 'Unbreakable lock active: focus sessions cannot be cancelled early.'
  );
}

export function recordBlockEvent(
  eventType: 'website' | 'application' | 'tamper_attempt' | 'recovery',
  target: string,
  sourceContext: string,
  sessionId: string | null,
  actionTaken: string
): void {
  db.prepare(`
    INSERT INTO block_events (event_type, target, source_context, session_id, action_taken, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(eventType, target, sourceContext, sessionId, actionTaken, new Date().toISOString());
}

export function checkAndTriggerSchedules(): ScheduleRecord | null {
  const active = reconcileActiveSession();
  if (active) {
    if (active.schedule_id) {
      const schedRow = db.prepare('SELECT * FROM schedules WHERE id = ?').get(active.schedule_id) as Record<string, unknown> | undefined;
      if (schedRow) {
        return {
          id: String(schedRow.id),
          name: String(schedRow.name),
          recurrence: schedRow.recurrence as ScheduleRecord['recurrence'],
          days: JSON.parse(String(schedRow.days_json)) as number[],
          start_time: String(schedRow.start_time),
          end_time: String(schedRow.end_time),
          strict_mode: schedRow.strict_mode === 1,
          group_id: schedRow.group_id ? String(schedRow.group_id) : null,
          enabled: schedRow.enabled === 1,
          last_triggered_date: schedRow.last_triggered_date ? String(schedRow.last_triggered_date) : null,
          created_at: String(schedRow.created_at),
        };
      }
    }
    return null;
  }

  const now = new Date();
  const day = now.getDay();
  const todayDate = now.toISOString().slice(0, 10);
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  const schedules = db.prepare('SELECT * FROM schedules WHERE enabled = 1').all() as Array<Record<string, unknown>>;
  for (const s of schedules) {
    const days = JSON.parse(String(s.days_json)) as number[];
    const recurrence = String(s.recurrence);
    const startTime = String(s.start_time);
    const endTime = String(s.end_time);
    const lastTriggered = s.last_triggered_date ? String(s.last_triggered_date) : null;

    if (lastTriggered === todayDate) continue;

    const matchesDay =
      recurrence === 'daily' ||
      recurrence === 'once' ||
      days.includes(day);

    if (!matchesDay) continue;

    if (hhmm >= startTime && hhmm < endTime) {
      const [sh, sm] = startTime.split(':').map(Number);
      const [eh, em] = endTime.split(':').map(Number);
      const startTotal = sh * 60 + sm;
      const endTotal = eh * 60 + em;
      const nowTotal = now.getHours() * 60 + now.getMinutes();
      const remainingMins = Math.max(1, endTotal - nowTotal);

      const domains = (
        db.prepare('SELECT domain FROM blocked_domains WHERE enabled = 1').all() as Array<{ domain: string }>
      ).map((d) => d.domain);
      const apps = (
        db.prepare('SELECT executable FROM blocked_applications WHERE enabled = 1').all() as Array<{ executable: string }>
      ).map((a) => a.executable);
      const allowed = (
        db.prepare('SELECT domain FROM allowed_domains WHERE enabled = 1').all() as Array<{ domain: string }>
      ).map((a) => a.domain);

      startFocusSession({
        name: String(s.name),
        mode: 'standard',
        duration_minutes: Math.min(720, Math.max(1, remainingMins || endTotal - startTotal)),
        strict_mode: true,
        allow_pause: false,
        group_id: s.group_id ? String(s.group_id) : null,
        blocked_domains: domains,
        blocked_apps: apps,
        allowed_domains: allowed,
        schedule_id: String(s.id),
      });

      db.prepare('UPDATE schedules SET last_triggered_date = ? WHERE id = ?').run(todayDate, String(s.id));
      if (recurrence === 'once') {
        db.prepare('UPDATE schedules SET enabled = 0 WHERE id = ?').run(String(s.id));
      }
      break;
    }
  }

  return null;
}

export function getHistoryRows(): SessionHistoryRecord[] {
  const rows = db.prepare('SELECT * FROM session_history ORDER BY ended_at DESC').all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    session_name: String(r.session_name),
    planned_minutes: Number(r.planned_minutes),
    actual_minutes: Number(r.actual_minutes),
    status: r.status as 'completed' | 'interrupted',
    strict_mode: r.strict_mode === 1,
    blocked_attempts: Number(r.blocked_attempts),
    started_at: String(r.started_at),
    ended_at: String(r.ended_at),
  }));
}
