import React, { useRef, useState } from 'react';
import { Download, Lock, Upload } from 'lucide-react';
import { TacticalSelect, TacticalSwitch } from '../components/TacticalControls';
import { focusBridge } from '../services/bridge';
import type {
  AmbientSoundMode,
  AppSettings,
  IslandLightingMode,
  LanguageCode,
  NumeralSystem,
  RenderQuality,
} from '../types/focus';
import { t } from '../utils/i18n';
import { formatNum } from '../utils/numerals';

interface SettingsPageProps {
  language: LanguageCode;
  settings: AppSettings;
  sessionLocked: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onRefreshAll: () => Promise<void>;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  language,
  settings,
  sessionLocked,
  onUpdateSettings,
  onRefreshAll,
}) => {
  const dict = t(language);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const safeUpdate = async (patch: Partial<AppSettings>) => {
    setErrorMsg(null);
    try {
      await onUpdateSettings(patch);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Setting update rejected');
    }
  };

  const handleBackup = async () => {
    setErrorMsg(null);
    const data = await focusBridge.exportBackup();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `focus-far-sqlite-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setStatusMessage(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await focusBridge.restoreBackup(parsed);
      await onRefreshAll();
      setStatusMessage(dict.settings.restoreSuccess);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Restore failed');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="relative z-10 mx-auto flex w-full max-w-[1360px] flex-col gap-6 px-4 sm:px-6 py-7">
      <div className="border-b border-[#C8B995]/12 pb-5">
        <h1 className="font-display text-3xl font-bold tracking-wide text-[#E8E4D7] text-balance">
          {dict.settings.title}
        </h1>
        <p className="mt-1 text-sm text-[#C8B995]/85">{dict.settings.subtitle}</p>
      </div>

      {sessionLocked && (
        <div className="flex items-center gap-2.5 rounded-sm border border-[#D46A34]/50 bg-[#D46A34]/12 px-4 py-3 text-xs text-[#E8E4D7]">
          <Lock className="h-4 w-4 text-[#D46A34] shrink-0" />
          <span>{dict.settings.lockedSettingsHint}</span>
        </div>
      )}

      {statusMessage && (
        <div className="rounded-sm border border-[#687456] bg-[#111713] px-4 py-3 text-xs text-[#E8E4D7]">
          {statusMessage}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-sm border border-[#D46A34] bg-[#111713] px-4 py-3 text-xs text-[#D46A34]" role="alert">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        <div className="lg:col-span-7 space-y-6">
          {/* General, Daily Goals & Tropical Ambience */}
          <section className="tactical-surface tactical-corners p-6 space-y-5">
            <h2 className="font-display text-lg font-bold text-[#E8E4D7] border-b border-[#C8B995]/15 pb-3">
              {dict.settings.sections.general}
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-[#C8B995] mb-1.5">{dict.settings.language}</label>
                <TacticalSelect
                  ariaLabel={dict.settings.language}
                  value={settings.language}
                  options={[
                    {
                      value: 'en',
                      label: language === 'ar' ? 'الإنجليزية (يسار لليمين)' : 'English (LTR)',
                    },
                    {
                      value: 'ar',
                      label: language === 'ar' ? 'العربية (يمين لليسار)' : 'العربية (RTL)',
                    },
                  ]}
                  onChange={(v) => safeUpdate({ language: v as LanguageCode })}
                />
              </div>
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="block text-xs text-[#C8B995]">{dict.settings.numeralSystem}</label>
                  {settings.numeral_system === 'abjad' && (
                    <span className="text-[11px] text-[#D46A34]">{dict.settings.numeralAbjadHint}</span>
                  )}
                </div>
                <TacticalSelect
                  ariaLabel={dict.settings.numeralSystem}
                  value={settings.numeral_system}
                  options={[
                    { value: 'en', label: dict.settings.numeralEnglish },
                    { value: 'abjad', label: dict.settings.numeralAbjad },
                  ]}
                  onChange={(v) => safeUpdate({ numeral_system: v as NumeralSystem })}
                />
              </div>
              <div>
                <label className="block text-xs text-[#C8B995] mb-1.5">{dict.settings.quality}</label>
                <TacticalSelect
                  ariaLabel={dict.settings.quality}
                  value={settings.render_quality}
                  options={[
                    { value: 'auto', label: dict.overview.qualityLabels.auto },
                    { value: 'high', label: dict.overview.qualityLabels.high },
                    { value: 'eco', label: dict.overview.qualityLabels.eco },
                    { value: 'off', label: dict.overview.qualityLabels.off },
                  ]}
                  onChange={(v) => safeUpdate({ render_quality: v as RenderQuality })}
                />
              </div>
              <div>
                <label className="block text-xs text-[#C8B995] mb-1.5">
                  {dict.settings.islandLightingLabel}
                </label>
                <TacticalSelect
                  ariaLabel={dict.settings.islandLightingLabel}
                  value={settings.island_lighting}
                  options={[
                    { value: 'auto', label: dict.overview.lightingModes.auto },
                    { value: 'dawn', label: dict.overview.lightingModes.dawn },
                    { value: 'noon', label: dict.overview.lightingModes.noon },
                    { value: 'sunset', label: dict.overview.lightingModes.sunset },
                    { value: 'night', label: dict.overview.lightingModes.night },
                  ]}
                  onChange={(v) => safeUpdate({ island_lighting: v as IslandLightingMode })}
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="daily-goal-min" className="block text-xs text-[#C8B995]">
                    {dict.settings.dailyGoalInput}
                  </label>
                  {settings.numeral_system === 'abjad' && (
                    <span className="font-mono-tabular text-xs text-[#D46A34]">
                      {formatNum(settings.daily_goal_minutes, 'abjad')} {dict.overview.presetMinSuffix}
                    </span>
                  )}
                </div>
                <input
                  id="daily-goal-min"
                  type="number"
                  min={15}
                  max={720}
                  step={15}
                  value={settings.daily_goal_minutes}
                  onChange={(e) =>
                    safeUpdate({
                      daily_goal_minutes: Math.max(15, Math.min(720, Number(e.target.value) || 120)),
                    })
                  }
                  className="w-full rounded-sm border border-[#C8B995]/25 bg-[#0A100D] px-3 py-2 font-mono-tabular text-sm text-[#E8E4D7]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#C8B995] mb-1.5">{dict.settings.ambientModeLabel}</label>
                <TacticalSelect
                  ariaLabel={dict.settings.ambientModeLabel}
                  value={settings.ambient_sound}
                  options={[
                    { value: 'off', label: dict.overview.ambientModes.off },
                    { value: 'rain', label: dict.overview.ambientModes.rain },
                    { value: 'ocean', label: dict.overview.ambientModes.ocean },
                    { value: 'night', label: dict.overview.ambientModes.night },
                  ]}
                  onChange={(v) => safeUpdate({ ambient_sound: v as AmbientSoundMode })}
                />
              </div>
              <div>
                <label htmlFor="ambient-vol" className="block text-xs text-[#C8B995] mb-1.5">
                  {dict.settings.ambientVolumeLabel} (
                  {formatNum(Math.round(settings.ambient_volume * 100), settings.numeral_system)}%)
                </label>
                <input
                  id="ambient-vol"
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={settings.ambient_volume}
                  onChange={(e) => safeUpdate({ ambient_volume: Number(e.target.value) })}
                  className="mt-2 w-full accent-[#D46A34] cursor-pointer"
                />
              </div>
            </div>

            <div className="divide-y divide-[#C8B995]/10 pt-1">
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="text-sm text-[#E8E4D7]">{dict.settings.notifications}</span>
                <TacticalSwitch
                  ariaLabel={dict.settings.notifications}
                  checked={settings.notifications_enabled}
                  onChange={(v) => safeUpdate({ notifications_enabled: v })}
                />
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="text-sm text-[#E8E4D7]">{dict.settings.soundAlerts}</span>
                <TacticalSwitch
                  ariaLabel={dict.settings.soundAlerts}
                  checked={settings.sound_alerts_enabled}
                  onChange={(v) => safeUpdate({ sound_alerts_enabled: v })}
                />
              </div>
            </div>
          </section>

          {/* Windows, DoH & DNS Engine */}
          <section className="tactical-surface tactical-corners p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-[#E8E4D7] border-b border-[#C8B995]/15 pb-3">
              {dict.settings.sections.blocking}
            </h2>
            <div className="divide-y divide-[#C8B995]/10">
              <div className="flex items-center justify-between gap-4 py-3">
                <div>
                  <span className="text-sm text-[#E8E4D7]">{dict.settings.blockShorts}</span>
                  <div className="mt-0.5 text-xs text-[#687456]">
                    {dict.settings.whatsappExcludedNotice}
                  </div>
                </div>
                <TacticalSwitch
                  ariaLabel={dict.settings.blockShorts}
                  title={
                    sessionLocked && settings.block_short_form_feeds
                      ? dict.blocklist.lockedActionTooltip
                      : undefined
                  }
                  disabled={sessionLocked && settings.block_short_form_feeds}
                  checked={settings.block_short_form_feeds}
                  onChange={(v) => safeUpdate({ block_short_form_feeds: v })}
                />
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="text-sm text-[#E8E4D7]">{dict.settings.youtubeEduMode}</span>
                <TacticalSwitch
                  ariaLabel={dict.settings.youtubeEduMode}
                  title={
                    sessionLocked && !settings.youtube_edu_mode
                      ? dict.blocklist.lockedActionTooltip
                      : undefined
                  }
                  disabled={sessionLocked && !settings.youtube_edu_mode}
                  checked={settings.youtube_edu_mode}
                  onChange={(v) => safeUpdate({ youtube_edu_mode: v })}
                />
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="text-sm text-[#E8E4D7]">{dict.settings.blockDoh}</span>
                <TacticalSwitch
                  ariaLabel={dict.settings.blockDoh}
                  title={sessionLocked ? dict.blocklist.lockedActionTooltip : undefined}
                  disabled={sessionLocked}
                  checked={settings.block_doh_endpoints}
                  onChange={(v) => safeUpdate({ block_doh_endpoints: v })}
                />
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="text-sm text-[#E8E4D7]">{dict.settings.ipv6}</span>
                <TacticalSwitch
                  ariaLabel={dict.settings.ipv6}
                  title={sessionLocked ? dict.blocklist.lockedActionTooltip : undefined}
                  disabled={sessionLocked}
                  checked={settings.ipv6_blocking}
                  onChange={(v) => safeUpdate({ ipv6_blocking: v })}
                />
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="text-sm text-[#E8E4D7]">{dict.settings.flushDns}</span>
                <TacticalSwitch
                  ariaLabel={dict.settings.flushDns}
                  title={sessionLocked ? dict.blocklist.lockedActionTooltip : undefined}
                  disabled={sessionLocked}
                  checked={settings.flush_dns_on_start}
                  onChange={(v) => safeUpdate({ flush_dns_on_start: v })}
                />
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="text-sm text-[#E8E4D7]">{dict.settings.startup}</span>
                <TacticalSwitch
                  ariaLabel={dict.settings.startup}
                  title={sessionLocked ? dict.blocklist.lockedActionTooltip : undefined}
                  disabled={sessionLocked}
                  checked={settings.launch_on_startup}
                  onChange={(v) => safeUpdate({ launch_on_startup: v })}
                />
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="text-sm text-[#E8E4D7]">{dict.settings.tray}</span>
                <TacticalSwitch
                  ariaLabel={dict.settings.tray}
                  title={sessionLocked ? dict.blocklist.lockedActionTooltip : undefined}
                  disabled={sessionLocked}
                  checked={settings.minimize_to_tray}
                  onChange={(v) => safeUpdate({ minimize_to_tray: v })}
                />
              </div>
            </div>

            <div className="max-w-xs pt-2">
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="poll-ms" className="block text-xs text-[#C8B995]">
                  {dict.settings.pollInterval}
                </label>
                {settings.numeral_system === 'abjad' && (
                  <span className="font-mono-tabular text-xs text-[#D46A34]">
                    {formatNum(settings.process_poll_interval_ms, 'abjad')}{' '}
                    {language === 'ar' ? 'مللي ثانية' : 'ms'}
                  </span>
                )}
              </div>
              <input
                id="poll-ms"
                type="number"
                min={750}
                max={10000}
                step={250}
                disabled={sessionLocked}
                value={settings.process_poll_interval_ms}
                onChange={(e) => safeUpdate({ process_poll_interval_ms: Number(e.target.value) || 1500 })}
                className="w-full rounded-sm border border-[#C8B995]/25 bg-[#0A100D] px-3 py-2 font-mono-tabular text-sm text-[#E8E4D7] disabled:opacity-50"
              />
            </div>
          </section>
        </div>

        <div className="lg:col-span-5 space-y-6">
          {/* SQLite Database Backup & Restore */}
          <section className="tactical-surface tactical-corners p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-[#E8E4D7] border-b border-[#C8B995]/15 pb-3">
              {dict.settings.sections.database}
            </h2>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleBackup}
                className="inline-flex items-center gap-2 rounded-sm border border-[#C8B995]/30 bg-[#0C130F] px-4 py-2 text-xs font-medium text-[#E8E4D7] hover:border-[#D46A34] whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4" />
                <span>{dict.settings.backupBtn}</span>
              </button>
              <button
                type="button"
                disabled={sessionLocked}
                title={sessionLocked ? dict.blocklist.lockedActionTooltip : undefined}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-sm border border-[#D46A34]/60 bg-[#0C130F] px-4 py-2 text-xs font-medium text-[#E8E4D7] hover:bg-[#D46A34]/15 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
              >
                <Upload className="h-4 w-4" />
                <span>{dict.settings.restoreBtn}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                onChange={handleRestoreFile}
                className="hidden"
              />
            </div>
          </section>

          {/* How Focus Far Works */}
          <section className="tactical-surface p-6 space-y-3 text-xs leading-relaxed text-[#C8B995]/85">
            <h2 className="font-display text-base font-bold text-[#E8E4D7] border-b border-[#C8B995]/15 pb-2.5">
              {dict.settings.sections.about}
            </h2>
            <p>{dict.settings.aboutSummary}</p>
            <p className="text-[#858A80]">{dict.settings.aboutLockNote}</p>
          </section>
        </div>
      </div>
    </div>
  );
};
