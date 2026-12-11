import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  Copy,
  Download,
  Gamepad2,
  Globe,
  PlaySquare,
  Plus,
  Search,
  Share2,
  Shield,
  ShieldAlert,
  ShieldBan,
  ShieldCheck,
  Terminal,
  Trash2,
  Tv,
  Upload,
} from 'lucide-react';
import { BlockedShieldOverlay } from '../components/BlockedShieldOverlay';
import { TacticalSelect, TacticalSwitch } from '../components/TacticalControls';
import { WebsiteIcon } from '../components/WebsiteIcon';
import { focusBridge } from '../services/bridge';
import type {
  AllowedDomainRecord,
  AppSettings,
  ApplicationGroupRecord,
  BlockedApplicationRecord,
  BlockedDomainRecord,
  CategoryRecord,
  DohDiagnosticsResult,
  DomainEvaluationResult,
  FocusSessionRecord,
  LanguageCode,
  NumeralSystem,
} from '../types/focus';
import {
  localizeAppCategory,
  localizeAppName,
  localizeNote,
  t,
} from '../utils/i18n';
import { formatNum } from '../utils/numerals';

interface BlocklistPageProps {
  language: LanguageCode;
  numeralSystem: NumeralSystem;
  settings: AppSettings;
  categories: CategoryRecord[];
  domains: BlockedDomainRecord[];
  allowlist: AllowedDomainRecord[];
  applications: BlockedApplicationRecord[];
  appGroups: ApplicationGroupRecord[];
  activeSession: FocusSessionRecord | null;
  remainingSeconds: number;
  strictActive: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onRefresh: () => Promise<void>;
}

type BlocklistTab = 'websites' | 'allowlist' | 'applications' | 'verifier';

function CategoryIcon({ id }: { id: string }) {
  switch (id) {
    case 'social':
      return <Share2 className="h-4 w-4 text-[#D46A34] shrink-0" />;
    case 'video':
      return <PlaySquare className="h-4 w-4 text-[#D46A34] shrink-0" />;
    case 'gaming':
      return <Gamepad2 className="h-4 w-4 text-[#D46A34] shrink-0" />;
    case 'adult':
      return <ShieldBan className="h-4 w-4 text-[#D46A34] shrink-0" />;
    case 'entertainment':
      return <Tv className="h-4 w-4 text-[#D46A34] shrink-0" />;
    default:
      return <Globe className="h-4 w-4 text-[#D46A34] shrink-0" />;
  }
}

