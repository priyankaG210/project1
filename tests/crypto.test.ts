import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decryptAesGcm,
  encryptAesGcm,
  generateRandomKey256,
  inspectKeeporaVaultArchive,
  packKeeporaVaultArchive,
  unpackKeeporaVaultArchive,
} from '../src/crypto/envelope';
import { generateRecoveryKey, uuidv7 } from '../src/utils/id';

const FAST_TEST_KDF = { m: 1024, t: 1, p: 1 };

test('generates valid time-ordered UUIDv7 and KPRA recovery keys', () => {
  const a = uuidv7(1700000000000);
  const b = uuidv7(1700000005000);
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.ok(a < b);

  const rk = generateRecoveryKey();
  assert.ok(rk.startsWith('KPRA-'));
  assert.equal(rk.split('-').length, 8);
});

test('AES-256-GCM encrypts, decrypts, and rejects tampered ciphertext', () => {
  const key = generateRandomKey256();
  const payload = new TextEncoder().encode('Confidential Keepora invoice bytes');
  const enc = encryptAesGcm(payload, key);

  const dec = decryptAesGcm(enc.ciphertextWithTag, key, enc.nonceHex);
  assert.equal(new TextDecoder().decode(dec), 'Confidential Keepora invoice bytes');

  const tampered = new Uint8Array(enc.ciphertextWithTag);
  tampered[0] ^= 0xff;
  assert.throws(() => decryptAesGcm(tampered, key, enc.nonceHex));
});

test('KPRA .vault archive packs and restores via BOTH passphrase and Emergency Recovery Key', () => {
  const payload = new TextEncoder().encode(JSON.stringify({ docs: 42, vault: 'Keepora' }));
  const passphrase = 'correct-horse-battery-staple!';
  const recoveryKey = generateRecoveryKey();

  const archive = packKeeporaVaultArchive({
    payloadBytes: payload,
    passphrase,
    recoveryKey,
    docCount: 42,
    fileCount: 51,
    kdfParamsOverride: FAST_TEST_KDF,
  });

  // 1. Header inspectable without passphrase; magic matches KPRA
  const info = inspectKeeporaVaultArchive(archive);
  assert.equal(info.header.magic, 'KPRA');
  assert.equal(info.header.docCount, 42);
  assert.equal(info.header.fileCount, 51);

  // 2. Restore with passphrase
  const byPass = unpackKeeporaVaultArchive(archive, { passphrase });
  assert.deepEqual(byPass.payloadBytes, payload);

  // 3. Restore with Emergency Recovery Key (even formatted lowercase/no dashes!)
  const byRec = unpackKeeporaVaultArchive(archive, { recoveryKey: recoveryKey.toLowerCase().replace(/-/g, '') });
  assert.deepEqual(byRec.payloadBytes, payload);

  // 4. Rejects wrong passphrase
  assert.throws(() => unpackKeeporaVaultArchive(archive, { passphrase: 'wrong-password' }));

  // 5. Rejects corrupted/truncated archive via SHA-256 footer
  const corrupted = new Uint8Array(archive);
  corrupted[corrupted.length - 50] ^= 0x01;
  assert.throws(() => inspectKeeporaVaultArchive(corrupted), /checksum mismatch/);
});
