import { CurrencyCode, DateFormatPref, DocumentType } from '../constants/brand';
import { detectCurrencyFromText, parseAmountToMinor } from '../utils/currency';
import { parseLocaleDate } from '../utils/dates';
import { classifyDocumentText } from './classifier';
import { matchMerchantTemplate } from './templates';
import {
  confidenceToLevel,
  DetectedLineItem,
  DetectedWarrantyHint,
  ExtractedField,
  ExtractionResult,
} from './types';

const FIELD_LABELS: Record<string, string> = {
  merchant: 'Merchant / Provider',
  docNumber: 'Invoice / Policy #',
  docDate: 'Document Date',
  expiryDate: 'Expiry / Renewal Date',
  totalAmount: 'Total / Premium',
  taxAmount: 'Tax (GST / VAT)',
  taxId: 'GSTIN / VAT ID',
  serialNumber: 'Serial / IMEI',
  productName: 'Product / Plan',
  billingCycle: 'Billing Cycle',
};

const DOC_TYPE_TO_CATEGORY: Record<DocumentType, string> = {
  invoice: 'invoices',
  warranty: 'warranties',
  insurance: 'insurance',
  vehicle: 'vehicle',
  subscription: 'subscriptions',
  medical: 'medical',
  identity: 'identity',
  tax: 'tax',
  receipt: 'receipts',
  other: 'other',
};

function makeField(
  key: string,
  value: string | number | null,
  confidence: number,
  source: ExtractedField['source'],
  extras?: Partial<Pick<ExtractedField, 'ambiguous' | 'rawMatch'>>
): ExtractedField {
  const clamped = Math.max(0, Math.min(1, Number(confidence.toFixed(2))));
  return {
    key,
    label: FIELD_LABELS[key] ?? key,
    value,
    confidence: clamped,
    level: confidenceToLevel(clamped),
    source,
    ...extras,
  };
}

/**
 * Extracts tiered component warranty durations such as:
 * "1 year comprehensive warranty, 5 years PCB, 10 years compressor warranty"
 */
