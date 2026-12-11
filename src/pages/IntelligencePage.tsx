import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Award, Download, FileSpreadsheet, Target } from 'lucide-react';
import { WebsiteIcon } from '../components/WebsiteIcon';
import { focusBridge } from '../services/bridge';
import type { LanguageCode, NumeralSystem, StatisticsSummary } from '../types/focus';
import { localizeEventAction, localizeEventContext, t } from '../utils/i18n';
import { formatEmbeddedNumbers, formatNum } from '../utils/numerals';

interface IntelligencePageProps {
  language: LanguageCode;
  numeralSystem: NumeralSystem;
  stats: StatisticsSummary | null;
}

function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const trimmed = raw.trimStart();
  const safe = /^[=+\-@\t\r]/.test(trimmed) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const IntelligencePage: React.FC<IntelligencePageProps> = ({
  language,
  numeralSystem,
  stats,
}) => {
  const dict = t(language);
  const minSuffix = dict.overview.presetMinSuffix;
  const streakSuffix = dict.overview.streakSuffix;
  const hourSuffix = language === 'ar' ? 'س' : 'h';
  const [exporting, setExporting] = useState(false);

  const maxMinutes = Math.max(30, ...(stats?.daily_series.map((d) => d.minutes) ?? [0]));
  const todayMinutes = stats?.today_focus_minutes ?? 0;
  const dailyGoal = stats?.daily_goal_minutes ?? 120;
  const goalPct = Math.min(100, Math.round((todayMinutes / Math.max(1, dailyGoal)) * 100));

  const hasAnyActivity =
    (stats?.completed_sessions ?? 0) > 0 ||
    (stats?.interrupted_sessions ?? 0) > 0 ||
    (stats?.recent_events.length ?? 0) > 0;

  const handleExportJson = async () => {
    setExporting(true);
    try {
      const history = await focusBridge.getSessionHistory();
      const payload = {
        exported_at: new Date().toISOString(),
        summary: stats,
        session_history: history,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `focus-far-report-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const history = await focusBridge.getSessionHistory();
      const lines: string[] = [];

      lines.push(['Section', 'Timestamp', 'Name_Or_Type', 'Target_Or_Status', 'Minutes_Or_Context', 'Action_Or_Attempts'].map(sanitizeCsvCell).join(','));
      for (const h of history) {
        lines.push(
          ['Session', h.ended_at, h.session_name, h.status, h.actual_minutes, h.blocked_attempts]
            .map(sanitizeCsvCell)
            .join(',')
        );
      }
      for (const ev of stats?.recent_events ?? []) {
        lines.push(
          ['AuditEvent', ev.created_at, ev.event_type, ev.target, ev.source_context, ev.action_taken]
            .map(sanitizeCsvCell)
            .join(',')
        );
      }

      const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `focus-far-report-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="relative z-10 mx-auto flex w-full max-w-[1360px] flex-col gap-6 px-4 sm:px-6 py-7">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#C8B995]/12 pb-5">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-wide text-[#E8E4D7] text-balance">
            {dict.intelligence.title}
          </h1>
          <p className="mt-1 text-sm text-[#C8B995]/85">{dict.intelligence.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={exporting}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-sm border border-[#C8B995]/25 bg-[#0C130F] px-3.5 py-2 text-xs font-medium text-[#E8E4D7] hover:border-[#D46A34] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[#D46A34]" />
            <span>{dict.intelligence.exportCsv}</span>
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 rounded-sm border border-[#C8B995]/25 bg-[#0C130F] px-3.5 py-2 text-xs font-medium text-[#E8E4D7] hover:border-[#D46A34] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5 text-[#C8B995]" />
            <span>{dict.intelligence.exportJson}</span>
          </button>
        </div>
      </div>

      {/* KPI Strip with symmetrical 1px borders across all breakpoints */}
      <section className="grid grid-cols-2 gap-px rounded-sm border border-[#C8B995]/16 bg-[#C8B995]/12 overflow-hidden shadow-[0_18px_44px_rgba(0,0,0,0.42)] sm:grid-cols-3 lg:grid-cols-6">
        <div className="bg-[#0D1410] p-5">
          <div className="text-xs text-[#858A80]">{dict.intelligence.totalHours}</div>
          <div className="mt-1 font-mono-tabular text-2xl font-bold text-[#E8E4D7]">
            {formatNum(stats?.total_focus_hours ?? 0, numeralSystem)}
            {hourSuffix}
          </div>
        </div>
        <div className="bg-[#0D1410] p-5">
          <div className="text-xs text-[#858A80]">{dict.intelligence.todayMinutes}</div>
          <div className="mt-1 font-mono-tabular text-2xl font-bold text-[#E8E4D7]">
            {formatNum(todayMinutes, numeralSystem)}
            {minSuffix}
          </div>
        </div>
        <div className="bg-[#0D1410] p-5">
          <div className="text-xs text-[#858A80]">{dict.intelligence.weeklyMinutes}</div>
          <div className="mt-1 font-mono-tabular text-2xl font-bold text-[#E8E4D7]">
            {formatNum(stats?.weekly_focus_minutes ?? 0, numeralSystem)}
            {minSuffix}
          </div>
        </div>
        <div className="bg-[#0D1410] p-5">
          <div className="text-xs text-[#858A80]">{dict.intelligence.completed}</div>
          <div className="mt-1 font-mono-tabular text-2xl font-bold text-[#E8E4D7]">
            {formatNum(stats?.completed_sessions ?? 0, numeralSystem)}
          </div>
        </div>
        <div className="bg-[#0D1410] p-5">
          <div className="text-xs text-[#858A80]">{dict.intelligence.blockedAttempts}</div>
          <div className="mt-1 font-mono-tabular text-2xl font-bold text-[#D46A34]">
            {formatNum(stats?.blocked_attempts ?? 0, numeralSystem)}
          </div>
        </div>
        <div className="bg-[#0D1410] p-5">
          <div className="text-xs text-[#858A80]">{dict.intelligence.streak}</div>
          <div className="mt-1 font-mono-tabular text-2xl font-bold text-[#E8E4D7]">
            {formatNum(stats?.focus_streak_days ?? 0, numeralSystem)}
            {streakSuffix}
          </div>
        </div>
      </section>

      {/* Daily Goal Progress & Operator Rank */}
      <section className="tactical-surface p-5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="inline-flex items-center gap-2 font-semibold text-[#E8E4D7]">
            <Target className="h-4 w-4 text-[#D46A34]" />
            <span>{dict.intelligence.dailyGoalProgress}</span>
          </span>
          <div className="flex flex-wrap items-center gap-3 font-mono-tabular text-[#C8B995]">
            <span className="inline-flex items-center gap-1.5 text-[#E8E4D7]">
              <Award className="h-3.5 w-3.5 text-[#D46A34]" />
              <span>{dict.overview.ranks[stats?.rank_key ?? 'observer'] ?? dict.overview.ranks.observer}</span>
              <span aria-hidden="true" className="text-[#C8B995]/40">
                ·
              </span>
              <span className="text-[#D46A34]">
                {formatNum(stats?.xp_points ?? 0, numeralSystem)} {dict.overview.xpSuffix}
              </span>
            </span>
            <span aria-hidden="true" className="text-[#C8B995]/30">
              |
            </span>
            <span>
              {formatNum(todayMinutes, numeralSystem)} / {formatNum(dailyGoal, numeralSystem)}{' '}
              {minSuffix} ({formatNum(goalPct, numeralSystem)}%)
            </span>
          </div>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-sm bg-[#C8B995]/15">
          <div
            className="h-full bg-[#D46A34] transition-all duration-500"
            style={{ width: `${goalPct}%` }}
          />
        </div>
        {!hasAnyActivity && (
          <p className="pt-1 text-xs text-[#858A80]">{dict.intelligence.noData}</p>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        <section className="tactical-surface tactical-corners p-6 lg:col-span-7 flex flex-col justify-between">
          <h2 className="font-display text-lg font-bold text-[#E8E4D7] mb-5">
            {dict.intelligence.dailyChart}
          </h2>
          <div className="relative grid grid-cols-7 items-end gap-2 sm:gap-3 h-48 border-b border-[#C8B995]/15 pb-3">
            <div
              className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-[#C8B995]/10"
              aria-hidden="true"
            />
            {(stats?.daily_series ?? []).map((day, i) => {
              const pct = Math.max(4, Math.round((day.minutes / maxMinutes) * 100));
              return (
                <div key={day.date} className="relative z-10 flex h-full flex-col items-center justify-end gap-2 group">
                  <span className="font-mono-tabular text-[11px] text-[#C8B995] group-hover:text-[#E8E4D7] transition-colors">
                    {formatNum(day.minutes, numeralSystem)}
                    {minSuffix}
                  </span>
                  <motion.div
                    initial={{ scaleY: 0 }}
                    animate={{ scaleY: 1 }}
                    transition={{ duration: 0.4, delay: i * 0.04, ease: [0.16, 1, 0.3, 1] }}
                    className="w-full max-w-[38px] origin-bottom bg-[#D46A34] rounded-t-sm transition-opacity group-hover:brightness-110"
                    style={{ height: `${day.minutes > 0 ? pct : 4}%`, opacity: day.minutes > 0 ? 1 : 0.2 }}
                  />
                  <span className="font-mono-tabular text-[11px] text-[#858A80]">
                    {formatEmbeddedNumbers(day.date.slice(5), numeralSystem)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="tactical-surface tactical-corners p-6 lg:col-span-5 space-y-5">
          <div>
            <h2 className="font-display text-lg font-bold text-[#E8E4D7] mb-2">
              {dict.intelligence.topDomains}
            </h2>
            {stats?.top_blocked_websites.length ? (
              <div className="divide-y divide-[#C8B995]/10">
                {stats.top_blocked_websites.map((item) => (
                  <div key={item.target} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <WebsiteIcon domain={item.target} size="sm" />
                      <span className="font-mono-tabular text-[#E8E4D7] truncate" dir="ltr">
                        {item.target}
                      </span>
                    </div>
                    <span className="font-mono-tabular text-xs text-[#D46A34] shrink-0">
                      {formatNum(item.count, numeralSystem)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#858A80]">{dict.intelligence.noWebEvents}</p>
            )}
          </div>

          <div className="border-t border-[#C8B995]/10 pt-4">
            <h2 className="font-display text-lg font-bold text-[#E8E4D7] mb-2">
              {dict.intelligence.topApps}
            </h2>
            {stats?.top_blocked_apps.length ? (
              <div className="divide-y divide-[#C8B995]/10">
                {stats.top_blocked_apps.map((item) => (
                  <div key={item.target} className="flex items-center justify-between py-2 text-sm">
                    <span className="font-mono-tabular text-[#E8E4D7]" dir="ltr">{item.target}</span>
                    <span className="font-mono-tabular text-xs text-[#D46A34]">
                      {formatNum(item.count, numeralSystem)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#858A80]">{dict.intelligence.noAppEvents}</p>
            )}
          </div>
        </section>
      </div>

      {/* Audit Event Log */}
      <section className="tactical-surface tactical-corners p-6">
        <h2 className="font-display text-lg font-bold text-[#E8E4D7] mb-4">
          {dict.intelligence.recentEvents}
        </h2>
        {stats?.recent_events.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="border-b border-[#C8B995]/15 text-[#858A80]">
                <tr>
                  <th className="py-2 pe-4 font-medium whitespace-nowrap">{dict.intelligence.cols.time}</th>
                  <th className="py-2 pe-4 font-medium whitespace-nowrap">{dict.intelligence.cols.type}</th>
                  <th className="py-2 pe-4 font-medium whitespace-nowrap">{dict.intelligence.cols.target}</th>
                  <th className="py-2 pe-4 font-medium whitespace-nowrap">{dict.intelligence.cols.context}</th>
                  <th className="py-2 font-medium whitespace-nowrap">{dict.intelligence.cols.action}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#C8B995]/10">
                {stats.recent_events.map((ev) => {
                  const formattedTs = formatEmbeddedNumbers(
                    new Date(ev.created_at).toLocaleString(language === 'ar' ? 'ar-EG' : 'en-US', {
                      numberingSystem: 'latn',
                    }),
                    numeralSystem
                  );
                  return (
                    <tr key={ev.id}>
                      <td className="py-2.5 pe-4 font-mono-tabular text-[#858A80] whitespace-nowrap">
                        {formattedTs}
                      </td>
                      <td className="py-2.5 pe-4 font-mono-tabular text-[#C8B995] whitespace-nowrap">
                        {dict.intelligence.eventTypes[ev.event_type] ?? ev.event_type}
                      </td>
                      <td className="py-2.5 pe-4 font-mono-tabular text-[#E8E4D7] whitespace-nowrap" dir="ltr">
                        <span className="inline-flex items-center gap-2">
                          {ev.event_type === 'website' && <WebsiteIcon domain={ev.target} size="xs" />}
                          <span>{ev.target}</span>
                        </span>
                      </td>
                      <td className="py-2.5 pe-4 text-[#C8B995]">
                        {localizeEventContext(ev.source_context, language)}
                      </td>
                      <td className="py-2.5 text-[#E8E4D7]">
                        {localizeEventAction(ev.action_taken, language)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-[#858A80]">{dict.intelligence.noAuditEvents}</p>
        )}
      </section>
    </div>
  );
};
