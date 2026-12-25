import { gcm } from '@noble/ciphers/aes.js';
import { argon2id } from '@noble/hashes/argon2.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { APP_BRAND } from '../constants/brand';
import { normalizeRecoveryKey } from '../utils/id';

const TEXT_ENC = new TextEncoder();
const TEXT_DEC = new TextDecoder();

export const ARGON2_DEFAULT_PARAMS = {
  m: 65536, // 64 MiB
  t: 3, // 3 iterations
  p: 1, // single lane for mobile determinism
  dkLen: 32,
} as const;

export interface WrappedKeySlot {
  nonceHex: string;
  ciphertextHex: string; // Includes 16-byte GCM tag appended by @noble/ciphers
}

export interface KeeporaVaultHeader {
  magic: 'KPRA';
  formatVersion: number;
  createdAt: number;
  appVersion: string;
  docCount: number;
  fileCount: number;
  kdf: 'argon2id';
  kdfParams: {
    m: number;
    t: number;
    p: number;
    saltHex: string;
  };
  wrappedVbkPass: WrappedKeySlot;
  wrappedVbkRecovery: WrappedKeySlot;
}

export interface EncryptedBlobResult {
  nonceHex: string;
  ciphertextWithTag: Uint8Array;
  sha256Plain: string;
  sha256Cipher: string;
}

function randomBytes(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(buf);
    return buf;
  }
  throw new Error('Secure CSPRNG unavailable.');
}

export function sha256Hex(bytes: Uint8Array): string {
  return bytesToHex(sha256(bytes));
}

export function generateRandomKey256(): Uint8Array {
  return randomBytes(32);
}

/**
 * Encrypts raw bytes with AES-256-GCM (random 96-bit nonce, optional AAD).
 */
export function encryptAesGcm(
  plaintext: Uint8Array,
  key32: Uint8Array,
  aad?: Uint8Array
): EncryptedBlobResult {
  const nonce = randomBytes(12);
  const cipher = gcm(key32, nonce, aad);
  const ciphertextWithTag = cipher.encrypt(plaintext);
  return {
    nonceHex: bytesToHex(nonce),
    ciphertextWithTag,
    sha256Plain: sha256Hex(plaintext),
    sha256Cipher: sha256Hex(ciphertextWithTag),
  };
}

/**
 * Decrypts AES-256-GCM payload and verifies authenticity tag & optional AAD.
 */
export function decryptAesGcm(
  ciphertextWithTag: Uint8Array,
  key32: Uint8Array,
  nonceHex: string,
  aad?: Uint8Array
): Uint8Array {
  const nonce = hexToBytes(nonceHex);
  const cipher = gcm(key32, nonce, aad);
  return cipher.decrypt(ciphertextWithTag);
}

export function wrapKeySlot(keyToWrap: Uint8Array, wrappingKey: Uint8Array, aadText: string): WrappedKeySlot {
  const nonce = randomBytes(12);
  const cipher = gcm(wrappingKey, nonce, TEXT_ENC.encode(aadText));
  const ciphertext = cipher.encrypt(keyToWrap);
  return { nonceHex: bytesToHex(nonce), ciphertextHex: bytesToHex(ciphertext) };
}

export function unwrapKeySlot(slot: WrappedKeySlot, wrappingKey: Uint8Array, aadText: string): Uint8Array {
  const cipher = gcm(wrappingKey, hexToBytes(slot.nonceHex), TEXT_ENC.encode(aadText));
  return cipher.decrypt(hexToBytes(slot.ciphertextHex));
}

export function derivePassphraseKek(
  passphrase: string,
  saltHex: string,
  params: { m: number; t: number; p: number } = ARGON2_DEFAULT_PARAMS
): Uint8Array {
  return argon2id(TEXT_ENC.encode(passphrase), hexToBytes(saltHex), {
    m: params.m,
    t: params.t,
    p: params.p,
    dkLen: 32,
  });
}

export function deriveRecoveryKek(recoveryKey: string, saltHex: string): Uint8Array {
  const normalized = normalizeRecoveryKey(recoveryKey);
  if (normalized.length < 24) {
    throw new Error('Recovery key is too short.');
  }
  return hkdf(
    sha256,
    TEXT_ENC.encode(normalized),
    hexToBytes(saltHex),
    TEXT_ENC.encode('keepora-vault-recovery-v1'),
    32
  );
}

/**
 * Packs a portable Keepora `.vault` encrypted archive:
 * [4B magic "KPRA"] [2B version] [4B headerLen BE] [JSON header] [AES-256-GCM payload] [32B SHA-256 footer]
 */
