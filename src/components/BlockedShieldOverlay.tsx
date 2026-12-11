import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Lock, Quote, RefreshCw, Shield, X } from 'lucide-react';
import { WebsiteIcon } from './WebsiteIcon';
import type { LanguageCode, NumeralSystem } from '../types/focus';
import { MOTIVATIONAL_QUOTES } from '../utils/i18n';
import { formatHMS } from '../utils/numerals';

interface BlockedShieldOverlayProps {
  open: boolean;
  onClose: () => void;
  domain: string;
  reason: string;
  matchedRule: string | null;
  sessionName: string;
  missionTitle?: string | null;
  remainingSeconds: number;
  language: LanguageCode;
  numeralSystem: NumeralSystem;
}

export const BlockedShieldOverlay: React.FC<BlockedShieldOverlayProps> = ({
  open,
  onClose,
  domain,
  reason,
  matchedRule,
  sessionName,
  missionTitle,
  remainingSeconds,
  language,
  numeralSystem,
}) => {
  const [quoteIdx, setQuoteIdx] = useState(0);
  const quotes = MOTIVATIONAL_QUOTES[language];

  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => {
      setQuoteIdx((prev) => (prev + 1) % quotes.length);
    }, 15000);
    return () => clearInterval(t);
  }, [open, quotes.length]);

  if (!open) return null;
  const isAr = language === 'ar';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#060907]/90 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isAr ? 'معاينة شاشة الحظر داخل المتصفح' : 'Browser Interception Screen Preview'}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="tactical-surface tactical-corners w-full max-w-xl p-7 sm:p-8 space-y-5 shadow-[0_28px_80px_rgba(0,0,0,0.8)]"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#C8B995]/15 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-bold tracking-wider text-[#D46A34]">
              <Shield className="h-4 w-4" />
              <span>Focus Far</span>
            </div>
            <h2 className="font-display text-2xl font-bold text-[#E8E4D7]">
              {isAr ? 'تم اعتراض الوصول إلى محتوى مشتت' : 'Distraction Access Blocked'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق المعاينة' : 'Close preview'}
            className="rounded-sm border border-[#C8B995]/20 p-1.5 text-[#858A80] hover:border-[#D46A34] hover:text-[#E8E4D7]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-sm border border-[#C8B995]/20 bg-[#0A100D] px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <WebsiteIcon domain={domain} />
            <div className="min-w-0">
              <div className="font-mono-tabular text-sm font-bold text-[#D46A34] truncate" dir="ltr">
                {domain}
              </div>
              <div className="mt-0.5 text-xs text-[#858A80] truncate">{reason}</div>
            </div>
          </div>
          {matchedRule && (
            <span className="font-mono-tabular text-[11px] text-[#C8B995] shrink-0" dir="ltr">
              {matchedRule}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 border-y border-[#C8B995]/15 py-4 sm:grid-cols-2">
          <div>
            <div className="text-xs text-[#858A80]">{isAr ? 'الجلسة الحالية' : 'Active Session'}</div>
            <div className="mt-1 text-base font-semibold text-[#E8E4D7]">{sessionName}</div>
          </div>
          <div>
            <div className="text-xs text-[#858A80]">{isAr ? 'الوقت المتبقي على فك الحظر' : 'Locked Until Completion'}</div>
            <div className="mt-1 flex items-center gap-2 font-mono-tabular text-lg font-bold text-[#D46A34]">
              <Lock className="h-4 w-4 shrink-0" />
              <span>{formatHMS(remainingSeconds || 1500, numeralSystem)}</span>
            </div>
          </div>
        </div>

        {missionTitle && (
          <div className="rounded-sm border border-[#C8B995]/15 bg-[#0A100D]/70 px-4 py-3 text-xs text-[#C8B995]">
            <span className="font-semibold text-[#E8E4D7]">
              {isAr ? 'مهمتك الحالية: ' : 'Current Mission: '}
            </span>
            <span>{missionTitle}</span>
          </div>
        )}

        {/* Motivational Quote inside Interception Screen */}
        <div className="border-s-2 border-[#D46A34] bg-[#0A100D]/80 px-4 py-3 rounded-sm">
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#C8B995]">
            <span className="inline-flex items-center gap-1.5">
              <Quote className="h-3.5 w-3.5 text-[#D46A34]" />
              <span>{isAr ? 'رسالة تركيز' : 'Focus Reminder'}</span>
            </span>
            <button
              type="button"
              onClick={() => setQuoteIdx((prev) => (prev + 1) % quotes.length)}
              className="inline-flex items-center gap-1 text-[11px] text-[#858A80] hover:text-[#E8E4D7]"
            >
              <RefreshCw className="h-3 w-3" />
            </button>
          </div>
          <p className="mt-1 text-sm font-medium leading-relaxed text-[#E8E4D7]">
            «{quotes[quoteIdx % quotes.length]}»
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#858A80]">
          <p className="max-w-md leading-relaxed">
            {isAr
              ? 'هذه الصفحة تظهر داخل المتصفح عند محاولة فتح موقع محظور. البحث العلمي والروابط التعليمية وتطبيق واتساب تبقى متاحة.'
              : 'This shield intercepts blocked pages across browsers. Academic search, educational links, and WhatsApp stay open.'}
          </p>
          <a
            href={`/blocked?domain=${encodeURIComponent(domain)}&lang=${language}`}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-sm border border-[#C8B995]/25 px-3 py-1.5 text-xs font-medium text-[#E8E4D7] hover:border-[#D46A34] whitespace-nowrap shrink-0"
          >
            {isAr ? 'فتح صفحة المتصفح الفعلية' : 'Open Browser Shield Page'}
          </a>
        </div>
      </motion.div>
    </div>
  );
};

