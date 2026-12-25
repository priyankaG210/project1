import { CurrencyCode, DocumentType } from '../constants/brand';

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export interface ExtractedField<T = string | number | null> {
  key: string;
  label: string;
  value: T;
  confidence: number; // 0.0 - 1.0
  level: ConfidenceLevel;
  source: 'template' | 'regex' | 'heuristic' | 'manual';
  ambiguous?: boolean;
  rawMatch?: string;
}

export interface DetectedLineItem {
  label: string;
  model?: string;
  quantity: number;
  unitPriceMinor?: number | null;
  serialNumber?: string | null;
  warrantyMonths?: number | null;
}

export interface DetectedWarrantyHint {
  componentName: string; // e.g., 'Comprehensive', 'Compressor', 'PCB'
  durationMonths: number;
  rawMatch: string;
  confidence: number;
}

export interface ExtractionResult {
  engine: 'pdf_text' | 'apple_vision' | 'mlkit' | 'hybrid' | 'manual';
  docType: DocumentType;
  docTypeConfidence: number;
  templateId: string | null;
  currency: CurrencyCode;
  rawText: string;
  fields: Record<string, ExtractedField>;
  lineItems: DetectedLineItem[];
  warrantyHints: DetectedWarrantyHint[];
  overallConfidence: number;
  suggestedCategoryId: string;
}

export interface MerchantTemplate {
  id: string;
  region: 'IN' | 'US' | 'EU' | 'UK' | 'GLOBAL';
  version: number;
  docType: DocumentType;
  matchers: {
    anyKeywords: string[];
    minHits: number;
  };
  staticFields?: {
    merchant?: string;
    currency?: CurrencyCode;
    billingCycle?: 'monthly' | 'quarterly' | 'annual';
  };
  regexFields: Partial<
    Record<
      | 'merchant'
      | 'docNumber'
      | 'docDate'
      | 'expiryDate'
      | 'totalAmount'
      | 'taxAmount'
      | 'taxId'
      | 'serialNumber'
      | 'productName'
      | 'billingCycle',
      {
        pattern: string;
        flags?: string;
        group?: number;
        formatHint?: 'DMY' | 'MDY' | 'YMD';
        confidence?: number;
      }
    >
  >;
}

export function confidenceToLevel(score: number): ConfidenceLevel {
  if (score >= 0.85) return 'high';
  if (score >= 0.6) return 'medium';
  return 'low';
}
