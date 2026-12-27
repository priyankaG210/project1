import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentText } from '../src/extraction/parser';
import { detectDuplicates, dHashHammingDistance } from '../src/extraction/dedupe';
import { EncryptedPdfError, runOnDeviceExtraction } from '../src/extraction/pipeline';
import { parseLocaleDate } from '../src/utils/dates';
import { formatMinorAmount, parseAmountToMinor } from '../src/utils/currency';

test('extracts Croma multi-asset GST invoice and tiered component warranties', () => {
  const sample = `TAX INVOICE
Infiniti Retail Ltd - Croma
GSTIN: 29AABCI1234F1Z5
Invoice Number: CRM-2026-88412
Invoice Date: 15/06/2026
LG 1.5T Dual Inverter AC 1 42,990.00
V-Guard Stabilizer VG-400 1 3,200.00
Warranty: 1 year comprehensive warranty, 5 years PCB warranty, 10 years compressor warranty
Grand Total: ₹46,190.00`;

  const res = parseDocumentText(sample, { engine: 'pdf_text', defaultCurrency: 'INR', dateFormatPref: 'DMY' });

  assert.equal(res.docType, 'invoice');
  assert.equal(res.templateId, 'in_croma_invoice_v1');
  assert.equal(res.currency, 'INR');
  assert.equal(res.fields.merchant.value, 'Croma');
  assert.equal(res.fields.docNumber.value, 'CRM-2026-88412');
  assert.equal(res.fields.docDate.value, '2026-06-15');
  assert.equal(res.fields.taxId.value, '29AABCI1234F1Z5');
  assert.equal(res.fields.totalAmount.value, 4619000);

  assert.equal(res.lineItems.length, 2);
  assert.equal(res.lineItems[0].unitPriceMinor, 4299000);
  assert.equal(res.lineItems[1].unitPriceMinor, 320000);

  assert.ok(res.warrantyHints.length >= 3);
  const durations = res.warrantyHints.map((w) => w.durationMonths).sort((a, b) => a - b);
  assert.deepEqual(durations, [12, 60, 120]);
});

test('extracts Star Health insurance policy fields', () => {
  const policy = `Star Health and Allied Insurance Co Ltd
Policy Number: P/121100/01/2026/004421
Sum Insured: ₹10,00,000
Policy Start Date: 15/11/2026
Policy Expiry Date: 14/11/2027
Total Premium: ₹24,800.00
IRDAI Regn No 129`;

  const res = parseDocumentText(policy);
  assert.equal(res.docType, 'insurance');
  assert.equal(res.templateId, 'in_star_health_policy_v1');
  assert.equal(res.fields.docNumber.value, 'P/121100/01/2026/004421');
  assert.equal(res.fields.docDate.value, '2026-11-15');
  assert.equal(res.fields.expiryDate.value, '2027-11-14');
  assert.equal(res.fields.totalAmount.value, 2480000);
});

test('handles ambiguous numeric dates and EU/US/UK currency formats', () => {
  const ambig = parseLocaleDate('03/04/2026', 'DMY');
  assert.ok(ambig?.ambiguous);
  assert.equal(ambig?.isoDate, '2026-04-03');
  assert.ok((ambig?.confidence ?? 1) < 0.85);

  const ambigUS = parseLocaleDate('03/04/2026', 'MDY');
  assert.equal(ambigUS?.isoDate, '2026-03-04');

  assert.equal(parseAmountToMinor('1.299,50 €'), 129950);
  assert.equal(parseAmountToMinor('1,24,990.00'), 12499000);
  assert.equal(formatMinorAmount(129900, 'USD', { hideDecimalsIfWhole: true }), '$1,299');
});

