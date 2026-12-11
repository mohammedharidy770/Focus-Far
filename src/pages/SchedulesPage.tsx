import React, { useState } from 'react';
import { motion } from 'motion/react';
import { CalendarClock, Lock, Trash2 } from 'lucide-react';
import { TacticalSelect, TacticalSwitch } from '../components/TacticalControls';
import { focusBridge } from '../services/bridge';
import type {
  ApplicationGroupRecord,
  LanguageCode,
  NumeralSystem,
  RecurrenceType,
  ScheduleRecord,
} from '../types/focus';
import { t } from '../utils/i18n';
import { formatEmbeddedNumbers, formatNum } from '../utils/numerals';

interface SchedulesPageProps {
  language: LanguageCode;
  numeralSystem: NumeralSystem;
  schedules: ScheduleRecord[];
  appGroups: ApplicationGroupRecord[];
  sessionLocked: boolean;
  onRefresh: () => Promise<void>;
}

export const SchedulesPage: React.FC<SchedulesPageProps> = ({
  language,
  numeralSystem,
  schedules,
  appGroups,
  sessionLocked,
  onRefresh,
}) => {
  const dict = t(language);
  const recurrenceLabels: Record<RecurrenceType, string> = {
    daily: dict.schedules.daily,
    weekly: dict.schedules.weekly,
    once: dict.schedules.once,
    custom: dict.schedules.custom,
  };
  const [name, setName] = useState('');
  const [recurrence, setRecurrence] = useState<RecurrenceType>('daily');
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('11:30');
  const [groupId, setGroupId] = useState('study_mode');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const toggleDay = (d: number) => {
    setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort()));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await focusBridge.createSchedule({
        name: name.trim() || dict.schedules.namePlaceholder,
        recurrence,
        days,
        start_time: startTime,
        end_time: endTime,
        strict_mode: true,
        group_id: groupId,
      });
      setName('');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save schedule');
    }
  };

  return (
    <div className="relative z-10 mx-auto flex w-full max-w-[1360px] flex-col gap-6 px-4 sm:px-6 py-7">
      <div className="border-b border-[#C8B995]/12 pb-5">
        <h1 className="font-display text-3xl font-bold tracking-wide text-[#E8E4D7] text-balance">
          {dict.schedules.title}
        </h1>
        <p className="mt-1 text-sm text-[#C8B995]/85">{dict.schedules.subtitle}</p>
      </div>

      {errorMsg && (
        <div className="rounded-sm border border-[#D46A34] bg-[#111713] px-4 py-3 text-xs text-[#D46A34]" role="alert">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        <form onSubmit={handleCreate} className="tactical-surface tactical-corners p-6 lg:col-span-5 space-y-4">
          <h2 className="font-display text-lg font-bold text-[#E8E4D7] border-b border-[#C8B995]/15 pb-3">
            {dict.schedules.createTitle}
          </h2>

          <div>
            <label className="block text-xs text-[#C8B995] mb-1.5">{dict.schedules.namePlaceholder}</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={dict.schedules.namePlaceholder}
              className="w-full rounded-sm border border-[#C8B995]/25 bg-[#0A100D] px-3.5 py-2 text-sm text-[#E8E4D7] focus:border-[#D46A34] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#C8B995] mb-1.5">{dict.schedules.recurrence}</label>
              <TacticalSelect
                ariaLabel={dict.schedules.recurrence}
                value={recurrence}
                options={[
                  { value: 'daily', label: dict.schedules.daily },
                  { value: 'weekly', label: dict.schedules.weekly },
                  { value: 'once', label: dict.schedules.once },
                  { value: 'custom', label: dict.schedules.custom },
                ]}
                onChange={(v) => setRecurrence(v as RecurrenceType)}
              />
            </div>
            <div>
              <label className="block text-xs text-[#C8B995] mb-1.5">{dict.overview.presetGroup}</label>
              <TacticalSelect
                ariaLabel={dict.overview.presetGroup}
                value={groupId}
                options={appGroups.map((g) => ({
                  value: g.id,
                  label: language === 'ar' ? g.name_ar : g.name,
                }))}
                onChange={setGroupId}
              />
            </div>
          </div>

          {(recurrence === 'weekly' || recurrence === 'custom') && (
            <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
              {dict.schedules.daysShort.map((label, idx) => {
                const active = days.includes(idx);
                return (
                  <motion.button
                    key={idx}
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    onClick={() => toggleDay(idx)}
                    className={`rounded-sm py-1.5 text-center text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'border border-[#D46A34] bg-[#D46A34]/25 text-[#E8E4D7]'
                        : 'border border-[#C8B995]/20 bg-[#0A100D] text-[#858A80] hover:text-[#E8E4D7]'
                    }`}
                  >
                    {label}
                  </motion.button>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#C8B995] mb-1.5">{dict.schedules.startTime}</label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full rounded-sm border border-[#C8B995]/25 bg-[#0A100D] px-3 py-2 font-mono-tabular text-sm text-[#E8E4D7]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#C8B995] mb-1.5">{dict.schedules.endTime}</label>
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full rounded-sm border border-[#C8B995]/25 bg-[#0A100D] px-3 py-2 font-mono-tabular text-sm text-[#E8E4D7]"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 border-t border-[#C8B995]/15 pt-3 text-xs text-[#C8B995]">
            <Lock className="h-3.5 w-3.5 text-[#D46A34] shrink-0" />
            <span>{dict.schedules.strictToggle}</span>
          </div>

          <motion.button
            type="submit"
            whileTap={{ scale: 0.98 }}
            className="w-full rounded-sm bg-[#D46A34] py-2.5 text-sm font-bold text-[#0B100D] hover:bg-[#e17943]"
          >
            {dict.schedules.createBtn}
          </motion.button>
        </form>

        <section className="tactical-surface tactical-corners p-6 lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between border-b border-[#C8B995]/15 pb-3">
            <h2 className="font-display text-lg font-bold text-[#E8E4D7]">
              {dict.schedules.listTitle}
            </h2>
            <span className="font-mono-tabular text-xs text-[#C8B995]">
              {formatNum(schedules.length, numeralSystem)} {dict.schedules.activeCountSuffix}
            </span>
          </div>
          {schedules.length === 0 ? (
            <div className="flex min-h-[240px] flex-col items-center justify-center text-center text-sm text-[#858A80]">
              <CalendarClock className="mb-3 h-8 w-8 text-[#D46A34]/75" />
              <p className="max-w-md">{dict.schedules.empty}</p>
            </div>
          ) : (
            <div className="divide-y divide-[#C8B995]/10">
              {schedules.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-4 px-2 py-3.5 hover:bg-[#19241D]/45 rounded-sm"
                >
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#E8E4D7]">
                      <span>{s.name}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular text-xs text-[#C8B995]" dir={numeralSystem === 'abjad' ? undefined : 'ltr'}>
                        {formatEmbeddedNumbers(`${s.start_time} – ${s.end_time}`, numeralSystem)}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-[#858A80]">
                      <span>{recurrenceLabels[s.recurrence] ?? s.recurrence}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{dict.overview.unbreakableBadge}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <TacticalSwitch
                      ariaLabel={`Toggle schedule ${s.name}`}
                      title={sessionLocked && s.enabled ? dict.blocklist.lockedActionTooltip : undefined}
                      disabled={sessionLocked && s.enabled}
                      checked={s.enabled}
                      onChange={async (val) => {
                        setErrorMsg(null);
                        try {
                          await focusBridge.toggleSchedule(s.id, val);
                          await onRefresh();
                        } catch (err) {
                          setErrorMsg(err instanceof Error ? err.message : 'Unable to toggle schedule');
                        }
                      }}
                    />
                    <button
                      type="button"
                      disabled={sessionLocked}
                      title={sessionLocked ? dict.blocklist.lockedActionTooltip : undefined}
                      aria-label={`Delete schedule ${s.name}`}
                      onClick={async () => {
                        setErrorMsg(null);
                        try {
                          await focusBridge.deleteSchedule(s.id);
                          await onRefresh();
                        } catch (err) {
                          setErrorMsg(err instanceof Error ? err.message : 'Unable to delete schedule');
                        }
                      }}
                      className="rounded-sm p-2 text-[#858A80] hover:bg-[#D46A34]/15 hover:text-[#D46A34] disabled:opacity-35 disabled:cursor-not-allowed"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
