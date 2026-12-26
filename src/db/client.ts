import * as SQLite from 'expo-sqlite';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import { SYSTEM_CATEGORIES } from '../constants/brand';
import { getOrCreateDbMasterKey } from '../crypto/keyManager';
import { SCHEMA_DDL_SQL } from './ddl';
import * as schema from './schema';

const DB_FILE_NAME = 'keepora_vault.db';

export interface OpenedVaultDb {
  raw: SQLite.SQLiteDatabase;
  db: ReturnType<typeof drizzle<typeof schema>>;
  cipherVersion: string;
}

let cachedInstance: OpenedVaultDb | null = null;

/**
 * Opens Keepora's SQLCipher-encrypted database and enforces encryption verification.
 *
 * CRITICAL SECURITY GUARD:
 * If the binary was accidentally built without `useSQLCipher: true` (e.g., inside Expo Go),
 * SQLite silently ignores `PRAGMA key` and stores plaintext. We MUST assert `PRAGMA cipher_version`
 * returns a non-empty string before creating tables or writing any personal data.
 */
export async function openEncryptedVaultDb(options?: {
  allowUnencryptedDevFallback?: boolean;
}): Promise<OpenedVaultDb> {
  if (cachedInstance) return cachedInstance;

  const raw = await SQLite.openDatabaseAsync(DB_FILE_NAME);

  // Verify SQLCipher is actually compiled into this binary
  let cipherVersion = '';
  try {
    const cipherRow = await raw.getFirstAsync<{ cipher_version?: string }>('PRAGMA cipher_version;');
    cipherVersion = cipherRow?.cipher_version ?? '';
  } catch {
    cipherVersion = '';
  }

  if (!cipherVersion) {
    if (!options?.allowUnencryptedDevFallback) {
      await raw.closeAsync();
      throw new Error(
        'Keepora Security Error: SQLCipher is unavailable in this runtime. ' +
          'Build a native Expo Dev Client with useSQLCipher: true instead of Expo Go.'
      );
    }
  } else {
    const hexKey = await getOrCreateDbMasterKey();
    // Raw 256-bit key syntax supported by SQLCipher 4
    await raw.execAsync(`PRAGMA key = "x'${hexKey}'";`);
    // Verify key unlocks cleanly
    await raw.getFirstAsync('SELECT count(*) as c FROM sqlite_master;');
  }

  await raw.execAsync(SCHEMA_DDL_SQL);
  await seedSystemCategories(raw);

  const db = drizzle(raw, { schema });
  cachedInstance = {
    raw,
    db,
    cipherVersion: cipherVersion || 'UNENCRYPTED_DEV_FALLBACK',
  };
  return cachedInstance;
}

async function seedSystemCategories(raw: SQLite.SQLiteDatabase): Promise<void> {
  const now = Date.now();
  for (const cat of SYSTEM_CATEGORIES) {
    await raw.runAsync(
      `INSERT OR IGNORE INTO categories (id, name, icon, color_token, is_system, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?);`,
      cat.id,
      cat.name,
      cat.icon,
      cat.colorToken,
      cat.sortOrder,
      now,
      now
    );
  }
}

export async function closeVaultDb(): Promise<void> {
  if (!cachedInstance) return;
  await cachedInstance.raw.closeAsync();
  cachedInstance = null;
}
