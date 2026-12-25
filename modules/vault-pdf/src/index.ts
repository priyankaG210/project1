import { requireOptionalNativeModule } from 'expo-modules-core';
import type { PdfInspectionResult, PdfModuleAdapter } from '../../../src/extraction/pipeline';

interface NativeVaultPdfModule {
  inspect(uri: string, password?: string | null): Promise<PdfInspectionResult>;
  unlockToBase64(uri: string, password: string): Promise<string>;
  rasterizePages(uri: string, maxPages: number, dpi: number, password?: string | null): Promise<string[]>;
}

const nativeMod = requireOptionalNativeModule<NativeVaultPdfModule>('VaultPdf');

export function isVaultPdfAvailable(): boolean {
  return nativeMod !== null;
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = globalThis.atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export const vaultPdfAdapter: PdfModuleAdapter | undefined = nativeMod
  ? {
      inspect: (uri, password) => nativeMod.inspect(uri, password ?? null),
      unlockInMemory: async (uri, password) => {
        const b64 = await nativeMod.unlockToBase64(uri, password);
        return base64ToUint8(b64);
      },
      rasterizePages: (uri, maxPages, dpi, password) =>
        nativeMod.rasterizePages(uri, maxPages, dpi, password ?? null),
    }
  : undefined;
