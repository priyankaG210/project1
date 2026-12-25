import type { SQLiteDatabase } from 'expo-sqlite';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import {
  inspectKeeporaVaultArchive,
  KeeporaVaultHeader,
  packKeeporaVaultArchive,
  unpackKeeporaVaultArchive,
} from '../crypto/envelope';
import {
  readRawEncryptedBlob,
  unwrapLocalFileDek,
  writeRestoredEncryptedBlob,
} from './blobStore';
import {
  base64ToUint8,
  decodeVaultPayload,
  encodeVaultPayload,
  uint8ToBase64,
  VaultBackupBlobEntry,
  VaultBackupPayload,
} from './vaultPayload';
import { APP_BRAND } from '../constants/brand';

const BACKUP_TABLES = [
  'categories',
  'folders',
  'documents',
  'document_files',
  'document_extractions',
  'tags',
  'document_tags',
  'assets',
  'document_assets',
  'asset_warranties',
  'asset_service_logs',
  'reminders',
  'app_settings',
] as const;

export interface ExportVaultResult {
  archiveFileUri: string;
  filename: string;
  byteSize: number;
  docCount: number;
  fileCount: number;
}

export interface RestoreVaultResult {
  mode: 'merge' | 'replace';
  restoredDocs: number;
  restoredBlobs: number;
  restoredAssets: number;
  restoredReminders: number;
}

async function dumpTable(db: SQLiteDatabase, table: string): Promise<Array<Record<string, unknown>>> {
  return db.getAllAsync<Record<string, unknown>>(`SELECT * FROM ${table}`);
}

async function upsertRow(db: SQLiteDatabase, table: string, row: Record<string, unknown>): Promise<void> {
  const cols = Object.keys(row);
  if (cols.length === 0) return;
  const placeholders = cols.map(() => '?').join(', ');
  const values = cols.map((c) => row[c] as string | number | null);
  await db.runAsync(
    `INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`,
    ...values
  );
}

/**
 * Exports all SQLCipher tables + raw encrypted `.enc` blobs into a single portable,
 * zero-knowledge `.vault` archive (magic: KPRA), protected by BOTH passphrase & Recovery Key.
 */
export async function exportEncryptedVaultArchive(
  db: SQLiteDatabase,
  params: { passphrase: string; recoveryKey: string; shareAfterCreate?: boolean }
): Promise<ExportVaultResult> {
  if (params.passphrase.length < 8) {
    throw new Error('Passphrase must be at least 8 characters long.');
  }

  const tables = {} as VaultBackupPayload['tables'];
  for (const name of BACKUP_TABLES) {
    tables[name] = await dumpTable(db, name);
  }

  const blobs: VaultBackupBlobEntry[] = [];
  for (const row of tables.document_files) {
    const fileId = String(row.id);
    const relativePath = String(row.relative_path);
    const fileKeyWrap = String(row.file_key_wrap);
    const ciphertext = await readRawEncryptedBlob(relativePath);
    if (!ciphertext) continue;

    const fileDek = await unwrapLocalFileDek(fileId, fileKeyWrap);
    blobs.push({
      fileId,
      originalName: String(row.original_name),
      mimeType: String(row.mime_type),
      byteSize: Number(row.byte_size),
      pageCount: Number(row.page_count ?? 1),
      wasPwdLocked: Number(row.was_pwd_locked ?? 0),
      storedUnlocked: Number(row.stored_unlocked ?? 1),
      cipherNonce: String(row.cipher_nonce),
      cipherTag: String(row.cipher_tag),
      sha256Plain: String(row.sha256_plain),
      sha256Cipher: String(row.sha256_cipher),
      fileDekB64: uint8ToBase64(fileDek),
      ciphertextB64: uint8ToBase64(ciphertext),
    });
  }

  const payloadBytes = encodeVaultPayload({
    schemaVersion: 1,
    exportedAt: Date.now(),
    tables,
    blobs,
  });

  const activeDocCount = tables.documents.filter((d) => !d.deleted_at).length;
  const archiveBytes = packKeeporaVaultArchive({
    payloadBytes,
    passphrase: params.passphrase,
    recoveryKey: params.recoveryKey,
    docCount: activeDocCount,
    fileCount: blobs.length,
  });

  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `keepora_${stamp}${APP_BRAND.vaultExtension}`;
  const outFile = new File(Paths.cache, filename);
  outFile.create({ intermediates: true, overwrite: true });
  await outFile.write(archiveBytes);

  if (params.shareAfterCreate && (await Sharing.isAvailableAsync())) {
    await Sharing.shareAsync(outFile.uri, {
      mimeType: 'application/octet-stream',
      dialogTitle: 'Save Encrypted Keepora Vault (.vault)',
    });
  }

  return {
    archiveFileUri: outFile.uri,
    filename,
    byteSize: archiveBytes.byteLength,
    docCount: activeDocCount,
    fileCount: blobs.length,
  };
}

