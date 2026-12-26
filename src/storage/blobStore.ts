import { Directory, File, Paths } from 'expo-file-system';
import { hexToBytes, bytesToHex } from '@noble/hashes/utils.js';
import {
  decryptAesGcm,
  encryptAesGcm,
  generateRandomKey256,
  unwrapKeySlot,
  wrapKeySlot,
} from '../crypto/envelope';
import { getOrCreateFileKekHex } from '../crypto/keyManager';
import { buildSafeTempFilename } from '../utils/files';
import { uuidv7 } from '../utils/id';

const VAULT_DIR_NAME = 'keepora_vault';
const BLOBS_DIR_NAME = 'blobs';
const EPHEMERAL_DIR_NAME = 'keepora_ephemeral';

export interface StoredEncryptedBlob {
  fileId: string;
  relativePath: string; // e.g., 'keepora_vault/blobs/<uuid>.enc'
  byteSize: number;
  fileKeyWrap: string; // JSON-serialized WrappedKeySlot
  cipherNonce: string;
  cipherTag: string; // Included in AES-GCM ciphertext suffix; stored empty for forward-compat
  sha256Plain: string;
  sha256Cipher: string;
}

function getBlobsDir(): Directory {
  return new Directory(Paths.document, VAULT_DIR_NAME, BLOBS_DIR_NAME);
}

function getEphemeralDir(): Directory {
  return new Directory(Paths.cache, EPHEMERAL_DIR_NAME);
}

function ensureDir(dir: Directory): void {
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
}

export async function readLocalFileKek(): Promise<Uint8Array> {
  const hex = await getOrCreateFileKekHex();
  return hexToBytes(hex);
}

/**
 * Encrypts plaintext bytes using a fresh 256-bit per-file DEK (envelope encryption),
 * writes ciphertext atomically to app-private storage, and returns metadata for `document_files`.
 */
export async function encryptAndStoreBlob(
  plaintext: Uint8Array,
  explicitFileId?: string
): Promise<StoredEncryptedBlob> {
  const fileId = explicitFileId ?? uuidv7();
  const dir = getBlobsDir();
  ensureDir(dir);

  const fileKek = await readLocalFileKek();
  const fileDek = generateRandomKey256();
  const enc = encryptAesGcm(plaintext, fileDek);
  const wrappedDek = wrapKeySlot(fileDek, fileKek, `KPRA-FILE-DEK:${fileId}`);

  const relativePath = `${VAULT_DIR_NAME}/${BLOBS_DIR_NAME}/${fileId}.enc`;
  const tmpFile = new File(dir, `${fileId}.enc.tmp`);
  const targetFile = new File(dir, `${fileId}.enc`);

  tmpFile.create({ intermediates: true, overwrite: true });
  await tmpFile.write(enc.ciphertextWithTag);
  await tmpFile.move(targetFile);

  // Extract 16-byte GCM authentication tag suffix for explicit DB audit column
  const tagHex = bytesToHex(enc.ciphertextWithTag.subarray(enc.ciphertextWithTag.length - 16));

  return {
    fileId,
    relativePath,
    byteSize: plaintext.byteLength,
    fileKeyWrap: JSON.stringify(wrappedDek),
    cipherNonce: enc.nonceHex,
    cipherTag: tagHex,
    sha256Plain: enc.sha256Plain,
    sha256Cipher: enc.sha256Cipher,
  };
}

/**
 * Reads an existing raw file URI (e.g., from DocumentPicker / ImagePicker),
 * encrypts it into Keepora's private vault blob directory, and returns DB metadata.
 */
export async function encryptAndStoreFromUri(sourceUri: string): Promise<StoredEncryptedBlob> {
  const srcFile = new File(sourceUri);
  const rawBytes = await srcFile.bytes();
  return encryptAndStoreBlob(rawBytes);
}

/**
 * Reads & decrypts a vault blob into RAM. Never writes plaintext to disk.
 */
