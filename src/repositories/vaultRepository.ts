import type { SQLiteDatabase } from 'expo-sqlite';
import { CurrencyCode, DocumentType, ReminderType } from '../constants/brand';
import { uuidv7 } from '../utils/id';
import { computeFireAt, ReminderStatus } from '../reminders/engine';

export interface DocumentRow {
  id: string;
  category_id: string;
  folder_id: string | null;
  doc_type: DocumentType;
  title: string;
  merchant: string | null;
  doc_number: string | null;
  doc_date: number | null;
  expiry_date: number | null;
  amount_minor: number | null;
  tax_minor: number | null;
  tax_id: string | null;
  currency: CurrencyCode;
  billing_cycle: string | null;
  notes: string | null;
  is_verified: number;
  ocr_status: string;
  source_hash_sha256: string | null;
  perceptual_hash: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

export interface AssetRow {
  id: string;
  name: string;
  category: string;
  brand: string | null;
  model: string | null;
  serial_number: string | null;
  purchase_date: number | null;
  price_minor: number | null;
  currency: CurrencyCode;
  merchant: string | null;
  status: string;
  notes: string | null;
  active_warranty_count?: number;
  total_warranty_count?: number;
  next_warranty_end?: number | null;
  doc_count?: number;
}

export interface WarrantyRow {
  id: string;
  asset_id: string;
  document_id: string | null;
  warranty_type: string;
  component_name: string;
  start_date: number;
  end_date: number;
  provider: string | null;
  claim_contact: string | null;
  terms_notes: string | null;
}

export interface ReminderRow {
  id: string;
  title: string;
  notes: string | null;
  reminder_type: ReminderType;
  document_id: string | null;
  asset_id: string | null;
  warranty_id: string | null;
  due_at: number;
  lead_offset_days: number;
  fire_at: number;
  local_hour: number;
  local_minute: number;
  rrule: string | null;
  status: ReminderStatus;
  snoozed_until: number | null;
  os_notif_id: string | null;
  deleted_at: number | null;
}

export interface DashboardStats {
  totalDocuments: number;
  activeWarranties: number;
  expiringWarranties30d: number;
  insuranceRenewals30d: number;
  dueRemindersCount: number;
  totalAssets: number;
}

export async function getDashboardStats(db: SQLiteDatabase, nowMs = Date.now()): Promise<DashboardStats> {
  const in30Days = nowMs + 30 * 86_400_000;
  const endOfToday = new Date(nowMs);
  endOfToday.setHours(23, 59, 59, 999);

  const [docs, warranties, expWarr, insRenew, dueRem, assets] = await Promise.all([
    db.getFirstAsync<{ c: number }>('SELECT COUNT(*) as c FROM documents WHERE deleted_at IS NULL'),
    db.getFirstAsync<{ c: number }>(
      'SELECT COUNT(*) as c FROM asset_warranties WHERE deleted_at IS NULL AND end_date >= ?',
      nowMs
    ),
    db.getFirstAsync<{ c: number }>(
      'SELECT COUNT(*) as c FROM asset_warranties WHERE deleted_at IS NULL AND end_date >= ? AND end_date <= ?',
      nowMs,
      in30Days
    ),
    db.getFirstAsync<{ c: number }>(
      `SELECT COUNT(*) as c FROM documents WHERE deleted_at IS NULL AND doc_type = 'insurance'
       AND expiry_date IS NOT NULL AND expiry_date <= ?`,
      in30Days
    ),
    db.getFirstAsync<{ c: number }>(
      `SELECT COUNT(*) as c FROM reminders WHERE deleted_at IS NULL AND status IN ('active','snoozed')
       AND COALESCE(snoozed_until, fire_at) <= ?`,
      endOfToday.getTime()
    ),
    db.getFirstAsync<{ c: number }>(`SELECT COUNT(*) as c FROM assets WHERE deleted_at IS NULL AND status = 'active'`),
  ]);

  return {
    totalDocuments: docs?.c ?? 0,
    activeWarranties: warranties?.c ?? 0,
    expiringWarranties30d: expWarr?.c ?? 0,
    insuranceRenewals30d: insRenew?.c ?? 0,
    dueRemindersCount: dueRem?.c ?? 0,
    totalAssets: assets?.c ?? 0,
  };
}

export async function listDocuments(
  db: SQLiteDatabase,
  opts?: { categoryId?: string; query?: string; limit?: number }
): Promise<DocumentRow[]> {
  const limit = opts?.limit ?? 100;
  const q = opts?.query?.trim();

  if (q) {
    // Sanitize for FTS5 prefix search
    const safeTokens = q
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .map((t) => `${t}*`)
      .join(' ');

    if (safeTokens) {
      if (opts?.categoryId && opts.categoryId !== 'all') {
        return db.getAllAsync<DocumentRow>(
          `SELECT d.* FROM docs_fts f
           JOIN documents d ON d.id = f.document_id
           WHERE docs_fts MATCH ? AND d.deleted_at IS NULL AND d.category_id = ?
           ORDER BY bm25(docs_fts) LIMIT ?`,
          safeTokens,
          opts.categoryId,
          limit
        );
      }
      return db.getAllAsync<DocumentRow>(
        `SELECT d.* FROM docs_fts f
         JOIN documents d ON d.id = f.document_id
         WHERE docs_fts MATCH ? AND d.deleted_at IS NULL
         ORDER BY bm25(docs_fts) LIMIT ?`,
        safeTokens,
        limit
      );
    }
  }

  if (opts?.categoryId && opts.categoryId !== 'all') {
    return db.getAllAsync<DocumentRow>(
      `SELECT * FROM documents WHERE deleted_at IS NULL AND category_id = ?
       ORDER BY COALESCE(doc_date, created_at) DESC LIMIT ?`,
      opts.categoryId,
      limit
    );
  }

  return db.getAllAsync<DocumentRow>(
    `SELECT * FROM documents WHERE deleted_at IS NULL
     ORDER BY created_at DESC LIMIT ?`,
    limit
  );
}

export interface SaveVerifiedDocumentInput {
  deviceId: string;
  categoryId: string;
  docType: DocumentType;
  title: string;
  merchant?: string | null;
  docNumber?: string | null;
  docDate?: number | null;
  expiryDate?: number | null;
  amountMinor?: number | null;
  taxId?: string | null;
  currency: CurrencyCode;
  notes?: string | null;
  ocrStatus: string;
  rawOcrText: string;
  fieldsJson: string;
  overallConfidence: number;
  engine: string;
  templateId?: string | null;
  sourceHashSha256?: string | null;
  /** Optional encrypted file metadata stored in `document_files` */
  encryptedFile?: {
    fileId: string;
    relativePath: string;
    mimeType: string;
    originalName: string;
    byteSize: number;
    pageCount?: number;
    wasPwdLocked?: boolean;
    storedUnlocked?: boolean;
    fileKeyWrap: string;
    cipherNonce: string;
    cipherTag: string;
    sha256Plain: string;
    sha256Cipher: string;
  };
  /** Optional multi-asset creation linked directly to this document */
  newAssets?: Array<{
    name: string;
    category: string;
    priceMinor?: number | null;
    serialNumber?: string | null;
    warranties?: Array<{
      componentName: string;
      warrantyType: string;
      startDate: number;
      endDate: number;
      provider?: string | null;
    }>;
  }>;
  /** Optional reminders to schedule automatically */
  reminders?: Array<{
    title: string;
    reminderType: ReminderType;
    dueAt: number;
    leadOffsetDays: number;
    rrule?: string | null;
  }>;
}

/**
 * Atomic transaction committing document, extraction text, FTS5 search row,
 * linked multi-asset records, tiered component warranties, and reminders.
 */
export async function saveVerifiedDocument(
  db: SQLiteDatabase,
  input: SaveVerifiedDocumentInput
): Promise<string> {
  const docId = uuidv7();
  const now = Date.now();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO documents (
        id, category_id, doc_type, title, merchant, doc_number, doc_date, expiry_date,
        amount_minor, tax_id, currency, notes, is_verified, ocr_status, source_hash_sha256,
        device_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
      docId,
      input.categoryId,
      input.docType,
      input.title,
      input.merchant ?? null,
      input.docNumber ?? null,
      input.docDate ?? now,
      input.expiryDate ?? null,
      input.amountMinor ?? null,
      input.taxId ?? null,
      input.currency,
      input.notes ?? null,
      input.ocrStatus,
      input.sourceHashSha256 ?? null,
      input.deviceId,
      now,
      now
    );

    await db.runAsync(
      `INSERT INTO document_extractions (
        id, document_id, engine, template_id, raw_text, fields_json, overall_confidence, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      uuidv7(),
      docId,
      input.engine,
      input.templateId ?? null,
      input.rawOcrText,
      input.fieldsJson,
      input.overallConfidence,
      now,
      now
    );

    await db.runAsync(
      `INSERT INTO docs_fts (document_id, title, merchant, doc_number, tax_id, notes, tags_text, raw_ocr_text)
       VALUES (?, ?, ?, ?, ?, ?, '', ?)`,
      docId,
      input.title,
      input.merchant ?? '',
      input.docNumber ?? '',
      input.taxId ?? '',
      input.notes ?? '',
      input.rawOcrText
    );

    await db.runAsync(
      `INSERT INTO sync_changelog (entity_type, entity_id, op, device_id, hlc_ts) VALUES ('document', ?, 'upsert', ?, ?)`,
      docId,
      input.deviceId,
      now
    );

    if (input.encryptedFile) {
      const f = input.encryptedFile;
      await db.runAsync(
        `INSERT INTO document_files (
          id, document_id, relative_path, mime_type, original_name, byte_size, page_count,
          was_pwd_locked, stored_unlocked, file_key_wrap, cipher_nonce, cipher_tag,
          sha256_plain, sha256_cipher, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        f.fileId,
        docId,
        f.relativePath,
        f.mimeType,
        f.originalName,
        f.byteSize,
        f.pageCount ?? 1,
        f.wasPwdLocked ? 1 : 0,
        f.storedUnlocked === false ? 0 : 1,
        f.fileKeyWrap,
        f.cipherNonce,
        f.cipherTag,
        f.sha256Plain,
        f.sha256Cipher,
        now,
        now
      );
    }

    let primaryAssetId: string | null = null;
    for (const a of input.newAssets ?? []) {
      const assetId = uuidv7();
      if (!primaryAssetId) primaryAssetId = assetId;
      await db.runAsync(
        `INSERT INTO assets (id, name, category, serial_number, purchase_date, price_minor, currency, merchant, status, device_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
        assetId,
        a.name,
        a.category,
        a.serialNumber ?? null,
        input.docDate ?? now,
        a.priceMinor ?? null,
        input.currency,
        input.merchant ?? null,
        input.deviceId,
        now,
        now
      );

      await db.runAsync(
        `INSERT INTO document_assets (document_id, asset_id, line_item_label, allocated_minor, relation)
         VALUES (?, ?, ?, ?, 'invoice')`,
        docId,
        assetId,
        a.name,
        a.priceMinor ?? null
      );

      for (const w of a.warranties ?? []) {
        const wId = uuidv7();
        await db.runAsync(
          `INSERT INTO asset_warranties (id, asset_id, document_id, warranty_type, component_name, start_date, end_date, provider, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          wId,
          assetId,
          docId,
          w.warrantyType,
          w.componentName,
          w.startDate,
          w.endDate,
          w.provider ?? input.merchant ?? null,
          now,
          now
        );
      }
    }

    for (const r of input.reminders ?? []) {
      const fireAt = computeFireAt(r.dueAt, r.leadOffsetDays, 9, 0);
      await db.runAsync(
        `INSERT INTO reminders (
          id, title, reminder_type, document_id, asset_id, due_at, lead_offset_days, fire_at,
          local_hour, local_minute, rrule, status, device_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 9, 0, ?, 'active', ?, ?, ?)`,
        uuidv7(),
        r.title,
        r.reminderType,
        docId,
        primaryAssetId,
        r.dueAt,
        r.leadOffsetDays,
        fireAt,
        r.rrule ?? null,
        input.deviceId,
        now,
        now
      );
    }
  });

  return docId;
}

