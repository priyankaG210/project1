/**
 * Idempotent SQLite + SQLCipher bootstrap DDL including FTS5 full-text search.
 * Executed on DB initialization immediately after verifying PRAGMA cipher_version.
 */
export const SCHEMA_DDL_SQL = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  icon TEXT NOT NULL,
  color_token TEXT NOT NULL,
  is_system INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  parent_id TEXT,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL REFERENCES categories(id),
  folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
  doc_type TEXT NOT NULL,
  title TEXT NOT NULL,
  merchant TEXT,
  doc_number TEXT,
  doc_date INTEGER,
  expiry_date INTEGER,
  amount_minor INTEGER,
  tax_minor INTEGER,
  tax_id TEXT,
  currency TEXT NOT NULL DEFAULT 'INR',
  billing_cycle TEXT,
  notes TEXT,
  is_verified INTEGER NOT NULL DEFAULT 0,
  ocr_status TEXT NOT NULL DEFAULT 'pending',
  source_hash_sha256 TEXT,
  perceptual_hash TEXT,
  metadata_json TEXT,
  device_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_docs_cat_date ON documents(category_id, doc_date DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_docs_sha256 ON documents(source_hash_sha256) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_docs_expiry ON documents(expiry_date) WHERE deleted_at IS NULL AND expiry_date IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_docs_dedupe ON documents(merchant, doc_number, amount_minor) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS document_files (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  relative_path TEXT NOT NULL,
  thumb_path TEXT,
  mime_type TEXT NOT NULL,
  original_name TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  page_count INTEGER NOT NULL DEFAULT 1,
  was_pwd_locked INTEGER NOT NULL DEFAULT 0,
  stored_unlocked INTEGER NOT NULL DEFAULT 1,
  file_key_wrap TEXT NOT NULL,
  cipher_nonce TEXT NOT NULL,
  cipher_tag TEXT NOT NULL,
  sha256_plain TEXT NOT NULL,
  sha256_cipher TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS document_extractions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL UNIQUE REFERENCES documents(id) ON DELETE CASCADE,
  engine TEXT NOT NULL,
  template_id TEXT,
  raw_text TEXT NOT NULL,
  fields_json TEXT NOT NULL,
  overall_confidence REAL NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS document_tags (
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (document_id, tag_id)
);

CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  brand TEXT,
  model TEXT,
  serial_number TEXT,
  purchase_date INTEGER,
  price_minor INTEGER,
  currency TEXT NOT NULL DEFAULT 'INR',
  merchant TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  notes TEXT,
  device_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE TABLE IF NOT EXISTS document_assets (
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  line_item_label TEXT,
  allocated_minor INTEGER,
  relation TEXT NOT NULL DEFAULT 'invoice',
  PRIMARY KEY (document_id, asset_id)
);

CREATE TABLE IF NOT EXISTS asset_warranties (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  warranty_type TEXT NOT NULL,
  component_name TEXT NOT NULL,
  start_date INTEGER NOT NULL,
  end_date INTEGER NOT NULL,
  provider TEXT,
  claim_contact TEXT,
  terms_notes TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_warranties_end ON asset_warranties(end_date) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS asset_service_logs (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  service_date INTEGER NOT NULL,
  service_center TEXT,
  issue_summary TEXT NOT NULL,
  cost_minor INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'INR',
  under_warranty INTEGER NOT NULL DEFAULT 0,
  odometer_km INTEGER,
  next_service_due INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  notes TEXT,
  reminder_type TEXT NOT NULL,
  document_id TEXT REFERENCES documents(id) ON DELETE CASCADE,
  asset_id TEXT REFERENCES assets(id) ON DELETE CASCADE,
  warranty_id TEXT REFERENCES asset_warranties(id) ON DELETE CASCADE,
  due_at INTEGER NOT NULL,
  lead_offset_days INTEGER NOT NULL DEFAULT 0,
  fire_at INTEGER NOT NULL,
  local_hour INTEGER NOT NULL DEFAULT 9,
  local_minute INTEGER NOT NULL DEFAULT 0,
  rrule TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  snoozed_until INTEGER,
  os_notif_id TEXT,
  device_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_reminders_fire ON reminders(status, fire_at) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS merchant_templates (
  id TEXT PRIMARY KEY,
  region TEXT NOT NULL,
  version INTEGER NOT NULL,
  rules_json TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_changelog (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  op TEXT NOT NULL,
  device_id TEXT NOT NULL,
  hlc_ts INTEGER NOT NULL,
  synced INTEGER NOT NULL DEFAULT 0
);

CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(
  document_id UNINDEXED,
  title,
  merchant,
  doc_number,
  tax_id,
  notes,
  tags_text,
  raw_ocr_text,
  tokenize = 'unicode61 remove_diacritics 2'
);
`;
