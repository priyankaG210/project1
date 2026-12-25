import test from 'node:test';
import assert from 'node:assert/strict';
import {
  encryptAesGcm,
  generateRandomKey256,
  packKeeporaVaultArchive,
  unpackKeeporaVaultArchive,
  decryptAesGcm,
} from '../src/crypto/envelope';
import {
  base64ToUint8,
  decodeVaultPayload,
  encodeVaultPayload,
  uint8ToBase64,
  VaultBackupPayload,
} from '../src/storage/vaultPayload';
import { generateRecoveryKey } from '../src/utils/id';

const FAST_KDF = { m: 1024, t: 1, p: 1 };

test('round-trips full encrypted VaultBackupPayload with DEK re-wrapping inside KPRA archive', () => {
  const originalPdfBytes = new TextEncoder().encode('%PDF-1.7 mock unlocked policy bytes');
  const fileDek = generateRandomKey256();
  const encBlob = encryptAesGcm(originalPdfBytes, fileDek);

  const payload: VaultBackupPayload = {
    schemaVersion: 1,
    exportedAt: Date.now(),
    tables: {
      categories: [{ id: 'insurance', name: 'Insurance' }],
      folders: [],
      documents: [{ id: 'doc-1', title: 'Star Health 2026', doc_type: 'insurance', deleted_at: null }],
      document_files: [{ id: 'file-1', document_id: 'doc-1', original_name: 'policy.pdf' }],
      document_extractions: [{ id: 'ext-1', document_id: 'doc-1', raw_text: 'Star Health Policy' }],
      tags: [],
      document_tags: [],
      assets: [{ id: 'asset-1', name: 'LG 1.5T AC', deleted_at: null }],
      document_assets: [{ document_id: 'doc-1', asset_id: 'asset-1', relation: 'invoice' }],
      asset_warranties: [{ id: 'w-1', asset_id: 'asset-1', component_name: 'Compressor' }],
      asset_service_logs: [],
      reminders: [{ id: 'rem-1', title: 'Renew Star Health', status: 'active', deleted_at: null }],
      app_settings: [],
    },
    blobs: [
      {
        fileId: 'file-1',
        originalName: 'policy.pdf',
        mimeType: 'application/pdf',
        byteSize: originalPdfBytes.byteLength,
        pageCount: 3,
        wasPwdLocked: 1,
        storedUnlocked: 1,
        cipherNonce: encBlob.nonceHex,
        cipherTag: '00',
        sha256Plain: encBlob.sha256Plain,
        sha256Cipher: encBlob.sha256Cipher,
        fileDekB64: uint8ToBase64(fileDek),
        ciphertextB64: uint8ToBase64(encBlob.ciphertextWithTag),
      },
    ],
  };

  const recoveryKey = generateRecoveryKey();
  const archive = packKeeporaVaultArchive({
    payloadBytes: encodeVaultPayload(payload),
    passphrase: 'my-strong-vault-passphrase',
    recoveryKey,
    docCount: 1,
    fileCount: 1,
    kdfParamsOverride: FAST_KDF,
  });

  // Restore via Emergency Recovery Key (simulating new phone where passphrase was forgotten)
  const { payloadBytes } = unpackKeeporaVaultArchive(archive, { recoveryKey });
  const restored = decodeVaultPayload(payloadBytes);

  assert.equal(restored.tables.documents.length, 1);
  assert.equal(restored.tables.asset_warranties.length, 1);
  assert.equal(restored.tables.reminders.length, 1);
  assert.equal(restored.blobs.length, 1);

  // Decrypt restored file blob using the restored DEK
  const restoredDek = base64ToUint8(restored.blobs[0].fileDekB64);
  const restoredCipher = base64ToUint8(restored.blobs[0].ciphertextB64);
  const decrypted = decryptAesGcm(restoredCipher, restoredDek, restored.blobs[0].cipherNonce);
  assert.deepEqual(decrypted, originalPdfBytes);
});

test('decodeVaultPayload rejects unsupported schema versions', () => {
  const bad = new TextEncoder().encode(JSON.stringify({ schemaVersion: 99, tables: {}, blobs: [] }));
  assert.throws(() => decodeVaultPayload(bad), /Unsupported or malformed/);
});