export async function listAssetsWithSummary(db: SQLiteDatabase, nowMs = Date.now()): Promise<AssetRow[]> {
  return db.getAllAsync<AssetRow>(
    `SELECT a.*,
       (SELECT COUNT(*) FROM asset_warranties w WHERE w.asset_id = a.id AND w.deleted_at IS NULL) AS total_warranty_count,
       (SELECT COUNT(*) FROM asset_warranties w WHERE w.asset_id = a.id AND w.deleted_at IS NULL AND w.end_date >= ?) AS active_warranty_count,
       (SELECT MIN(w.end_date) FROM asset_warranties w WHERE w.asset_id = a.id AND w.deleted_at IS NULL AND w.end_date >= ?) AS next_warranty_end,
       (SELECT COUNT(*) FROM document_assets da WHERE da.asset_id = a.id) AS doc_count
     FROM assets a
     WHERE a.deleted_at IS NULL
     ORDER BY a.created_at DESC`,
    nowMs,
    nowMs
  );
}

export async function listWarrantiesForAsset(db: SQLiteDatabase, assetId: string): Promise<WarrantyRow[]> {
  return db.getAllAsync<WarrantyRow>(
    `SELECT * FROM asset_warranties WHERE asset_id = ? AND deleted_at IS NULL ORDER BY end_date ASC`,
    assetId
  );
}

