import express from 'express';
import dns from 'node:dns';
import net from 'node:net';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { db, DB_PATH } from './server/db.js';
import {
  DOH_ENDPOINT_DOMAINS,
  evaluateDomain,
  isValidDomainPattern,
  normalizeDomain,
} from './server/engines/blockingEngine.js';
import {
  cancelFocusSession,
  checkAndTriggerSchedules,
  completeSession,
  getHistoryRows,
  pauseFocusSession,
  reconcileActiveSession,
  recordBlockEvent,
  resumeFocusSession,
  startFocusSession,
} from './server/engines/sessionEngine.js';
import { computeStatistics } from './server/engines/statisticsEngine.js';
import type {
  AmbientSoundMode,
  AppSettings,
  DohDiagnosticsResult,
  RuleMatchType,
  RuleScope,
  StartSessionPayload,
} from './src/types/focus.js';

const PORT = 3000;

const VALID_MATCH_TYPES = new Set<RuleMatchType>(['exact', 'subdomain', 'wildcard']);
const VALID_RULE_SCOPES = new Set<RuleScope>(['persistent', 'temporary', 'scheduled']);
const VALID_RECURRENCES = new Set(['daily', 'weekly', 'once', 'custom']);
const VALID_AMBIENT_MODES = new Set<AmbientSoundMode>(['off', 'rain', 'ocean', 'night']);
const VALID_QUALITIES = new Set(['auto', 'high', 'eco', 'off']);
const VALID_ISLAND_LIGHTING = new Set(['auto', 'dawn', 'noon', 'sunset', 'night']);

const SECURITY_LOCKED_SETTINGS = new Set([
  'block_doh_endpoints',
  'ipv6_blocking',
  'flush_dns_on_start',
  'strict_prevent_close',
  'dns_proxy_port',
  'process_poll_interval_ms',
  'launch_on_startup',
  'minimize_to_tray',
  'backup_dns_primary',
  'backup_dns_secondary',
]);

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function lmsg(ar: string, en: string): string {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'language'").get() as { value: string } | undefined;
  return row?.value === 'ar' ? ar : en;
}

function readSettingsMap(): AppSettings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const rawAmbient = map.get('ambient_sound') as AmbientSoundMode;
  return {
    language: map.get('language') === 'ar' ? 'ar' : 'en',
    numeral_system: map.get('numeral_system') === 'abjad' ? 'abjad' : 'en',
    render_quality: VALID_QUALITIES.has(map.get('render_quality') ?? '')
      ? (map.get('render_quality') as AppSettings['render_quality'])
      : 'auto',
    island_lighting: VALID_ISLAND_LIGHTING.has(map.get('island_lighting') ?? '')
      ? (map.get('island_lighting') as AppSettings['island_lighting'])
      : 'auto',
    notifications_enabled: map.get('notifications_enabled') !== 'false',
    sound_alerts_enabled: map.get('sound_alerts_enabled') !== 'false',
    ambient_sound: VALID_AMBIENT_MODES.has(rawAmbient) ? rawAmbient : 'off',
    ambient_volume: Math.max(0, Math.min(1, Number(map.get('ambient_volume') ?? 0.35) || 0.35)),
    daily_goal_minutes: Math.max(15, Math.min(720, Math.round(Number(map.get('daily_goal_minutes') ?? 120) || 120))),
    block_short_form_feeds: map.get('block_short_form_feeds') !== 'false',
    youtube_edu_mode: map.get('youtube_edu_mode') === 'true',
    block_doh_endpoints: map.get('block_doh_endpoints') !== 'false',
    launch_on_startup: map.get('launch_on_startup') === 'true',
    minimize_to_tray: map.get('minimize_to_tray') !== 'false',
    dns_proxy_port: Number(map.get('dns_proxy_port') ?? 53),
    ipv6_blocking: map.get('ipv6_blocking') !== 'false',
    flush_dns_on_start: map.get('flush_dns_on_start') !== 'false',
    process_poll_interval_ms: Number(map.get('process_poll_interval_ms') ?? 1500),
    strict_prevent_close: map.get('strict_prevent_close') !== 'false',
    backup_dns_primary: map.get('backup_dns_primary') ?? '1.1.1.1',
    backup_dns_secondary: map.get('backup_dns_secondary') ?? '8.8.8.8',
  };
}

function parsePositiveIntId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function isValidTimeHHMM(val: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(val);
}

function isValidExeName(exe: string): boolean {
  return /^[a-zA-Z0-9._-]{1,120}\.exe$/i.test(exe);
}

