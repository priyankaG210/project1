import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSafeTempFilename,
  isImageMimeType,
  normalizeMimeType,
} from '../src/utils/files';

test('normalizes MIME types and infers missing types from file extension', () => {
  assert.equal(normalizeMimeType('image/jpg', 'bill.jpg'), 'image/jpeg');
  assert.equal(normalizeMimeType('application/octet-stream', 'invoice.PDF'), 'application/pdf');
  assert.equal(normalizeMimeType(undefined, 'receipt.png'), 'image/png');
  assert.equal(isImageMimeType('image/jpg', 'scan'), true);
  assert.equal(isImageMimeType('application/pdf', 'bill.pdf'), false);
});

test('buildSafeTempFilename removes spaces and always preserves extension even on long names', () => {
  const longName =
    'WhatsApp Image 2026-12-26 at 10.22.31 AM (1) very long descriptive bill filename from vendor.jpeg';
  const safe = buildSafeTempFilename(longName, 'image/jpeg');
  assert.ok(!safe.includes(' '));
  assert.ok(safe.endsWith('.jpeg'));
  assert.ok(safe.length <= 72);

  // Missing extension inferred from MIME type
  assert.equal(buildSafeTempFilename('Scanned Bill', 'application/pdf'), 'Scanned_Bill.pdf');
  assert.equal(buildSafeTempFilename('Camera Photo', 'image/jpg'), 'Camera_Photo.jpg');
});
