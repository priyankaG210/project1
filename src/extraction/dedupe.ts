export interface ExistingDocumentFingerprint {
  id: string;
  title: string;
  merchant?: string | null;
  docNumber?: string | null;
  docDate?: number | null;
  amountMinor?: number | null;
  sourceHashSha256?: string | null;
  perceptualHash?: string | null;
}

export interface DuplicateCandidateInput {
  merchant?: string | null;
  docNumber?: string | null;
  docDate?: number | null;
  amountMinor?: number | null;
  sourceHashSha256?: string | null;
  perceptualHash?: string | null;
}

export interface DuplicateMatch {
  documentId: string;
  title: string;
  kind: 'exact_file' | 'near_invoice_key' | 'near_amount_date' | 'near_image_hash';
  reason: string;
  confidence: number;
}

function normalizeToken(val?: string | null): string {
  return (val ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Computes Hamming distance between two equal-length hex dHash strings (64-bit).
 */
export function dHashHammingDistance(a: string, b: string): number {
  if (!a || !b || a.length !== b.length) return Number.POSITIVE_INFINITY;
  let dist = 0;
  for (let i = 0; i < a.length; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x > 0) {
      dist += x & 1;
      x >>= 1;
    }
  }
  return dist;
}

export function detectDuplicates(
  candidate: DuplicateCandidateInput,
  existing: ExistingDocumentFingerprint[]
): DuplicateMatch[] {
  const matches: DuplicateMatch[] = [];
  const candMerchant = normalizeToken(candidate.merchant);
  const candDocNo = normalizeToken(candidate.docNumber);

  for (const doc of existing) {
    // 1. Exact binary duplicate via SHA-256
    if (candidate.sourceHashSha256 && doc.sourceHashSha256 && candidate.sourceHashSha256 === doc.sourceHashSha256) {
      matches.push({
        documentId: doc.id,
        title: doc.title,
        kind: 'exact_file',
        reason: 'Identical file already exists in your vault (SHA-256 match).',
        confidence: 1.0,
      });
      continue;
    }

    // 2. Near-duplicate via normalized (merchant + invoice/policy # + amount)
    const docMerchant = normalizeToken(doc.merchant);
    const docNo = normalizeToken(doc.docNumber);
    if (
      candDocNo.length >= 4 &&
      candDocNo === docNo &&
      candMerchant &&
      candMerchant === docMerchant
    ) {
      matches.push({
        documentId: doc.id,
        title: doc.title,
        kind: 'near_invoice_key',
        reason: `Same merchant and document number (${doc.docNumber}).`,
        confidence: 0.93,
      });
      continue;
    }

    // 3. Near-duplicate via amount + date within ±1 day
    if (
      candidate.amountMinor &&
      doc.amountMinor &&
      candidate.amountMinor === doc.amountMinor &&
      candidate.docDate &&
      doc.docDate &&
      Math.abs(candidate.docDate - doc.docDate) <= 86_400_000
    ) {
      matches.push({
        documentId: doc.id,
        title: doc.title,
        kind: 'near_amount_date',
        reason: 'Same amount and purchase date (±1 day) found.',
        confidence: 0.78,
      });
      continue;
    }

    // 4. Visual near-duplicate via 64-bit perceptual hash (Hamming distance <= 6)
    if (candidate.perceptualHash && doc.perceptualHash) {
      const dist = dHashHammingDistance(candidate.perceptualHash, doc.perceptualHash);
      if (dist <= 6) {
        matches.push({
          documentId: doc.id,
          title: doc.title,
          kind: 'near_image_hash',
          reason: `Image looks very similar to an existing scan (distance ${dist}/64).`,
          confidence: Number((1 - dist / 16).toFixed(2)),
        });
      }
    }
  }

  return matches.sort((a, b) => b.confidence - a.confidence);
}
