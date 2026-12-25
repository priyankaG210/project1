import { CurrencyCode, SUPPORTED_CURRENCIES } from '../constants/brand';

/**
 * Parses a localized currency amount string into integer minor units (paise/cents).
 * Never stores floating point money in SQLite.
 */
export function parseAmountToMinor(raw: string): number | null {
  if (!raw) return null;
  let cleaned = raw.trim().replace(/[₹$€£\s]/g, '').replace(/^(INR|RS\.?|USD|EUR|GBP)/i, '');

  // Handle European format like "1.299,50"
  if (/^\d{1,3}(\.\d{3})+,\d{2}$/.test(cleaned)) {
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else {
    // Handle Indian/US/UK commas like "1,24,990.50" or "1,299.50"
    cleaned = cleaned.replace(/,/g, '');
  }

  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed * 100);
}

export function formatMinorAmount(
  amountMinor: number | null | undefined,
  currency: CurrencyCode = 'INR',
  options?: { hideDecimalsIfWhole?: boolean }
): string {
  if (amountMinor === null || amountMinor === undefined) return '—';
  const cfg = SUPPORTED_CURRENCIES[currency] ?? SUPPORTED_CURRENCIES.INR;
  const value = amountMinor / 10 ** cfg.minorUnits;
  const isWhole = amountMinor % 100 === 0;

  try {
    return new Intl.NumberFormat(cfg.locale, {
      style: 'currency',
      currency: cfg.code,
      minimumFractionDigits: options?.hideDecimalsIfWhole && isWhole ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    const fixed = options?.hideDecimalsIfWhole && isWhole ? value.toFixed(0) : value.toFixed(2);
    return `${cfg.symbol}${fixed}`;
  }
}

export function detectCurrencyFromText(text: string, fallback: CurrencyCode = 'INR'): CurrencyCode {
  if (/(?:₹|\bINR\b|\bRs\.?\b|\bGSTIN\b|\bCGST\b|\bSGST\b|\bIGST\b)/i.test(text)) return 'INR';
  if (/(?:£|\bGBP\b|\bVAT Reg(?:\s*No\.?)?\s*:?\s*GB\d)/i.test(text)) return 'GBP';
  if (/(?:€|\bEUR\b|\bMwSt\b|\bUSt-IdNr\b)/i.test(text)) return 'EUR';
  if (/(?:\$|\bUSD\b|\bSales Tax\b)/i.test(text)) return 'USD';
  return fallback;
}
