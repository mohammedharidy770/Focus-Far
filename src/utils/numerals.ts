import type { NumeralSystem } from '../types/focus';

const ONES = ['', 'ا', 'ب', 'ج', 'د', 'ه', 'و', 'ز', 'ح', 'ط'];
const TENS = ['', 'ي', 'ك', 'ل', 'م', 'ن', 'س', 'ع', 'ف', 'ص'];
const HUNDREDS = ['', 'ق', 'ر', 'ش', 'ت', 'ث', 'خ', 'ذ', 'ض', 'ظ'];

function abjadUnder1000(n: number): string {
  const h = Math.floor(n / 100);
  const t = Math.floor((n % 100) / 10);
  const o = n % 10;
  return `${HUNDREDS[h] ?? ''}${TENS[t] ?? ''}${ONES[o] ?? ''}`;
}

export function toAbjadInt(raw: number): string {
  if (!Number.isFinite(raw)) return '٠';
  const n = Math.trunc(raw);
  if (n === 0) return '٠';
  if (n < 0) return `−${toAbjadInt(Math.abs(n))}`;

  if (n < 1000) {
    return abjadUnder1000(n);
  }

  const thousands = Math.floor(n / 1000);
  const remainder = n % 1000;
  const prefix = thousands === 1 ? 'غ' : `${toAbjadInt(thousands)}غ`;
  return remainder > 0 ? `${prefix}${abjadUnder1000(remainder)}` : prefix;
}

export function formatNum(value: number | string, system: NumeralSystem): string {
  if (system === 'en') return String(value);

  const str = String(value).trim();
  if (!str) return '';

  const num = Number(str);
  if (!Number.isFinite(num)) return str;

  if (str.includes('.')) {
    const [intStr, fracStr] = str.split('.');
    const intNum = Number(intStr || '0');
    const fracClean = fracStr.replace(/0+$/, '');
    if (!fracClean) return toAbjadInt(intNum);
    return `${toAbjadInt(intNum)}٫${toAbjadInt(Number(fracClean))}`;
  }

  return toAbjadInt(num);
}

export function formatClockSegment(segment: number, system: NumeralSystem): string {
  const n = Math.max(0, Math.trunc(segment));
  if (system === 'en') {
    return String(n).padStart(2, '0');
  }
  if (n === 0) return '٠٠';
  if (n < 10) return `٠${toAbjadInt(n)}`;
  return toAbjadInt(n);
}

export function formatHMS(totalSeconds: number, system: NumeralSystem): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${formatClockSegment(hrs, system)}:${formatClockSegment(mins, system)}:${formatClockSegment(secs, system)}`;
  }
  return `${formatClockSegment(mins, system)}:${formatClockSegment(secs, system)}`;
}

export function formatCompassDegrees(deg: number, system: NumeralSystem): string {
  const norm = ((Math.round(deg) % 360) + 360) % 360;
  if (system === 'en') return String(norm).padStart(3, '0');
  return toAbjadInt(norm);
}

export function formatEmbeddedNumbers(text: string, system: NumeralSystem): string {
  if (system === 'en') return text;
  // Convert standalone numeric groups while preserving time/date padding cleanly
  return text.replace(/\d+(?:\.\d+)?/g, (match) => {
    if (!match.includes('.') && match.length === 2 && match.startsWith('0')) {
      return formatClockSegment(Number(match), 'abjad');
    }
    return formatNum(match, 'abjad');
  });
}