export async function listReminders(db: SQLiteDatabase): Promise<ReminderRow[]> {
  return db.getAllAsync<ReminderRow>(
    `SELECT * FROM reminders WHERE deleted_at IS NULL ORDER BY COALESCE(snoozed_until, fire_at) ASC`
  );
}

export async function updateReminderStatus(
  db: SQLiteDatabase,
  reminderId: string,
  status: ReminderStatus,
  snoozedUntil?: number | null
): Promise<void> {
  await db.runAsync(
    `UPDATE reminders SET status = ?, snoozed_until = ?, os_notif_id = NULL, updated_at = ? WHERE id = ?`,
    status,
    snoozedUntil ?? null,
    Date.now(),
    reminderId
  );
}

export async function softDeleteDocument(db: SQLiteDatabase, documentId: string): Promise<void> {
  const now = Date.now();
  await db.withTransactionAsync(async () => {
    await db.runAsync(`UPDATE documents SET deleted_at = ?, updated_at = ? WHERE id = ?`, now, now, documentId);
    await db.runAsync(`DELETE FROM docs_fts WHERE document_id = ?`, documentId);
  });
}

export interface DocumentFileRow {
  id: string;
  document_id: string;
  relative_path: string;
  mime_type: string;
  original_name: string;
  byte_size: number;
  page_count: number;
  was_pwd_locked: number;
  stored_unlocked: number;
  file_key_wrap: string;
  cipher_nonce: string;
  cipher_tag: string;
  sha256_plain: string;
  sha256_cipher: string;
}

