/**
 * Pure JSON payload serialization & encoding helpers for Keepora `.vault` (KPRA) archives.
 * Decoupled from expo-file-system so backup/restore round-trips can be unit-tested in Node.
 */
export interface VaultBackupBlobEntry {
  fileId: string;
  originalName: string;
  mimeType: string;
  byteSize: number;
  pageCount: number;
  wasPwdLocked: number;
  storedUnlocked: number;
  cipherNonce: string;
  cipherTag: string;
  sha256Plain: string;
  sha256Cipher: string;
  fileDekB64: string; // Unwrapped DEK protected inside outer AES-256-GCM .vault payload (VBK!)
  ciphertextB64: string; // Raw .enc ciphertext bytes copied verbatim
}

export interface VaultBackupPayload {
  schemaVersion: 1;
  exportedAt: number;
  tables: {
    categories: Array<Record<string, unknown>>;
    folders: Array<Record<string, unknown>>;
    documents: Array<Record<string, unknown>>;
    document_files: Array<Record<string, unknown>>;
    document_extractions: Array<Record<string, unknown>>;
    tags: Array<Record<string, unknown>>;
    document_tags: Array<Record<string, unknown>>;
    assets: Array<Record<string, unknown>>;
    document_assets: Array<Record<string, unknown>>;
    asset_warranties: Array<Record<string, unknown>>;
    asset_service_logs: Array<Record<string, unknown>>;
    reminders: Array<Record<string, unknown>>;
    app_settings: Array<Record<string, unknown>>;
  };
  blobs: VaultBackupBlobEntry[];
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof globalThis.btoa === 'function') {
    const CHUNK = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += CHUNK) {
      binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
    }
    return globalThis.btoa(binary);
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    out += B64_CHARS[(triple >> 18) & 63];
    out += B64_CHARS[(triple >> 12) & 63];
    out += i + 1 < bytes.length ? B64_CHARS[(triple >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? B64_CHARS[triple & 63] : '=';
  }
  return out;
}

export function base64ToUint8(b64: string): Uint8Array {
  if (typeof globalThis.atob === 'function') {
    const binary = globalThis.atob(b64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }
  const clean = b64.replace(/[\r\n\s]/g, '');
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((clean.length * 3) / 4 - pad);
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (B64_CHARS.indexOf(clean[i]) << 18) |
      (B64_CHARS.indexOf(clean[i + 1]) << 12) |
      ((clean[i + 2] === '=' ? 0 : B64_CHARS.indexOf(clean[i + 2])) << 6) |
      (clean[i + 3] === '=' ? 0 : B64_CHARS.indexOf(clean[i + 3]));
    if (p < out.length) out[p++] = (n >> 16) & 255;
    if (p < out.length) out[p++] = (n >> 8) & 255;
    if (p < out.length) out[p++] = n & 255;
  }
  return out;
}

export function encodeVaultPayload(payload: VaultBackupPayload): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(payload));
}

export function decodeVaultPayload(bytes: Uint8Array): VaultBackupPayload {
  const parsed = JSON.parse(new TextDecoder().decode(bytes)) as VaultBackupPayload;
  if (parsed.schemaVersion !== 1 || !parsed.tables || !Array.isArray(parsed.blobs)) {
    throw new Error('Unsupported or malformed Keepora backup payload.');
  }
  return parsed;
}