export async function readDecryptedBlob(params: {
  fileId: string;
  relativePath: string;
  fileKeyWrap: string;
  cipherNonce: string;
}): Promise<Uint8Array> {
  const blobFile = new File(Paths.document, params.relativePath);
  if (!blobFile.exists) {
    throw new Error('Encrypted vault file is missing from device storage.');
  }
  const ciphertext = await blobFile.bytes();
  const fileKek = await readLocalFileKek();
  const wrappedSlot = JSON.parse(params.fileKeyWrap);
  const fileDek = unwrapKeySlot(wrappedSlot, fileKek, `KPRA-FILE-DEK:${params.fileId}`);
  return decryptAesGcm(ciphertext, fileDek, params.cipherNonce);
}

/**
 * Reads the raw encrypted bytes (ciphertext only) for zero-knowledge backup packing.
 */
export async function readRawEncryptedBlob(relativePath: string): Promise<Uint8Array | null> {
  const blobFile = new File(Paths.document, relativePath);
  if (!blobFile.exists) return null;
  return blobFile.bytes();
}

/**
 * Unwraps a file DEK with the local File KEK (used during `.vault` export to re-wrap under VBK).
 */
export async function unwrapLocalFileDek(fileId: string, fileKeyWrap: string): Promise<Uint8Array> {
  const fileKek = await readLocalFileKek();
  return unwrapKeySlot(JSON.parse(fileKeyWrap), fileKek, `KPRA-FILE-DEK:${fileId}`);
}

/**
 * Writes raw encrypted bytes directly (e.g., after restoring from `.vault` archive)
 * with DEK re-wrapped under this device's local File KEK.
 */
export async function writeRestoredEncryptedBlob(params: {
  fileId: string;
  ciphertextWithTag: Uint8Array;
  fileDek: Uint8Array;
}): Promise<{ relativePath: string; fileKeyWrap: string }> {
  const dir = getBlobsDir();
  ensureDir(dir);

  const fileKek = await readLocalFileKek();
  const wrappedDek = wrapKeySlot(params.fileDek, fileKek, `KPRA-FILE-DEK:${params.fileId}`);
  const relativePath = `${VAULT_DIR_NAME}/${BLOBS_DIR_NAME}/${params.fileId}.enc`;
  const targetFile = new File(dir, `${params.fileId}.enc`);
  targetFile.create({ intermediates: true, overwrite: true });
  await targetFile.write(params.ciphertextWithTag);

  return {
    relativePath,
    fileKeyWrap: JSON.stringify(wrappedDek),
  };
}

/**
 * Deletes an encrypted blob permanently (used when purging from 30-day Trash).
 */
export function deleteEncryptedBlob(relativePath: string): void {
  const blobFile = new File(Paths.document, relativePath);
  if (blobFile.exists) {
    blobFile.delete();
  }
}

/**
 * Writes a decrypted copy strictly into ephemeral cache for native QuickLook preview or Share Sheet.
 * Caller should invoke `wipeEphemeralCache()` on return; RootLayout also sweeps it on launch/background.
 */
export async function writeEphemeralPlaintextFile(params: {
  filename: string;
  mimeType?: string | null;
  bytes: Uint8Array;
}): Promise<File> {
  const dir = getEphemeralDir();
  ensureDir(dir);
  const safeName = buildSafeTempFilename(params.filename, params.mimeType);
  const tempFile = new File(dir, `${Date.now()}_${safeName}`);
  tempFile.create({ intermediates: true, overwrite: true });
  await tempFile.write(params.bytes);
  return tempFile;
}

/**
 * Deletes all decrypted temporary preview/share files so plaintext never lingers in cache.
 */
export function wipeEphemeralCache(): void {
  try {
    const dir = getEphemeralDir();
    if (dir.exists) {
      dir.delete();
    }
  } catch {
    // Best-effort sweep; never crash app startup on cache cleanup
  }
}

/**
 * Computes total on-device encrypted vault disk usage in bytes.
 */
export function getVaultStorageUsageBytes(files: Array<{ relativePath: string }>): number {
  let total = 0;
  for (const f of files) {
    const file = new File(Paths.document, f.relativePath);
    if (file.exists) {
      total += file.size;
    }
  }
  return total;
}

export async function sha256OfUri(uri: string): Promise<string> {
  const file = new File(uri);
  return file.digest('SHA-256');
}