export interface ServiceLogRow {
  id: string;
  asset_id: string;
  document_id: string | null;
  service_date: number;
  service_center: string | null;
  issue_summary: string;
  cost_minor: number;
  currency: CurrencyCode;
  under_warranty: number;
  odometer_km: number | null;
  next_service_due: number | null;
}

export interface DocumentDetailBundle {
  document: DocumentRow;
  files: DocumentFileRow[];
  linkedAssets: Array<{ id: string; name: string; category: string; allocated_minor: number | null; relation: string }>;
  reminders: ReminderRow[];
  rawOcrText: string | null;
}

export async function getDocumentDetail(db: SQLiteDatabase, documentId: string): Promise<DocumentDetailBundle | null> {
  const doc = await db.getFirstAsync<DocumentRow>(`SELECT * FROM documents WHERE id = ?`, documentId);
  if (!doc) return null;
  const [files, linkedAssets, reminders, ext] = await Promise.all([
    db.getAllAsync<DocumentFileRow>(`SELECT * FROM document_files WHERE document_id = ? ORDER BY created_at ASC`, documentId),
    db.getAllAsync<{ id: string; name: string; category: string; allocated_minor: number | null; relation: string }>(
      `SELECT a.id, a.name, a.category, da.allocated_minor, da.relation
       FROM document_assets da JOIN assets a ON a.id = da.asset_id
       WHERE da.document_id = ? AND a.deleted_at IS NULL`,
      documentId
    ),
    db.getAllAsync<ReminderRow>(
      `SELECT * FROM reminders WHERE document_id = ? AND deleted_at IS NULL ORDER BY due_at ASC`,
      documentId
    ),
    db.getFirstAsync<{ raw_text: string }>(`SELECT raw_text FROM document_extractions WHERE document_id = ?`, documentId),
  ]);
  return { document: doc, files, linkedAssets, reminders, rawOcrText: ext?.raw_text ?? null };
}

