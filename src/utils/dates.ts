import { DateFormatPref } from '../constants/brand';

export interface ParsedDateResult {
  epochMs: number;
  isoDate: string; // YYYY-MM-DD
  ambiguous: boolean; // True when day <= 12 && month <= 12 in numeric slash/dash format
  confidence: number;
}

const MONTH_NAMES: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function isValidYMD(year: number, month: number, day: number): boolean {
  if (year < 1990 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function toResult(year: number, month: number, day: number, ambiguous: boolean, confidence: number): ParsedDateResult {
  const epochMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return { epochMs, isoDate: `${year}-${mm}-${dd}`, ambiguous, confidence };
}

/**
 * Parses common Indian & global invoice/policy dates into UTC midnight epoch ms.
 * Flags ambiguous numeric dates (e.g. 03/04/2026) with reduced confidence so
 * the Verification Screen highlights them for human confirmation.
 */
export function parseLocaleDate(raw: string, pref: DateFormatPref = 'DMY'): ParsedDateResult | null {
  const s = raw.trim().replace(/,/g, ' ').replace(/\s+/g, ' ');

  // 1. ISO: YYYY-MM-DD or YYYY/MM/DD
  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (iso) {
    const [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    if (isValidYMD(y, m, d)) return toResult(y, m, d, false, 0.96);
    return null;
  }

  // 2. Named month: "15 Jun 2026" or "15-June-2026"
  const dmyText = s.match(/^(\d{1,2})[\s\-/.]([A-Za-z]{3,9})[\s\-/.](\d{2,4})$/);
  if (dmyText) {
    const d = Number(dmyText[1]);
    const m = MONTH_NAMES[dmyText[2].toLowerCase()];
    let y = Number(dmyText[3]);
    if (y < 100) y += 2000;
    if (m && isValidYMD(y, m, d)) return toResult(y, m, d, false, 0.95);
  }

  // 3. Named month US: "June 15 2026"
  const mdyText = s.match(/^([A-Za-z]{3,9})[\s\-/.](\d{1,2})[\s\-/.](\d{2,4})$/);
  if (mdyText) {
    const m = MONTH_NAMES[mdyText[1].toLowerCase()];
    const d = Number(mdyText[2]);
    let y = Number(mdyText[3]);
    if (y < 100) y += 2000;
    if (m && isValidYMD(y, m, d)) return toResult(y, m, d, false, 0.95);
  }

  // 4. Numeric: DD/MM/YYYY or MM/DD/YYYY
  const num = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (num) {
    const a = Number(num[1]);
    const b = Number(num[2]);
    let y = Number(num[3]);
    if (y < 100) y += 2000;

    let d: number;
    let m: number;
    let ambiguous = false;

    if (a > 12 && b <= 12) {
      d = a;
      m = b;
    } else if (b > 12 && a <= 12) {
      m = a;
      d = b;
    } else if (a <= 12 && b <= 12) {
      ambiguous = a !== b;
      if (pref === 'MDY') {
        m = a;
        d = b;
      } else {
        d = a;
        m = b;
      }
    } else {
      return null;
    }

    if (isValidYMD(y, m, d)) {
      return toResult(y, m, d, ambiguous, ambiguous ? 0.72 : 0.92);
    }
  }

  return null;
}

export function formatDatePref(epochMs: number | null | undefined, pref: DateFormatPref = 'DMY'): string {
  if (!epochMs) return '—';
  const d = new Date(epochMs);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  if (pref === 'MDY') return `${mm}/${dd}/${yyyy}`;
  if (pref === 'YMD') return `${yyyy}-${mm}-${dd}`;
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * Adds months with month-end & leap-year clamping (e.g., 31 Jan + 1 mo -> 28/29 Feb).
 */
export function addMonthsClamped(epochMs: number, months: number): number {
  const d = new Date(epochMs);
  const targetDay = d.getUTCDate();
  const baseYear = d.getUTCFullYear();
  const baseMonth = d.getUTCMonth() + months;

  const year = baseYear + Math.floor(baseMonth / 12);
  const month = ((baseMonth % 12) + 12) % 12;
  const maxDayInTarget = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(targetDay, maxDayInTarget);

  return Date.UTC(year, month, day, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds());
}

export function addDays(epochMs: number, days: number): number {
  return epochMs + days * 86_400_000;
}

export function daysUntil(targetEpochMs: number, nowMs: number = Date.now()): number {
  return Math.ceil((targetEpochMs - nowMs) / 86_400_000);
}
