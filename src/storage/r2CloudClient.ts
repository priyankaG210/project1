import {
  CloudBackupClient,
  CloudStorageProvider,
  PresignedDownloadTarget,
  PresignedUploadTarget,
} from './cloudBackup';

/**
 * HTTP client implementing Keepora's Phase 2 zero-knowledge Cloudflare R2 backup contract.
 * Encrypted `.enc` / `.vault` bytes are PUT/GET directly to Cloudflare R2 via presigned URLs,
 * bypassing the FastAPI server completely ($0 egress, zero plaintext exposure).
 */
export class KeeporaR2CloudClient implements CloudBackupClient {
  readonly provider: CloudStorageProvider = 'cloudflare-r2';

  constructor(
    private readonly apiBaseUrl: string,
    private readonly getBearerToken: () => Promise<string | null>
  ) {}

  private async authHeaders(): Promise<Record<string, string>> {
    const token = await this.getBearerToken();
    if (!token) {
      throw new Error('Sign in to your optional Keepora Cloud account first.');
    }
    return {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  }

  async requestUploadUrl(
    objectName: string,
    sha256Cipher: string,
    byteSize: number
  ): Promise<PresignedUploadTarget> {
    const res = await fetch(`${this.apiBaseUrl}/v1/vault/upload-url`, {
      method: 'POST',
      headers: await this.authHeaders(),
      body: JSON.stringify({
        object_name: objectName,
        sha256_cipher: sha256Cipher,
        byte_size: byteSize,
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail ?? `Upload URL request failed (${res.status}).`);
    }
    const data = await res.json();
    return {
      provider: data.provider,
      objectKey: data.object_key,
      uploadUrl: data.upload_url,
      expiresAtMs: data.expires_at_ms,
      requiredHeaders: data.required_headers,
    };
  }

  async confirmUpload(params: {
    objectKey: string;
    kind: 'blob' | 'snapshot';
    sha256Cipher: string;
    byteSize: number;
  }): Promise<{ usedBytes: number; prunedSnapshots: number }> {
    const res = await fetch(`${this.apiBaseUrl}/v1/vault/confirm`, {
      method: 'POST',
      headers: await this.authHeaders(),
      body: JSON.stringify({
        object_key: params.objectKey,
        kind: params.kind,
        sha256_cipher: params.sha256Cipher,
        byte_size: params.byteSize,
      }),
    });
    if (!res.ok) {
      throw new Error(`Upload confirmation failed (${res.status}).`);
    }
    const data = await res.json();
    return { usedBytes: data.used_bytes, prunedSnapshots: data.pruned_snapshots };
  }

  async requestDownloadUrl(objectKey: string): Promise<PresignedDownloadTarget> {
    const res = await fetch(`${this.apiBaseUrl}/v1/vault/download-url`, {
      method: 'POST',
      headers: await this.authHeaders(),
      body: JSON.stringify({ object_key: objectKey }),
    });
    if (!res.ok) {
      throw new Error(`Download URL request failed (${res.status}).`);
    }
    const data = await res.json();
    return {
      provider: data.provider,
      objectKey: data.object_key,
      downloadUrl: data.download_url,
      expiresAtMs: data.expires_at_ms,
    };
  }

  async listRemoteBlobs(): Promise<Array<{ objectKey: string; byteSize: number; updatedAtMs: number }>> {
    const res = await fetch(`${this.apiBaseUrl}/v1/vault/blobs`, {
      headers: await this.authHeaders(),
    });
    if (!res.ok) {
      throw new Error(`Failed to list remote blobs (${res.status}).`);
    }
    const rows = (await res.json()) as Array<{
      object_key: string;
      byte_size: number;
      updated_at_ms: number;
    }>;
    return rows.map((r) => ({
      objectKey: r.object_key,
      byteSize: r.byte_size,
      updatedAtMs: r.updated_at_ms,
    }));
  }

  async deleteRemoteBackup(): Promise<void> {
    const res = await fetch(`${this.apiBaseUrl}/v1/vault/backup`, {
      method: 'DELETE',
      headers: await this.authHeaders(),
    });
    if (!res.ok) {
      throw new Error(`Failed to delete cloud backup (${res.status}).`);
    }
  }
}
