import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { TopBar } from './components/TopBar';
import { OverviewPage } from './pages/OverviewPage';
import { focusBridge, isTauriDesktop } from './services/bridge';
import type {
  ActivePage,
  AllowedDomainRecord,
  AppSettings,
  ApplicationGroupRecord,
  BlockedApplicationRecord,
  BlockedDomainRecord,
  CategoryRecord,
  FocusMissionRecord,
  LanguageCode,
  RenderQuality,
  RuntimeProtectionState,
  ScheduleRecord,
  StartSessionPayload,
  StatisticsSummary,
} from './types/focus';
import { ambientSound } from './utils/ambientAudio';
import { t } from './utils/i18n';
import { formatEmbeddedNumbers } from './utils/numerals';
import {
  playCompletionChime,
  playPhaseTransitionChime,
  sendDesktopNotification,
} from './utils/sound';

const TropicalIslandScene = lazy(() =>
  import('./three/TropicalIslandScene').then((m) => ({ default: m.TropicalIslandScene }))
);
const BlocklistPage = lazy(() =>
  import('./pages/BlocklistPage').then((m) => ({ default: m.BlocklistPage }))
);
const SchedulesPage = lazy(() =>
  import('./pages/SchedulesPage').then((m) => ({ default: m.SchedulesPage }))
);
const IntelligencePage = lazy(() =>
  import('./pages/IntelligencePage').then((m) => ({ default: m.IntelligencePage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);

const DEFAULT_SETTINGS: AppSettings = {
  language: 'en',
  numeral_system: 'en',
  render_quality: 'auto',
  island_lighting: 'auto',
  notifications_enabled: true,
  sound_alerts_enabled: true,
  ambient_sound: 'off',
  ambient_volume: 0.35,
  daily_goal_minutes: 120,
  block_short_form_feeds: true,
  youtube_edu_mode: false,
  block_doh_endpoints: true,
  launch_on_startup: false,
  minimize_to_tray: true,
  dns_proxy_port: 53,
  ipv6_blocking: true,
  flush_dns_on_start: true,
  process_poll_interval_ms: 1500,
  strict_prevent_close: true,
  backup_dns_primary: '1.1.1.1',
  backup_dns_secondary: '8.8.8.8',
};

function FocusFarApp() {
  const [activePage, setActivePage] = useState<ActivePage>('overview');
  const [runtime, setRuntime] = useState<RuntimeProtectionState | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [domains, setDomains] = useState<BlockedDomainRecord[]>([]);
  const [allowlist, setAllowlist] = useState<AllowedDomainRecord[]>([]);
  const [applications, setApplications] = useState<BlockedApplicationRecord[]>([]);
  const [appGroups, setAppGroups] = useState<ApplicationGroupRecord[]>([]);
  const [schedules, setSchedules] = useState<ScheduleRecord[]>([]);
  const [missions, setMissions] = useState<FocusMissionRecord[]>([]);
  const [stats, setStats] = useState<StatisticsSummary | null>(null);
  const [startupError, setStartupError] = useState<string | null>(null);

  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [phaseRemainingSeconds, setPhaseRemainingSeconds] = useState(0);
  const [clockText, setClockText] = useState('');
  const [compassBearing, setCompassBearing] = useState(315);
  const completingRef = useRef(false);
  const phaseSyncRef = useRef(false);
  const prevGoalMetRef = useRef(false);

  const loadAll = useCallback(async () => {
    // Runtime state is the only required startup dependency. Optional modules may
    // be unavailable in older native builds; they must not blank the entire app.
    const rt = await focusBridge.getRuntimeState();
    setStartupError(null);
    const [st, cats, doms, allows, apps, grps, schs, msn, stat] = await Promise.all([
      focusBridge.getSettings().catch(() => DEFAULT_SETTINGS),
      focusBridge.getCategories().catch(() => []),
      focusBridge.getBlockedDomains().catch(() => []),
      focusBridge.getAllowlist().catch(() => []),
      focusBridge.getApplications().catch(() => []),
      focusBridge.getAppGroups().catch(() => []),
      focusBridge.getSchedules().catch(() => []),
      focusBridge.getMissions().catch(() => []),
      focusBridge.getStatistics().catch(() => null),
    ]);
    setRuntime(rt);
    setSettings(st);
    setCategories(cats);
    setDomains(doms);
    setAllowlist(allows);
    setApplications(apps);
    setAppGroups(grps);
    setSchedules(schs);
    setMissions(msn);
    setStats(stat);
    prevGoalMetRef.current = (rt.today_focus_minutes ?? 0) >= (rt.daily_goal_minutes ?? st.daily_goal_minutes);

    if (rt.active_session) {
      setRemainingSeconds(rt.active_session.remaining_seconds);
      setPhaseRemainingSeconds(rt.active_session.phase_remaining_seconds);
    } else {
      setRemainingSeconds(0);
      setPhaseRemainingSeconds(0);
    }
  }, []);

  useEffect(() => {
    loadAll().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      setStartupError(message || 'Unknown startup error');
      console.error('[Focus Far] Startup initialization failed:', error);
    });
    const poll = setInterval(() => {
      if (document.hidden) return;
      focusBridge
        .getRuntimeState()
        .then((rt) => {
          setRuntime(rt);
          if (rt.active_session) {
            setRemainingSeconds(rt.active_session.remaining_seconds);
            setPhaseRemainingSeconds(rt.active_session.phase_remaining_seconds);
          }
        })
        .catch(() => {});
    }, 30000);
    return () => clearInterval(poll);
  }, [loadAll]);

  useEffect(() => {
    const lang: LanguageCode = settings.language;
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [settings.language]);

  useEffect(() => {
    if (settings.ambient_sound === 'off') {
      ambientSound.stop();
    } else {
      ambientSound.setVolume(settings.ambient_volume);
    }
  }, [settings.ambient_sound, settings.ambient_volume]);

  useEffect(() => {
    return () => ambientSound.stop();
  }, []);

  useEffect(() => {
    const updateTicks = () => {
      if (!document.hidden) {
        const now = new Date();
        const rawClock = now.toLocaleString(settings.language === 'ar' ? 'ar-EG' : 'en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          numberingSystem: 'latn',
        });
        setClockText(formatEmbeddedNumbers(rawClock, settings.numeral_system));
      }

      const session = runtime?.active_session;
      if (session && session.status === 'active' && session.ends_at) {
        const diff = Math.max(0, Math.ceil((Date.parse(session.ends_at) - Date.now()) / 1000));
        setRemainingSeconds(diff);

        const phaseEnd = session.phase_ends_at ? Date.parse(session.phase_ends_at) : Date.parse(session.ends_at);
        const phaseDiff = Math.max(0, Math.ceil((phaseEnd - Date.now()) / 1000));
        setPhaseRemainingSeconds(phaseDiff);

        // Trigger Pomodoro phase sync cleanly on phase expiry before full completion
        if (
          diff > 1 &&
          session.mode === 'pomodoro' &&
          phaseDiff <= 0 &&
          !phaseSyncRef.current &&
          !completingRef.current
        ) {
          phaseSyncRef.current = true;
          loadAll()
            .then(() => {
              if (settings.sound_alerts_enabled) playPhaseTransitionChime();
              if (settings.notifications_enabled) {
                sendDesktopNotification(
                  'Focus Far',
                  settings.language === 'ar'
                    ? 'تم الانتقال إلى جولة التركيز التالية.'
                    : 'Pomodoro round transitioned.'
                );
              }
            })
            .finally(() => {
              phaseSyncRef.current = false;
            });
        }

        if (diff <= 0 && !completingRef.current) {
          completingRef.current = true;
          focusBridge
            .completeSession(session.id)
            .then(async () => {
              const wasGoalMet = prevGoalMetRef.current;
              await loadAll();
              if (settings.sound_alerts_enabled) playCompletionChime();
              if (settings.notifications_enabled) {
                const updatedRt = await focusBridge.getRuntimeState().catch(() => null);
                const reachedGoalNow =
                  !wasGoalMet &&
                  updatedRt !== null &&
                  updatedRt.today_focus_minutes >= updatedRt.daily_goal_minutes;
                sendDesktopNotification(
                  'Focus Far',
                  settings.language === 'ar'
                    ? reachedGoalNow
                      ? `اكتملت جلسة "${session.name}" — تم تحقيق هدف التركيز اليومي!`
                      : `اكتملت جلسة "${session.name}".`
                    : reachedGoalNow
                    ? `${session.name} completed — Daily Focus Goal achieved!`
                    : `${session.name} completed.`
                );
              }
            })
            .catch(() => loadAll())
            .finally(() => {
              completingRef.current = false;
            });
        }
      }
    };

    updateTicks();
    const timer = setInterval(updateTicks, 1000);
    return () => clearInterval(timer);
  }, [
    runtime?.active_session,
    settings.language,
    settings.numeral_system,
    settings.notifications_enabled,
    settings.sound_alerts_enabled,
    loadAll,
  ]);

  const handleStartSession = async (payload: StartSessionPayload) => {
    await focusBridge.startSession(payload);
    await loadAll();
  };

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
    if (patch.ambient_sound !== undefined) {
      ambientSound.start(patch.ambient_sound, patch.ambient_volume ?? settings.ambient_volume);
    } else if (patch.ambient_volume !== undefined && settings.ambient_sound !== 'off') {
      ambientSound.start(settings.ambient_sound, patch.ambient_volume);
    }
    const updated = await focusBridge.updateSettings(patch);
    setSettings(updated);
    if (patch.daily_goal_minutes !== undefined) {
      await loadAll();
    }
  };

  const dict = t(settings.language);
  const activeSession = runtime?.active_session ?? null;
  const isProtectionActive = Boolean(runtime?.protection_active);
  const isBreakPhase = activeSession?.mode === 'pomodoro' && activeSession.pomodoro_phase === 'break';
  const isSessionLocked = Boolean(activeSession);

  useEffect(() => {
    if (isSessionLocked && activePage !== 'overview') {
      setActivePage('overview');
    }
  }, [isSessionLocked, activePage]);

  const handleGuardedNavigate = useCallback(
    (page: ActivePage) => {
      if (isSessionLocked && page !== 'overview') return;
      setActivePage(page);
    },
    [isSessionLocked]
  );

  return (
    <div className="relative min-h-screen bg-[#0B100D] text-[#E8E4D7] flex flex-col overflow-x-hidden">
      {/* 3D Tropical Island Environment */}
      <Suspense fallback={<div className="fixed inset-0 z-0 bg-[#0B100D]" aria-hidden="true" />}>
        <TropicalIslandScene
          quality={settings.render_quality}
          lightingMode={settings.island_lighting}
          completedSessions={runtime?.completed_sessions_count ?? 0}
          sessionActive={isProtectionActive}
          paused={activePage !== 'overview'}
          onBearingChange={setCompassBearing}
        />
      </Suspense>

      {activePage !== 'overview' && (
        <div
          className="pointer-events-none fixed inset-0 z-[5] topo-contours"
          style={{
            background:
              'radial-gradient(ellipse 80% 55% at 50% 10%, rgba(212, 106, 52, 0.08), transparent 65%), linear-gradient(180deg, rgba(11,16,13,0.72) 0%, rgba(11,16,13,0.82) 100%)',
          }}
          aria-hidden="true"
        />
      )}

      {startupError && (
        <div
          role="alert"
          className="relative z-30 mx-auto mt-4 w-[min(94%,900px)] border border-[#D46A34]/50 bg-[#1A1712] px-4 py-3 text-sm text-[#E8E4D7]"
        >
          <p className="font-semibold text-[#E7A16E]">Focus Far could not finish loading.</p>
          <p className="mt-1 break-words text-xs text-[#C8B995]">{startupError}</p>
          <button
            type="button"
            onClick={() => loadAll().catch((error: unknown) => {
              const message = error instanceof Error ? error.message : String(error);
              setStartupError(message || 'Unknown startup error');
            })}
            className="mt-3 border border-[#D46A34]/50 px-3 py-1.5 text-xs hover:bg-[#D46A34]/10"
          >
            Retry
          </button>
        </div>
      )}

      <TopBar
        activePage={activePage}
        onNavigate={handleGuardedNavigate}
        language={settings.language}
        numeralSystem={settings.numeral_system}
        runtime={runtime}
        remainingSeconds={remainingSeconds}
        onPrimaryAction={() => handleGuardedNavigate('overview')}
      />

      {/* Quiet Workspace Utility Strip */}
      <div className="relative z-20 border-b border-[#C8B995]/10 bg-[#0B100D]/72">
        <div className="mx-auto flex w-full max-w-[1360px] flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-1.5 text-xs text-[#858A80]">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={
                isProtectionActive
                  ? 'font-semibold text-[#D46A34]'
                  : isBreakPhase
                  ? 'font-semibold text-[#C8B995]'
                  : 'text-[#C8B995]'
              }
            >
              {isProtectionActive
                ? dict.header.protectionActive
                : isBreakPhase
                ? dict.header.protectionBreak
                : dict.header.protectionIdle}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular text-[#C8B995]/90">{clockText}</span>
          </div>

          <div className="flex items-center gap-4">
            <button
              type="button"
              title={dict.settings.numeralSystem}
              onClick={() =>
                handleUpdateSettings({
                  numeral_system: settings.numeral_system === 'abjad' ? 'en' : 'abjad',
                })
              }
              className={`text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                settings.numeral_system === 'abjad'
                  ? 'text-[#D46A34]'
                  : 'text-[#C8B995] hover:text-[#E8E4D7]'
              }`}
            >
              {settings.numeral_system === 'abjad'
                ? settings.language === 'ar'
                  ? 'الأرقام: أبجد هوز'
                  : 'Numerals: أبجد'
                : settings.language === 'ar'
                ? 'الأرقام: قياسية (٠–٩)'
                : 'Numerals: 0–9'}
            </button>

            <span aria-hidden="true" className="text-[#C8B995]/25">
              |
            </span>

            <button
              type="button"
              onClick={() => handleUpdateSettings({ language: settings.language === 'en' ? 'ar' : 'en' })}
              className="text-xs font-medium text-[#C8B995] hover:text-[#E8E4D7] transition-colors whitespace-nowrap shrink-0"
            >
              {settings.language === 'en' ? 'العربية' : 'التبديل للإنجليزية'}
            </button>
          </div>
        </div>
      </div>

      {/* Animated Page Transitions */}
      <main className="relative z-10 flex-1">
        <AnimatePresence mode="wait">
          <motion.div
            key={activePage}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          >
            {activePage === 'overview' && (
              <OverviewPage
                language={settings.language}
                numeralSystem={settings.numeral_system}
                runtime={runtime}
                settings={settings}
                remainingSeconds={remainingSeconds}
                phaseRemainingSeconds={phaseRemainingSeconds}
                groups={appGroups}
                missions={missions}
                renderQuality={settings.render_quality}
                compassBearing={compassBearing}
                onChangeQuality={(q: RenderQuality) => handleUpdateSettings({ render_quality: q })}
                onUpdateSettings={handleUpdateSettings}
                onStartSession={handleStartSession}
                onRefresh={loadAll}
                onOpenBlocklist={() => setActivePage('blocklist')}
                onOpenSchedules={() => setActivePage('schedules')}
              />
            )}

            <Suspense
              fallback={
                <div className="mx-auto max-w-[1360px] px-6 py-12 text-xs text-[#858A80]">
                  {settings.language === 'ar' ? 'جاري التحميل...' : 'Loading...'}
                </div>
              }
            >
              {activePage === 'blocklist' && (
                <BlocklistPage
                  language={settings.language}
                  numeralSystem={settings.numeral_system}
                  settings={settings}
                  categories={categories}
                  domains={domains}
                  allowlist={allowlist}
                  applications={applications}
                  appGroups={appGroups}
                  activeSession={activeSession}
                  remainingSeconds={remainingSeconds}
                  strictActive={Boolean(runtime?.active_session)}
                  onUpdateSettings={handleUpdateSettings}
                  onRefresh={loadAll}
                />
              )}

              {activePage === 'schedules' && (
                <SchedulesPage
                  language={settings.language}
                  numeralSystem={settings.numeral_system}
                  schedules={schedules}
                  appGroups={appGroups}
                  sessionLocked={Boolean(runtime?.active_session)}
                  onRefresh={loadAll}
                />
              )}

              {activePage === 'intelligence' && (
                <IntelligencePage
                  language={settings.language}
                  numeralSystem={settings.numeral_system}
                  stats={stats}
                />
              )}

              {activePage === 'settings' && (
                <SettingsPage
                  language={settings.language}
                  settings={settings}
                  sessionLocked={Boolean(runtime?.active_session)}
                  onUpdateSettings={handleUpdateSettings}
                  onRefreshAll={loadAll}
                />
              )}
            </Suspense>
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}


function DesktopDownloadGate() {
  return (
    <main className="relative min-h-screen overflow-hidden bg-[#0B100D] text-[#E8E4D7] flex items-center justify-center px-6 py-16">
      <div className="pointer-events-none absolute inset-0 topo-contours opacity-70" aria-hidden="true" />
      <div className="pointer-events-none absolute inset-0 tactical-grain opacity-40" aria-hidden="true" />
      <section className="relative z-10 w-full max-w-3xl text-center">
        <div className="mx-auto mb-8 flex h-16 w-16 items-center justify-center border border-[#D46A34]/50 bg-[#D46A34]/10 text-2xl font-bold text-[#D46A34]">FF</div>
        <p className="mb-4 font-mono-tabular text-xs tracking-[0.35em] text-[#D46A34]">FOCUS FAR / WINDOWS DESKTOP</p>
        <h1 className="font-display text-5xl font-bold tracking-wide sm:text-7xl">FOCUS FAR</h1>
        <p className="mx-auto mt-6 max-w-xl text-base leading-8 text-[#C8B995] sm:text-lg">
          بيئة تركيز حقيقية على Windows. تحكّم في المواقع والتطبيقات، نظّم جلساتك، وتابع تقدمك من تطبيق سطح المكتب.
        </p>
        <div className="mx-auto mt-10 flex max-w-md flex-col gap-3">
          <a
            href="https://github.com/mohammedharidy770/Focus-Far/actions/runs/48884362393"
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-14 items-center justify-center gap-3 bg-[#D46A34] px-7 py-4 text-sm font-bold tracking-wide text-[#0B100D] transition-colors hover:bg-[#E47A43]"
          >
            تحميل تطبيق Windows <span aria-hidden="true">↓</span>
          </a>
          <p className="text-xs leading-6 text-[#858A80]">افتح صفحة التنزيل، ثم حمّل ملف Focus-Far-Windows-Installers من قسم Artifacts.</p>
        </div>
        <div className="mt-12 border-t border-[#C8B995]/15 pt-6 text-xs text-[#858A80]">
          <p>هذه نسخة المتصفح التعريفية. لتشغيل الحماية وإدارة الجلسات، ثبّت تطبيق Windows وافتحه.</p>
          <p className="mt-2 font-mono-tabular">VERSION 1.0.0 · WINDOWS 10 / 11</p>
        </div>
      </section>
    </main>
  );
}

export default function App() {
  return isTauriDesktop() ? <FocusFarApp /> : <DesktopDownloadGate />;
}
