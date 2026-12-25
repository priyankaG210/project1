/**
 * Phase 2 Optional Encrypted Cloud Backup Storage Contract.
 * Default provider selected by user: Cloudflare R2 ($0 egress, lowest operating cost).
 *
 * ZERO-KNOWLEDGE GUARANTEE:
 * Only client-side AES-256-GCM ciphertext blobs (.enc) and encrypted DB snapshots
 * ever pass through this interface. Unencrypted personal documents never leave the device.
 */
export type CloudStorageProvider = 'cloudflare-r2' | 'aws-s3';

export interface PresignedUploadTarget {
  provider: CloudStorageProvider;
  objectKey: string; // e.g., 'vaults/<anon_vault_id>/blobs/<uuid>.enc'
  uploadUrl: string; // Short-lived presigned PUT URL from FastAPI
  expiresAtMs: number;
  requiredHeaders?: Record<string, string>;
}

export interface PresignedDownloadTarget {
  provider: CloudStorageProvider;
  objectKey: string;
  downloadUrl: string; // Short-lived presigned GET URL from FastAPI
  expiresAtMs: number;
}

export interface CloudBackupConfig {
  enabled: boolean; // Always FALSE by default
  provider: CloudStorageProvider;
  bucketRegion: string; // 'auto' for Cloudflare R2, 'ap-south-1' for S3 Mumbai
  wifiOnly: boolean;
  maxSnapshotsRetained: number;
  quotaBytes: number;
}

export const DEFAULT_CLOUD_BACKUP_CONFIG: CloudBackupConfig = {
  enabled: false,
  provider: 'cloudflare-r2',
  bucketRegion: 'auto',
  wifiOnly: true,
  maxSnapshotsRetained: 3,
  quotaBytes: 5 * 1024 * 1024 * 1024, // 5 GB Plus tier default
};

export interface CloudBackupClient {
  readonly provider: CloudStorageProvider;
  requestUploadUrl(objectKey: string, sha256Cipher: string, byteSize: number): Promise<PresignedUploadTarget>;
  requestDownloadUrl(objectKey: string): Promise<PresignedDownloadTarget>;
  listRemoteBlobs(): Promise<Array<{ objectKey: string; byteSize: number; updatedAtMs: number }>>;
  deleteRemoteBackup(): Promise<void>;
}