export function extractWarrantyHints(text: string): DetectedWarrantyHint[] {
  const hints: DetectedWarrantyHint[] = [];
  const seen = new Set<string>();

  const regex =
    /(\d{1,2})\s*(?:[- ]?\s*)(years|year|yrs|yr|months|month|mos|mo)\s*(?:limited|manufacturer|brand|standard)?\s*(comprehensive|full\s*unit|product|compressor|pcb|motor|battery|inverter|panel|screen|extended|amc)?\s*(?:on\s*(comprehensive|compressor|pcb|motor|battery|inverter|panel|body))?\s*(?:warranty)?/gi;

  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const num = Number(m[1]);
    if (!Number.isFinite(num) || num <= 0 || num > 25) continue;
    const unit = m[2].toLowerCase();
    const durationMonths = unit.startsWith('y') ? num * 12 : num;
    const rawComp = (m[3] || m[4] || '').trim();
    const rawFull = m[0].trim();

    // Skip random phrases like "2 years ago" that mention neither warranty nor a component
    if (!rawComp && !/warranty|amc/i.test(rawFull)) continue;

    const componentName = rawComp
      ? rawComp.replace(/\b\w/g, (c) => c.toUpperCase())
      : 'Comprehensive';

    const dedupeKey = `${componentName.toLowerCase()}:${durationMonths}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    hints.push({
      componentName,
      durationMonths,
      rawMatch: rawFull,
      confidence: rawComp ? 0.9 : 0.78,
    });
  }

  return hints;
}

/**
 * Lightweight heuristic detector for invoice line items to seed the Multi-Asset Split UI.
 */
export function extractLineItems(text: string): DetectedLineItem[] {
  const items: DetectedLineItem[] = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  for (const line of lines) {
    // Match lines ending with an amount that aren't summary rows (Subtotal, Tax, Total, GST, Discount)
    if (/\b(sub\s*total|grand\s*total|total|cgst|sgst|igst|gst|vat|discount|shipping|round\s*off)\b/i.test(line)) {
      continue;
    }
    const match = line.match(/^([A-Za-z0-9][A-Za-z0-9\s\-/"().]{5,60}?)\s+(?:(\d{1,2})\s+)?[₹$€£]?\s*(\d{1,3}(?:,\d{2,3})*\.\d{2})$/);
    if (!match) continue;

    const label = match[1].trim();
    const qty = match[2] ? Math.max(1, Number(match[2])) : 1;
    const unitPriceMinor = parseAmountToMinor(match[3]);
    if (unitPriceMinor && unitPriceMinor >= 10000) {
      // Ignore tiny ₹50 fees
      items.push({ label, quantity: qty, unitPriceMinor });
    }
    if (items.length >= 10) break;
  }

  return items;
}

const AMOUNT_LABEL_PRIORITIES: Array<{ pattern: RegExp; confidence: number }> = [
  { pattern: /\b(?:Grand\s*Total|Net\s*Payable|Invoice\s*Value|Invoice\s*Total|Amount\s*Payable|Total\s*Amount\s*Payable|Total\s*Amount|Total\s*Premium|Amount\s*Paid|Balance\s*Due|Amount\s*Due|Bill\s*Amount|Net\s*Total)\b/i, confidence: 0.9 },
  { pattern: /\bTotal\b/i, confidence: 0.78 },
];

const EXCLUDED_TOTAL_LINE_RE =
  /\b(?:sub\s*total|total\s*tax|total\s*gst|total\s*cgst|total\s*sgst|total\s*igst|total\s*vat|total\s*discount|total\s*savings|total\s*qty|total\s*quantity|total\s*items?|total\s*weight|total\s*mrp|total\s*shipping|total\s*delivery)\b/i;

const AMOUNT_ONLY_LINE_RE = /^[₹$€£\s\d,.\-()]+(?:(?:INR|RS\.?|USD|EUR|GBP)[\s.]*)?$/i;

function extractMoneyCandidates(fragment: string): Array<{ minor: number; raw: string; hasCurrencyOrDecimal: boolean }> {
  const re =
    /(?:([₹$€£])|\b(INR|Rs\.?|USD|EUR|GBP)\b)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{2})?|\d{1,3}(?:\.\d{3})+,\d{2}|\d+(?:\.\d{2})?)/gi;
  const out: Array<{ minor: number; raw: string; hasCurrencyOrDecimal: boolean }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(fragment)) !== null) {
    const numStr = m[3];
    // Avoid picking percentages or 4-digit years/codes unless they have currency/decimals/commas
    const after = fragment.slice(m.index + m[0].length, m.index + m[0].length + 2);
    if (after.startsWith('%')) continue;
    const hasCurrencyOrDecimal = Boolean(m[1] || m[2] || numStr.includes('.') || numStr.includes(','));
    const minor = parseAmountToMinor(numStr);
    if (minor !== null && minor > 0) {
      out.push({ minor, raw: m[0].trim(), hasCurrencyOrDecimal });
    }
  }
  return out;
}

function normalizeLabelKey(label: string): string {
  return label.toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Extracts final `totalAmount` (and optional `taxAmount`) across the full document.
 * - Handles multi-column invoice TOTAL rows like Amazon India:
 *     "TOTAL: ₹7,045.80 ₹46,190.00"  or  "TOTAL:\n₹7,045.80\n₹46,190.00"
 *   where tax amount appears BEFORE the final payable amount.
 * - If multiple entries/tables exist at the highest matched priority tier
 *   (e.g., multi-seller/multi-page Amazon PDF with multiple TOTAL: rows),
 *   sums their final amounts (and per-table taxes).
 * - Avoids double-counting when two DIFFERENT labels echo the same total
 *   (e.g., "Grand Total: ₹1,180.00" and "Amount Paid: ₹1,180.00").
 */
function extractTotalAndTaxAmounts(text: string): {
  total?: { minor: number; rawMatch: string; confidence: number; entryCount: number };
  tax?: { minor: number; rawMatch: string; confidence: number; entryCount: number };
} {
  const result: {
    total?: { minor: number; rawMatch: string; confidence: number; entryCount: number };
    tax?: { minor: number; rawMatch: string; confidence: number; entryCount: number };
  } = {};

  // 1. Capture ALL explicitly labeled tax lines (supports multi-table bills)
  const explicitTaxRe =
    /(?:Total\s*Tax(?:\s*Amount)?|Tax\s*Amount|GST\s*Amount)\s*[:\-]?\s*([₹$€£Rs.\s]*(?:\d{1,3}(?:,\d{2,3})+(?:\.\d{2})?|\d{1,3}(?:\.\d{3})+,\d{2}|\d+(?:\.\d{2})?))/gi;
  const explicitTaxes: Array<{ minor: number; raw: string }> = [];
  let tm: RegExpExecArray | null;
  while ((tm = explicitTaxRe.exec(text)) !== null) {
    const minor = parseAmountToMinor(tm[1]);
    if (minor !== null && minor > 0) {
      explicitTaxes.push({ minor, raw: tm[0].trim() });
    }
  }
  if (explicitTaxes.length > 0) {
    const taxSum = explicitTaxes.reduce((acc, item) => acc + item.minor, 0);
    result.tax = {
      minor: taxSum,
      rawMatch:
        explicitTaxes.length > 1
          ? `Sum of ${explicitTaxes.length} tax rows`
          : explicitTaxes[0].raw,
      confidence: 0.86,
      entryCount: explicitTaxes.length,
    };
  }

  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  // 2. Priority scan across entire document so Grand Total/Invoice Value always beats plain Total
  for (const prio of AMOUNT_LABEL_PRIORITIES) {
    const totalMatches: Array<{ labelKey: string; label: string; minor: number; raw: string }> = [];
    const inferredTaxes: Array<{ minor: number; raw: string }> = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (EXCLUDED_TOTAL_LINE_RE.test(line)) continue;

      const labelMatch = line.match(prio.pattern);
      if (!labelMatch || labelMatch.index === undefined) continue;

      // Avoid matching words like "Subtotal" on plain "Total" rule
      if (labelMatch[0].toLowerCase() === 'total' && /sub\s*$/i.test(line.slice(0, labelMatch.index))) {
        continue;
      }

      const afterLabel = line.slice(labelMatch.index + labelMatch[0].length).replace(/^[:\-\s]+/, '');
      let candidates = extractMoneyCandidates(afterLabel);
      let consumedUntil = i;

      // Handle OCR line wrap where amounts sit on the next 1-3 amount-only lines (e.g. Amazon PDF)
      if (candidates.length === 0) {
        const gathered: typeof candidates = [];
        for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
          const nextLine = lines[j];
          if (!AMOUNT_ONLY_LINE_RE.test(nextLine)) break;
          gathered.push(...extractMoneyCandidates(nextLine));
          consumedUntil = j;
          if (gathered.length >= 2) break;
        }
        candidates = gathered;
      }

      if (candidates.length === 0) continue;

      // Advance past any wrapped amount-only lines we consumed
      i = consumedUntil;

      // Prefer tokens with currency symbol, comma, or decimal (skips qty counts like "TOTAL: 2 ₹7,045.80 ₹46,190.00")
      const monetary = candidates.filter((c) => c.hasCurrencyOrDecimal);
      const pool = monetary.length > 0 ? monetary : candidates;

      // Pick the LAST (rightmost / final payable) amount when tax comes before total
      const finalAmt = pool[pool.length - 1];
      totalMatches.push({
        labelKey: normalizeLabelKey(labelMatch[0]),
        label: labelMatch[0],
        minor: finalAmt.minor,
        raw: finalAmt.raw,
      });

      // If 2+ amounts appeared on this TOTAL row and the preceding one is smaller, treat it as tax
      if (!result.tax && pool.length >= 2 && pool[pool.length - 2].minor < finalAmt.minor) {
        const taxCandidate = pool[pool.length - 2];
        inferredTaxes.push({ minor: taxCandidate.minor, raw: taxCandidate.raw });
      }
    }

    if (totalMatches.length === 0) continue;

    // Deduplicate echoed summary labels: e.g., "Grand Total: ₹1,180" + "Amount Paid: ₹1,180"
    // while ALWAYS summing repeated identical labels (e.g., two separate "TOTAL:" tables, even with identical amounts).
    const dedupedMatches: typeof totalMatches = [];
    for (const entry of totalMatches) {
      const echoedByDifferentLabel = dedupedMatches.some(
        (prev) => prev.labelKey !== entry.labelKey && prev.minor === entry.minor
      );
      if (!echoedByDifferentLabel) {
        dedupedMatches.push(entry);
      }
    }

    const totalSum = dedupedMatches.reduce((acc, item) => acc + item.minor, 0);
    const entryCount = dedupedMatches.length;
    result.total = {
      minor: totalSum,
      rawMatch:
        entryCount > 1
          ? `Sum of ${entryCount} totals: ${dedupedMatches.map((m) => m.raw).join(' + ')}`
          : `${dedupedMatches[0].label}: ${dedupedMatches[0].raw}`,
      confidence: prio.confidence,
      entryCount,
    };

    if (!result.tax && inferredTaxes.length > 0) {
      const taxSum = inferredTaxes.reduce((acc, item) => acc + item.minor, 0);
      result.tax = {
        minor: taxSum,
        rawMatch:
          inferredTaxes.length > 1
            ? `Sum of ${inferredTaxes.length} taxes: ${inferredTaxes.map((t) => t.raw).join(' + ')}`
            : inferredTaxes[0].raw,
        confidence: 0.8,
        entryCount: inferredTaxes.length,
      };
    }

    return result;
  }

  return result;
}

export interface ParseOptions {
  engine?: ExtractionResult['engine'];
  defaultCurrency?: CurrencyCode;
  dateFormatPref?: DateFormatPref;
}

export function parseDocumentText(rawText: string, opts: ParseOptions = {}): ExtractionResult {
  const text = rawText.replace(/\u00a0/g, ' ').trim();
  const defaultCurrency = opts.defaultCurrency ?? 'INR';
  const dateFormatPref = opts.dateFormatPref ?? 'DMY';

  const currency = detectCurrencyFromText(text, defaultCurrency);
  const template = matchMerchantTemplate(text);
  const classification = classifyDocumentText(text);

  const docType: DocumentType = template?.docType ?? classification.docType;
  const docTypeConfidence = template ? Math.max(0.92, classification.confidence) : classification.confidence;

  const fields: Record<string, ExtractedField> = {};

  // 1. Apply matched merchant template first (highest precision)
  if (template?.staticFields?.merchant) {
    fields.merchant = makeField('merchant', template.staticFields.merchant, 0.96, 'template');
  }
  if (template?.staticFields?.billingCycle) {
    fields.billingCycle = makeField('billingCycle', template.staticFields.billingCycle, 0.95, 'template');
  }

  if (template) {
    for (const [key, rule] of Object.entries(template.regexFields)) {
      if (!rule) continue;
      const re = new RegExp(rule.pattern, rule.flags ?? 'i');
      const m = text.match(re);
      if (!m) continue;
      const rawVal = (m[rule.group ?? 1] ?? '').trim();
      if (!rawVal) continue;

      if (key === 'docDate' || key === 'expiryDate') {
        const parsed = parseLocaleDate(rawVal, rule.formatHint ?? dateFormatPref);
        if (parsed) {
          fields[key] = makeField(
            key,
            parsed.isoDate,
            Math.min(rule.confidence ?? 0.9, parsed.confidence),
            'template',
            { ambiguous: parsed.ambiguous, rawMatch: rawVal }
          );
        }
      } else if (key === 'totalAmount' || key === 'taxAmount') {
        const minor = parseAmountToMinor(rawVal);
        if (minor !== null) {
          fields[key] = makeField(key, minor, rule.confidence ?? 0.9, 'template', { rawMatch: rawVal });
        }
      } else {
        fields[key] = makeField(key, rawVal, rule.confidence ?? 0.9, 'template', { rawMatch: rawVal });
      }
    }
  }

  // 2. Generic locale-aware fallbacks for any missing fields
  if (!fields.docNumber) {
    const m = text.match(/(?:Invoice|Policy|Bill|Receipt|Order)\s*(?:No\.?|Number|#)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-/]{5,28})/i);
    if (m) fields.docNumber = makeField('docNumber', m[1].trim(), 0.78, 'regex', { rawMatch: m[0] });
  }

  if (!fields.taxId) {
    const gst = text.match(/\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/);
    if (gst) {
      fields.taxId = makeField('taxId', gst[1], 0.94, 'regex', { rawMatch: gst[0] });
    } else {
      const vat = text.match(/\bVAT\s*(?:Reg|ID|No\.?)?\s*[:\-]?\s*([A-Z]{2}[A-Z0-9]{6,14})\b/i);
      if (vat) fields.taxId = makeField('taxId', vat[1], 0.85, 'regex', { rawMatch: vat[0] });
    }
  }

  if (!fields.serialNumber) {
    const m = text.match(/(?:Serial\s*(?:No\.?|Number)|S\/N|IMEI(?:\s*1)?)\s*[:\-]?\s*([A-Z0-9\-]{8,22})/i);
    if (m) fields.serialNumber = makeField('serialNumber', m[1].trim(), 0.82, 'regex', { rawMatch: m[0] });
  }

  if (!fields.docDate) {
    const m = text.match(/(?:Date|Dated|Issued\s*On)\s*[:\-]?\s*(\d{1,2}[\s./\-][A-Za-z0-9]{2,9}[\s./\-]\d{2,4})/i);
    if (m) {
      const parsed = parseLocaleDate(m[1], dateFormatPref);
      if (parsed) {
        fields.docDate = makeField('docDate', parsed.isoDate, parsed.confidence * 0.92, 'regex', {
          ambiguous: parsed.ambiguous,
          rawMatch: m[1],
        });
      }
    }
  }

  if (!fields.expiryDate) {
    const m = text.match(/(?:Expiry\s*Date|Valid\s*(?:Upto|Till|Until)|Renewal\s*Date|Next\s*Billing\s*Date)\s*[:\-]?\s*(\d{1,2}[\s./\-][A-Za-z0-9]{2,9}[\s./\-]\d{2,4})/i);
    if (m) {
      const parsed = parseLocaleDate(m[1], dateFormatPref);
      if (parsed) {
        fields.expiryDate = makeField('expiryDate', parsed.isoDate, parsed.confidence * 0.9, 'regex', {
          ambiguous: parsed.ambiguous,
          rawMatch: m[1],
        });
      }
    }
  }

  const amounts = extractTotalAndTaxAmounts(text);
  if (amounts.total && (!fields.totalAmount || amounts.total.entryCount > 1)) {
    fields.totalAmount = makeField(
      'totalAmount',
      amounts.total.minor,
      template ? Math.max(0.9, amounts.total.confidence) : amounts.total.confidence,
      template ? 'template' : 'regex',
      { rawMatch: amounts.total.rawMatch }
    );
  }
  if (amounts.tax && (!fields.taxAmount || amounts.tax.entryCount > 1)) {
    fields.taxAmount = makeField('taxAmount', amounts.tax.minor, amounts.tax.confidence, 'regex', {
      rawMatch: amounts.tax.rawMatch,
    });
  }

  if (!fields.billingCycle && docType === 'subscription') {
    const m = text.match(/\b(monthly|quarterly|annual|yearly)\b/i);
    if (m) {
      const normalized = m[1].toLowerCase() === 'yearly' ? 'annual' : m[1].toLowerCase();
      fields.billingCycle = makeField('billingCycle', normalized, 0.84, 'regex');
    }
  }

  if (!fields.merchant) {
    const firstMeaningful = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.length >= 3 && l.length <= 42 && !/^(tax\s*invoice|invoice|receipt|original|page\s+\d)/i.test(l));
    if (firstMeaningful) {
      fields.merchant = makeField('merchant', firstMeaningful, 0.52, 'heuristic');
    } else {
      fields.merchant = makeField('merchant', null, 0.0, 'heuristic');
    }
  }

  // Ensure serialNumber & docDate surface in verification UI when missing on invoices
  if (docType === 'invoice' && !fields.serialNumber) {
    fields.serialNumber = makeField('serialNumber', null, 0.0, 'heuristic');
  }

  const warrantyHints = extractWarrantyHints(text);
  const lineItems = docType === 'invoice' ? extractLineItems(text) : [];

  // Overall confidence: average of present core fields (excluding optional missing serial)
  const scored = Object.values(fields).filter((f) => !(f.key === 'serialNumber' && f.value === null));
  const overallConfidence =
    scored.length > 0
      ? Number((scored.reduce((acc, f) => acc + f.confidence, 0) / scored.length).toFixed(2))
      : 0.3;

  return {
    engine: opts.engine ?? 'hybrid',
    docType,
    docTypeConfidence,
    templateId: template?.id ?? null,
    currency: template?.staticFields?.currency ?? currency,
    rawText: text,
    fields,
    lineItems,
    warrantyHints,
    overallConfidence,
    suggestedCategoryId: DOC_TYPE_TO_CATEGORY[docType] ?? 'other',
  };
}
