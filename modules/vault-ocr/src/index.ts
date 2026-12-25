import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import type { OcrModuleAdapter } from '../../../src/extraction/pipeline';

interface NativeVaultOcrModule {
  recognizeImages(imageUris: string[]): Promise<{ text: string; averageConfidence: number }>;
}

const nativeMod = requireOptionalNativeModule<NativeVaultOcrModule>('VaultOcr');

export function isVaultOcrAvailable(): boolean {
  return nativeMod !== null;
}

export const vaultOcrAdapter: OcrModuleAdapter | undefined = nativeMod
  ? {
      engineName: Platform.OS === 'ios' ? 'apple_vision' : 'mlkit',
      recognizeImages: (imageUris) => nativeMod.recognizeImages(imageUris),
    }
  : undefined;