async function createAppServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    next();
  });

  // Background schedule watcher every 15 seconds
  setInterval(() => {
    try {
      checkAndTriggerSchedules();
    } catch {
      // Keep engine resilient
    }
  }, 15000);

  // Runtime state & dashboard telemetry
  app.get('/api/runtime', (_req, res) => {
    checkAndTriggerSchedules();
    const activeSession = reconcileActiveSession();
    const stats = computeStatistics();
    const settings = readSettingsMap();
    const blockedWebCount = (db.prepare('SELECT COUNT(*) as c FROM blocked_domains WHERE enabled = 1').get() as { c: number }).c;
    const blockedAppCount = (db.prepare('SELECT COUNT(*) as c FROM blocked_applications WHERE enabled = 1').get() as { c: number }).c;

    const isEnforcing =
      activeSession?.status === 'active' &&
      !(activeSession.mode === 'pomodoro' && activeSession.pomodoro_phase === 'break');

    let activeSchedule = null;
    if (activeSession?.schedule_id) {
      const s = db.prepare('SELECT * FROM schedules WHERE id = ?').get(activeSession.schedule_id) as Record<string, unknown> | undefined;
      if (s) {
        activeSchedule = {
          id: String(s.id),
          name: String(s.name),
          recurrence: s.recurrence,
          days: JSON.parse(String(s.days_json)),
          start_time: String(s.start_time),
          end_time: String(s.end_time),
          strict_mode: s.strict_mode === 1,
          group_id: s.group_id ? String(s.group_id) : null,
          enabled: s.enabled === 1,
          last_triggered_date: s.last_triggered_date ? String(s.last_triggered_date) : null,
          created_at: String(s.created_at),
        };
      }
    }

    res.json({
      runtime: 'web_engine_preview',
      is_admin: false,
      protection_active: isEnforcing,
      dns_proxy_running: isEnforcing,
      process_guard_running: isEnforcing,
      original_dns_backed_up: true,
      active_session: activeSession,
      active_schedule: activeSchedule,
      blocked_websites_count: blockedWebCount,
      blocked_apps_count: blockedAppCount,
      today_focus_minutes: stats.today_focus_minutes,
      total_focus_minutes: stats.total_focus_minutes,
      daily_goal_minutes: settings.daily_goal_minutes,
      focus_streak_days: stats.focus_streak_days,
      completed_sessions_count: stats.completed_sessions,
      xp_points: stats.xp_points,
      rank_key: stats.rank_key,
    });
  });

  // Sessions API (Unbreakable lock: stop, pause, and early completion are all rejected)
  app.post('/api/sessions/start', (req, res) => {
    try {
      const payload = req.body as StartSessionPayload;
      const result = startFocusSession(payload);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to start session' });
    }
  });

  app.post('/api/sessions/:id/pause', (req, res) => {
    try {
      const updated = pauseFocusSession(req.params.id);
      res.json(updated);
    } catch (err) {
      res.status(403).json({ error: err instanceof Error ? err.message : 'Pause is disabled.' });
    }
  });

  app.post('/api/sessions/:id/resume', (req, res) => {
    try {
      const updated = resumeFocusSession(req.params.id);
      res.json(updated);
    } catch (err) {
      res.status(403).json({ error: err instanceof Error ? err.message : 'Resume is disabled.' });
    }
  });

  app.post('/api/sessions/:id/complete', (req, res) => {
    try {
      completeSession(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(403).json({ error: err instanceof Error ? err.message : 'Unable to complete session' });
    }
  });

  app.post('/api/sessions/:id/cancel', (req, res) => {
    try {
      const { recovery_code } = (req.body ?? {}) as { recovery_code?: string };
      cancelFocusSession(req.params.id, recovery_code);
      res.json({ ok: true });
    } catch (err) {
      res.status(403).json({ error: err instanceof Error ? err.message : 'Session cancellation is locked.' });
    }
  });

  app.get('/api/sessions/history', (_req, res) => {
    res.json(getHistoryRows());
  });

  // Categories & Blocklist API (All rule weakening locked during ANY active session)
  app.get('/api/categories', (_req, res) => {
    const rows = db.prepare('SELECT * FROM categories ORDER BY sort_order ASC').all() as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        id: String(r.id),
        name: String(r.name),
        name_ar: String(r.name_ar),
        description: String(r.description),
        enabled: r.enabled === 1,
        sort_order: Number(r.sort_order),
      }))
    );
  });

  app.patch('/api/categories/:id', (req, res) => {
    const enabled = Boolean(req.body?.enabled);
    const active = reconcileActiveSession();
    if (active && !enabled) {
      recordBlockEvent('tamper_attempt', `category:${req.params.id}`, 'UI', active.id, 'Blocked category disabling during active focus session');
      res.status(403).json({
        error: lmsg(
          'لا يمكن تعطيل الفئات أثناء وجود جلسة تركيز نشطة.',
          'Cannot disable categories while a focus session is active.'
        ),
      });
      return;
    }
    const result = db.prepare('UPDATE categories SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, String(req.params.id));
    if (result.changes === 0) {
      res.status(404).json({ error: lmsg('الفئة غير موجودة.', 'Category not found.') });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/domains', (_req, res) => {
    const rows = db.prepare('SELECT * FROM blocked_domains ORDER BY created_at DESC, id DESC').all() as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        id: Number(r.id),
        domain: String(r.domain),
        category_id: String(r.category_id),
        match_type: String(r.match_type),
        enabled: r.enabled === 1,
        rule_scope: String(r.rule_scope),
        group_id: r.group_id ? String(r.group_id) : null,
        notes: String(r.notes),
        created_at: String(r.created_at),
      }))
    );
  });

  app.post('/api/domains', (req, res) => {
    const active = reconcileActiveSession();
    if (active) {
      recordBlockEvent('tamper_attempt', String(req.body?.domain ?? ''), 'UI', active.id, 'Blocked domain list edits during active focus session');
      res.status(403).json({
        error: lmsg(
          'القفل النشط يمنع تعديل قائمة المواقع أثناء الجلسة.',
          'Active focus lock prevents modifying the blocklist during an active session.'
        ),
      });
      return;
    }
    const rawDomain = String(req.body?.domain ?? '');
    const clean = normalizeDomain(rawDomain);
    if (!isValidDomainPattern(clean)) {
      res.status(400).json({
        error: lmsg(
          'صيغة النطاق غير صالحة.',
          'Invalid domain or wildcard syntax (e.g. youtube.com or *.example.com).'
        ),
      });
      return;
    }
    const categoryId = String(req.body?.category_id ?? 'custom');
    const catExists = db.prepare('SELECT 1 FROM categories WHERE id = ?').get(categoryId);
    if (!catExists) {
      res.status(400).json({ error: lmsg('الفئة المختارة غير صالحة.', 'Invalid category specified.') });
      return;
    }
    const matchType = VALID_MATCH_TYPES.has(req.body?.match_type) ? (req.body.match_type as RuleMatchType) : 'subdomain';
    const ruleScope = VALID_RULE_SCOPES.has(req.body?.rule_scope) ? (req.body.rule_scope as RuleScope) : 'persistent';
    const groupId = req.body?.group_id ? String(req.body.group_id) : null;
    const notes = String(req.body?.notes ?? '').slice(0, 240);

    try {
      db.prepare(`
        INSERT INTO blocked_domains (domain, category_id, match_type, enabled, rule_scope, group_id, notes, created_at)
        VALUES (?, ?, ?, 1, ?, ?, ?, ?)
      `).run(clean, categoryId, matchType, ruleScope, groupId, notes, new Date().toISOString());
      res.json({ ok: true, domain: clean });
    } catch {
      res.status(409).json({
        error: lmsg(
          `الموقع ${clean} مضاف بالفعل في قائمة الحظر.`,
          `${clean} is already in the blocklist.`
        ),
      });
    }
  });

  app.patch('/api/domains/:id', (req, res) => {
    const numId = parsePositiveIntId(req.params.id);
    if (!numId) {
      res.status(400).json({ error: lmsg('معرّف الموقع غير صالح.', 'Invalid domain ID.') });
      return;
    }
    const active = reconcileActiveSession();
    const enabled = Boolean(req.body?.enabled);
    if (active && !enabled) {
      recordBlockEvent('tamper_attempt', `domain_id:${numId}`, 'UI', active.id, 'Prevented disabling domain during active session');
      res.status(403).json({
        error: lmsg(
          'القفل النشط يمنع تعطيل حظر المواقع في منتصف الجلسة.',
          'Active focus lock prevents disabling blocked domains mid-session.'
        ),
      });
      return;
    }
    db.prepare('UPDATE blocked_domains SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, numId);
    res.json({ ok: true });
  });

  app.delete('/api/domains/:id', (req, res) => {
    const numId = parsePositiveIntId(req.params.id);
    if (!numId) {
      res.status(400).json({ error: lmsg('معرّف الموقع غير صالح.', 'Invalid domain ID.') });
      return;
    }
    const active = reconcileActiveSession();
    if (active) {
      recordBlockEvent('tamper_attempt', `domain_id:${numId}`, 'UI', active.id, 'Prevented deleting domain during active session');
      res.status(403).json({
        error: lmsg(
          'القفل النشط يمنع حذف المواقع المحظورة في منتصف الجلسة.',
          'Active focus lock prevents removing blocked domains mid-session.'
        ),
      });
      return;
    }
    db.prepare('DELETE FROM blocked_domains WHERE id = ?').run(numId);
    res.json({ ok: true });
  });

  app.post('/api/domains/import', (req, res) => {
    const active = reconcileActiveSession();
    if (active) {
      recordBlockEvent('tamper_attempt', 'domains_import', 'UI', active.id, 'Blocked domain import during active focus session');
      res.status(403).json({
        error: lmsg(
          'القفل النشط يمنع استيراد القوائم أثناء الجلسة.',
          'Active focus lock prevents importing rules mid-session.'
        ),
      });
      return;
    }
    const items = Array.isArray(req.body?.domains) ? req.body.domains.slice(0, 500) : [];
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT OR IGNORE INTO blocked_domains (domain, category_id, match_type, enabled, rule_scope, group_id, notes, created_at)
      VALUES (?, ?, ?, 1, 'persistent', NULL, ?, ?)
    `);
    let added = 0;
    for (const item of items) {
      const clean = normalizeDomain(String(item?.domain ?? item));
      if (isValidDomainPattern(clean)) {
        const cat = typeof item?.category_id === 'string' && item.category_id === 'social' ? 'social' : 'custom';
        const match = VALID_MATCH_TYPES.has(item?.match_type) ? item.match_type : 'subdomain';
        const result = stmt.run(clean, cat, match, String(item?.notes ?? 'Imported rule').slice(0, 200), now);
        if (result.changes > 0) added += 1;
      }
    }
    res.json({ added });
  });

  // Allowlist API
  app.get('/api/allowlist', (_req, res) => {
    const rows = db.prepare('SELECT * FROM allowed_domains ORDER BY id ASC').all() as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        id: Number(r.id),
        domain: String(r.domain),
        notes: String(r.notes),
        enabled: r.enabled === 1,
        created_at: String(r.created_at),
      }))
    );
  });

  app.post('/api/allowlist', (req, res) => {
    const active = reconcileActiveSession();
    if (active) {
      recordBlockEvent('tamper_attempt', String(req.body?.domain ?? ''), 'UI', active.id, 'Prevented allowlist expansion during active session');
      res.status(403).json({
        error: lmsg(
          'القفل النشط يمنع إضافة استثناءات جديدة أثناء الجلسة.',
          'Active focus lock prevents adding allowlist exceptions mid-session.'
        ),
      });
      return;
    }
    const clean = normalizeDomain(String(req.body?.domain ?? ''));
    if (!isValidDomainPattern(clean)) {
      res.status(400).json({ error: lmsg('صيغة النطاق غير صالحة.', 'Invalid domain format.') });
      return;
    }
    try {
      db.prepare('INSERT INTO allowed_domains (domain, notes, enabled, created_at) VALUES (?, ?, 1, ?)')
        .run(clean, String(req.body?.notes ?? '').slice(0, 200), new Date().toISOString());
      res.json({ ok: true });
    } catch {
      res.status(409).json({
        error: lmsg(
          `الموقع ${clean} موجود بالفعل في القائمة المسموحة.`,
          `${clean} is already allowlisted.`
        ),
      });
    }
  });

  app.delete('/api/allowlist/:id', (req, res) => {
    const numId = parsePositiveIntId(req.params.id);
    if (!numId) {
      res.status(400).json({ error: lmsg('معرّف الاستثناء غير صالح.', 'Invalid allowlist ID.') });
      return;
    }
    const active = reconcileActiveSession();
    if (active) {
      recordBlockEvent('tamper_attempt', `allowlist_id:${numId}`, 'UI', active.id, 'Prevented allowlist edits during active session');
      res.status(403).json({
        error: lmsg(
          'القفل النشط يمنع تعديل قائمة الاستثناءات أثناء الجلسة.',
          'Active focus lock prevents modifying allowlist exceptions mid-session.'
        ),
      });
      return;
    }
    db.prepare('DELETE FROM allowed_domains WHERE id = ?').run(numId);
    res.json({ ok: true });
  });

  // Domain & URL resolution verifier (supports smart Shorts/Reels & YouTube Edu checks while keeping WhatsApp excluded)
  app.post('/api/domains/evaluate', (req, res) => {
    const domain = String(req.body?.domain ?? '');
    const recordEvent = Boolean(req.body?.record_event);
    const active = reconcileActiveSession();
    const settings = readSettingsMap();
    const evaluation = evaluateDomain(
      domain,
      active?.blocked_domains ?? [],
      active?.allowed_domains ?? [],
      settings.ipv6_blocking,
      settings.block_doh_endpoints,
      {
        blockShortFormFeeds: settings.block_short_form_feeds,
        youtubeEduMode: settings.youtube_edu_mode,
        lang: settings.language,
      }
    );

    if (recordEvent && evaluation.decision === 'BLOCKED') {
      recordBlockEvent(
        'website',
        evaluation.domain,
        String(req.body?.browser ?? 'DNS Resolver Test').slice(0, 80),
        active?.id ?? null,
        `Blocked (${evaluation.ipv4_response})`
      );
    }
    res.json(evaluation);
  });

  // Browser DoH & DNS Diagnostics Inspector
  app.get('/api/diagnostics/doh', (_req, res) => {
    const settings = readSettingsMap();
    const isAr = settings.language === 'ar';
    const osServers = dns.getServers();
    const dohProtected = settings.block_doh_endpoints;

    const result: DohDiagnosticsResult = {
      checked_at: new Date().toISOString(),
      os_dns_servers: osServers,
      block_doh_endpoints_enabled: dohProtected,
      doh_sinkhole_domains: DOH_ENDPOINT_DOMAINS,
      overall_status: dohProtected ? 'hardened' : 'advisory',
      browsers: [
        {
          browser: isAr ? 'مايكروسوفت إيدج' : 'Microsoft Edge',
          policy_state: dohProtected ? 'disabled' : 'enabled_risk',
          detail: dohProtected
            ? isAr
              ? 'تم حجب خوادم التصفح المشفر؛ يمكنك تطبيق سياسة التأمين على ويندوز لإغلاق العناوين المباشرة.'
              : 'Public DoH hostnames sinkholed; apply Edge DnsOverHttpsMode=off policy on Windows for IP-literal DoH lock.'
            : isAr
            ? 'حجب خوادم التصفح المشفر معطّل؛ قد يتجاوز المتصفح الحماية المحلية.'
            : 'DoH endpoint sinkholing disabled; Edge Secure DNS may bypass port 53.',
        },
        {
          browser: isAr ? 'جوجل كروم وبريف' : 'Google Chrome / Brave',
          policy_state: dohProtected ? 'disabled' : 'enabled_risk',
          detail: dohProtected
            ? isAr
              ? 'تم حجب خوادم التصفح المشفر؛ يُنصح بتطبيق أمر التأمين لإغلاق أي عناوين بديلة.'
              : 'Public DoH hostnames sinkholed; set Chrome DnsOverHttpsMode=off policy to lock out hardcoded resolver IPs.'
            : isAr
            ? 'قد يتجاوز الاتصال الآمن في كروم وبريف الفلتر المحلي.'
            : 'Chrome/Brave Secure DNS may bypass local DNS filtering.',
        },
        {
          browser: isAr ? 'موزيلا فايرفوكس' : 'Mozilla Firefox',
          policy_state: dohProtected ? 'disabled' : 'enabled_risk',
          detail: dohProtected
            ? isAr
              ? 'تم حجب نطاقات التحقق المشفرة لإعادة التوجيه تلقائيًا نحو الحماية المحلية.'
              : 'mozilla.cloudflare-dns.com & dns.quad9.net sinkholed (triggers DoH canary fallback to system DNS).'
            : isAr
            ? 'المحلل المشفر في فايرفوكس يعمل دون حظر التحقق.'
            : 'Firefox TRR (Trusted Recursive Resolver) enabled without sinkhole canary block.',
        },
      ],
      hardening_commands: [
        'reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge" /v DnsOverHttpsMode /t REG_SZ /d off /f',
        'reg add "HKLM\\SOFTWARE\\Policies\\Google\\Chrome" /v DnsOverHttpsMode /t REG_SZ /d off /f',
        'reg add "HKLM\\SOFTWARE\\Policies\\BraveSoftware\\Brave" /v DnsOverHttpsMode /t REG_SZ /d off /f',
        'reg add "HKLM\\SOFTWARE\\Policies\\Mozilla\\Firefox" /v DNSOverHTTPS /t REG_DWORD /d 0 /f',
      ],
    };
    res.json(result);
  });

  // Application Groups & Applications API
  app.get('/api/app-groups', (_req, res) => {
    const rows = db.prepare('SELECT * FROM application_groups').all() as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        id: String(r.id),
        name: String(r.name),
        name_ar: String(r.name_ar),
        description: String(r.description),
        is_predefined: r.is_predefined === 1,
        enabled: r.enabled === 1,
      }))
    );
  });

  app.get('/api/applications', (_req, res) => {
    const rows = db.prepare('SELECT * FROM blocked_applications ORDER BY is_custom DESC, name ASC').all() as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        id: Number(r.id),
        name: String(r.name),
        executable: String(r.executable),
        install_path: String(r.install_path),
        category: String(r.category),
        group_id: r.group_id ? String(r.group_id) : null,
        enabled: r.enabled === 1,
        is_custom: r.is_custom === 1,
        created_at: String(r.created_at),
      }))
    );
  });

  app.post('/api/applications', (req, res) => {
    const active = reconcileActiveSession();
    if (active) {
      recordBlockEvent('tamper_attempt', String(req.body?.executable ?? ''), 'UI', active.id, 'Blocked adding app rule during active focus session');
      res.status(403).json({
        error: lmsg(
          'القفل النشط يمنع تعديل قائمة التطبيقات أثناء الجلسة.',
          'Active focus lock prevents modifying applications mid-session.'
        ),
      });
      return;
    }
    const name = String(req.body?.name ?? '').trim().slice(0, 80);
    const executable = String(req.body?.executable ?? '').trim();
    const installPath = String(req.body?.install_path ?? '').trim().slice(0, 260);
    const category = String(req.body?.category ?? 'Custom').trim().slice(0, 40);
    const groupId = req.body?.group_id ? String(req.body.group_id) : 'custom_mode';

    if (!name || !isValidExeName(executable)) {
      res.status(400).json({
        error: lmsg(
          'يرجى إدخال اسم التطبيق واسم ملف تنفيذي صالح.',
          'Valid application name and .exe filename (e.g. Discord.exe) are required.'
        ),
      });
      return;
    }

    try {
      db.prepare(`
        INSERT INTO blocked_applications (name, executable, install_path, category, group_id, enabled, is_custom, created_at)
        VALUES (?, ?, ?, ?, ?, 1, 1, ?)
      `).run(name, executable, installPath, category, groupId, new Date().toISOString());
      res.json({ ok: true });
    } catch {
      res.status(409).json({
        error: lmsg(`التطبيق مسجل بالفعل.`, `${executable} is already registered.`),
      });
    }
  });

  app.patch('/api/applications/:id', (req, res) => {
    const numId = parsePositiveIntId(req.params.id);
    if (!numId) {
      res.status(400).json({ error: lmsg('معرّف التطبيق غير صالح.', 'Invalid application ID.') });
      return;
    }
    const active = reconcileActiveSession();
    const { enabled, group_id } = req.body as { enabled?: boolean; group_id?: string | null };
    if (active && enabled === false) {
      recordBlockEvent('tamper_attempt', `app_id:${numId}`, 'UI', active.id, 'Blocked unblocking application during active session');
      res.status(403).json({
        error: lmsg(
          'القفل النشط يمنع فك حظر التطبيقات أثناء الجلسة.',
          'Active focus lock prevents unblocking applications mid-session.'
        ),
      });
      return;
    }
    if (typeof enabled === 'boolean') {
      db.prepare('UPDATE blocked_applications SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, numId);
    }
    if (group_id !== undefined) {
      if (active) {
        res.status(403).json({
          error: lmsg(
            'لا يمكن تغيير مجموعات التطبيقات أثناء الجلسة.',
            'Cannot reassign application groups while a focus session is active.'
          ),
        });
        return;
      }
      db.prepare('UPDATE blocked_applications SET group_id = ? WHERE id = ?').run(group_id, numId);
    }
    res.json({ ok: true });
  });

  app.delete('/api/applications/:id', (req, res) => {
    const numId = parsePositiveIntId(req.params.id);
    if (!numId) {
      res.status(400).json({ error: lmsg('معرّف التطبيق غير صالح.', 'Invalid application ID.') });
      return;
    }
    const active = reconcileActiveSession();
    if (active) {
      recordBlockEvent('tamper_attempt', `app_id:${numId}`, 'UI', active.id, 'Prevented removing application rule during active session');
      res.status(403).json({
        error: lmsg(
          'القفل النشط يمنع حذف قواعد التطبيقات أثناء الجلسة.',
          'Active focus lock prevents removing application rules mid-session.'
        ),
      });
      return;
    }
    db.prepare('DELETE FROM blocked_applications WHERE id = ?').run(numId);
    res.json({ ok: true });
  });

  app.post('/api/applications/test-block', (req, res) => {
    const executable = String(req.body?.executable ?? '').trim();
    const active = reconcileActiveSession();
    const isAr = readSettingsMap().language === 'ar';
    const row = db.prepare('SELECT * FROM blocked_applications WHERE executable = ? AND enabled = 1').get(executable) as Record<string, unknown> | undefined;
    if (!row) {
      res.json({
        blocked: false,
        reason: isAr ? 'التطبيق غير مفعل في قائمة الحظر.' : 'Application is not in active block list.',
      });
      return;
    }
    if (!active || active.status !== 'active' || (active.mode === 'pomodoro' && active.pomodoro_phase === 'break')) {
      res.json({
        blocked: false,
        reason: isAr
          ? 'لا توجد جولة تركيز نشطة حاليًا؛ يبدأ الإنهاء التلقائي بمجرد بدء الجلسة.'
          : 'No active focus blocking phase running. Enforcement starts when focus round is active.',
      });
      return;
    }
    recordBlockEvent('application', executable, 'Windows Process Guard', active.id, 'Process terminated by Focus Far guard');
    res.json({
      blocked: true,
      reason: isAr
        ? `طابق الملف التنفيذي قاعدة الحماية النشطة وتم تسجيله.`
        : `${executable} matched active process policy and was logged.`,
    });
  });

  // Schedules API
  app.get('/api/schedules', (_req, res) => {
    const rows = db.prepare('SELECT * FROM schedules ORDER BY start_time ASC').all() as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        id: String(r.id),
        name: String(r.name),
        recurrence: r.recurrence,
        days: JSON.parse(String(r.days_json)),
        start_time: String(r.start_time),
        end_time: String(r.end_time),
        strict_mode: r.strict_mode === 1,
        group_id: r.group_id ? String(r.group_id) : null,
        enabled: r.enabled === 1,
        last_triggered_date: r.last_triggered_date ? String(r.last_triggered_date) : null,
        created_at: String(r.created_at),
      }))
    );
  });

  app.post('/api/schedules', (req, res) => {
    const active = reconcileActiveSession();
    if (active) {
      recordBlockEvent('tamper_attempt', String(req.body?.name ?? 'schedule'), 'UI', active.id, 'Blocked schedule creation during active focus session');
      res.status(403).json({
        error: lmsg(
          'القفل النشط يمنع تعديل الجداول أثناء الجلسة.',
          'Active focus lock prevents modifying schedules mid-session.'
        ),
      });
      return;
    }
    const name = String(req.body?.name ?? '').trim().slice(0, 80);
    const recurrence = VALID_RECURRENCES.has(req.body?.recurrence) ? String(req.body.recurrence) : 'daily';
    const rawDays = Array.isArray(req.body?.days) ? req.body.days : [1, 2, 3, 4, 5];
    const days = rawDays
      .map((d: unknown) => Number(d))
      .filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6);
    const startTime = String(req.body?.start_time ?? '09:00');
    const endTime = String(req.body?.end_time ?? '11:00');
    const groupId = req.body?.group_id ? String(req.body.group_id) : 'study_mode';

    if (!name || !isValidTimeHHMM(startTime) || !isValidTimeHHMM(endTime) || startTime >= endTime) {
      res.status(400).json({
        error: lmsg(
          'يتطلب الجدول اسمًا واضحًا ووقت انتهاء بعد وقت البداية.',
          'Schedule requires a valid name, HH:mm times, and end time after start time.'
        ),
      });
      return;
    }

    const id = `sch_${Date.now().toString(36)}`;
    db.prepare(`
      INSERT INTO schedules (id, name, recurrence, days_json, start_time, end_time, strict_mode, group_id, enabled, last_triggered_date, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, 1, NULL, ?)
    `).run(id, name, recurrence, JSON.stringify(days.length ? days : [1, 2, 3, 4, 5]), startTime, endTime, groupId, new Date().toISOString());
    res.json({ ok: true, id });
  });

  app.patch('/api/schedules/:id', (req, res) => {
    const active = reconcileActiveSession();
    const enabled = Boolean(req.body?.enabled);
    if (active && !enabled) {
      recordBlockEvent('tamper_attempt', `schedule:${req.params.id}`, 'UI', active.id, 'Blocked disabling schedule during active focus session');
      res.status(403).json({
        error: lmsg(
          'لا يمكن تعطيل الجداول أثناء وجود جلسة تركيز نشطة.',
          'Cannot disable schedules while a focus session is active.'
        ),
      });
      return;
    }
    db.prepare('UPDATE schedules SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, String(req.params.id));
    res.json({ ok: true });
  });

  app.delete('/api/schedules/:id', (req, res) => {
    const active = reconcileActiveSession();
    if (active) {
      recordBlockEvent('tamper_attempt', `schedule:${req.params.id}`, 'UI', active.id, 'Blocked deleting schedule during active focus session');
      res.status(403).json({
        error: lmsg(
          'لا يمكن حذف الجداول أثناء وجود جلسة تركيز نشطة.',
          'Cannot delete schedules while a focus session is active.'
        ),
      });
      return;
    }
    db.prepare('DELETE FROM schedules WHERE id = ?').run(String(req.params.id));
    res.json({ ok: true });
  });

  // Focus Missions & XP API
  app.get('/api/missions', (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM focus_missions ORDER BY completed ASC, created_at DESC')
      .all() as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        id: String(r.id),
        title: String(r.title),
        xp_reward: Number(r.xp_reward),
        target_minutes: Number(r.target_minutes),
        completed: r.completed === 1,
        completed_at: r.completed_at ? String(r.completed_at) : null,
        created_at: String(r.created_at),
      }))
    );
  });

  app.post('/api/missions', (req, res) => {
    const active = reconcileActiveSession();
    if (active) {
      recordBlockEvent('tamper_attempt', 'mission_create', 'UI', active.id, 'Locked mission edits during active focus session');
      res.status(403).json({
        error: lmsg(
          'المهام مقفلة للقراءة فقط أثناء جلسة التركيز النشطة.',
          'Missions cannot be added or modified during an active focus session.'
        ),
      });
      return;
    }
    const title = String(req.body?.title ?? '').trim().slice(0, 120);
    if (!title) {
      res.status(400).json({ error: lmsg('عنوان المهمة مطلوب.', 'Mission title is required.') });
      return;
    }
    const targetMinutes = Math.max(5, Math.min(240, Math.round(Number(req.body?.target_minutes ?? 45) || 45)));
    const xpReward = Math.max(20, Math.min(300, Math.round(Number(req.body?.xp_reward ?? Math.round(targetMinutes * 1.5)) || 60)));
    const id = `mis_${Date.now().toString(36)}`;
    db.prepare(`
      INSERT INTO focus_missions (id, title, xp_reward, target_minutes, completed, completed_at, created_at)
      VALUES (?, ?, ?, ?, 0, NULL, ?)
    `).run(id, title, xpReward, targetMinutes, new Date().toISOString());
    res.json({ ok: true, id });
  });

  app.patch('/api/missions/:id', (req, res) => {
    const active = reconcileActiveSession();
    if (active) {
      recordBlockEvent('tamper_attempt', `mission:${req.params.id}`, 'UI', active.id, 'Locked mission edits during active focus session');
      res.status(403).json({
        error: lmsg(
          'المهام مقفلة للقراءة فقط أثناء جلسة التركيز النشطة.',
          'Missions cannot be edited while a focus session is active.'
        ),
      });
      return;
    }
    const completed = Boolean(req.body?.completed);
    const completedAt = completed ? new Date().toISOString() : null;
    const result = db
      .prepare('UPDATE focus_missions SET completed = ?, completed_at = ? WHERE id = ?')
      .run(completed ? 1 : 0, completedAt, String(req.params.id));
    if (result.changes === 0) {
      res.status(404).json({ error: lmsg('المهمة غير موجودة.', 'Mission not found.') });
      return;
    }
    res.json({ ok: true });
  });

  app.delete('/api/missions/:id', (req, res) => {
    const active = reconcileActiveSession();
    if (active) {
      recordBlockEvent('tamper_attempt', `mission_del:${req.params.id}`, 'UI', active.id, 'Locked mission deletion during active focus session');
      res.status(403).json({
        error: lmsg(
          'لا يمكن حذف المهام أثناء جلسة التركيز النشطة.',
          'Missions cannot be deleted while a focus session is active.'
        ),
      });
      return;
    }
    db.prepare('DELETE FROM focus_missions WHERE id = ?').run(String(req.params.id));
    res.json({ ok: true });
  });

  // Statistics & Block Events
  app.get('/api/statistics', (_req, res) => {
    res.json(computeStatistics());
  });

  // Standalone Browser Interception Screen (when hosts/proxy redirects blocked navigation)
  app.get('/blocked', (req, res) => {
    const active = reconcileActiveSession();
    const settings = readSettingsMap();
    const lang = req.query.lang === 'ar' || (req.query.lang !== 'en' && settings.language === 'ar') ? 'ar' : 'en';
    const domain = escapeHtml(String(req.query.domain ?? 'youtube.com').slice(0, 140));
    const sessionTitle = escapeHtml(active?.name ?? (lang === 'ar' ? 'جلسة التركيز النشطة' : 'Active Focus Session'));
    const endsIso = active?.ends_at ?? new Date(Date.now() + 25 * 60000).toISOString();
    const remainingSec = active?.remaining_seconds ?? 1500;
    const isAr = lang === 'ar';

    const quotes = isAr
      ? [
          'كل دقيقة تحفظها من التشتيت تقرّبك خطوة حقيقية من هدفك الكبير.',
          'الانضباط لحظة تعب عابرة، لكن ثماره تبقى معك عمرًا كاملاً.',
          'لا تساوم على مستقبلك مقابل دقائق من التصفح العشوائي.',
          'الوقت الذي تحميه اليوم هو الاستثمار الوحيد الذي لا يخسر أبدًا.',
          'أنت أقوى من لحظة ملل عابرة؛ أكمل الجلسة وستشعر بالفخر بعد قليل.',
          'التركيز العميق هو الفارق الحقيقي بين من يحلم ومن ينفذ.',
        ]
      : [
          'Every distraction you refuse today brings your real goal closer.',
          'Discipline feels demanding for an hour; regret lasts far longer.',
          'Do not trade your future for a few minutes of endless scrolling.',
          'Guarded time is the only investment that pays back every single day.',
          'You are stronger than temporary boredom—finish this block proud.',
          'Deep focus is what separates those who wish from those who build.',
        ];

    let missionTitle = '';
    if (active?.mission_id) {
      const mRow = db.prepare('SELECT title FROM focus_missions WHERE id = ?').get(active.mission_id) as { title: string } | undefined;
      if (mRow?.title) missionTitle = escapeHtml(mRow.title);
    }

    const html = `<!doctype html>
<html lang="${isAr ? 'ar' : 'en'}" dir="${isAr ? 'rtl' : 'ltr'}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Focus Far — ${domain}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      background:
        radial-gradient(circle at 50% 18%, rgba(212, 106, 52, 0.22), transparent 48%),
        linear-gradient(180deg, #0E1612 0%, #0B100D 58%, #070B09 100%);
      color: #E8E4D7;
      font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 24px;
      position: relative;
      overflow: hidden;
    }
    .island-horizon {
      width: 100%;
      max-width: 580px;
      margin-bottom: -18px;
      opacity: 0.9;
      pointer-events: none;
    }
    .panel {
      position: relative;
      z-index: 2;
      width: 100%;
      max-width: 580px;
      background: rgba(17, 25, 20, 0.94);
      border: 1px solid rgba(200, 185, 149, 0.28);
      border-radius: 4px;
      padding: 32px;
      box-shadow: 0 28px 72px rgba(0, 0, 0, 0.72);
    }
    .header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .brand { display: flex; align-items: center; gap: 8px; color: #D46A34; font-weight: 700; letter-spacing: 0.1em; font-size: 13px; }
    .lock-badge { font-size: 11px; color: #C8B995; border: 1px solid rgba(200, 185, 149, 0.28); padding: 4px 10px; border-radius: 3px; }
    h1 { margin-top: 14px; font-size: 26px; line-height: 1.3; }
    .target {
      margin-top: 14px;
      padding: 12px 16px;
      background: #0A100D;
      border: 1px solid rgba(200, 185, 149, 0.22);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      color: #D46A34;
      font-size: 15px;
      direction: ltr;
      text-align: left;
    }
    .meta { margin-top: 20px; display: grid; grid-template-columns: 1fr 1fr; gap: 14px; border-top: 1px solid rgba(200, 185, 149, 0.14); padding-top: 18px; }
    .label { font-size: 12px; color: #858A80; }
    .val { margin-top: 4px; font-size: 18px; font-weight: 700; color: #E8E4D7; font-variant-numeric: tabular-nums; }
    .val.timer { color: #D46A34; font-family: ui-monospace, monospace; }
    .mission { margin-top: 16px; padding-top: 14px; border-top: 1px solid rgba(200, 185, 149, 0.14); font-size: 13px; color: #C8B995; }
    .quote-box {
      margin-top: 18px;
      padding: 14px 16px;
      background: #0A100D;
      border-inline-start: 3px solid #D46A34;
      border-radius: 2px;
    }
    .quote-title { font-size: 11px; font-weight: 700; color: #C8B995; margin-bottom: 6px; }
    .quote-text { font-size: 15px; font-weight: 600; line-height: 1.65; color: #E8E4D7; }
    .actions { margin-top: 20px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
    .note { font-size: 12px; line-height: 1.6; color: #858A80; max-width: 390px; }
    .back-btn {
      display: inline-block;
      text-decoration: none;
      background: #D46A34;
      color: #0B100D;
      font-size: 12px;
      font-weight: 700;
      padding: 9px 16px;
      border-radius: 3px;
    }
  </style>
</head>
<body>
  <svg class="island-horizon" viewBox="0 0 600 90" fill="none" aria-hidden="true">
    <circle cx="300" cy="64" r="34" fill="rgba(212,106,52,0.22)" />
    <circle cx="300" cy="64" r="18" fill="rgba(212,106,52,0.55)" />
    <path d="M40 84 Q170 42 300 46 Q430 42 560 84 Z" fill="#111914" stroke="rgba(200,185,149,0.25)" />
    <path d="M292 48 L300 18 L308 48 Z" fill="#D46A34" />
  </svg>
  <main class="panel">
    <div class="header">
      <div class="brand">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M12 2L14.8 9.2L22 12L14.8 14.8L12 22L9.2 14.8L2 12L9.2 9.2L12 2Z" stroke="#D46A34" stroke-width="1.8"/><circle cx="12" cy="12" r="2.2" fill="#D46A34"/></svg>
        <span>Focus Far</span>
      </div>
      <div class="lock-badge">${isAr ? 'قفل محكم نشط' : 'UNBREAKABLE LOCK'}</div>
    </div>
    <h1>${isAr ? 'عد إلى تركيزك — هذا الموقع محجوب الآن' : 'Stay on Course — Distraction Blocked'}</h1>
    <div class="target">${domain}</div>
    <div class="meta">
      <div>
        <div class="label">${isAr ? 'الجلسة الحالية' : 'Active Session'}</div>
        <div class="val">${sessionTitle}</div>
      </div>
      <div>
        <div class="label">${isAr ? 'الوقت المتبقي' : 'Remaining Time'}</div>
        <div class="val timer" id="countdown">--:--</div>
      </div>
    </div>
    ${missionTitle ? `<div class="mission"><strong>${isAr ? 'المهمة الحالية:' : 'Mission:'}</strong> ${missionTitle}</div>` : ''}
    <div class="quote-box">
      <div class="quote-title">${isAr ? 'رسالة تحفيز' : 'Focus Motivation'}</div>
      <div class="quote-text" id="quote-line"></div>
    </div>
    <div class="actions">
      <p class="note">
        ${isAr
          ? 'هذا الموقع مقفل بالكامل لحين انتهاء مؤقت الجلسة. مواقع الدراسة والبحث وتطبيق واتساب تبقى متاحة بشكل طبيعي.'
          : 'This destination stays locked until your session timer reaches zero. Search, study resources, and WhatsApp remain accessible.'}
      </p>
      <a href="/" class="back-btn">${isAr ? 'العودة لشاشة الجلسة' : 'Return to Session View'}</a>
    </div>
  </main>
  <script>
    const endsAt = Date.parse(${JSON.stringify(endsIso)});
    const fallbackSec = ${Number(remainingSec) || 0};
    const quotes = ${JSON.stringify(quotes)};
    const el = document.getElementById('countdown');
    const qEl = document.getElementById('quote-line');
    let qIdx = Math.floor(Math.random() * quotes.length);
    function showQuote() {
      qEl.textContent = '«' + quotes[qIdx % quotes.length] + '»';
      qIdx += 1;
    }
    showQuote();
    setInterval(showQuote, 14000);
    function tick() {
      const sec = endsAt ? Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)) : fallbackSec;
      const h = Math.floor(sec / 3600);
      const m = Math.floor((sec % 3600) / 60);
      const s = sec % 60;
      el.textContent = (h > 0 ? String(h).padStart(2, '0') + ':' : '') + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    }
    tick();
    setInterval(tick, 1000);
  </script>
</body>
</html>`;

    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'");
    res.type('html').send(html);
  });

  // Settings & Database Backup/Restore
  app.get('/api/settings', (_req, res) => {
    res.json(readSettingsMap());
  });

  app.patch('/api/settings', (req, res) => {
    const active = reconcileActiveSession();
    const now = new Date().toISOString();
    const stmt = db.prepare('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)');
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;

    for (const [key, value] of Object.entries(body)) {
      if (active && SECURITY_LOCKED_SETTINGS.has(key)) {
        recordBlockEvent('tamper_attempt', `setting:${key}`, 'API/UI', active.id, 'Blocked engine setting change during active session');
        res.status(403).json({
          error: lmsg(
            'إعدادات الحماية مقفلة مؤقتًا أثناء جلسة التركيز النشطة.',
            `Engine security setting "${key}" is locked while a focus session is active.`
          ),
        });
        return;
      }
      if (active && key === 'block_short_form_feeds' && value === false) {
        recordBlockEvent('tamper_attempt', 'setting:block_short_form_feeds', 'API/UI', active.id, 'Blocked weakening short-form guard during active session');
        res.status(403).json({
          error: lmsg(
            'لا يمكن تعطيل حظر المقاطع القصيرة أثناء الجلسة النشطة.',
            'Cannot disable Shorts/Reels guard while a focus session is active.'
          ),
        });
        return;
      }
      if (active && key === 'youtube_edu_mode' && value === true) {
        recordBlockEvent('tamper_attempt', 'setting:youtube_edu_mode', 'API/UI', active.id, 'Blocked relaxing YouTube rule during active session');
        res.status(403).json({
          error: lmsg(
            'لا يمكن تخفيف قواعد يوتيوب أثناء الجلسة النشطة.',
            'Cannot relax YouTube blocking while a focus session is active.'
          ),
        });
        return;
      }

      switch (key) {
        case 'language':
          stmt.run(key, value === 'ar' ? 'ar' : 'en', now);
          break;
        case 'numeral_system':
          stmt.run(key, value === 'abjad' ? 'abjad' : 'en', now);
          break;
        case 'render_quality':
          if (VALID_QUALITIES.has(String(value))) stmt.run(key, String(value), now);
          break;
        case 'island_lighting':
          if (VALID_ISLAND_LIGHTING.has(String(value))) stmt.run(key, String(value), now);
          break;
        case 'notifications_enabled':
        case 'sound_alerts_enabled':
        case 'block_short_form_feeds':
        case 'youtube_edu_mode':
        case 'block_doh_endpoints':
        case 'launch_on_startup':
        case 'minimize_to_tray':
        case 'ipv6_blocking':
        case 'flush_dns_on_start':
        case 'strict_prevent_close':
          stmt.run(key, value === true || value === 'true' ? 'true' : 'false', now);
          break;
        case 'ambient_sound':
          if (VALID_AMBIENT_MODES.has(value as AmbientSoundMode)) stmt.run(key, String(value), now);
          break;
        case 'ambient_volume': {
          const v = Math.max(0, Math.min(1, Number(value)));
          if (Number.isFinite(v)) stmt.run(key, String(v), now);
          break;
        }
        case 'daily_goal_minutes': {
          const g = Math.max(15, Math.min(720, Math.round(Number(value))));
          if (Number.isFinite(g)) stmt.run(key, String(g), now);
          break;
        }
        case 'dns_proxy_port': {
          const p = Math.round(Number(value));
          if (p === 53 || (p >= 1024 && p <= 65535)) stmt.run(key, String(p), now);
          break;
        }
        case 'process_poll_interval_ms': {
          const ms = Math.max(750, Math.min(10000, Math.round(Number(value))));
          if (Number.isFinite(ms)) stmt.run(key, String(ms), now);
          break;
        }
        case 'backup_dns_primary':
        case 'backup_dns_secondary':
          if (net.isIPv4(String(value))) stmt.run(key, String(value), now);
          break;
        default:
          // Ignore unknown keys to prevent arbitrary key injection
          break;
      }
    }
    res.json(readSettingsMap());
  });

  app.get('/api/database/backup', (_req, res) => {
    const payload = {
      exported_at: new Date().toISOString(),
      db_path: DB_PATH,
      settings: db.prepare('SELECT * FROM settings').all(),
      categories: db.prepare('SELECT * FROM categories').all(),
      blocked_domains: db.prepare('SELECT * FROM blocked_domains').all(),
      allowed_domains: db.prepare('SELECT * FROM allowed_domains').all(),
      application_groups: db.prepare('SELECT * FROM application_groups').all(),
      blocked_applications: db.prepare('SELECT * FROM blocked_applications').all(),
      focus_missions: db.prepare('SELECT * FROM focus_missions').all(),
      schedules: db.prepare('SELECT * FROM schedules').all(),
      session_history: db.prepare('SELECT * FROM session_history').all(),
      block_events: db.prepare('SELECT * FROM block_events').all(),
    };
    res.json(payload);
  });

  app.post('/api/database/restore', (req, res) => {
    const active = reconcileActiveSession();
    if (active) {
      recordBlockEvent('tamper_attempt', 'database_restore', 'API/UI', active.id, 'Blocked DB restore during active focus session');
      res.status(403).json({ error: 'Database restore is locked while a focus session is active.' });
      return;
    }
    const backup = req.body;
    if (!backup || !Array.isArray(backup.blocked_domains) || !Array.isArray(backup.allowed_domains)) {
      res.status(400).json({ error: 'Invalid Focus Far backup JSON payload.' });
      return;
    }

    const validCatRows = db.prepare('SELECT id FROM categories').all() as Array<{ id: string }>;
    const validCatSet = new Set(validCatRows.map((c) => c.id));

    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec('DELETE FROM blocked_domains; DELETE FROM allowed_domains; DELETE FROM blocked_applications; DELETE FROM schedules;');
      const insDomain = db.prepare('INSERT OR REPLACE INTO blocked_domains (domain, category_id, match_type, enabled, rule_scope, group_id, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
      for (const d of backup.blocked_domains.slice(0, 2000)) {
        const clean = normalizeDomain(String(d?.domain ?? ''));
        if (!isValidDomainPattern(clean)) continue;
        const cat = validCatSet.has(String(d?.category_id)) ? String(d.category_id) : 'custom';
        const match = VALID_MATCH_TYPES.has(d?.match_type) ? String(d.match_type) : 'subdomain';
        const scope = VALID_RULE_SCOPES.has(d?.rule_scope) ? String(d.rule_scope) : 'persistent';
        insDomain.run(clean, cat, match, d?.enabled ? 1 : 0, scope, d?.group_id ? String(d.group_id) : null, String(d?.notes ?? '').slice(0, 240), String(d?.created_at ?? new Date().toISOString()));
      }

      const insAllow = db.prepare('INSERT OR REPLACE INTO allowed_domains (domain, notes, enabled, created_at) VALUES (?, ?, ?, ?)');
      for (const a of backup.allowed_domains.slice(0, 500)) {
        const clean = normalizeDomain(String(a?.domain ?? ''));
        if (!isValidDomainPattern(clean)) continue;
        insAllow.run(clean, String(a?.notes ?? '').slice(0, 240), a?.enabled ? 1 : 0, String(a?.created_at ?? new Date().toISOString()));
      }

      if (Array.isArray(backup.blocked_applications)) {
        const insApp = db.prepare('INSERT OR REPLACE INTO blocked_applications (name, executable, install_path, category, group_id, enabled, is_custom, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
        for (const appRow of backup.blocked_applications.slice(0, 500)) {
          const exe = String(appRow?.executable ?? '').trim();
          if (!isValidExeName(exe)) continue;
          insApp.run(String(appRow?.name ?? exe).slice(0, 80), exe, String(appRow?.install_path ?? '').slice(0, 260), String(appRow?.category ?? 'Custom').slice(0, 40), appRow?.group_id ? String(appRow.group_id) : null, appRow?.enabled ? 1 : 0, appRow?.is_custom ? 1 : 0, String(appRow?.created_at ?? new Date().toISOString()));
        }
      }

      if (Array.isArray(backup.schedules)) {
        const insSch = db.prepare('INSERT OR REPLACE INTO schedules (id, name, recurrence, days_json, start_time, end_time, strict_mode, group_id, enabled, last_triggered_date, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)');
        for (const s of backup.schedules.slice(0, 100)) {
          const st = String(s?.start_time ?? '');
          const et = String(s?.end_time ?? '');
          if (!isValidTimeHHMM(st) || !isValidTimeHHMM(et) || st >= et) continue;
          insSch.run(String(s?.id ?? `sch_${Date.now().toString(36)}`), String(s?.name ?? 'Focus Window').slice(0, 80), VALID_RECURRENCES.has(s?.recurrence) ? String(s.recurrence) : 'daily', typeof s?.days_json === 'string' ? s.days_json : JSON.stringify(Array.isArray(s?.days) ? s.days : [1, 2, 3, 4, 5]), st, et, s?.group_id ? String(s.group_id) : null, s?.enabled ? 1 : 0, s?.last_triggered_date ? String(s.last_triggered_date) : null, String(s?.created_at ?? new Date().toISOString()));
        }
      }
      db.exec('COMMIT;');
      res.json({ ok: true });
    } catch (err) {
      db.exec('ROLLBACK;');
      res.status(500).json({ error: err instanceof Error ? err.message : 'Restore failed' });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('/{*path}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Focus Far engine listening on http://localhost:${PORT}`);
  });
}

createAppServer();
