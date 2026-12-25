/**
 * Minimal, dependency-free UUIDv7 generator (RFC 9562).
 * Time-ordered IDs prevent collisions during offline `.vault` merges
 * and future Phase 3 multi-device sync while improving SQLite B-tree locality.
 */
function getRandomBytes(count: number): Uint8Array {
  const bytes = new Uint8Array(count);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
    return bytes;
  }
  throw new Error('Secure random generator (crypto.getRandomValues) is unavailable.');
}

export function uuidv7(nowMs: number = Date.now()): string {
  const bytes = getRandomBytes(16);
  const ts = BigInt(nowMs);

  // 48-bit big-endian Unix timestamp in milliseconds
  bytes[0] = Number((ts >> 40n) & 0xffn);
  bytes[1] = Number((ts >> 32n) & 0xffn);
  bytes[2] = Number((ts >> 24n) & 0xffn);
  bytes[3] = Number((ts >> 16n) & 0xffn);
  bytes[4] = Number((ts >> 8n) & 0xffn);
  bytes[5] = Number(ts & 0xffn);

  // Version 7 (0111xxxx)
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  // Variant 10xxxxxx
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Generates a human-friendly Base32 Emergency Recovery Key
 * grouped in 4-character blocks: KPRA-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX
 * (32 random chars from Crockford-like alphabet excluding 0/O/1/I).
 */
const RECOVERY_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function generateRecoveryKey(): string {
  const bytes = getRandomBytes(28);
  let raw = '';
  for (let i = 0; i < 28; i++) {
    raw += RECOVERY_ALPHABET[bytes[i] % RECOVERY_ALPHABET.length];
  }
  const chunks = raw.match(/.{1,4}/g) ?? [];
  return `KPRA-${chunks.join('-')}`;
}

export function normalizeRecoveryKey(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}
