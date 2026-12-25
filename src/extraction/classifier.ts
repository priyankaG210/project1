import { DocumentType } from '../constants/brand';

interface RuleWeight {
  docType: DocumentType;
  categoryId: string;
  keywords: Array<{ term: string; weight: number }>;
}

const CLASSIFICATION_RULES: RuleWeight[] = [
  {
    docType: 'insurance',
    categoryId: 'insurance',
    keywords: [
      { term: 'policy number', weight: 4 },
      { term: 'policy no', weight: 4 },
      { term: 'sum insured', weight: 4 },
      { term: 'premium', weight: 3 },
      { term: 'insured', weight: 2 },
      { term: 'irdai', weight: 4 },
      { term: 'deductible', weight: 2 },
      { term: 'claim helpline', weight: 3 },
    ],
  },
  {
    docType: 'warranty',
    categoryId: 'warranties',
    keywords: [
      { term: 'warranty card', weight: 5 },
      { term: 'certificate of warranty', weight: 5 },
      { term: 'extended warranty', weight: 4 },
      { term: 'amc', weight: 3 },
      { term: 'compressor warranty', weight: 4 },
      { term: 'limited warranty', weight: 3 },
      { term: 'warranty period', weight: 3 },
    ],
  },
  {
    docType: 'vehicle',
    categoryId: 'vehicle',
    keywords: [
      { term: 'pollution under control', weight: 5 },
      { term: 'puc', weight: 4 },
      { term: 'registration certificate', weight: 5 },
      { term: 'chassis no', weight: 4 },
      { term: 'engine no', weight: 4 },
      { term: 'odometer', weight: 3 },
      { term: 'fastag', weight: 3 },
      { term: 'rc book', weight: 4 },
    ],
  },
  {
    docType: 'subscription',
    categoryId: 'subscriptions',
    keywords: [
      { term: 'subscription', weight: 4 },
      { term: 'auto-renew', weight: 4 },
      { term: 'next billing date', weight: 4 },
      { term: 'renewal date', weight: 3 },
      { term: 'billing cycle', weight: 3 },
      { term: 'monthly plan', weight: 3 },
      { term: 'annual plan', weight: 3 },
    ],
  },
  {
    docType: 'medical',
    categoryId: 'medical',
    keywords: [
      { term: 'hospital', weight: 3 },
      { term: 'prescription', weight: 4 },
      { term: 'patient name', weight: 4 },
      { term: 'diagnosis', weight: 4 },
      { term: 'lab report', weight: 4 },
      { term: 'pharmacy', weight: 3 },
      { term: 'dr.', weight: 2 },
    ],
  },
  {
    docType: 'invoice',
    categoryId: 'invoices',
    keywords: [
      { term: 'tax invoice', weight: 5 },
      { term: 'invoice number', weight: 4 },
      { term: 'invoice no', weight: 4 },
      { term: 'gstin', weight: 4 },
      { term: 'cgst', weight: 3 },
      { term: 'sgst', weight: 3 },
      { term: 'igst', weight: 3 },
      { term: 'vat', weight: 2 },
      { term: 'grand total', weight: 3 },
      { term: 'order number', weight: 3 },
      { term: 'hsn', weight: 2 },
    ],
  },
  {
    docType: 'receipt',
    categoryId: 'receipts',
    keywords: [
      { term: 'receipt', weight: 3 },
      { term: 'paid', weight: 1 },
      { term: 'thank you for shopping', weight: 3 },
      { term: 'subtotal', weight: 2 },
    ],
  },
];

export interface ClassificationResult {
  docType: DocumentType;
  categoryId: string;
  confidence: number;
}

export function classifyDocumentText(text: string): ClassificationResult {
  const lower = text.toLowerCase();
  let bestScore = 0;
  let bestRule: RuleWeight | null = null;

  for (const rule of CLASSIFICATION_RULES) {
    let score = 0;
    for (const kw of rule.keywords) {
      if (lower.includes(kw.term)) {
        score += kw.weight;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestRule = rule;
    }
  }

  if (!bestRule || bestScore === 0) {
    return { docType: 'other', categoryId: 'other', confidence: 0.3 };
  }

  // Smoothly map weighted score to [0.55, 0.97]
  const confidence = Math.min(0.97, 0.45 + bestScore * 0.06);
  return {
    docType: bestRule.docType,
    categoryId: bestRule.categoryId,
    confidence: Number(confidence.toFixed(2)),
  };
}