test('detects exact SHA-256 and near duplicates', () => {
  const existing = [
    {
      id: 'd1',
      title: 'Croma AC Invoice',
      merchant: 'Croma',
      docNumber: 'CRM-88412',
      docDate: Date.UTC(2026, 5, 15),
      amountMinor: 4619000,
      sourceHashSha256: 'abc123',
      perceptualHash: 'ffffffff00000000',
    },
  ];

  const exact = detectDuplicates({ sourceHashSha256: 'abc123' }, existing);
  assert.equal(exact[0]?.kind, 'exact_file');
  assert.equal(exact[0]?.confidence, 1.0);

  const nearKey = detectDuplicates({ merchant: 'croma', docNumber: 'CRM88412' }, existing);
  assert.equal(nearKey[0]?.kind, 'near_invoice_key');

  assert.equal(dHashHammingDistance('ffffffff00000000', 'fffffffe00000000'), 1);
  const nearImg = detectDuplicates({ perceptualHash: 'fffffffe00000000' }, existing);
  assert.equal(nearImg[0]?.kind, 'near_image_hash');
});

test('pipeline prefers PDF text layer and throws EncryptedPdfError when locked', async () => {
  let ocrCalled = false;
  const mockOcr = {
    engineName: 'mlkit' as const,
    recognizeImages: async () => {
      ocrCalled = true;
      return { text: 'Tax Invoice\nGrand Total: ₹500.00', averageConfidence: 0.9 };
    },
  };

  // Case 1: Encrypted PDF with no password throws immediately
  await assert.rejects(
    () =>
      runOnDeviceExtraction({
        uri: 'file:///policy.pdf',
        mimeType: 'application/pdf',
        pdfAdapter: {
          inspect: async () => ({ pageCount: 2, isEncrypted: true, extractedText: '' }),
          unlockInMemory: async () => new Uint8Array(),
          rasterizePages: async () => [],
        },
        ocrAdapter: mockOcr,
      }),
    EncryptedPdfError
  );

  // Case 2: Digital PDF with embedded text skips OCR completely
  const textRes = await runOnDeviceExtraction({
    uri: 'file:///digital.pdf',
    mimeType: 'application/pdf',
    pdfAdapter: {
      inspect: async () => ({
        pageCount: 1,
        isEncrypted: false,
        extractedText: 'Tax Invoice Amazon Seller Services amazon.in Invoice Number: IN-999111 Invoice Date: 20/08/2026 TOTAL: ₹1,499.00',
      }),
      unlockInMemory: async () => new Uint8Array(),
      rasterizePages: async () => [],
    },
    ocrAdapter: mockOcr,
  });
  assert.equal(ocrCalled, false);
  assert.equal(textRes.engine, 'pdf_text');
  assert.equal(textRes.fields.merchant.value, 'Amazon India');

  // Case 3: Image-only PDF (unlocked with password) falls back to rasterize + OCR
  let receivedPwd: string | undefined;
  const ocrFallbackRes = await runOnDeviceExtraction({
    uri: 'file:///scanned.pdf',
    mimeType: 'application/pdf',
    pdfPassword: 'secret',
    pdfAdapter: {
      inspect: async (_u, pwd) => {
        receivedPwd = pwd;
        return { pageCount: 1, isEncrypted: false, extractedText: '' };
      },
      unlockInMemory: async () => new Uint8Array(),
      rasterizePages: async () => ['file:///cache/page1.png'],
    },
    ocrAdapter: mockOcr,
  });
  assert.equal(receivedPwd, 'secret');
  assert.equal(ocrCalled, true);
  assert.equal(ocrFallbackRes.engine, 'mlkit');
  assert.equal(ocrFallbackRes.fields.totalAmount.value, 50000);
});

