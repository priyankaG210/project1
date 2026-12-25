import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';

export const categories = sqliteTable('categories', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  icon: text('icon').notNull(),
  colorToken: text('color_token').notNull(),
  isSystem: integer('is_system').notNull().default(0),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const folders = sqliteTable('folders', {
  id: text('id').primaryKey(),
  parentId: text('parent_id'),
  name: text('name').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
  deletedAt: integer('deleted_at'),
});

export const documents = sqliteTable(
  'documents',
  {
    id: text('id').primaryKey(), // UUIDv7
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id),
    folderId: text('folder_id').references(() => folders.id, { onDelete: 'set null' }),
    docType: text('doc_type').notNull(),
    title: text('title').notNull(),
    merchant: text('merchant'),
    docNumber: text('doc_number'),
    docDate: integer('doc_date'),
    expiryDate: integer('expiry_date'),
    amountMinor: integer('amount_minor'), // Integer paise/cents — never float
    taxMinor: integer('tax_minor'),
    taxId: text('tax_id'), // GSTIN / VAT ID
    currency: text('currency').notNull().default('INR'),
    billingCycle: text('billing_cycle'),
    notes: text('notes'),
    isVerified: integer('is_verified').notNull().default(0),
    ocrStatus: text('ocr_status').notNull().default('pending'),
    sourceHashSha256: text('source_hash_sha256'),
    perceptualHash: text('perceptual_hash'),
    metadataJson: text('metadata_json'),
    deviceId: text('device_id').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'), // Soft-delete tombstone (30-day Trash)
  },
  (t) => [
    index('idx_docs_cat_date').on(t.categoryId, t.docDate),
    index('idx_docs_sha256').on(t.sourceHashSha256),
    index('idx_docs_expiry').on(t.expiryDate),
    index('idx_docs_dedupe').on(t.merchant, t.docNumber, t.amountMinor),
  ]
);

export const documentFiles = sqliteTable('document_files', {
  id: text('id').primaryKey(),
  documentId: text('document_id')
    .notNull()
    .references(() => documents.id, { onDelete: 'cascade' }),
  relativePath: text('relative_path').notNull(),
  thumbPath: text('thumb_path'),
  mimeType: text('mime_type').notNull(),
  originalName: text('original_name').notNull(),
  byteSize: integer('byte_size').notNull(),
  pageCount: integer('page_count').notNull().default(1),
  wasPwdLocked: integer('was_pwd_locked').notNull().default(0),
  storedUnlocked: integer('stored_unlocked').notNull().default(1),
  fileKeyWrap: text('file_key_wrap').notNull(), // Per-file DEK wrapped by local File KEK
  cipherNonce: text('cipher_nonce').notNull(),
  cipherTag: text('cipher_tag').notNull(),
  sha256Plain: text('sha256_plain').notNull(),
  sha256Cipher: text('sha256_cipher').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const documentExtractions = sqliteTable('document_extractions', {
  id: text('id').primaryKey(),
  documentId: text('document_id')
    .notNull()
    .unique()
    .references(() => documents.id, { onDelete: 'cascade' }),
  engine: text('engine').notNull(), // pdf_text | apple_vision | mlkit | hybrid | manual
  templateId: text('template_id'),
  rawText: text('raw_text').notNull(),
  fieldsJson: text('fields_json').notNull(),
  overallConfidence: real('overall_confidence').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const tags = sqliteTable('tags', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  createdAt: integer('created_at').notNull(),
});

export const documentTags = sqliteTable(
  'document_tags',
  {
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.documentId, t.tagId] })]
);

export const assets = sqliteTable('assets', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  brand: text('brand'),
  model: text('model'),
  serialNumber: text('serial_number'),
  purchaseDate: integer('purchase_date'),
  priceMinor: integer('price_minor'),
  currency: text('currency').notNull().default('INR'),
  merchant: text('merchant'),
  status: text('status').notNull().default('active'), // active | sold | disposed | lost
  notes: text('notes'),
  deviceId: text('device_id').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
  deletedAt: integer('deleted_at'),
});