export async function updateDocumentMetadata(
  db: SQLiteDatabase,
  documentId: string,
  patch: { title: string; merchant: string | null; notes: string | null }
): Promise<void> {
  const now = Date.now();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE documents SET title = ?, merchant = ?, notes = ?, updated_at = ? WHERE id = ?`,
      patch.title,
      patch.merchant,
      patch.notes,
      now,
      documentId
    );
    await db.runAsync(
      `UPDATE docs_fts SET title = ?, merchant = ?, notes = ? WHERE document_id = ?`,
      patch.title,
      patch.merchant ?? '',
      patch.notes ?? '',
      documentId
    );
  });
}

export interface AssetDetailBundle {
  asset: AssetRow;
  warranties: WarrantyRow[];
  linkedDocuments: Array<{ id: string; title: string; doc_type: string; doc_date: number | null; amount_minor: number | null; currency: CurrencyCode; relation: string }>;
  serviceLogs: ServiceLogRow[];
}

export async function getAssetDetail(db: SQLiteDatabase, assetId: string): Promise<AssetDetailBundle | null> {
  const asset = await db.getFirstAsync<AssetRow>(`SELECT * FROM assets WHERE id = ?`, assetId);
  if (!asset) return null;
  const [warranties, linkedDocuments, serviceLogs] = await Promise.all([
    listWarrantiesForAsset(db, assetId),
    db.getAllAsync<{ id: string; title: string; doc_type: string; doc_date: number | null; amount_minor: number | null; currency: CurrencyCode; relation: string }>(
      `SELECT d.id, d.title, d.doc_type, d.doc_date, d.amount_minor, d.currency, da.relation
       FROM document_assets da JOIN documents d ON d.id = da.document_id
       WHERE da.asset_id = ? AND d.deleted_at IS NULL
       ORDER BY COALESCE(d.doc_date, d.created_at) DESC`,
      assetId
    ),
    db.getAllAsync<ServiceLogRow>(
      `SELECT * FROM asset_service_logs WHERE asset_id = ? AND deleted_at IS NULL ORDER BY service_date DESC`,
      assetId
    ),
  ]);
  return { asset, warranties, linkedDocuments, serviceLogs };
}

export async function addAssetWarranty(
  db: SQLiteDatabase,
  input: {
    assetId: string;
    componentName: string;
    warrantyType: 'manufacturer' | 'extended' | 'amc' | 'component';
    startDate: number;
    endDate: number;
    provider?: string | null;
    claimContact?: string | null;
  }
): Promise<string> {
  const id = uuidv7();
  const now = Date.now();
  await db.runAsync(
    `INSERT INTO asset_warranties (id, asset_id, warranty_type, component_name, start_date, end_date, provider, claim_contact, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.assetId,
    input.warrantyType,
    input.componentName,
    input.startDate,
    input.endDate,
    input.provider ?? null,
    input.claimContact ?? null,
    now,
    now
  );
  return id;
}

