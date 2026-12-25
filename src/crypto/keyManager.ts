import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import { bytesToHex } from '@noble/hashes/utils.js';
import { uuidv7 } from '../utils/id';

const KEY_DB_MASTER = 'com.keepora.vault.db_master_key.v1';
const KEY_FILE_KEK = 'com.keepora.vault.file_kek.v1';
const KEY_DEVICE_ID = 'com.keepora.vault.device_id.v1';

/**
 * Hardware-backed Keychain / Keystore options.
 * AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY guarantees:
 * 1. Background reminder actions can read keys after device unlock post-reboot.
 * 2. Keys are NEVER copied into iCloud Keychain or OS device backups — preventing orphaned keys.
 */
const SECURE_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

async function generate256BitHexKey(): Promise<string> {
  const bytes = await Crypto.getRandomBytesAsync(32);
  return bytesToHex(bytes);
}

export async function getOrCreateDbMasterKey(): Promise<string> {
  const existing = await SecureStore.getItemAsync(KEY_DB_MASTER, SECURE_STORE_OPTIONS);
  if (existing && existing.length === 64) {
    return existing;
  }
  const fresh = await generate256BitHexKey();
  await SecureStore.setItemAsync(KEY_DB_MASTER, fresh, SECURE_STORE_OPTIONS);
  return fresh;
}

export async function getOrCreateFileKekHex(): Promise<string> {
  const existing = await SecureStore.getItemAsync(KEY_FILE_KEK, SECURE_STORE_OPTIONS);
  if (existing && existing.length === 64) {
    return existing;
  }
  const fresh = await generate256BitHexKey();
  await SecureStore.setItemAsync(KEY_FILE_KEK, fresh, SECURE_STORE_OPTIONS);
  return fresh;
}

export async function getOrCreateDeviceId(): Promise<string> {
  const existing = await SecureStore.getItemAsync(KEY_DEVICE_ID, SECURE_STORE_OPTIONS);
  if (existing) return existing;
  const fresh = uuidv7();
  await SecureStore.setItemAsync(KEY_DEVICE_ID, fresh, SECURE_STORE_OPTIONS);
  return fresh;
}

/**
 * Replaces device-local keys during a "Replace Vault" restore or permanent DPDP wipe.
 */
export async function wipeLocalDeviceKeys(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(KEY_DB_MASTER, SECURE_STORE_OPTIONS),
    SecureStore.deleteItemAsync(KEY_FILE_KEK, SECURE_STORE_OPTIONS),
  ]);
}