/** Many-to-many join enabling Multi-Asset Invoices (one bill -> N products) */
export const documentAssets = sqliteTable(
  'document_assets',
  {
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    assetId: text('asset_id')
      .notNull()
      .references(() => assets.id, { onDelete: 'cascade' }),
    lineItemLabel: text('line_item_label'),
    allocatedMinor: integer('allocated_minor'),
    relation: text('relation').notNull().default('invoice'), // invoice | warranty | manual | service | insurance
  },
  (t) => [primaryKey({ columns: [t.documentId, t.assetId] })]
);

/** Tiered component warranties (e.g. 1 yr Comprehensive, 5 yr PCB, 10 yr Compressor) */
export const assetWarranties = sqliteTable(
  'asset_warranties',
  {
    id: text('id').primaryKey(),
    assetId: text('asset_id')
      .notNull()
      .references(() => assets.id, { onDelete: 'cascade' }),
    documentId: text('document_id').references(() => documents.id, { onDelete: 'set null' }),
    warrantyType: text('warranty_type').notNull(), // manufacturer | extended | amc | component
    componentName: text('component_name').notNull(),
    startDate: integer('start_date').notNull(),
    endDate: integer('end_date').notNull(),
    provider: text('provider'),
    claimContact: text('claim_contact'),
    termsNotes: text('terms_notes'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (t) => [index('idx_warranties_end').on(t.endDate)]
);

export const assetServiceLogs = sqliteTable('asset_service_logs', {
  id: text('id').primaryKey(),
  assetId: text('asset_id')
    .notNull()
    .references(() => assets.id, { onDelete: 'cascade' }),
  documentId: text('document_id').references(() => documents.id, { onDelete: 'set null' }),
  serviceDate: integer('service_date').notNull(),
  serviceCenter: text('service_center'),
  issueSummary: text('issue_summary').notNull(),
  costMinor: integer('cost_minor').notNull().default(0),
  currency: text('currency').notNull().default('INR'),
  underWarranty: integer('under_warranty').notNull().default(0),
  odometerKm: integer('odometer_km'),
  nextServiceDue: integer('next_service_due'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
  deletedAt: integer('deleted_at'),
});

export const reminders = sqliteTable(
  'reminders',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    notes: text('notes'),
    reminderType: text('reminder_type').notNull(),
    documentId: text('document_id').references(() => documents.id, { onDelete: 'cascade' }),
    assetId: text('asset_id').references(() => assets.id, { onDelete: 'cascade' }),
    warrantyId: text('warranty_id').references(() => assetWarranties.id, { onDelete: 'cascade' }),
    dueAt: integer('due_at').notNull(),
    leadOffsetDays: integer('lead_offset_days').notNull().default(0),
    fireAt: integer('fire_at').notNull(),
    localHour: integer('local_hour').notNull().default(9),
    localMinute: integer('local_minute').notNull().default(0),
    rrule: text('rrule'),
    status: text('status').notNull().default('active'), // active | snoozed | done | dismissed
    snoozedUntil: integer('snoozed_until'),
    osNotifId: text('os_notif_id'),
    deviceId: text('device_id').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (t) => [index('idx_reminders_fire').on(t.status, t.fireAt)]
);

export const merchantTemplates = sqliteTable('merchant_templates', {
  id: text('id').primaryKey(),
  region: text('region').notNull(),
  version: integer('version').notNull(),
  rulesJson: text('rules_json').notNull(),
  enabled: integer('enabled').notNull().default(1),
  updatedAt: integer('updated_at').notNull(),
});

export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  valueJson: text('value_json').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const syncChangelog = sqliteTable('sync_changelog', {
  seq: integer('seq').primaryKey({ autoIncrement: true }),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  op: text('op').notNull(), // upsert | delete
  deviceId: text('device_id').notNull(),
  hlcTs: integer('hlc_ts').notNull(),
  synced: integer('synced').notNull().default(0),
});