export const BlocklistPage: React.FC<BlocklistPageProps> = ({
  language,
  numeralSystem,
  settings,
  categories,
  domains,
  allowlist,
  applications,
  appGroups,
  activeSession,
  remainingSeconds,
  strictActive,
  onUpdateSettings,
  onRefresh,
}) => {
  const dict = t(language);
  const [tab, setTab] = useState<BlocklistTab>('websites');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shieldPreviewOpen, setShieldPreviewOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [newDomain, setNewDomain] = useState('');
  const [newCategory, setNewCategory] = useState('custom');
  const [newMatchType, setNewMatchType] = useState('subdomain');
  const [importText, setImportText] = useState('');
  const [showImport, setShowImport] = useState(false);

  const [allowDomain, setAllowDomain] = useState('');
  const [allowNotes, setAllowNotes] = useState('');

  const [appSearch, setAppSearch] = useState('');
  const [newAppName, setNewAppName] = useState('');
  const [newAppExe, setNewAppExe] = useState('');
  const [newAppPath, setNewAppPath] = useState('');
  const [newAppGroup, setNewAppGroup] = useState('study_mode');
  const [appTestStatus, setAppTestStatus] = useState<string | null>(null);

  const [testDomain, setTestDomain] = useState('youtube.com/shorts/demo');
  const [testBrowser, setTestBrowser] = useState('Brave Browser');
  const [evalResult, setEvalResult] = useState<DomainEvaluationResult | null>(null);
  const [dohResult, setDohResult] = useState<DohDiagnosticsResult | null>(null);
  const [copiedCmds, setCopiedCmds] = useState(false);

  const categoryNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) {
      map.set(c.id, language === 'ar' ? c.name_ar : c.name);
    }
    return map;
  }, [categories, language]);

  const filteredDomains = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return domains.filter((d) => {
      if (selectedCategory !== 'all' && d.category_id !== selectedCategory) return false;
      if (!q) return true;
      return d.domain.toLowerCase().includes(q) || d.notes.toLowerCase().includes(q);
    });
  }, [domains, searchQuery, selectedCategory]);

  const filteredApps = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    return applications.filter((a) => {
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.executable.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
      );
    });
  }, [applications, appSearch]);

  const runAction = async (fn: () => Promise<void>) => {
    setErrorMsg(null);
    try {
      await fn();
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Operation failed');
    }
  };

  const handleAddDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDomain.trim()) return;
    await runAction(async () => {
      await focusBridge.addBlockedDomain({
        domain: newDomain,
        category_id: newCategory,
        match_type: newMatchType,
        rule_scope: 'persistent',
      });
      setNewDomain('');
    });
  };

  const handleImportSubmit = async () => {
    const lines = importText
      .split(/[\n,;]+/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    await runAction(async () => {
      await focusBridge.importDomains(
        lines.map((domain) => ({ domain, category_id: 'custom', match_type: 'subdomain' }))
      );
      setImportText('');
      setShowImport(false);
    });
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(domains, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `focus-far-blocklist-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAddAllow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allowDomain.trim()) return;
    await runAction(async () => {
      await focusBridge.addAllowlistDomain(allowDomain, allowNotes || 'Educational / Search Portal');
      setAllowDomain('');
      setAllowNotes('');
    });
  };

  const handleAddApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAppName.trim() || !newAppExe.trim()) return;
    await runAction(async () => {
      await focusBridge.addApplication({
        name: newAppName,
        executable: newAppExe,
        install_path: newAppPath,
        group_id: newAppGroup,
      });
      setNewAppName('');
      setNewAppExe('');
      setNewAppPath('');
    });
  };

  const handleEvaluateDomain = async (recordEvent: boolean) => {
    setErrorMsg(null);
    try {
      const res = await focusBridge.evaluateDomain(testDomain, recordEvent, testBrowser);
      setEvalResult(res);
      if (recordEvent) await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Evaluation failed');
    }
  };

  const handleRunDohAudit = async () => {
    setErrorMsg(null);
    try {
      const res = await focusBridge.getDohDiagnostics();
      setDohResult(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'DoH check failed');
    }
  };

  const handleCopyDohCommands = async () => {
    if (!dohResult?.hardening_commands.length) return;
    try {
      await navigator.clipboard.writeText(dohResult.hardening_commands.join('\n'));
      setCopiedCmds(true);
      setTimeout(() => setCopiedCmds(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const categoryOptions = categories.map((c) => ({
    value: c.id,
    label: language === 'ar' ? c.name_ar : c.name,
  }));

  const matchOptions = [
    { value: 'subdomain', label: dict.blocklist.matchSubdomain },
    { value: 'exact', label: dict.blocklist.matchExact },
    { value: 'wildcard', label: dict.blocklist.matchWildcard },
  ];

  const groupOptions = appGroups.map((g) => ({
    value: g.id,
    label: language === 'ar' ? g.name_ar : g.name,
  }));

  return (
    <div className="relative z-10 mx-auto flex w-full max-w-[1360px] flex-col gap-6 px-4 sm:px-6 py-7">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#C8B995]/12 pb-5">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-wide text-[#E8E4D7] text-balance">
            {dict.blocklist.title}
          </h1>
          <p className="mt-1 text-sm text-[#C8B995]/85">{dict.blocklist.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-sm border border-[#C8B995]/20 bg-[#0D1410] p-1 shadow-[inset_0_1px_0_rgba(232,228,215,0.04)]">
          {(['websites', 'allowlist', 'applications', 'verifier'] as BlocklistTab[]).map((id) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`relative rounded-sm px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active ? 'text-[#0B100D] font-bold' : 'text-[#C8B995] hover:text-[#E8E4D7]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="blocklist-tab-bg"
                    transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                    className="absolute inset-0 rounded-sm bg-[#D46A34]"
                  />
                )}
                <span className="relative z-10">{dict.blocklist.tabs[id]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {strictActive && (
        <div className="rounded-sm border border-[#D46A34]/50 bg-[#D46A34]/12 px-4 py-3 text-xs text-[#E8E4D7]">
          {language === 'ar'
            ? 'جلسة التركيز مقفلة حاليًا: يمكنك إضافة قواعد حظر إضافية، لكن تعطيل أو حذف القواعد أو إضافة استثناءات مسموح بها مقفل حتى انتهاء الجلسة.'
            : 'Focus session locked: adding stricter rules is permitted, while disabling/deleting rules or adding allowlist exceptions is locked until session expiry.'}
        </div>
      )}

      {errorMsg && (
        <div className="rounded-sm border border-[#D46A34] bg-[#111713] px-4 py-3 text-xs font-medium text-[#D46A34]" role="alert">
          {errorMsg}
        </div>
      )}

      {/* TAB 1: WEBSITES */}
      {tab === 'websites' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          <aside className="tactical-surface tactical-corners p-5 lg:col-span-4 space-y-4">
            <div className="flex items-center justify-between border-b border-[#C8B995]/15 pb-3">
              <h2 className="font-display text-lg font-bold tracking-wide text-[#E8E4D7]">
                {dict.blocklist.categoriesTitle}
              </h2>
              <span className="font-mono-tabular text-xs text-[#C8B995]">
                {formatNum(categories.filter((c) => c.enabled).length, numeralSystem)}/
                {formatNum(categories.length, numeralSystem)}
              </span>
            </div>
            <div className="divide-y divide-[#C8B995]/10">
              {categories.map((cat) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between gap-4 py-3.5 transition-colors hover:bg-[#19241D]/45 px-2 rounded-sm"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="mt-0.5 flex h-8 w-8 items-center justify-center rounded-sm border border-[#C8B995]/15 bg-[#0A100D] shrink-0">
                      <CategoryIcon id={cat.id} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#E8E4D7]">
                        {language === 'ar' ? cat.name_ar : cat.name}
                      </div>
                      <div className="mt-0.5 text-xs leading-relaxed text-[#858A80]">
                        {dict.blocklist.categoryDesc[cat.id] ?? cat.description}
                      </div>
                    </div>
                  </div>
                  <TacticalSwitch
                    ariaLabel={`Toggle ${cat.name}`}
                    title={strictActive && cat.enabled ? dict.blocklist.lockedActionTooltip : undefined}
                    disabled={strictActive && cat.enabled}
                    checked={cat.enabled}
                    onChange={(val) => runAction(() => focusBridge.toggleCategory(cat.id, val))}
                  />
                </div>
              ))}
            </div>
          </aside>

          <section className="tactical-surface tactical-corners p-6 lg:col-span-8 space-y-4">
            {/* Smart Shorts & Reels Guard Bar */}
            <div className="rounded-sm border border-[#C8B995]/20 bg-[#0A100D] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#C8B995]/10 pb-2.5">
                <span className="font-display text-sm font-bold tracking-wide text-[#E8E4D7]">
                  {dict.blocklist.smartGuardTitle}
                </span>
                <span className="text-[11px] text-[#687456] font-medium">
                  {dict.blocklist.whatsappSafeNote}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#E8E4D7]">
                      {dict.blocklist.smartShortsLabel}
                    </div>
                    <div className="text-[11px] text-[#858A80]">
                      {dict.blocklist.smartShortsDesc}
                    </div>
                  </div>
                  <TacticalSwitch
                    ariaLabel={dict.blocklist.smartShortsLabel}
                    disabled={strictActive && settings.block_short_form_feeds}
                    title={strictActive && settings.block_short_form_feeds ? dict.blocklist.lockedActionTooltip : undefined}
                    checked={settings.block_short_form_feeds}
                    onChange={(val) =>
                      runAction(() => onUpdateSettings({ block_short_form_feeds: val }))
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#E8E4D7]">
                      {dict.blocklist.youtubeEduLabel}
                    </div>
                    <div className="text-[11px] text-[#858A80]">
                      {dict.blocklist.youtubeEduDesc}
                    </div>
                  </div>
                  <TacticalSwitch
                    ariaLabel={dict.blocklist.youtubeEduLabel}
                    disabled={strictActive && !settings.youtube_edu_mode}
                    title={strictActive && !settings.youtube_edu_mode ? dict.blocklist.lockedActionTooltip : undefined}
                    checked={settings.youtube_edu_mode}
                    onChange={(val) =>
                      runAction(() => onUpdateSettings({ youtube_edu_mode: val }))
                    }
                  />
                </div>
              </div>
            </div>

            <form
              onSubmit={handleAddDomain}
              className="grid grid-cols-1 gap-2.5 md:grid-cols-[1fr_155px_175px_auto]"
            >
              <input
                type="text"
                value={newDomain}
                onChange={(e) => setNewDomain(e.target.value)}
                placeholder={dict.blocklist.domainPlaceholder}
                className="h-[38px] w-full rounded-sm border border-[#C8B995]/25 bg-[#0A100D] px-3.5 text-sm text-[#E8E4D7] placeholder:text-[#858A80] focus:border-[#D46A34] focus:outline-none"
              />
              <TacticalSelect
                ariaLabel="Select category"
                value={newCategory}
                options={categoryOptions}
                onChange={setNewCategory}
              />
              <TacticalSelect
                ariaLabel="Select match rule"
                value={newMatchType}
                options={matchOptions}
                onChange={setNewMatchType}
              />
              <motion.button
                type="submit"
                whileTap={{ scale: 0.97 }}
                className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-sm bg-[#D46A34] px-4 text-xs font-bold text-[#0B100D] hover:bg-[#e17943] whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span>{dict.blocklist.addDomain}</span>
              </motion.button>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-3 border-y border-[#C8B995]/15 py-3">
              <div className="flex flex-1 items-center gap-2.5 min-w-[200px] rounded-sm border border-[#C8B995]/15 bg-[#0A100D] px-3 py-1.5">
                <Search className="h-4 w-4 text-[#858A80] shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={dict.blocklist.searchDomains}
                  className="w-full bg-transparent text-xs text-[#E8E4D7] placeholder:text-[#858A80] focus:outline-none"
                />
                <span className="font-mono-tabular text-[11px] text-[#858A80] whitespace-nowrap shrink-0">
                  {formatNum(filteredDomains.length, numeralSystem)} {dict.blocklist.rulesCountSuffix}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <TacticalSelect
                  ariaLabel="Filter category"
                  value={selectedCategory}
                  options={[{ value: 'all', label: dict.blocklist.allCategories }, ...categoryOptions]}
                  onChange={setSelectedCategory}
                  className="w-40 shrink-0"
                />
                <button
                  type="button"
                  onClick={() => setShowImport((v) => !v)}
                  className="inline-flex h-[38px] items-center gap-1.5 rounded-sm border border-[#C8B995]/25 bg-[#0C130F] px-3 text-xs font-medium text-[#E8E4D7] hover:border-[#D46A34]/60 whitespace-nowrap shrink-0"
                >
                  <Upload className="h-3.5 w-3.5 shrink-0" />
                  <span>{dict.blocklist.importList}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExport}
                  className="inline-flex h-[38px] items-center gap-1.5 rounded-sm border border-[#C8B995]/25 bg-[#0C130F] px-3 text-xs font-medium text-[#E8E4D7] hover:border-[#D46A34]/60 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" />
                  <span>{dict.blocklist.exportList}</span>
                </button>
              </div>
            </div>

            {showImport && (
              <div className="rounded-sm border border-[#C8B995]/25 bg-[#0A100D] p-4 space-y-3">
                <textarea
                  rows={3}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder="twitch.tv, kick.com, *.example.com"
                  className="w-full rounded-sm border border-[#C8B995]/20 bg-[#111713] p-3 font-mono-tabular text-xs text-[#E8E4D7] focus:border-[#D46A34] focus:outline-none"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowImport(false)}
                    className="px-3 py-1.5 text-xs text-[#858A80] hover:text-[#E8E4D7]"
                  >
                    {language === 'ar' ? 'إغلاق' : 'Close'}
                  </button>
                  <button
                    type="button"
                    onClick={handleImportSubmit}
                    className="rounded-sm bg-[#D46A34] px-4 py-1.5 text-xs font-bold text-[#0B100D]"
                  >
                    {dict.blocklist.importList}
                  </button>
                </div>
              </div>
            )}

            <div className="max-h-[460px] overflow-y-auto divide-y divide-[#C8B995]/10 pe-1">
              {filteredDomains.length === 0 ? (
                <p className="py-8 text-center text-xs text-[#858A80]">{dict.blocklist.emptyDomains}</p>
              ) : (
                filteredDomains.map((row) => (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-4 px-2 py-3 transition-colors hover:bg-[#19241D]/55 rounded-sm"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <WebsiteIcon domain={row.domain} />
                      <div className="min-w-0">
                        <div className="font-mono-tabular text-sm font-semibold text-[#E8E4D7] truncate" dir="ltr">
                          {row.domain}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#858A80]">
                          <span className="text-[#C8B995]">
                            {categoryNameMap.get(row.category_id) ?? row.category_id}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{dict.blocklist.matchLabels[row.match_type] ?? row.match_type}</span>
                          {row.notes && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{localizeNote(row.notes, language)}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <TacticalSwitch
                        ariaLabel={`Toggle ${row.domain}`}
                        title={strictActive && row.enabled ? dict.blocklist.lockedActionTooltip : undefined}
                        disabled={strictActive && row.enabled}
                        checked={row.enabled}
                        onChange={(val) => runAction(() => focusBridge.toggleBlockedDomain(row.id, val))}
                      />
                      <button
                        type="button"
                        disabled={strictActive}
                        title={strictActive ? dict.blocklist.lockedActionTooltip : undefined}
                        aria-label={`Remove ${row.domain}`}
                        onClick={() => runAction(() => focusBridge.deleteBlockedDomain(row.id))}
                        className="rounded-sm p-2 text-[#858A80] transition-colors hover:bg-[#D46A34]/15 hover:text-[#D46A34] disabled:opacity-35 disabled:cursor-not-allowed"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: ALLOWLIST */}
      {tab === 'allowlist' && (
        <section className="tactical-surface tactical-corners p-6 space-y-5">
          <div>
            <h2 className="font-display text-lg font-bold text-[#E8E4D7]">
              {dict.blocklist.tabs.allowlist}
            </h2>
            <p className="mt-1 text-sm text-[#858A80]">{dict.blocklist.allowlistHint}</p>
          </div>

          <form onSubmit={handleAddAllow} className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              disabled={strictActive}
              value={allowDomain}
              onChange={(e) => setAllowDomain(e.target.value)}
              placeholder={dict.blocklist.addAllowPlaceholder}
              className="min-w-[220px] flex-1 rounded-sm border border-[#C8B995]/25 bg-[#0A100D] px-3.5 py-2 text-sm text-[#E8E4D7] focus:border-[#D46A34] focus:outline-none disabled:opacity-50"
            />
            <input
              type="text"
              disabled={strictActive}
              value={allowNotes}
              onChange={(e) => setAllowNotes(e.target.value)}
              placeholder={dict.blocklist.allowNotePlaceholder}
              className="min-w-[220px] flex-1 rounded-sm border border-[#C8B995]/25 bg-[#0A100D] px-3.5 py-2 text-sm text-[#E8E4D7] focus:border-[#D46A34] focus:outline-none disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={strictActive}
              className="rounded-sm bg-[#D46A34] px-5 py-2 text-xs font-bold text-[#0B100D] hover:bg-[#e17943] disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              {dict.blocklist.addAllowBtn}
            </button>
          </form>

          <div className="divide-y divide-[#C8B995]/10">
            {allowlist.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#858A80]">{dict.blocklist.emptyAllowlist}</p>
            ) : (
              allowlist.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-4 px-2 py-3 hover:bg-[#19241D]/50 rounded-sm"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <WebsiteIcon domain={item.domain} />
                    <div className="min-w-0">
                      <div className="font-mono-tabular text-sm font-semibold text-[#E8E4D7] truncate" dir="ltr">
                        {item.domain}
                      </div>
                      <div className="text-xs text-[#858A80]">{localizeNote(item.notes, language)}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${item.domain}`}
                    onClick={() => runAction(() => focusBridge.deleteAllowlistDomain(item.id))}
                    className="rounded-sm p-2 text-[#858A80] hover:bg-[#D46A34]/15 hover:text-[#D46A34]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* TAB 3: APPLICATIONS */}
      {tab === 'applications' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          <aside className="tactical-surface tactical-corners p-5 lg:col-span-4 space-y-4">
            <h2 className="font-display text-lg font-bold text-[#E8E4D7] border-b border-[#C8B995]/15 pb-3">
              {dict.blocklist.groupsTitle}
            </h2>
            <div className="divide-y divide-[#C8B995]/10">
              {appGroups.map((g) => (
                <div key={g.id} className="py-3">
                  <div className="text-sm font-semibold text-[#E8E4D7]">
                    {language === 'ar' ? g.name_ar : g.name}
                  </div>
                  <div className="mt-1 text-xs leading-relaxed text-[#858A80]">
                    {dict.blocklist.groupDesc[g.id] ?? g.description}
                  </div>
                </div>
              ))}
            </div>
          </aside>

          <section className="tactical-surface tactical-corners p-6 lg:col-span-8 space-y-5">
            <form onSubmit={handleAddApp} className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  value={newAppName}
                  onChange={(e) => setNewAppName(e.target.value)}
                  placeholder={dict.blocklist.appNamePlaceholder}
                  className="min-w-[160px] flex-1 rounded-sm border border-[#C8B995]/25 bg-[#0A100D] px-3 py-2 text-sm text-[#E8E4D7]"
                />
                <input
                  type="text"
                  value={newAppExe}
                  onChange={(e) => setNewAppExe(e.target.value)}
                  placeholder={dict.blocklist.appExePlaceholder}
                  className="min-w-[160px] flex-1 rounded-sm border border-[#C8B995]/25 bg-[#0A100D] px-3 py-2 font-mono-tabular text-sm text-[#E8E4D7]"
                />
                <TacticalSelect
                  ariaLabel="Application group"
                  value={newAppGroup}
                  options={groupOptions}
                  onChange={setNewAppGroup}
                  className="w-44 shrink-0"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-sm bg-[#D46A34] px-4 py-2 text-xs font-bold text-[#0B100D] hover:bg-[#e17943] whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" />
                  <span>{dict.blocklist.addAppBtn}</span>
                </button>
              </div>
              <input
                type="text"
                value={newAppPath}
                onChange={(e) => setNewAppPath(e.target.value)}
                placeholder={dict.blocklist.appPathPlaceholder}
                className="w-full rounded-sm border border-[#C8B995]/20 bg-[#0A100D] px-3 py-2 font-mono-tabular text-xs text-[#C8B995]"
              />
            </form>

            <div className="flex items-center gap-2 rounded-sm border border-[#C8B995]/15 bg-[#0A100D] px-3 py-2">
              <Search className="h-4 w-4 text-[#858A80] shrink-0" />
              <input
                type="text"
                value={appSearch}
                onChange={(e) => setAppSearch(e.target.value)}
                placeholder={dict.blocklist.appSearchPlaceholder}
                className="w-full bg-transparent text-xs text-[#E8E4D7] placeholder:text-[#858A80] focus:outline-none"
              />
            </div>

            {appTestStatus && (
              <div className="rounded-sm border border-[#D46A34]/40 bg-[#0A100D] px-3.5 py-2.5 text-xs text-[#E8E4D7]">
                {appTestStatus}
              </div>
            )}

            <div className="divide-y divide-[#C8B995]/10">
              {filteredApps.length === 0 ? (
                <p className="py-8 text-center text-xs text-[#858A80]">{dict.blocklist.emptyApps}</p>
              ) : (
                filteredApps.map((app) => (
                  <div
                    key={app.id}
                    className="flex flex-wrap items-center justify-between gap-4 px-2 py-3 hover:bg-[#19241D]/50 rounded-sm"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-semibold text-[#E8E4D7]">
                        <span>{localizeAppName(app.name, language)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular text-xs text-[#C8B995]" dir="ltr">
                          {app.executable}
                        </span>
                      </div>
                      <div className="truncate text-xs text-[#858A80]">
                        <span>{localizeAppCategory(app.category, language)}</span>
                        <span aria-hidden="true"> · </span>
                        <span dir="ltr">{app.install_path || dict.blocklist.customExeFallback}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          setErrorMsg(null);
                          try {
                            const res = await focusBridge.testApplicationBlock(app.executable);
                            setAppTestStatus(`${app.executable}: ${res.reason}`);
                            await onRefresh();
                          } catch (err) {
                            setErrorMsg(err instanceof Error ? err.message : 'Test failed');
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-sm border border-[#C8B995]/25 bg-[#0C130F] px-3 py-1.5 text-xs text-[#C8B995] hover:border-[#D46A34]/60 hover:text-[#E8E4D7] whitespace-nowrap shrink-0"
                      >
                        <Terminal className="h-3.5 w-3.5 shrink-0" />
                        <span>{dict.blocklist.testGuard}</span>
                      </button>
                      <TacticalSwitch
                        ariaLabel={`Toggle ${app.name}`}
                        title={strictActive && app.enabled ? dict.blocklist.lockedActionTooltip : undefined}
                        disabled={strictActive && app.enabled}
                        checked={app.enabled}
                        onChange={(val) => runAction(() => focusBridge.updateApplication(app.id, { enabled: val }))}
                      />
                      <button
                        type="button"
                        disabled={strictActive}
                        title={strictActive ? dict.blocklist.lockedActionTooltip : undefined}
                        aria-label={`Delete ${app.name}`}
                        onClick={() => runAction(() => focusBridge.deleteApplication(app.id))}
                        className="rounded-sm p-2 text-[#858A80] hover:bg-[#D46A34]/15 hover:text-[#D46A34] disabled:opacity-35 disabled:cursor-not-allowed"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: SYSTEM-WIDE DNS & BROWSER DoH AUDIT */}
      {tab === 'verifier' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          <section className="tactical-surface tactical-corners p-6 lg:col-span-7 space-y-5">
            <div>
              <h2 className="font-display text-lg font-bold text-[#E8E4D7]">
                {dict.blocklist.verifierTitle}
              </h2>
              <p className="mt-1 text-sm text-[#858A80]">{dict.blocklist.verifierDesc}</p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                value={testDomain}
                onChange={(e) => setTestDomain(e.target.value)}
                placeholder={dict.blocklist.testDomainPlaceholder}
                className="min-w-[220px] flex-1 rounded-sm border border-[#C8B995]/25 bg-[#0A100D] px-3.5 py-2 font-mono-tabular text-sm text-[#E8E4D7]"
              />
              <TacticalSelect
                ariaLabel={language === 'ar' ? 'اختر المتصفح' : 'Select browser context'}
                value={testBrowser}
                options={[
                  { value: 'Brave Browser', label: language === 'ar' ? 'متصفح بريف' : 'Brave Browser' },
                  { value: 'Google Chrome', label: language === 'ar' ? 'جوجل كروم' : 'Google Chrome' },
                  { value: 'Microsoft Edge', label: language === 'ar' ? 'مايكروسوفت إيدج' : 'Microsoft Edge' },
                  { value: 'Mozilla Firefox', label: language === 'ar' ? 'موزيلا فايرفوكس' : 'Mozilla Firefox' },
                ]}
                onChange={setTestBrowser}
                className="w-44 shrink-0"
              />
              <button
                type="button"
                onClick={() => handleEvaluateDomain(false)}
                className="rounded-sm border border-[#C8B995]/30 bg-[#0C130F] px-4 py-2 text-xs font-semibold text-[#E8E4D7] hover:border-[#D46A34] whitespace-nowrap shrink-0"
              >
                {dict.blocklist.runTest}
              </button>
              <button
                type="button"
                onClick={() => handleEvaluateDomain(true)}
                className="rounded-sm bg-[#D46A34] px-4 py-2 text-xs font-bold text-[#0B100D] hover:bg-[#e17943] whitespace-nowrap shrink-0"
              >
                {dict.blocklist.simulateHit}
              </button>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              {[
                'youtube.com/shorts/demo',
                'youtube.com/watch?v=course',
                'instagram.com/reels/',
                'web.whatsapp.com',
                'facebook.com',
                'dns.google',
                'google.com',
                'scholar.google.com',
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setTestDomain(preset)}
                  className="inline-flex items-center gap-2 rounded-sm border border-[#C8B995]/20 bg-[#0A100D] px-3 py-1.5 font-mono-tabular text-[#C8B995] hover:border-[#D46A34]/60 hover:text-[#E8E4D7]"
                >
                  <WebsiteIcon domain={preset} size="xs" />
                  <span dir="ltr">{preset}</span>
                </button>
              ))}
            </div>

            {evalResult && (
              <div className="rounded-sm border border-[#C8B995]/25 bg-[#0A100D] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <WebsiteIcon domain={evalResult.domain} size="sm" />
                    <span className="font-mono-tabular text-base font-bold text-[#E8E4D7]" dir="ltr">
                      {evalResult.domain}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span
                      className={`inline-flex items-center gap-1.5 font-mono-tabular text-xs font-bold ${
                        evalResult.decision === 'BLOCKED' ? 'text-[#D46A34]' : 'text-[#687456]'
                      }`}
                    >
                      {evalResult.decision === 'BLOCKED' ? (
                        <Shield className="h-3.5 w-3.5" />
                      ) : (
                        <Globe className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {language === 'ar'
                          ? evalResult.decision === 'BLOCKED'
                            ? 'محظور'
                            : evalResult.decision === 'ALLOWED'
                            ? 'مسموح به'
                            : 'مفتوح بشكل طبيعي'
                          : evalResult.decision}
                      </span>
                    </span>
                    {evalResult.decision === 'BLOCKED' && (
                      <button
                        type="button"
                        onClick={() => setShieldPreviewOpen(true)}
                        className="rounded-sm border border-[#C8B995]/25 px-2.5 py-1 text-[11px] font-medium text-[#E8E4D7] hover:border-[#D46A34]"
                      >
                        {dict.blocklist.previewBlockedBtn}
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-sm text-[#C8B995]">{evalResult.reason}</p>
                <div className="grid grid-cols-1 gap-3 border-t border-[#C8B995]/10 pt-3 text-xs sm:grid-cols-3">
                  <div>
                    <div className="text-[#858A80]">{dict.blocklist.verifierFields.matchedRule}</div>
                    <div className="mt-0.5 font-mono-tabular text-[#E8E4D7]" dir="ltr">
                      {evalResult.matched_rule ?? dict.blocklist.verifierFields.none}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#858A80]">{dict.blocklist.verifierFields.ipv4}</div>
                    <div className="mt-0.5 font-mono-tabular text-[#E8E4D7]" dir="ltr">
                      {evalResult.ipv4_response}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#858A80]">{dict.blocklist.verifierFields.ipv6}</div>
                    <div className="mt-0.5 font-mono-tabular text-[#E8E4D7]" dir="ltr">
                      {evalResult.ipv6_response}
                    </div>
                  </div>
                </div>
                {evalResult.dns_caveats.length > 0 && (
                  <div className="border-t border-[#C8B995]/10 pt-3">
                    <ul className="list-disc space-y-1 ps-4 text-xs text-[#858A80]">
                      {evalResult.dns_caveats.map((c, idx) => (
                        <li key={idx}>{c}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Browser DoH Inspector Section */}
          <section className="tactical-surface tactical-corners p-6 lg:col-span-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#C8B995]/15 pb-3">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-5 w-5 text-[#D46A34]" />
                <h2 className="font-display text-lg font-bold text-[#E8E4D7]">
                  {dict.blocklist.dohTitle}
                </h2>
              </div>
              <button
                type="button"
                onClick={handleRunDohAudit}
                className="rounded-sm bg-[#D46A34] px-4 py-2 text-xs font-bold text-[#0B100D] hover:bg-[#e17943] whitespace-nowrap shrink-0"
              >
                {dict.blocklist.dohScanBtn}
              </button>
            </div>

            {dohResult && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-[#C8B995]/20 bg-[#0A100D] px-4 py-3 text-xs">
                  <div className="flex items-center gap-2">
                    {dohResult.overall_status === 'hardened' ? (
                      <ShieldCheck className="h-4 w-4 text-[#687456]" />
                    ) : (
                      <ShieldAlert className="h-4 w-4 text-[#D46A34]" />
                    )}
                    <span className="font-semibold text-[#E8E4D7]">
                      {dohResult.overall_status === 'hardened'
                        ? dict.blocklist.dohHardened
                        : dict.blocklist.dohAdvisory}
                    </span>
                  </div>
                  <div className="font-mono-tabular text-[#C8B995]" dir={language === 'ar' ? undefined : 'ltr'}>
                    {language === 'ar' ? 'خادم النظام: ' : 'OS DNS: '}
                    <span dir="ltr">{dohResult.os_dns_servers.join(', ') || dict.blocklist.verifierFields.osDnsDefault}</span>
                  </div>
                </div>

                <div className="divide-y divide-[#C8B995]/10">
                  {dohResult.browsers.map((b) => (
                    <div key={b.browser} className="flex flex-wrap items-start justify-between gap-3 py-3 text-xs">
                      <div>
                        <div className="font-semibold text-[#E8E4D7]">{b.browser}</div>
                        <div className="mt-0.5 text-[#858A80]">{b.detail}</div>
                      </div>
                      <span
                        className={`font-mono-tabular font-semibold ${
                          b.policy_state === 'disabled'
                            ? 'text-[#687456]'
                            : b.policy_state === 'enabled_risk'
                            ? 'text-[#D46A34]'
                            : 'text-[#C8B995]'
                        }`}
                      >
                        {language === 'ar'
                          ? b.policy_state === 'disabled'
                            ? 'مؤمَّن ومعطّل'
                            : b.policy_state === 'enabled_risk'
                            ? 'قابل للتجاوز'
                            : 'غير معروف'
                          : b.policy_state.toUpperCase()}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="rounded-sm border border-[#C8B995]/20 bg-[#0A100D] p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs font-semibold text-[#C8B995]">
                      {dict.blocklist.verifierFields.regLockTitle}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyDohCommands}
                      className="inline-flex items-center gap-1.5 rounded-sm border border-[#C8B995]/25 px-3 py-1.5 text-xs text-[#E8E4D7] hover:border-[#D46A34]"
                    >
                      {copiedCmds ? <Check className="h-3.5 w-3.5 text-[#687456]" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedCmds ? dict.blocklist.dohCopied : dict.blocklist.dohCopyCmds}</span>
                    </button>
                  </div>
                  <pre className="overflow-x-auto font-mono-tabular text-[11px] leading-relaxed text-[#858A80]" dir="ltr">
                    {dohResult.hardening_commands.join('\n')}
                  </pre>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      <BlockedShieldOverlay
        open={shieldPreviewOpen}
        onClose={() => setShieldPreviewOpen(false)}
        domain={evalResult?.domain ?? testDomain}
        reason={
          evalResult?.reason ??
          (language === 'ar' ? 'محظور عبر قواعد التركيز' : 'Blocked by focus guard')
        }
        matchedRule={evalResult?.matched_rule ?? null}
        sessionName={activeSession?.name ?? (language === 'ar' ? 'جلسة تركيز تجريبية' : 'Focus Session Shield')}
        remainingSeconds={remainingSeconds || 1500}
        language={language}
        numeralSystem={numeralSystem}
      />
    </div>
  );
};