export function packKeeporaVaultArchive(params: {
  payloadBytes: Uint8Array;
  passphrase: string;
  recoveryKey: string;
  docCount: number;
  fileCount: number;
  appVersion?: string;
  kdfParamsOverride?: { m: number; t: number; p: number }; // Used only in fast unit tests
}): Uint8Array {
  const saltHex = bytesToHex(randomBytes(16));
  const kdfParams = params.kdfParamsOverride ?? {
    m: ARGON2_DEFAULT_PARAMS.m,
    t: ARGON2_DEFAULT_PARAMS.t,
    p: ARGON2_DEFAULT_PARAMS.p,
  };

  // Envelope encryption: random VBK wrapped independently by Passphrase KEK & Recovery KEK
  const vbk = generateRandomKey256();
  const passKek = derivePassphraseKek(params.passphrase, saltHex, kdfParams);
  const recKek = deriveRecoveryKek(params.recoveryKey, saltHex);

  const wrappedVbkPass = wrapKeySlot(vbk, passKek, 'KPRA-VBK-PASS-V1');
  const wrappedVbkRecovery = wrapKeySlot(vbk, recKek, 'KPRA-VBK-RECOVERY-V1');

  const header: KeeporaVaultHeader = {
    magic: APP_BRAND.vaultMagic,
    formatVersion: APP_BRAND.vaultFormatVersion,
    createdAt: Date.now(),
    appVersion: params.appVersion ?? '1.0.0',
    docCount: params.docCount,
    fileCount: params.fileCount,
    kdf: 'argon2id',
    kdfParams: { ...kdfParams, saltHex },
    wrappedVbkPass,
    wrappedVbkRecovery,
  };

  const headerBytes = TEXT_ENC.encode(JSON.stringify(header));
  const payloadNonce = randomBytes(12);
  const encryptedPayload = gcm(vbk, payloadNonce, headerBytes).encrypt(params.payloadBytes);

  // Build frame: 4 (magic) + 2 (ver) + 4 (hdrLen) + hdr + 12 (nonce) + encPayload + 32 (sha256)
  const bodyLen = 4 + 2 + 4 + headerBytes.length + 12 + encryptedPayload.length;
  const archive = new Uint8Array(bodyLen + 32);
  const view = new DataView(archive.buffer);

  archive.set(TEXT_ENC.encode(APP_BRAND.vaultMagic), 0);
  view.setUint16(4, APP_BRAND.vaultFormatVersion, false);
  view.setUint32(6, headerBytes.length, false);
  archive.set(headerBytes, 10);
  archive.set(payloadNonce, 10 + headerBytes.length);
  archive.set(encryptedPayload, 10 + headerBytes.length + 12);

  // Footer integrity hash over entire body (detects truncated/corrupted downloads pre-decrypt)
  const footerHash = sha256(archive.subarray(0, bodyLen));
  archive.set(footerHash, bodyLen);

  return archive;
}

/**
 * Inspects & verifies archive integrity without decrypting payload (fast preview in S21 Import screen).
 */
export function inspectKeeporaVaultArchive(archive: Uint8Array): {
  header: KeeporaVaultHeader;
  headerBytes: Uint8Array;
  payloadNonceHex: string;
  encryptedPayload: Uint8Array;
} {
  if (archive.length < 4 + 2 + 4 + 12 + 16 + 32) {
    throw new Error('Invalid Keepora .vault file: archive is truncated.');
  }

  const magic = TEXT_DEC.decode(archive.subarray(0, 4));
  if (magic !== APP_BRAND.vaultMagic) {
    throw new Error(`Invalid archive magic header: expected "${APP_BRAND.vaultMagic}", got "${magic}".`);
  }

  const bodyLen = archive.length - 32;
  const expectedFooter = bytesToHex(archive.subarray(bodyLen));
  const actualFooter = sha256Hex(archive.subarray(0, bodyLen));
  if (expectedFooter !== actualFooter) {
    throw new Error('Keepora .vault file is corrupted (integrity checksum mismatch).');
  }

  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const headerLen = view.getUint32(6, false);
  if (10 + headerLen + 12 >= bodyLen) {
    throw new Error('Invalid Keepora .vault header length.');
  }

  const headerBytes = archive.subarray(10, 10 + headerLen);
  const header = JSON.parse(TEXT_DEC.decode(headerBytes)) as KeeporaVaultHeader;
  const payloadNonceHex = bytesToHex(archive.subarray(10 + headerLen, 10 + headerLen + 12));
  const encryptedPayload = archive.subarray(10 + headerLen + 12, bodyLen);

  return { header, headerBytes, payloadNonceHex, encryptedPayload };
}

/**
 * Unpacks a `.vault` archive using EITHER the user's passphrase OR their Emergency Recovery Key.
 */
export function unpackKeeporaVaultArchive(
  archive: Uint8Array,
  credential: { passphrase: string } | { recoveryKey: string }
): { header: KeeporaVaultHeader; payloadBytes: Uint8Array } {
  const { header, headerBytes, payloadNonceHex, encryptedPayload } = inspectKeeporaVaultArchive(archive);

  let vbk: Uint8Array;
  try {
    if ('passphrase' in credential) {
      const passKek = derivePassphraseKek(credential.passphrase, header.kdfParams.saltHex, header.kdfParams);
      vbk = unwrapKeySlot(header.wrappedVbkPass, passKek, 'KPRA-VBK-PASS-V1');
    } else {
      const recKek = deriveRecoveryKek(credential.recoveryKey, header.kdfParams.saltHex);
      vbk = unwrapKeySlot(header.wrappedVbkRecovery, recKek, 'KPRA-VBK-RECOVERY-V1');
    }
  } catch {
    throw new Error(
      'passphrase' in credential
        ? 'Incorrect vault passphrase. You can also try your Emergency Recovery Key.'
        : 'Invalid Emergency Recovery Key for this archive.'
    );
  }

  const payloadBytes = decryptAesGcm(encryptedPayload, vbk, payloadNonceHex, headerBytes);
  return { header, payloadBytes };
}
