import { db } from '../db.js';
import type { BlockEventRecord, StatisticsSummary } from '../../src/types/focus.js';

export function computeStatistics(): StatisticsSummary {
  const history = db
    .prepare('SELECT * FROM session_history ORDER BY ended_at DESC')
    .all() as Array<Record<string, unknown>>;

  const events = db
    .prepare('SELECT * FROM block_events ORDER BY created_at DESC LIMIT 200')
    .all() as Array<Record<string, unknown>>;

  const goalRow = db
    .prepare("SELECT value FROM settings WHERE key = 'daily_goal_minutes'")
    .get() as { value: string } | undefined;
  const dailyGoalMinutes = Math.max(15, Math.min(720, Number(goalRow?.value ?? 120) || 120));

  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);

  let totalMinutes = 0;
  let todayMinutes = 0;
  let weeklyMinutes = 0;
  let completed = 0;
  let interrupted = 0;

  const weekAgoMs = now.getTime() - 7 * 86400 * 1000;
  const dayBuckets = new Map<string, { minutes: number; attempts: number }>();

  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400 * 1000).toISOString().slice(0, 10);
    dayBuckets.set(d, { minutes: 0, attempts: 0 });
  }

  const activeDaysSet = new Set<string>();

  for (const row of history) {
    const actual = Number(row.actual_minutes) || 0;
    const endedAt = String(row.ended_at);
    const dayKey = endedAt.slice(0, 10);
    const status = String(row.status);

    totalMinutes += actual;
    if (dayKey === todayStr) todayMinutes += actual;
    if (Date.parse(endedAt) >= weekAgoMs) weeklyMinutes += actual;
    if (status === 'completed') {
      completed += 1;
      activeDaysSet.add(dayKey);
    } else {
      interrupted += 1;
    }

    const bucket = dayBuckets.get(dayKey);
    if (bucket) {
      bucket.minutes += actual;
    }
  }

  let blockedAttempts = 0;
  const websiteCounts = new Map<string, number>();
  const appCounts = new Map<string, number>();

  const allBlockEvents = db
    .prepare("SELECT * FROM block_events WHERE event_type IN ('website', 'application') ORDER BY created_at DESC")
    .all() as Array<Record<string, unknown>>;

  for (const ev of allBlockEvents) {
    blockedAttempts += 1;
    const type = String(ev.event_type);
    const target = String(ev.target);
    const dayKey = String(ev.created_at).slice(0, 10);
    const bucket = dayBuckets.get(dayKey);
    if (bucket) bucket.attempts += 1;

    if (type === 'website') {
      websiteCounts.set(target, (websiteCounts.get(target) ?? 0) + 1);
    } else if (type === 'application') {
      appCounts.set(target, (appCounts.get(target) ?? 0) + 1);
    }
  }

  // Compute consecutive daily streak ending today or yesterday
  let streak = 0;
  let cursor = new Date(now);
  if (!activeDaysSet.has(cursor.toISOString().slice(0, 10))) {
    cursor = new Date(now.getTime() - 86400 * 1000);
  }
  while (activeDaysSet.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor = new Date(cursor.getTime() - 86400 * 1000);
  }

  const topWebsites = Array.from(websiteCounts.entries())
    .map(([target, count]) => ({ target, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  const topApps = Array.from(appCounts.entries())
    .map(([target, count]) => ({ target, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  const recentEvents: BlockEventRecord[] = events.slice(0, 50).map((e) => ({
    id: Number(e.id),
    event_type: e.event_type as BlockEventRecord['event_type'],
    target: String(e.target),
    source_context: String(e.source_context),
    session_id: e.session_id ? String(e.session_id) : null,
    action_taken: String(e.action_taken),
    created_at: String(e.created_at),
  }));

  const missionXpRow = db
    .prepare('SELECT COALESCE(SUM(xp_reward), 0) as xp FROM focus_missions WHERE completed = 1')
    .get() as { xp: number };
  const xpPoints =
    totalMinutes * 10 + (Number(missionXpRow?.xp) || 0) + Math.min(250, blockedAttempts * 5);

  let rankKey = 'observer';
  if (xpPoints >= 3000) rankKey = 'island_master';
  else if (xpPoints >= 1500) rankKey = 'commander';
  else if (xpPoints >= 650) rankKey = 'sentinel';
  else if (xpPoints >= 200) rankKey = 'pathfinder';

  return {
    total_focus_hours: Math.round((totalMinutes / 60) * 10) / 10,
    total_focus_minutes: totalMinutes,
    today_focus_minutes: todayMinutes,
    weekly_focus_minutes: weeklyMinutes,
    daily_goal_minutes: dailyGoalMinutes,
    completed_sessions: completed,
    interrupted_sessions: interrupted,
    blocked_attempts: blockedAttempts,
    focus_streak_days: streak,
    xp_points: xpPoints,
    rank_key: rankKey,
    daily_series: Array.from(dayBuckets.entries()).map(([date, val]) => ({
      date,
      minutes: val.minutes,
      attempts: val.attempts,
    })),
    top_blocked_websites: topWebsites,
    top_blocked_apps: topApps,
    recent_events: recentEvents,
  };
}
