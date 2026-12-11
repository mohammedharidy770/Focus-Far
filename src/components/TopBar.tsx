import React from 'react';
import { motion } from 'motion/react';
import { Lock } from 'lucide-react';
import type { ActivePage, LanguageCode, NumeralSystem, RuntimeProtectionState } from '../types/focus';
import { t } from '../utils/i18n';
import { formatHMS } from '../utils/numerals';

interface TopBarProps {
  activePage: ActivePage;
  onNavigate: (page: ActivePage) => void;
  language: LanguageCode;
  numeralSystem: NumeralSystem;
  runtime: RuntimeProtectionState | null;
  remainingSeconds: number;
  onPrimaryAction: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activePage,
  onNavigate,
  language,
  numeralSystem,
  runtime,
  remainingSeconds,
  onPrimaryAction,
}) => {
  const dict = t(language);
  const navItems: Array<{ id: ActivePage; label: string }> = [
    { id: 'overview', label: dict.nav.overview },
    { id: 'blocklist', label: dict.nav.blocklist },
    { id: 'schedules', label: dict.nav.schedules },
    { id: 'intelligence', label: dict.nav.intelligence },
    { id: 'settings', label: dict.nav.settings },
  ];

  const isRunning = runtime?.active_session?.status === 'active';
  const isSessionLocked = Boolean(runtime?.active_session);

  return (
    <header className="relative z-20 border-b border-[#C8B995]/15 bg-[#0B100D]/90">
      <div className="mx-auto flex w-full max-w-[1360px] flex-wrap md:flex-nowrap items-center justify-between gap-4 md:gap-8 px-4 sm:px-6 py-3">
        {/* Zone 1: Single-line Brand Wordmark */}
        <motion.button
          type="button"
          whileHover={{ opacity: 0.9 }}
          whileTap={{ scale: 0.98 }}
          onClick={() => onNavigate('overview')}
          className="flex items-center gap-2.5 text-start whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D46A34]"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="text-[#D46A34] shrink-0"
          >
            <path
              d="M12 2L14.8 9.2L22 12L14.8 14.8L12 22L9.2 14.8L2 12L9.2 9.2L12 2Z"
              stroke="currentColor"
              strokeWidth="1.7"
            />
            <circle cx="12" cy="12" r="2.2" fill="currentColor" />
          </svg>
          <span className="font-display text-xl font-bold tracking-[0.12em] text-[#E8E4D7] whitespace-nowrap shrink-0">
            {dict.brand}
          </span>
        </motion.button>

        {/* Zone 2: Clean Single-Line Navigation Links (Locked except Overview while session runs) */}
        <nav
          className="order-3 md:order-2 flex w-full md:w-auto items-center gap-5 lg:gap-7 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          aria-label="Primary Navigation"
        >
          {navItems.map((item) => {
            const active = activePage === item.id;
            const lockedOut = isSessionLocked && item.id !== 'overview';
            return (
              <button
                key={item.id}
                type="button"
                disabled={lockedOut}
                title={lockedOut ? dict.overview.lockedTabsNotice : undefined}
                onClick={() => {
                  if (!lockedOut) onNavigate(item.id);
                }}
                className={`relative inline-flex items-center gap-1.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D46A34] ${
                  lockedOut
                    ? 'cursor-not-allowed text-[#858A80]/40'
                    : active
                    ? 'text-[#E8E4D7]'
                    : 'text-[#858A80] hover:text-[#C8B995]'
                }`}
              >
                {lockedOut && <Lock className="h-3 w-3 text-[#D46A34]/65 shrink-0" />}
                <span>{item.label}</span>
                {active && (
                  <motion.span
                    layoutId="topbar-nav-underline"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    className="absolute inset-x-0 -bottom-0.5 h-[2px] bg-[#D46A34]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="order-2 md:order-3 shrink-0">
          <motion.button
            type="button"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.97 }}
            onClick={onPrimaryAction}
            className={`px-4 py-2 text-xs font-semibold tracking-wider transition-colors whitespace-nowrap shrink-0 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E8E4D7] ${
              isRunning
                ? 'border border-[#D46A34]/70 bg-[#D46A34]/20 text-[#E8E4D7] hover:bg-[#D46A34]/30 font-mono-tabular'
                : 'bg-[#D46A34] text-[#0B100D] hover:bg-[#e17943]'
            }`}
          >
            {isRunning
              ? `${dict.header.activeSession} · ${formatHMS(remainingSeconds, numeralSystem)}`
              : dict.header.startQuick}
          </motion.button>
        </div>
      </div>
    </header>
  );
};
