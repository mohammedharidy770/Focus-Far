import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Award,
  CheckCircle2,
  CheckSquare,
  Compass,
  Eye,
  EyeOff,
  Flame,
  Lock,
  Plus,
  Quote,
  RefreshCw,
  Shield,
  ShieldCheck,
  Square,
  Target,
  Timer,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { BlockedShieldOverlay } from '../components/BlockedShieldOverlay';
import { TacticalSelect } from '../components/TacticalControls';
import { focusBridge } from '../services/bridge';
import type {
  AmbientSoundMode,
  AppSettings,
  ApplicationGroupRecord,
  FocusMissionRecord,
  IslandLightingMode,
  LanguageCode,
  NumeralSystem,
  RenderQuality,
  RuntimeProtectionState,
  SessionMode,
  StartSessionPayload,
} from '../types/focus';
import { MOTIVATIONAL_QUOTES, localizeMissionTitle, t } from '../utils/i18n';
import {
  formatCompassDegrees,
  formatEmbeddedNumbers,
  formatHMS,
  formatNum,
} from '../utils/numerals';

interface OverviewPageProps {
  language: LanguageCode;
  numeralSystem: NumeralSystem;
  runtime: RuntimeProtectionState | null;
  settings: AppSettings;
  remainingSeconds: number;
  phaseRemainingSeconds: number;
  groups: ApplicationGroupRecord[];
  missions: FocusMissionRecord[];
  renderQuality: RenderQuality;
  compassBearing: number;
  onChangeQuality: (quality: RenderQuality) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onStartSession: (payload: StartSessionPayload) => Promise<void>;
  onRefresh: () => Promise<void>;
  onOpenBlocklist: () => void;
  onOpenSchedules: () => void;
}

