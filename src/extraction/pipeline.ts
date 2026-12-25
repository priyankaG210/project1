import { APP_BRAND, CurrencyCode, DateFormatPref } from '../constants/brand';
import { parseDocumentText } from './parser';
import { ExtractionResult } from './types';

export class EncryptedPdfError extends Error {
  readonly code = 'ENCRYPTED_PDF';
  constructor(message = 'This PDF is password-protected.') {
    super(message);
    this.name = 'EncryptedPdfError';
  }
}

export class WrongPdfPasswordError extends Error {
  readonly code = 'WRONG_PDF_PASSWORD';
  constructor(message = 'Incorrect PDF password. Please try again.') {
    super(message);
    this.name = 'WrongPdfPasswordError';
  }
}

export interface PdfInspectionResult {
  pageCount: number;
  isEncrypted: boolean;
  extractedText: string; // Empty if locked or scanned image-only PDF
}

/**
 * Native Expo Module contracts:
 * - iOS implementation: PDFKit + Vision (VNRecognizeTextRequest)
 * - Android implementation: PDFBox-Android + Google ML Kit Text Recognition v2
 */
export interface PdfModuleAdapter {
  inspect(uri: string, password?: string): Promise<PdfInspectionResult>;
  unlockInMemory(uri: string, password: string): Promise<Uint8Array>;
  rasterizePages(uri: string, maxPages: number, dpi: number, password?: string): Promise<string[]>;
}

export interface OcrModuleAdapter {
  readonly engineName: 'apple_vision' | 'mlkit';
  recognizeImages(imageUris: string[]): Promise<{ text: string; averageConfidence: number }>;
}

export interface IngestExtractionInput {
  uri: string;
  mimeType: string;
  pdfPassword?: string;
  defaultCurrency?: CurrencyCode;
  dateFormatPref?: DateFormatPref;
  pdfAdapter?: PdfModuleAdapter;
  ocrAdapter?: OcrModuleAdapter;
}

/**
 * Cost-efficient ingestion orchestrator:
 * 1. If PDF -> inspect for password lock & extract native text layer first (0 OCR cost, ~0.2s).
 * 2. Fall back to on-device OCR (Apple Vision / ML Kit) ONLY when embedded text is sparse/empty.
 * 3. Pass normalized text to the rule-based classifier + JSON merchant template engine.
 */
export async function runOnDeviceExtraction(input: IngestExtractionInput): Promise<ExtractionResult> {
  const isPdf = input.mimeType === 'application/pdf' || input.uri.toLowerCase().endsWith('.pdf');
  const maxPages = APP_BRAND.ocrAutoPageLimit;
  const minCharsPerPage = APP_BRAND.pdfTextMinCharsPerPage;

  if (isPdf && input.pdfAdapter) {
    const info = await input.pdfAdapter.inspect(input.uri, input.pdfPassword);
    if (info.isEncrypted && !input.pdfPassword) {
      throw new EncryptedPdfError();
    }

    const pagesToCheck = Math.max(1, Math.min(info.pageCount, maxPages));
    const meaningfulChars = info.extractedText.replace(/\s+/g, '').length;

    if (meaningfulChars >= pagesToCheck * minCharsPerPage) {
      return parseDocumentText(info.extractedText, {
        engine: 'pdf_text',
        defaultCurrency: input.defaultCurrency,
        dateFormatPref: input.dateFormatPref,
      });
    }

    // Scanned / image-only PDF: rasterize up to first 5 pages and run on-device OCR
    if (input.ocrAdapter) {
      const pageUris = await input.pdfAdapter.rasterizePages(input.uri, maxPages, 220, input.pdfPassword);
      const ocr = await input.ocrAdapter.recognizeImages(pageUris);
      const combined = info.extractedText ? `${info.extractedText}\n${ocr.text}` : ocr.text;
      return parseDocumentText(combined, {
        engine: info.extractedText ? 'hybrid' : input.ocrAdapter.engineName,
        defaultCurrency: input.defaultCurrency,
        dateFormatPref: input.dateFormatPref,
      });
    }
  }

  // Image input (JPG / PNG / HEIC / WEBP)
  if (!isPdf && input.ocrAdapter) {
    const ocr = await input.ocrAdapter.recognizeImages([input.uri]);
    return parseDocumentText(ocr.text, {
      engine: input.ocrAdapter.engineName,
      defaultCurrency: input.defaultCurrency,
      dateFormatPref: input.dateFormatPref,
    });
  }

  // Fallback when native adapters are unavailable (e.g., Expo Go preview mode)
  return parseDocumentText('', {
    engine: 'manual',
    defaultCurrency: input.defaultCurrency,
    dateFormatPref: input.dateFormatPref,
  });
}
