import * as ExpoCrypto from 'expo-crypto';

/**
 * Polyfills `globalThis.crypto.getRandomValues` on React Native / Hermes using
 * expo-crypto's native OS CSPRNG (SecRandomCopyBytes on iOS, SecureRandom on Android).
 *
 * Must be imported before UUIDv7, Recovery Key generation, or @noble/ciphers calls.
 */
if (typeof globalThis.crypto !== 'object' || globalThis.crypto === null) {
  (globalThis as unknown as { crypto: Record<string, unknown> }).crypto = {};
}

if (typeof globalThis.crypto.getRandomValues !== 'function') {
  (globalThis.crypto as { getRandomValues: typeof ExpoCrypto.getRandomValues }).getRandomValues = (
    typedArray
  ) => ExpoCrypto.getRandomValues(typedArray);
}
