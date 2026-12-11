import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown } from 'lucide-react';

interface TacticalSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
  title?: string;
}

export const TacticalSwitch: React.FC<TacticalSwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
  title,
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      title={title}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center px-[3px] rounded-sm border transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D46A34] disabled:cursor-not-allowed disabled:opacity-45 ${
        checked
          ? 'justify-end border-[#D46A34] bg-[#D46A34]/25'
          : 'justify-start border-[#C8B995]/25 bg-[#0A0F0C]'
      }`}
    >
      <motion.span
        layout
        transition={{ type: 'spring', stiffness: 520, damping: 32 }}
        className={`pointer-events-none block h-4 w-4 rounded-[2px] shadow-sm ${
          checked ? 'bg-[#D46A34]' : 'bg-[#858A80]'
        }`}
      />
    </button>
  );
};

export interface TacticalSelectOption {
  value: string;
  label: string;
}

interface TacticalSelectProps {
  value: string;
  options: TacticalSelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}

export const TacticalSelect: React.FC<TacticalSelectProps> = ({
  value,
  options,
  onChange,
  disabled = false,
  ariaLabel,
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const current = options.find((o) => o.value === value) ?? options[0];

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        className="flex h-[38px] w-full items-center justify-between gap-2 rounded-sm border border-[#C8B995]/25 bg-[#0C130F] px-3 text-xs font-medium text-[#E8E4D7] shadow-[inset_0_1px_0_rgba(232,228,215,0.05)] transition-colors hover:border-[#D46A34]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D46A34] disabled:cursor-not-allowed disabled:opacity-50"
      >
        <span className="truncate">{current?.label ?? value}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#C8B995] transition-transform duration-150 ${
            open ? 'rotate-180 text-[#D46A34]' : ''
          }`}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="listbox"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14 }}
            className="absolute start-0 top-full z-40 mt-1 max-h-60 min-w-full w-max max-w-[270px] overflow-y-auto rounded-sm border border-[#C8B995]/30 bg-[#101814] py-1 shadow-[0_14px_34px_rgba(0,0,0,0.65)]"
          >
            {options.map((opt) => {
              const selected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  role="option"
                  aria-selected={selected}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-start text-xs whitespace-nowrap transition-colors ${
                    selected
                      ? 'bg-[#D46A34]/18 font-semibold text-[#E8E4D7]'
                      : 'text-[#C8B995] hover:bg-[#1B2620] hover:text-[#E8E4D7]'
                  }`}
                >
                  <span>{opt.label}</span>
                  {selected && <Check className="h-3.5 w-3.5 shrink-0 text-[#D46A34]" />}
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