/**
 * Peeks archive manifest header without needing passphrase (for Import preview screen).
 */
export async function inspectVaultArchiveFile(uri: string): Promise<KeeporaVaultHeader> {
  const file = new File(uri);
  const bytes = await file.bytes();
  return inspectKeeporaVaultArchive(bytes).header;
}

/**
 * Restores a `.vault` archive using EITHER passphrase OR Emergency Recovery Key.
 * Re-wraps every restored file DEK under this device's hardware-bound File KEK
 * and rebuilds the encrypted FTS5 search index inside a single transaction.
 */
export async function restoreEncryptedVaultArchive(
  db: SQLiteDatabase,
  params: {
    archiveUri: string;
    credential: { passphrase: string } | { recoveryKey: string };
    mode: 'merge' | 'replace';
  }
): Promise<RestoreVaultResult> {
  const file = new File(params.archiveUri);
  const archiveBytes = await file.bytes();
  const { payloadBytes } = unpackKeeporaVaultArchive(archiveBytes, params.credential);
  const payload = decodeVaultPayload(payloadBytes);

  // Re-wrap and persist blobs first so DB references remain valid
  const blobPathMap = new Map<string, { relativePath: string; fileKeyWrap: string }>();
  for (const blob of payload.blobs) {
    const res = await writeRestoredEncryptedBlob({
      fileId: blob.fileId,
      ciphertextWithTag: base64ToUint8(blob.ciphertextB64),
      fileDek: base64ToUint8(blob.fileDekB64),
    });
    blobPathMap.set(blob.fileId, res);
  }

  await db.withTransactionAsync(async () => {
    if (params.mode === 'replace') {
      // Clear tables in FK-safe reverse order
      for (const table of [...BACKUP_TABLES].reverse()) {
        if (table === 'categories') continue;
        await db.runAsync(`DELETE FROM ${table}`);
      }
      await db.runAsync(`DELETE FROM docs_fts`);
    }

    for (const table of BACKUP_TABLES) {
      const rows = payload.tables[table] ?? [];
      for (const row of rows) {
        if (table === 'document_files') {
          const mapped = blobPathMap.get(String(row.id));
          if (mapped) {
            row.relative_path = mapped.relativePath;
            row.file_key_wrap = mapped.fileKeyWrap;
          }
        }
        await upsertRow(db, table, row);
      }
    }

    // Rebuild encrypted FTS5 index for all active documents
    await db.runAsync(`DELETE FROM docs_fts`);
    await db.runAsync(
      `INSERT INTO docs_fts (document_id, title, merchant, doc_number, tax_id, notes, tags_text, raw_ocr_text)
       SELECT d.id, d.title, COALESCE(d.merchant,''), COALESCE(d.doc_number,''), COALESCE(d.tax_id,''),
              COALESCE(d.notes,''), '', COALESCE(e.raw_text,'')
       FROM documents d
       LEFT JOIN document_extractions e ON e.document_id = d.id
       WHERE d.deleted_at IS NULL`
    );
  });

  return {
    mode: params.mode,
    restoredDocs: payload.tables.documents.filter((d) => !d.deleted_at).length,
    restoredBlobs: payload.blobs.length,
    restoredAssets: payload.tables.assets.filter((a) => !a.deleted_at).length,
    restoredReminders: payload.tables.reminders.filter((r) => !r.deleted_at).length,
  };
}