function cardinalLabel(deg: number, lang: LanguageCode): string {
  const dirsEn = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const dirsAr = ['شمال', 'شمال شرق', 'شرق', 'جنوب شرق', 'جنوب', 'جنوب غرب', 'غرب', 'شمال غرب'];
  const idx = Math.round(deg / 45) % 8;
  return (lang === 'ar' ? dirsAr[idx] : dirsEn[idx]) ?? (lang === 'ar' ? 'شمال' : 'N');
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  language,
  numeralSystem,
  runtime,
  settings,
  remainingSeconds,
  phaseRemainingSeconds,
  groups,
  missions,
  renderQuality,
  compassBearing,
  onChangeQuality,
  onUpdateSettings,
  onStartSession,
  onRefresh,
  onOpenBlocklist,
  onOpenSchedules,
}) => {
  const dict = t(language);
  const session = runtime?.active_session ?? null;
  const isActive = session?.status === 'active';
  const isBreak = isActive && session?.mode === 'pomodoro' && session.pomodoro_phase === 'break';

  const [sessionName, setSessionName] = useState('');
  const [mode, setMode] = useState<SessionMode>('standard');
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [pomoWork, setPomoWork] = useState(25);
  const [pomoBreak, setPomoBreak] = useState(5);
  const [pomoCycles, setPomoCycles] = useState(4);
  const [selectedGroup, setSelectedGroup] = useState('study_mode');
  const [selectedMissionId, setSelectedMissionId] = useState('');
  const [newMissionTitle, setNewMissionTitle] = useState('');
  const [newMissionMinutes, setNewMissionMinutes] = useState(45);
  const [missionBusy, setMissionBusy] = useState(false);
  const [shieldPreviewOpen, setShieldPreviewOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [panelHidden, setPanelHidden] = useState(false);
  const [quoteIdx, setQuoteIdx] = useState(0);
  const lastAmbientRef = useRef<AmbientSoundMode>('rain');

  const quotesList = MOTIVATIONAL_QUOTES[language];
  const currentQuote = quotesList[quoteIdx % quotesList.length];

  useEffect(() => {
    const rot = setInterval(() => {
      if (!document.hidden) {
        setQuoteIdx((prev) => (prev + 1) % quotesList.length);
      }
    }, 22000);
    return () => clearInterval(rot);
  }, [quotesList.length]);

  useEffect(() => {
    if (settings.ambient_sound !== 'off') {
      lastAmbientRef.current = settings.ambient_sound;
    }
  }, [settings.ambient_sound]);

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const totalPomodoroMins = pomoCycles * pomoWork + Math.max(0, pomoCycles - 1) * pomoBreak;
      await onStartSession({
        name: sessionName.trim() || dict.overview.sessionNamePlaceholder,
        mode,
        duration_minutes: mode === 'pomodoro' ? totalPomodoroMins : durationMinutes,
        pomodoro_work_minutes: pomoWork,
        pomodoro_break_minutes: pomoBreak,
        pomodoro_cycles: pomoCycles,
        strict_mode: true,
        allow_pause: false,
        group_id: selectedGroup,
        mission_id: selectedMissionId || null,
        blocked_domains: [],
        blocked_apps: [],
        allowed_domains: [],
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start session');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddMission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMissionTitle.trim()) return;
    setMissionBusy(true);
    setErrorMsg(null);
    try {
      const xpReward = Math.max(25, Math.min(250, Math.round(newMissionMinutes * 1.5)));
      await focusBridge.createMission({
        title: newMissionTitle.trim(),
        target_minutes: newMissionMinutes,
        xp_reward: xpReward,
      });
      setNewMissionTitle('');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to add mission');
    } finally {
      setMissionBusy(false);
    }
  };

  const handleToggleMission = async (mission: FocusMissionRecord) => {
    setErrorMsg(null);
    try {
      await focusBridge.toggleMission(mission.id, !mission.completed);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update mission');
    }
  };

  const handleDeleteMission = async (id: string) => {
    setErrorMsg(null);
    try {
      await focusBridge.deleteMission(id);
      if (selectedMissionId === id) setSelectedMissionId('');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete mission');
    }
  };

  const plannedCurrentMinutes = session
    ? session.mode === 'pomodoro'
      ? session.pomodoro_phase === 'break'
        ? session.pomodoro_break_minutes
        : session.pomodoro_work_minutes
      : session.duration_minutes
    : mode === 'pomodoro'
    ? pomoWork
    : durationMinutes;

  const dialSeconds = session
    ? session.mode === 'pomodoro'
      ? phaseRemainingSeconds
      : remainingSeconds
    : plannedCurrentMinutes * 60;

  const progressRatio = session
    ? Math.max(0, Math.min(1, 1 - dialSeconds / Math.max(1, plannedCurrentMinutes * 60)))
    : 0;

  const ringRadius = 110;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const strokeOffset = ringCircumference * (1 - progressRatio);

  const todayMinutes = runtime?.today_focus_minutes ?? 0;
  const dailyGoal = runtime?.daily_goal_minutes ?? settings.daily_goal_minutes ?? 120;
  const goalPct = Math.min(100, Math.round((todayMinutes / Math.max(1, dailyGoal)) * 100));
  const goalMet = todayMinutes >= dailyGoal;

  const rawEndsAtClock = session?.ends_at
    ? new Date(session.ends_at).toLocaleTimeString(language === 'ar' ? 'ar-EG' : 'en-US', {
        hour: '2-digit',
        minute: '2-digit',
        numberingSystem: 'latn',
      })
    : '';
  const endsAtClock = formatEmbeddedNumbers(rawEndsAtClock, numeralSystem);
  const plannedTotalMins =
    mode === 'pomodoro'
      ? pomoCycles * pomoWork + Math.max(0, pomoCycles - 1) * pomoBreak
      : durationMinutes;

  return (
    <div className="relative z-10 mx-auto flex min-h-[calc(100vh-92px)] w-full max-w-[1360px] flex-col justify-between gap-6 px-4 sm:px-6 py-5">
      {runtime?.runtime === 'web_engine_preview' && (
        <div role="status" className="border border-[#D46A34]/40 bg-[#0B100D]/90 px-4 py-3 text-xs leading-relaxed text-[#E8E4D7]">
          <span className="font-semibold text-[#D46A34]">{language === 'ar' ? 'وضع معاينة المتصفح' : 'BROWSER PREVIEW'}</span>
          <span className="ms-2">{language === 'ar' ? 'البيانات والإعدادات تُحفظ في هذا المتصفح فقط. الحظر الفعلي للمواقع والتطبيقات غير متاح من رابط GitHub Pages؛ استخدم تطبيق Windows المثبّت لتفعيل حماية النظام.' : 'Settings and lists are saved in this browser only. Website and application enforcement is not available on GitHub Pages; install the Windows desktop app for system protection.'}</span>
        </div>
      )}
      {/* Top Spatial Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs text-[#E8E4D7]/90">
          <Compass className="h-3.5 w-3.5 text-[#D46A34] shrink-0" />
          <span className="font-mono-tabular tracking-wider">
            {formatCompassDegrees(compassBearing, numeralSystem)}° {cardinalLabel(compassBearing, language)}
          </span>
          <span aria-hidden="true" className="text-[#C8B995]/40">
            ·
          </span>
          <span className="text-[#C8B995]">
            {runtime?.runtime === 'tauri_windows'
              ? runtime.is_admin
                ? dict.overview.engineTauriAdmin
                : dict.overview.engineTauriUser
              : dict.overview.engineLocal}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 rounded-sm border border-[#C8B995]/20 bg-[#0B100D]/85 px-2.5 py-1">
            <button
              type="button"
              aria-label={dict.overview.ambientLabel}
              onClick={() =>
                onUpdateSettings({
                  ambient_sound: settings.ambient_sound === 'off' ? lastAmbientRef.current : 'off',
                })
              }
              className="rounded-sm p-0.5 transition-colors hover:bg-[#1B2620]"
            >
              {settings.ambient_sound === 'off' ? (
                <VolumeX className="h-3.5 w-3.5 text-[#858A80] shrink-0" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 text-[#D46A34] shrink-0" />
              )}
            </button>
            <TacticalSelect
              ariaLabel={dict.overview.ambientLabel}
              value={settings.ambient_sound}
              options={[
                { value: 'off', label: dict.overview.ambientModes.off },
                { value: 'rain', label: dict.overview.ambientModes.rain },
                { value: 'ocean', label: dict.overview.ambientModes.ocean },
                { value: 'night', label: dict.overview.ambientModes.night },
              ]}
              onChange={(v) => onUpdateSettings({ ambient_sound: v as AmbientSoundMode })}
              className="w-28 shrink-0"
            />
            {settings.ambient_sound !== 'off' && (
              <input
                type="range"
                aria-label={dict.settings.ambientVolumeLabel}
                min={0.05}
                max={1}
                step={0.05}
                value={settings.ambient_volume}
                onChange={(e) => onUpdateSettings({ ambient_volume: Number(e.target.value) })}
                className="w-16 accent-[#D46A34] cursor-pointer"
              />
            )}
          </div>

          <TacticalSelect
            ariaLabel={dict.overview.lightingLabel}
            value={settings.island_lighting}
            options={[
              { value: 'auto', label: dict.overview.lightingModes.auto },
              { value: 'dawn', label: dict.overview.lightingModes.dawn },
              { value: 'noon', label: dict.overview.lightingModes.noon },
              { value: 'sunset', label: dict.overview.lightingModes.sunset },
              { value: 'night', label: dict.overview.lightingModes.night },
            ]}
            onChange={(v) => onUpdateSettings({ island_lighting: v as IslandLightingMode })}
            className="w-32 shrink-0"
          />

          <TacticalSelect
            ariaLabel={dict.overview.renderQuality}
            value={renderQuality}
            options={[
              { value: 'auto', label: dict.overview.qualityLabels.auto },
              { value: 'high', label: dict.overview.qualityLabels.high },
              { value: 'eco', label: dict.overview.qualityLabels.eco },
              { value: 'off', label: dict.overview.qualityLabels.off },
            ]}
            onChange={(v) => onChangeQuality(v as RenderQuality)}
            className="w-32 shrink-0"
          />

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => setPanelHidden((v) => !v)}
            className="inline-flex h-[38px] items-center gap-1.5 border border-[#C8B995]/25 bg-[#0B100D]/85 px-3 text-xs font-medium text-[#E8E4D7] rounded-sm hover:border-[#D46A34]/70 whitespace-nowrap shrink-0"
          >
            {panelHidden ? (
              <Eye className="h-3.5 w-3.5 text-[#D46A34]" />
            ) : (
              <EyeOff className="h-3.5 w-3.5 text-[#C8B995]" />
            )}
            <span>{panelHidden ? dict.overview.islandShow : dict.overview.islandHide}</span>
          </motion.button>
        </div>
      </div>

      {/* Main 12-Column Balanced Hero Stage */}
      <div className="my-auto grid grid-cols-1 items-center gap-8 py-2 lg:grid-cols-12">
        {/* Left Hero Stage (Timer Dial + Headline + Progress) */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
          className={`flex flex-col gap-6 ${panelHidden ? 'lg:col-span-12 max-w-3xl' : 'lg:col-span-7'}`}
          style={{ textShadow: '0 2px 18px rgba(5, 8, 6, 0.9)' }}
        >
          {/* Headline & Status Eyebrow */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#C8B995]">
              {isActive ? (
                isBreak ? (
                  <Timer className="h-3.5 w-3.5 text-[#C8B995]" />
                ) : (
                  <Lock className="h-3.5 w-3.5 text-[#D46A34]" />
                )
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 text-[#D46A34]" />
              )}
              <span className={isActive && !isBreak ? 'text-[#D46A34] font-semibold' : ''}>
                {isBreak
                  ? dict.header.protectionBreak
                  : isActive
                  ? dict.header.protectionActive
                  : dict.header.protectionIdle}
              </span>
              {session?.mode === 'pomodoro' && (
                <>
                  <span aria-hidden="true" className="text-[#C8B995]/40">
                    ·
                  </span>
                  <span className="font-mono-tabular text-[#E8E4D7]">
                    {dict.overview.roundBadge}{' '}
                    {formatNum(session.current_cycle, numeralSystem)}/
                    {formatNum(session.pomodoro_cycles, numeralSystem)} ·{' '}
                    {isBreak ? dict.overview.phaseBreak : dict.overview.phaseFocus}
                  </span>
                </>
              )}
            </div>

            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-wide text-[#E8E4D7] text-balance">
              {isBreak
                ? dict.overview.titleBreak
                : isActive
                ? dict.overview.titleActive
                : dict.overview.titleIdle}
            </h1>

            <p className="max-w-xl text-sm leading-relaxed text-[#E8E4D7]/85">
              {isBreak
                ? dict.overview.subtitleBreak
                : isActive
                ? dict.overview.subtitleActive
                : dict.overview.subtitleIdle}
            </p>
          </div>

          {/* Radial Dial + Contextual Status Column */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-6">
            <div className="relative flex h-[238px] w-[238px] shrink-0 items-center justify-center">
              <svg
                viewBox="0 0 260 260"
                className="h-full w-full -rotate-90 drop-shadow-[0_6px_24px_rgba(0,0,0,0.65)]"
                aria-hidden="true"
              >
                <circle
                  cx="130"
                  cy="130"
                  r={ringRadius + 10}
                  fill="rgba(11, 16, 13, 0.46)"
                  stroke="rgba(200, 185, 149, 0.22)"
                  strokeWidth="1"
                  strokeDasharray="2 10"
                />
                <circle
                  cx="130"
                  cy="130"
                  r={ringRadius}
                  fill="none"
                  stroke="rgba(200, 185, 149, 0.16)"
                  strokeWidth="5"
                />
                <circle
                  cx="130"
                  cy="130"
                  r={ringRadius}
                  fill="none"
                  stroke={isBreak ? '#687456' : '#D46A34'}
                  strokeWidth="5"
                  strokeLinecap="butt"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={strokeOffset}
                  style={{ transition: 'stroke-dashoffset 0.5s ease-out' }}
                />
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
                <div className="font-mono-tabular text-4xl sm:text-[42px] font-bold tracking-tight text-[#E8E4D7]">
                  {formatHMS(dialSeconds, numeralSystem)}
                </div>
                <div className="mt-1.5 max-w-[160px] truncate text-xs font-medium text-[#C8B995]">
                  {session
                    ? session.mode === 'pomodoro'
                      ? `${session.name} (${formatHMS(remainingSeconds, numeralSystem)})`
                      : session.name
                    : mode === 'pomodoro'
                    ? `${formatNum(pomoCycles, numeralSystem)} × ${formatNum(pomoWork, numeralSystem)}${dict.overview.presetMinSuffix}`
                    : `${formatNum(durationMinutes, numeralSystem)} ${dict.overview.presetMinSuffix}`}
                </div>
              </div>
            </div>

            <div className="flex-1 max-w-md space-y-4">
              {session ? (
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="inline-flex items-center gap-2.5 border border-[#D46A34]/55 bg-[#0B100D]/90 px-4 py-2 rounded-sm text-xs text-[#E8E4D7]">
                    <Lock className="h-4 w-4 text-[#D46A34] shrink-0" />
                    <span>
                      {dict.overview.lockedNotice}{' '}
                      <strong className="font-mono-tabular text-[#D46A34]">{endsAtClock}</strong>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShieldPreviewOpen(true)}
                    className="inline-flex h-[34px] items-center gap-1.5 rounded-sm border border-[#C8B995]/25 bg-[#0B100D]/85 px-3 text-xs font-medium text-[#C8B995] hover:border-[#D46A34]/70 hover:text-[#E8E4D7] whitespace-nowrap shrink-0"
                  >
                    <Shield className="h-3.5 w-3.5 text-[#D46A34]" />
                    <span>{dict.overview.previewShieldBtn}</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3 text-xs text-[#E8E4D7]">
                  <button
                    type="button"
                    onClick={onOpenBlocklist}
                    className="underline decoration-[#D46A34]/70 underline-offset-4 hover:text-[#D46A34] whitespace-nowrap shrink-0"
                  >
                    {formatNum(runtime?.blocked_websites_count ?? 0, numeralSystem)}{' '}
                    {dict.overview.metrics.blockedSites}
                  </button>
                  <span aria-hidden="true" className="text-[#C8B995]/40">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={onOpenBlocklist}
                    className="underline decoration-[#D46A34]/70 underline-offset-4 hover:text-[#D46A34] whitespace-nowrap shrink-0"
                  >
                    {formatNum(runtime?.blocked_apps_count ?? 0, numeralSystem)}{' '}
                    {dict.overview.metrics.blockedApps}
                  </button>
                  <span aria-hidden="true" className="text-[#C8B995]/40">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={onOpenSchedules}
                    className="underline decoration-[#D46A34]/70 underline-offset-4 hover:text-[#D46A34] whitespace-nowrap shrink-0"
                  >
                    {runtime?.active_schedule ? runtime.active_schedule.name : dict.nav.schedules}
                  </button>
                </div>
              )}

              {/* Daily Focus Goal + Operator Rank */}
              <div className="border border-[#C8B995]/18 bg-[#0B100D]/84 px-4 py-3 rounded-sm space-y-2">
                <div className="flex items-center justify-between gap-4 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#C8B995]">
                    <Target className="h-3.5 w-3.5 text-[#D46A34]" />
                    <span>{goalMet ? dict.overview.goalReached : dict.overview.dailyGoal}</span>
                  </span>
                  <span className="font-mono-tabular text-[#E8E4D7]">
                    {formatNum(todayMinutes, numeralSystem)}/{formatNum(dailyGoal, numeralSystem)}
                    {dict.overview.presetMinSuffix} · {formatNum(goalPct, numeralSystem)}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-sm bg-[#C8B995]/15">
                  <div
                    className="h-full bg-[#D46A34] transition-all duration-500"
                    style={{ width: `${goalPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between gap-3 pt-0.5 text-[11px] text-[#858A80]">
                  <span className="inline-flex items-center gap-1.5 text-[#C8B995]">
                    <Award className="h-3 w-3 text-[#D46A34]" />
                    <span>{dict.overview.ranks[runtime?.rank_key ?? 'observer'] ?? dict.overview.ranks.observer}</span>
                  </span>
                  <span className="font-mono-tabular text-[#E8E4D7]">
                    {formatNum(runtime?.xp_points ?? 0, numeralSystem)} {dict.overview.xpSuffix}
                  </span>
                </div>
              </div>

              {/* Rotating Focus Motivational Quote */}
              <div className="border-s-2 border-[#D46A34] bg-[#0B100D]/86 px-4 py-3 rounded-sm">
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#C8B995]">
                  <span className="inline-flex items-center gap-1.5">
                    <Quote className="h-3.5 w-3.5 text-[#D46A34]" />
                    <span>{dict.overview.quoteHeading}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuoteIdx((prev) => (prev + 1) % quotesList.length)}
                    title={dict.overview.nextQuoteBtn}
                    className="inline-flex items-center gap-1 text-[11px] text-[#858A80] hover:text-[#E8E4D7] transition-colors"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>{dict.overview.nextQuoteBtn}</span>
                  </button>
                </div>
                <AnimatePresence mode="wait">
                  <motion.p
                    key={`${language}-${quoteIdx}`}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.25 }}
                    className="mt-1.5 text-sm font-medium leading-relaxed text-[#E8E4D7]"
                  >
                    «{currentQuote}»
                  </motion.p>
                </AnimatePresence>
              </div>

              {errorMsg && (
                <p className="text-xs font-medium text-[#D46A34]" role="alert">
                  {errorMsg}
                </p>
              )}
            </div>
          </div>
        </motion.section>

        {/* Right Command Drawer (Locked Summary during active session, Setup Form when idle) */}
        <AnimatePresence>
          {!panelHidden && (
            <motion.aside
              initial={{ opacity: 0, x: 18 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 18 }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-5 flex lg:justify-end"
            >
              {session ? (
                <div className="tactical-surface tactical-corners topo-contours w-full lg:max-w-[430px] p-6 space-y-5">
                  <div className="flex items-center justify-between border-b border-[#C8B995]/15 pb-3">
                    <div className="flex items-center gap-2">
                      <Lock className="h-4 w-4 text-[#D46A34]" />
                      <h2 className="font-display text-lg font-bold tracking-wide text-[#E8E4D7]">
                        {dict.overview.activeGuardSummaryTitle}
                      </h2>
                    </div>
                    <span className="font-mono-tabular text-xs font-semibold text-[#D46A34]">
                      {endsAtClock}
                    </span>
                  </div>

                  <div className="space-y-2 rounded-sm border border-[#C8B995]/18 bg-[#0A100D]/85 p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[#858A80]">{dict.overview.metrics.activeSession}</span>
                      <span className="font-semibold text-[#E8E4D7] truncate">{session.name}</span>
                    </div>
                    {session.group_id && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[#858A80]">{dict.overview.presetGroup}</span>
                        <span className="text-[#C8B995]">
                          {(() => {
                            const g = groups.find((x) => x.id === session.group_id);
                            return g ? (language === 'ar' ? g.name_ar : g.name) : session.group_id;
                          })()}
                        </span>
                      </div>
                    )}
                    {session.mission_id && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[#858A80]">{dict.overview.attachMissionLabel}</span>
                        <span className="text-[#E8E4D7] truncate">
                          {(() => {
                            const m = missions.find((x) => x.id === session.mission_id);
                            return m ? localizeMissionTitle(m.id, m.title, language) : session.mission_id;
                          })()}
                        </span>
                      </div>
                    )}
                  </div>

                  <ul className="space-y-2.5 text-xs text-[#E8E4D7]">
                    <li className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 text-[#D46A34] shrink-0" />
                      <span>{dict.overview.activeGuardDns}</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 text-[#D46A34] shrink-0" />
                      <span>{dict.overview.activeGuardApps}</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 text-[#687456] shrink-0" />
                      <span>{dict.overview.activeGuardWhatsapp}</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Lock className="mt-0.5 h-4 w-4 text-[#D46A34] shrink-0" />
                      <span className="text-[#C8B995]">{dict.overview.activeGuardNoStop}</span>
                    </li>
                  </ul>

                  <p className="border-t border-[#C8B995]/15 pt-3 text-xs leading-relaxed text-[#858A80]">
                    {dict.overview.lockedTabsNotice}
                  </p>

                  <button
                    type="button"
                    onClick={() => setShieldPreviewOpen(true)}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-sm border border-[#C8B995]/25 bg-[#0A100D] py-2.5 text-xs font-semibold text-[#E8E4D7] hover:border-[#D46A34]"
                  >
                    <Shield className="h-4 w-4 text-[#D46A34]" />
                    <span>{dict.overview.previewShieldBtn}</span>
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={handleStart}
                  className="tactical-surface tactical-corners topo-contours w-full lg:max-w-[430px] p-6 space-y-4"
                >
                  <div className="flex items-center justify-between border-b border-[#C8B995]/15 pb-3">
                    <h2 className="font-display text-lg font-bold tracking-wide text-[#E8E4D7]">
                      {dict.overview.drawerHeading}
                    </h2>
                    <span className="font-mono-tabular text-xs font-medium text-[#C8B995]">
                      {formatNum(plannedTotalMins, numeralSystem)}
                      {dict.overview.presetMinSuffix}
                    </span>
                  </div>

                  {/* Mode Switch */}
                  <div>
                    <label className="block text-xs font-medium text-[#C8B995] mb-1.5">
                      {dict.overview.modeLabel}
                    </label>
                    <div className="grid grid-cols-2 gap-1.5 bg-[#0B100D]/90 p-1 border border-[#C8B995]/15 rounded-sm">
                      {(['standard', 'pomodoro'] as SessionMode[]).map((m) => {
                        const selected = mode === m;
                        return (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setMode(m)}
                            className={`relative py-1.5 text-xs font-semibold transition-colors rounded-sm ${
                              selected ? 'text-[#0B100D]' : 'text-[#858A80] hover:text-[#E8E4D7]'
                            }`}
                          >
                            {selected && (
                              <motion.span
                                layoutId="session-mode-pill"
                                transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                                className="absolute inset-0 bg-[#D46A34] rounded-sm"
                              />
                            )}
                            <span className="relative z-10">
                              {m === 'standard' ? dict.overview.modeStandard : dict.overview.modePomodoro}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label htmlFor="session-name-input" className="block text-xs font-medium text-[#C8B995] mb-1.5">
                      {dict.overview.sessionNameLabel}
                    </label>
                    <input
                      id="session-name-input"
                      type="text"
                      value={sessionName}
                      placeholder={dict.overview.sessionNamePlaceholder}
                      onChange={(e) => setSessionName(e.target.value)}
                      className="w-full border border-[#C8B995]/20 bg-[#0B100D]/90 px-3.5 py-2 text-sm text-[#E8E4D7] placeholder:text-[#858A80]/70 rounded-sm focus:border-[#D46A34] focus:outline-none"
                    />
                  </div>

                  {mode === 'standard' ? (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label htmlFor="duration-input" className="block text-xs font-medium text-[#C8B995]">
                          {dict.overview.durationLabel}
                        </label>
                        {numeralSystem === 'abjad' && (
                          <span className="font-mono-tabular text-xs text-[#D46A34]">
                            {formatNum(durationMinutes, 'abjad')} {dict.overview.presetMinSuffix}
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-4 gap-1.5 bg-[#0B100D]/90 p-1 border border-[#C8B995]/15 rounded-sm mb-2">
                        {dict.overview.presets.map((preset) => {
                          const mins = Number(preset);
                          const selected = durationMinutes === mins;
                          return (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setDurationMinutes(mins)}
                              className={`relative py-1.5 font-mono-tabular text-xs font-semibold transition-colors whitespace-nowrap shrink-0 rounded-sm ${
                                selected ? 'text-[#0B100D]' : 'text-[#858A80] hover:text-[#E8E4D7]'
                              }`}
                            >
                              {selected && (
                                <motion.span
                                  layoutId="duration-pill-bg"
                                  transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                                  className="absolute inset-0 bg-[#D46A34] rounded-sm"
                                />
                              )}
                              <span className="relative z-10">
                                {formatNum(mins, numeralSystem)}
                                {dict.overview.presetMinSuffix}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                      <input
                        id="duration-input"
                        type="number"
                        min={1}
                        max={720}
                        value={durationMinutes}
                        onChange={(e) => setDurationMinutes(Math.max(1, Math.min(720, Number(e.target.value) || 25)))}
                        className="w-full border border-[#C8B995]/20 bg-[#0B100D]/90 px-3.5 py-2 font-mono-tabular text-sm text-[#E8E4D7] rounded-sm focus:border-[#D46A34] focus:outline-none"
                      />
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="block text-[11px] text-[#C8B995]">{dict.overview.workMin}</label>
                          {numeralSystem === 'abjad' && (
                            <span className="font-mono-tabular text-[11px] text-[#D46A34]">
                              {formatNum(pomoWork, 'abjad')}
                            </span>
                          )}
                        </div>
                        <input
                          type="number"
                          min={5}
                          max={120}
                          value={pomoWork}
                          onChange={(e) => setPomoWork(Math.max(5, Math.min(120, Number(e.target.value) || 25)))}
                          className="w-full border border-[#C8B995]/20 bg-[#0B100D]/90 px-2.5 py-2 font-mono-tabular text-sm text-[#E8E4D7] rounded-sm"
                        />
                      </div>
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="block text-[11px] text-[#C8B995]">{dict.overview.breakMin}</label>
                          {numeralSystem === 'abjad' && (
                            <span className="font-mono-tabular text-[11px] text-[#D46A34]">
                              {formatNum(pomoBreak, 'abjad')}
                            </span>
                          )}
                        </div>
                        <input
                          type="number"
                          min={1}
                          max={30}
                          value={pomoBreak}
                          onChange={(e) => setPomoBreak(Math.max(1, Math.min(30, Number(e.target.value) || 5)))}
                          className="w-full border border-[#C8B995]/20 bg-[#0B100D]/90 px-2.5 py-2 font-mono-tabular text-sm text-[#E8E4D7] rounded-sm"
                        />
                      </div>
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="block text-[11px] text-[#C8B995]">{dict.overview.cyclesLabel}</label>
                          {numeralSystem === 'abjad' && (
                            <span className="font-mono-tabular text-[11px] text-[#D46A34]">
                              {formatNum(pomoCycles, 'abjad')}
                            </span>
                          )}
                        </div>
                        <input
                          type="number"
                          min={1}
                          max={12}
                          value={pomoCycles}
                          onChange={(e) => setPomoCycles(Math.max(1, Math.min(12, Number(e.target.value) || 4)))}
                          className="w-full border border-[#C8B995]/20 bg-[#0B100D]/90 px-2.5 py-2 font-mono-tabular text-sm text-[#E8E4D7] rounded-sm"
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-[#C8B995] mb-1.5">
                      {dict.overview.presetGroup}
                    </label>
                    <TacticalSelect
                      ariaLabel={dict.overview.presetGroup}
                      value={selectedGroup}
                      options={groups.map((g) => ({
                        value: g.id,
                        label: language === 'ar' ? g.name_ar : g.name,
                      }))}
                      onChange={setSelectedGroup}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#C8B995] mb-1.5">
                      {dict.overview.attachMissionLabel}
                    </label>
                    <TacticalSelect
                      ariaLabel={dict.overview.attachMissionLabel}
                      value={selectedMissionId}
                      options={[
                        { value: '', label: dict.overview.noMissionOption },
                        ...missions
                          .filter((m) => !m.completed)
                          .map((m) => ({
                            value: m.id,
                            label: `${localizeMissionTitle(m.id, m.title, language)} (+${formatNum(m.xp_reward, numeralSystem)} ${dict.overview.xpSuffix})`,
                          })),
                      ]}
                      onChange={setSelectedMissionId}
                    />
                  </div>

                  {/* Lock Reminder */}
                  <div className="flex items-start gap-2.5 border-t border-[#C8B995]/15 pt-3 text-xs">
                    <Lock className="mt-0.5 h-3.5 w-3.5 text-[#D46A34] shrink-0" />
                    <div>
                      <div className="font-semibold text-[#E8E4D7]">{dict.overview.unbreakableBadge}</div>
                      <div className="mt-0.5 text-[#858A80]">{dict.overview.unbreakableHint}</div>
                    </div>
                  </div>

                  <motion.button
                    type="submit"
                    whileHover={{ scale: 1.01 }}
                    whileTap={{ scale: 0.98 }}
                    disabled={submitting}
                    className="w-full bg-[#D46A34] py-2.5 text-sm font-bold tracking-wide text-[#0B100D] rounded-sm transition-colors hover:bg-[#e17943] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
                  >
                    {dict.overview.startSession}
                  </motion.button>
                </form>
              )}
            </motion.aside>
          )}
        </AnimatePresence>
      </div>

      {/* Bottom Compact Summary Grid */}
      <section className="grid grid-cols-2 gap-px rounded-sm border border-[#C8B995]/16 bg-[#C8B995]/12 overflow-hidden shadow-[0_18px_44px_rgba(0,0,0,0.42)] sm:grid-cols-3 lg:grid-cols-6">
        <div className="bg-[#0D1410] px-4 py-3">
          <div className="text-[11px] text-[#858A80]">{dict.overview.metrics.protection}</div>
          <div className="mt-0.5 text-sm font-semibold text-[#E8E4D7]">
            {runtime?.protection_active
              ? dict.header.protectionActive
              : isBreak
              ? dict.header.protectionBreak
              : dict.header.protectionIdle}
          </div>
        </div>
        <div className="bg-[#0D1410] px-4 py-3">
          <div className="text-[11px] text-[#858A80]">{dict.overview.metrics.activeSession}</div>
          <div className="mt-0.5 truncate text-sm font-semibold text-[#E8E4D7]">
            {session ? session.name : dict.overview.metrics.none}
          </div>
        </div>
        <div className="bg-[#0D1410] px-4 py-3">
          <div className="text-[11px] text-[#858A80]">{dict.overview.metrics.todayFocus}</div>
          <div className="mt-0.5 font-mono-tabular text-sm font-semibold text-[#E8E4D7]">
            {formatNum(todayMinutes, numeralSystem)} / {formatNum(dailyGoal, numeralSystem)}
            {dict.overview.presetMinSuffix}
          </div>
        </div>
        <div className="bg-[#0D1410] px-4 py-3">
          <div className="text-[11px] text-[#858A80]">{dict.overview.streakLabel}</div>
          <div className="mt-0.5 flex items-center gap-1.5 font-mono-tabular text-sm font-semibold text-[#D46A34]">
            <Flame className="h-3.5 w-3.5 shrink-0" />
            <span>
              {formatNum(runtime?.focus_streak_days ?? 0, numeralSystem)}
              {dict.overview.streakSuffix}
            </span>
          </div>
        </div>
        <div className="bg-[#0D1410] px-4 py-3">
          <div className="text-[11px] text-[#858A80]">{dict.overview.metrics.blockedSites}</div>
          <div className="mt-0.5 font-mono-tabular text-sm font-semibold text-[#E8E4D7]">
            {formatNum(runtime?.blocked_websites_count ?? 0, numeralSystem)}
          </div>
        </div>
        <div className="bg-[#0D1410] px-4 py-3">
          <div className="text-[11px] text-[#858A80]">{dict.overview.metrics.blockedApps}</div>
          <div className="mt-0.5 font-mono-tabular text-sm font-semibold text-[#E8E4D7]">
            {formatNum(runtime?.blocked_apps_count ?? 0, numeralSystem)}
          </div>
        </div>
      </section>

      {/* Daily Focus Missions Strip (Locked read-only during active session) */}
      <section className="tactical-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#C8B995]/15 pb-3">
          <div>
            <h2 className="font-display text-base font-bold tracking-wide text-[#E8E4D7] inline-flex items-center gap-2">
              {session && <Lock className="h-3.5 w-3.5 text-[#D46A34]" />}
              <span>{dict.overview.missionsTitle}</span>
            </h2>
            <p className="text-xs text-[#858A80]">
              {session ? dict.overview.missionsLockedNotice : dict.overview.missionDoneHint}
            </p>
          </div>
          <span className="font-mono-tabular text-xs text-[#C8B995]">
            {formatNum(missions.filter((m) => m.completed).length, numeralSystem)}/
            {formatNum(missions.length, numeralSystem)} ·{' '}
            {formatNum(runtime?.xp_points ?? 0, numeralSystem)} {dict.overview.xpSuffix}
          </span>
        </div>

        {!session && (
          <form onSubmit={handleAddMission} className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_110px_auto]">
            <input
              type="text"
              value={newMissionTitle}
              onChange={(e) => setNewMissionTitle(e.target.value)}
              placeholder={dict.overview.newMissionPlaceholder}
              className="h-[38px] rounded-sm border border-[#C8B995]/20 bg-[#0A100D] px-3 text-xs text-[#E8E4D7] placeholder:text-[#858A80] focus:border-[#D46A34] focus:outline-none"
            />
            <input
              type="number"
              min={10}
              max={360}
              value={newMissionMinutes}
              onChange={(e) => setNewMissionMinutes(Math.max(10, Math.min(360, Number(e.target.value) || 45)))}
              aria-label={dict.overview.missionMinutesPlaceholder}
              className="h-[38px] rounded-sm border border-[#C8B995]/20 bg-[#0A100D] px-3 font-mono-tabular text-xs text-[#E8E4D7] focus:border-[#D46A34] focus:outline-none"
            />
            <button
              type="submit"
              disabled={missionBusy}
              className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-sm bg-[#D46A34] px-4 text-xs font-bold text-[#0B100D] hover:bg-[#e17943] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>{dict.overview.addMissionBtn}</span>
            </button>
          </form>
        )}

        {missions.length === 0 ? (
          <p className="text-xs text-[#858A80]">{dict.overview.missionsEmpty}</p>
        ) : (
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
            {missions.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-3 rounded-sm border border-[#C8B995]/15 bg-[#0A100D]/80 px-3.5 py-2.5"
              >
                <button
                  type="button"
                  disabled={Boolean(session)}
                  onClick={() => handleToggleMission(m)}
                  className="flex items-center gap-2.5 min-w-0 text-start disabled:cursor-default"
                >
                  {m.completed ? (
                    <CheckSquare className="h-4 w-4 text-[#687456] shrink-0" />
                  ) : (
                    <Square className="h-4 w-4 text-[#D46A34] shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div
                      className={`truncate text-xs font-semibold ${
                        m.completed ? 'line-through text-[#858A80]' : 'text-[#E8E4D7]'
                      }`}
                    >
                      {localizeMissionTitle(m.id, m.title, language)}
                    </div>
                    <div className="font-mono-tabular text-[11px] text-[#858A80]">
                      {formatNum(m.target_minutes, numeralSystem)}
                      {dict.overview.presetMinSuffix} · +{formatNum(m.xp_reward, numeralSystem)}{' '}
                      {dict.overview.xpSuffix}
                    </div>
                  </div>
                </button>
                {!session && (
                  <button
                    type="button"
                    aria-label={`Delete ${m.title}`}
                    onClick={() => handleDeleteMission(m.id)}
                    className="rounded-sm p-1.5 text-[#858A80] hover:text-[#D46A34] shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <BlockedShieldOverlay
        open={shieldPreviewOpen}
        onClose={() => setShieldPreviewOpen(false)}
        domain="youtube.com"
        reason={
          language === 'ar'
            ? 'محظور أثناء جلسة التركيز النشطة'
            : 'Blocked during active focus session'
        }
        matchedRule={
          language === 'ar' ? 'يوتيوب (النطاق والفرعية)' : 'youtube.com (subdomain)'
        }
        sessionName={session?.name ?? dict.overview.sessionNamePlaceholder}
        missionTitle={(() => {
          const found = missions.find((m) => m.id === session?.mission_id);
          return found ? localizeMissionTitle(found.id, found.title, language) : null;
        })()}
        remainingSeconds={remainingSeconds}
        language={language}
        numeralSystem={numeralSystem}
      />
    </div>
  );
};
