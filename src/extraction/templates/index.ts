import { MerchantTemplate } from '../types';

/**
 * Curated, zero-cost local merchant & policy templates (India + Global).
 * Stored as data so Phase 2 can push signed JSON updates without an app release.
 */
export const MERCHANT_TEMPLATES: MerchantTemplate[] = [
  {
    id: 'in_amazon_invoice_v1',
    region: 'IN',
    version: 1,
    docType: 'invoice',
    matchers: {
      anyKeywords: ['amazon seller services', 'asspl', 'amazon.in', 'order number:', 'invoice number'],
      minHits: 2,
    },
    staticFields: { merchant: 'Amazon India', currency: 'INR' },
    regexFields: {
      docNumber: { pattern: 'Invoice\\s*(?:Number|No\\.?)\\s*[:\\-]?\\s*([A-Z0-9\\-/]{6,28})', flags: 'i', confidence: 0.94 },
      docDate: { pattern: 'Invoice\\s*Date\\s*[:\\-]?\\s*(\\d{1,2}[./\\-]\\d{1,2}[./\\-]\\d{2,4})', flags: 'i', formatHint: 'DMY', confidence: 0.94 },
      taxId: { pattern: 'GST(?:IN|\\s*Registration\\s*No\\.?)\\s*[:\\-]?\\s*([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])', flags: 'i', confidence: 0.96 },
      totalAmount: { pattern: '(?:TOTAL|Grand\\s*Total|Invoice\\s*Value)\\s*[:\\-]?\\s*[₹Rs.\\s]*([\\d,]+(?:\\.\\d{2})?)', flags: 'i', confidence: 0.92 },
    },
  },
  {
    id: 'in_flipkart_invoice_v1',
    region: 'IN',
    version: 1,
    docType: 'invoice',
    matchers: {
      anyKeywords: ['flipkart', 'tech-connect retail', 'supercomnet', 'omnitechretail', 'invoice no'],
      minHits: 2,
    },
    staticFields: { merchant: 'Flipkart', currency: 'INR' },
    regexFields: {
      docNumber: { pattern: 'Invoice\\s*No\\.?\\s*[:\\-#]?\\s*([A-Z0-9\\-/]{6,28})', flags: 'i', confidence: 0.93 },
      docDate: { pattern: 'Invoice\\s*Date\\s*[:\\-]?\\s*(\\d{1,2}[./\\-]\\d{1,2}[./\\-]\\d{2,4})', flags: 'i', formatHint: 'DMY', confidence: 0.93 },
      taxId: { pattern: 'GSTIN\\s*[:\\-]?\\s*([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])', flags: 'i', confidence: 0.95 },
      serialNumber: { pattern: '(?:IMEI|Serial\\s*(?:No|Number))\\s*[:\\-]?\\s*([A-Z0-9\\-]{8,24})', flags: 'i', confidence: 0.9 },
      totalAmount: { pattern: 'Grand\\s*Total\\s*[₹Rs.\\s]*([\\d,]+(?:\\.\\d{2})?)', flags: 'i', confidence: 0.92 },
    },
  },
  {
    id: 'in_croma_invoice_v1',
    region: 'IN',
    version: 1,
    docType: 'invoice',
    matchers: {
      anyKeywords: ['infiniti retail', 'croma', 'gstin', 'tax invoice'],
      minHits: 2,
    },
    staticFields: { merchant: 'Croma', currency: 'INR' },
    regexFields: {
      docNumber: { pattern: '(?:Invoice|Bill)\\s*(?:No\\.?|Number)\\s*[:\\-]?\\s*([A-Z0-9\\-/]{6,28})', flags: 'i', confidence: 0.94 },
      docDate: { pattern: '(?:Invoice|Bill)\\s*Date\\s*[:\\-]?\\s*(\\d{1,2}[./\\-]\\d{1,2}[./\\-]\\d{2,4})', flags: 'i', formatHint: 'DMY', confidence: 0.93 },
      taxId: { pattern: 'GSTIN\\s*[:\\-]?\\s*([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])', flags: 'i', confidence: 0.96 },
      serialNumber: { pattern: '(?:Sr\\.?\\s*No|Serial\\s*(?:No|Number)|IMEI)\\s*[:\\-]?\\s*([A-Z0-9\\-]{6,24})', flags: 'i', confidence: 0.89 },
      totalAmount: { pattern: '(?:Net\\s*Payable|Grand\\s*Total|Invoice\\s*Total)\\s*[:\\-]?\\s*[₹Rs.\\s]*([\\d,]+(?:\\.\\d{2})?)', flags: 'i', confidence: 0.93 },
    },
  },
  {
    id: 'in_reliance_digital_v1',
    region: 'IN',
    version: 1,
    docType: 'invoice',
    matchers: {
      anyKeywords: ['reliance retail', 'reliance digital', 'resq', 'tax invoice'],
      minHits: 2,
    },
    staticFields: { merchant: 'Reliance Digital', currency: 'INR' },
    regexFields: {
      docNumber: { pattern: 'Invoice\\s*(?:No\\.?|Number)\\s*[:\\-]?\\s*([A-Z0-9\\-/]{6,28})', flags: 'i', confidence: 0.93 },
      docDate: { pattern: 'Invoice\\s*Date\\s*[:\\-]?\\s*(\\d{1,2}[./\\-]\\d{1,2}[./\\-]\\d{2,4})', flags: 'i', formatHint: 'DMY', confidence: 0.93 },
      taxId: { pattern: 'GSTIN\\s*[:\\-]?\\s*([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])', flags: 'i', confidence: 0.95 },
      totalAmount: { pattern: '(?:Total\\s*Amount|Grand\\s*Total|Net\\s*Amount)\\s*[:\\-]?\\s*[₹Rs.\\s]*([\\d,]+(?:\\.\\d{2})?)', flags: 'i', confidence: 0.91 },
    },
  },
  {
    id: 'global_apple_invoice_v1',
    region: 'GLOBAL',
    version: 1,
    docType: 'invoice',
    matchers: {
      anyKeywords: ['apple distribution', 'apple india', 'apple store', 'applecare', 'serial number'],
      minHits: 2,
    },
    staticFields: { merchant: 'Apple' },
    regexFields: {
      docNumber: { pattern: '(?:Invoice|Order)\\s*(?:No\\.?|Number)\\s*[:\\-]?\\s*([A-Z0-9\\-]{6,24})', flags: 'i', confidence: 0.93 },
      docDate: { pattern: '(?:Invoice|Order)\\s*Date\\s*[:\\-]?\\s*(\\d{1,2}[\\s./\\-][A-Za-z0-9]{2,9}[\\s./\\-]\\d{2,4})', flags: 'i', confidence: 0.91 },
      serialNumber: { pattern: 'Serial\\s*(?:Number|No\\.?)\\s*[:\\-]?\\s*([A-Z0-9]{10,14})', flags: 'i', confidence: 0.95 },
      totalAmount: { pattern: '(?:Total|Amount\\s*Due)\\s*[:\\-]?\\s*[₹$€£\\s]*([\\d,]+\\.\\d{2})', flags: 'i', confidence: 0.92 },
    },
  },
  {
    id: 'in_star_health_policy_v1',
    region: 'IN',
    version: 1,
    docType: 'insurance',
    matchers: {
      anyKeywords: ['star health', 'allied insurance', 'policy number', 'sum insured'],
      minHits: 2,
    },
    staticFields: { merchant: 'Star Health Insurance', currency: 'INR' },
    regexFields: {
      docNumber: { pattern: 'Policy\\s*(?:No\\.?|Number)\\s*[:\\-]?\\s*([A-Z0-9/\\-]{8,32})', flags: 'i', confidence: 0.96 },
      docDate: { pattern: '(?:Period\\s*of\\s*Insurance\\s*From|Policy\\s*Start\\s*Date)\\s*[:\\-]?\\s*(\\d{1,2}[\\s./\\-][A-Za-z0-9]{2,9}[\\s./\\-]\\d{2,4})', flags: 'i', formatHint: 'DMY', confidence: 0.92 },
      expiryDate: { pattern: '(?:Policy\\s*Expiry\\s*Date|Valid\\s*(?:Upto|Till|To)|Midnight\\s*on)\\s*[:\\-]?\\s*(\\d{1,2}[\\s./\\-][A-Za-z0-9]{2,9}[\\s./\\-]\\d{2,4})', flags: 'i', formatHint: 'DMY', confidence: 0.92 },
      totalAmount: { pattern: '(?:Total\\s*Premium|Gross\\s*Premium|Premium\\s*Paid)\\s*[:\\-]?\\s*[₹Rs.\\s]*([\\d,]+(?:\\.\\d{2})?)', flags: 'i', confidence: 0.92 },
    },
  },
  {
    id: 'in_hdfc_ergo_policy_v1',
    region: 'IN',
    version: 1,
    docType: 'insurance',
    matchers: {
      anyKeywords: ['hdfc ergo', 'policy number', 'period of insurance'],
      minHits: 2,
    },
    staticFields: { merchant: 'HDFC ERGO', currency: 'INR' },
    regexFields: {
      docNumber: { pattern: 'Policy\\s*(?:No\\.?|Number)\\s*[:\\-]?\\s*([A-Z0-9/\\-]{8,32})', flags: 'i', confidence: 0.95 },
      docDate: { pattern: '(?:From|Start\\s*Date)\\s*[:\\-]?\\s*(\\d{1,2}[./\\-]\\d{1,2}[./\\-]\\d{2,4})', flags: 'i', formatHint: 'DMY', confidence: 0.9 },
      expiryDate: { pattern: '(?:To|Expiry\\s*Date|Valid\\s*Till)\\s*[:\\-]?\\s*(\\d{1,2}[./\\-]\\d{1,2}[./\\-]\\d{2,4})', flags: 'i', formatHint: 'DMY', confidence: 0.9 },
      totalAmount: { pattern: '(?:Total\\s*Premium|Net\\s*Premium|Premium\\s*Amount)\\s*[:\\-]?\\s*[₹Rs.\\s]*([\\d,]+(?:\\.\\d{2})?)', flags: 'i', confidence: 0.91 },
    },
  },
  {
    id: 'in_icici_lombard_policy_v1',
    region: 'IN',
    version: 1,
    docType: 'insurance',
    matchers: {
      anyKeywords: ['icici lombard', 'policy no', 'premium'],
      minHits: 2,
    },
    staticFields: { merchant: 'ICICI Lombard', currency: 'INR' },
    regexFields: {
      docNumber: { pattern: 'Policy\\s*(?:No\\.?|Number)\\s*[:\\-]?\\s*([A-Z0-9/\\-]{8,32})', flags: 'i', confidence: 0.95 },
      docDate: { pattern: '(?:Policy\\s*Start\\s*Date|From)\\s*[:\\-]?\\s*(\\d{1,2}[\\s./\\-][A-Za-z0-9]{2,9}[\\s./\\-]\\d{2,4})', flags: 'i', formatHint: 'DMY', confidence: 0.9 },
      expiryDate: { pattern: '(?:Policy\\s*End\\s*Date|Valid\\s*Upto|To)\\s*[:\\-]?\\s*(\\d{1,2}[\\s./\\-][A-Za-z0-9]{2,9}[\\s./\\-]\\d{2,4})', flags: 'i', formatHint: 'DMY', confidence: 0.9 },
      totalAmount: { pattern: '(?:Total\\s*Premium|Total\\s*Amount\\s*Payable)\\s*[:\\-]?\\s*[₹Rs.\\s]*([\\d,]+(?:\\.\\d{2})?)', flags: 'i', confidence: 0.9 },
    },
  },
  {
    id: 'global_subscription_receipt_v1',
    region: 'GLOBAL',
    version: 1,
    docType: 'subscription',
    matchers: {
      anyKeywords: ['subscription', 'next billing date', 'auto-renew', 'renewal date', 'billed monthly', 'billed annually'],
      minHits: 2,
    },
    regexFields: {
      docDate: { pattern: '(?:Billing|Payment|Receipt)\\s*Date\\s*[:\\-]?\\s*(\\d{1,2}[\\s./\\-][A-Za-z0-9]{2,9}[\\s./\\-]\\d{2,4})', flags: 'i', confidence: 0.88 },
      expiryDate: { pattern: '(?:Next\\s*(?:Billing|Renewal)\\s*Date|Renews\\s*on)\\s*[:\\-]?\\s*([A-Za-z0-9,\\s./\\-]{6,20})', flags: 'i', confidence: 0.9 },
      totalAmount: { pattern: '(?:Total|Amount\\s*Paid|Charge)\\s*[:\\-]?\\s*[₹$€£\\s]*([\\d,]+\\.\\d{2})', flags: 'i', confidence: 0.89 },
      billingCycle: { pattern: '\\b(monthly|quarterly|annual|yearly)\\b', flags: 'i', confidence: 0.9 },
    },
  },
];

export function matchMerchantTemplate(text: string, templates: MerchantTemplate[] = MERCHANT_TEMPLATES): MerchantTemplate | null {
  const lower = text.toLowerCase();
  let best: { tpl: MerchantTemplate; hits: number } | null = null;

  for (const tpl of templates) {
    let hits = 0;
    for (const kw of tpl.matchers.anyKeywords) {
      if (lower.includes(kw.toLowerCase())) hits++;
    }
    if (hits >= tpl.matchers.minHits && (!best || hits > best.hits)) {
      best = { tpl, hits };
    }
  }
  return best?.tpl ?? null;
}