test('extracts final amount (not tax) on Amazon India bills where tax comes first', () => {
  // Same-line table format: TOTAL: <tax> <final>
  const amazonSameLine = `Tax Invoice/Bill of Supply/Cash Memo
Amazon Seller Services Pvt Ltd
amazon.in
Order Number: 405-1234567-8901234
Invoice Number: IN-44556677
Invoice Date: 18/12/2026
GST Registration No: 29AABCA1234F1Z5
TOTAL: ₹7,045.80 ₹46,190.00
Amount in Words: Forty Six Thousand One Hundred Ninety Only`;

  const res1 = parseDocumentText(amazonSameLine, { engine: 'pdf_text' });
  assert.equal(res1.templateId, 'in_amazon_invoice_v1');
  assert.equal(res1.fields.totalAmount.value, 4619000);
  assert.equal(res1.fields.taxAmount?.value, 704580);

  // OCR line-wrapped format: Total Tax line earlier + qty + tax + final amount
  const amazonWrapped = `Tax Invoice
Amazon Seller Services Pvt Ltd
Order Number: 405-9999999-1111111
Invoice Number: IN-99887766
Invoice Date: 20/12/2026
Total Tax Amount: ₹228.66
TOTAL:
₹228.66
₹1,499.00
Amount in Words: One Thousand Four Hundred Ninety Nine Only`;

  const res2 = parseDocumentText(amazonWrapped, { engine: 'mlkit' });
  assert.equal(res2.fields.totalAmount.value, 149900);
  assert.equal(res2.fields.taxAmount?.value, 22866);
});

test('generic extractor ignores Subtotal/Total Tax and parses un-commad amounts', () => {
  const bill = `Local Electronics Mart
Subtotal: 39144.07
Total Tax: 7045.93
Grand Total: 46190.00`;

  const res = parseDocumentText(bill);
  assert.equal(res.fields.totalAmount.value, 4619000);
  assert.equal(res.fields.taxAmount?.value, 704593);

  const qtyBill = `Retail Store
Total Qty: 3
Total: 2 ₹360.00 ₹2,360.00`;

  const res2 = parseDocumentText(qtyBill);
  assert.equal(res2.fields.totalAmount.value, 236000);
  assert.equal(res2.fields.taxAmount?.value, 36000);
});

test('sums totals and taxes across multiple entries/tables in one bill', () => {
  const multiSellerAmazon = `Tax Invoice
Amazon Seller Services Pvt Ltd
amazon.in
Order Number: 405-1111111-2222222
Invoice Number: IN-1001
Invoice Date: 18/12/2026
TOTAL: ₹150.00 ₹1,000.00
Amount in Words: One Thousand Only

Tax Invoice
Amazon Seller Services Pvt Ltd
Invoice Number: IN-1002
TOTAL:
₹90.00
₹600.00
Amount in Words: Six Hundred Only`;

  const res = parseDocumentText(multiSellerAmazon, { engine: 'pdf_text' });
  assert.equal(res.fields.totalAmount.value, 160000);
  assert.equal(res.fields.taxAmount?.value, 24000);
  assert.match(res.fields.totalAmount.rawMatch ?? '', /Sum of 2 totals/);

  // Two separate tables with IDENTICAL totals must still be summed
  const sameAmtTables = `Amazon Seller Services amazon.in
TOTAL: ₹180.00 ₹1,180.00
TOTAL: ₹180.00 ₹1,180.00`;
  const resSame = parseDocumentText(sameAmtTables);
  assert.equal(resSame.fields.totalAmount.value, 236000);
  assert.equal(resSame.fields.taxAmount?.value, 36000);

  // Two DIFFERENT Tier-1 labels echoing the same single invoice total must NOT double-count
  const echoedSingleBill = `Retail Store
Grand Total: ₹1,180.00
Amount Paid: ₹1,180.00`;
  const resEcho = parseDocumentText(echoedSingleBill);
  assert.equal(resEcho.fields.totalAmount.value, 118000);

  // Multi-table Flipkart bill overrides single-match template regex
  const multiFlipkart = `Flipkart Internet Pvt Ltd
Invoice No: FKT-01
Grand Total: ₹1,000.00
Invoice No: FKT-02
Grand Total: ₹500.00`;
  const resFk = parseDocumentText(multiFlipkart);
  assert.equal(resFk.templateId, 'in_flipkart_invoice_v1');
  assert.equal(resFk.fields.totalAmount.value, 150000);

  // Explicit Grand Total summary line takes priority over individual TOTAL rows (no double-count)
  const withSummary = `Vendor
TOTAL: ₹1,000.00
TOTAL: ₹500.00
Grand Total: ₹1,500.00`;
  const resSummary = parseDocumentText(withSummary);
  assert.equal(resSummary.fields.totalAmount.value, 150000);
});
