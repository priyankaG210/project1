const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  txt: 'text/plain',
};

const EXT_BY_MIME: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/heic': '.heic',
  'image/heif': '.heif',
  'text/plain': '.txt',
};

export function extractFileExtension(filename?: string | null): string {
  if (!filename) return '';
  const clean = filename.trim();
  const dot = clean.lastIndexOf('.');
  if (dot <= 0 || dot === clean.length - 1) return '';
  const ext = clean.slice(dot + 1).toLowerCase();
  return /^[a-z0-9]{2,5}$/.test(ext) ? ext : '';
}

export function normalizeMimeType(mimeType?: string | null, filename?: string | null): string {
  const raw = (mimeType ?? '').split(';')[0].trim().toLowerCase();
  if (raw === 'image/jpg') return 'image/jpeg';
  if (raw && raw !== 'application/octet-stream' && raw !== '*/*') return raw;

  const ext = extractFileExtension(filename);
  if (ext && MIME_BY_EXT[ext]) return MIME_BY_EXT[ext];
  return 'application/octet-stream';
}

export function isImageMimeType(mimeType?: string | null, filename?: string | null): boolean {
  return normalizeMimeType(mimeType, filename).startsWith('image/');
}

/**
 * Produces a URL-safe temp filename that NEVER contains spaces and ALWAYS preserves
 * (or infers from MIME) the file extension so Android/iOS viewers open the file reliably.
 */
export function buildSafeTempFilename(originalName?: string | null, mimeType?: string | null): string {
  const normalizedMime = normalizeMimeType(mimeType, originalName);
  const raw = (originalName ?? 'document').trim();
  const extFromName = extractFileExtension(raw);
  const finalExt = extFromName ? `.${extFromName}` : (EXT_BY_MIME[normalizedMime] ?? '');

  const baseRaw = extFromName ? raw.slice(0, raw.length - finalExt.length) : raw;
  const safeBase =
    baseRaw
      .replace(/[^A-Za-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, Math.max(1, 72 - finalExt.length)) || 'document';

  return `${safeBase}${finalExt}`;
}