export async function addAssetServiceLog(
  db: SQLiteDatabase,
  input: {
    assetId: string;
    serviceDate: number;
    serviceCenter?: string | null;
    issueSummary: string;
    costMinor: number;
    currency: CurrencyCode;
    underWarranty: boolean;
    nextServiceDue?: number | null;
  }
): Promise<string> {
  const id = uuidv7();
  const now = Date.now();
  await db.runAsync(
    `INSERT INTO asset_service_logs (id, asset_id, service_date, service_center, issue_summary, cost_minor, currency, under_warranty, next_service_due, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.assetId,
    input.serviceDate,
    input.serviceCenter ?? null,
    input.issueSummary,
    input.costMinor,
    input.currency,
    input.underWarranty ? 1 : 0,
    input.nextServiceDue ?? null,
    now,
    now
  );
  return id;
}

export async function listTrashedDocuments(db: SQLiteDatabase): Promise<DocumentRow[]> {
  return db.getAllAsync<DocumentRow>(
    `SELECT * FROM documents WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC`
  );
}

export async function restoreTrashedDocument(db: SQLiteDatabase, documentId: string): Promise<void> {
  const now = Date.now();
  await db.withTransactionAsync(async () => {
    await db.runAsync(`UPDATE documents SET deleted_at = NULL, updated_at = ? WHERE id = ?`, now, documentId);
    const doc = await db.getFirstAsync<DocumentRow>(`SELECT * FROM documents WHERE id = ?`, documentId);
    if (doc) {
      const ext = await db.getFirstAsync<{ raw_text: string }>(
        `SELECT raw_text FROM document_extractions WHERE document_id = ?`,
        documentId
      );
      await db.runAsync(`DELETE FROM docs_fts WHERE document_id = ?`, documentId);
      await db.runAsync(
        `INSERT INTO docs_fts (document_id, title, merchant, doc_number, tax_id, notes, tags_text, raw_ocr_text)
         VALUES (?, ?, ?, ?, ?, ?, '', ?)`,
        doc.id,
        doc.title,
        doc.merchant ?? '',
        doc.doc_number ?? '',
        doc.tax_id ?? '',
        doc.notes ?? '',
        ext?.raw_text ?? ''
      );
    }
  });
}

/**
 * Permanently deletes a document row and returns its encrypted blob paths so caller deletes files.
 */
export async function permanentlyDeleteDocument(db: SQLiteDatabase, documentId: string): Promise<string[]> {
  const files = await db.getAllAsync<{ relative_path: string }>(
    `SELECT relative_path FROM document_files WHERE document_id = ?`,
    documentId
  );
  await db.withTransactionAsync(async () => {
    await db.runAsync(`DELETE FROM docs_fts WHERE document_id = ?`, documentId);
    await db.runAsync(`DELETE FROM documents WHERE id = ?`, documentId);
  });
  return files.map((f) => f.relative_path);
}

export async function listAllFilePaths(db: SQLiteDatabase): Promise<Array<{ relativePath: string }>> {
  const rows = await db.getAllAsync<{ relative_path: string }>(`SELECT relative_path FROM document_files`);
  return rows.map((r) => ({ relativePath: r.relative_path }));
}

export async function listDocumentFingerprints(db: SQLiteDatabase) {
  return db.getAllAsync<{
    id: string;
    title: string;
    merchant: string | null;
    docNumber: string | null;
    docDate: number | null;
    amountMinor: number | null;
    sourceHashSha256: string | null;
    perceptualHash: string | null;
  }>(
    `SELECT id, title, merchant, doc_number AS docNumber, doc_date AS docDate,
            amount_minor AS amountMinor, source_hash_sha256 AS sourceHashSha256,
            perceptual_hash AS perceptualHash
     FROM documents WHERE deleted_at IS NULL`
  );
}

export async function assignReminderOsNotifId(
  db: SQLiteDatabase,
  reminderId: string,
  osNotifId: string
): Promise<void> {
  await db.runAsync(`UPDATE reminders SET os_notif_id = ? WHERE id = ?`, osNotifId, reminderId);
}

