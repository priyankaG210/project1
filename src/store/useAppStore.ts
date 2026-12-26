import { create } from 'zustand';
import { CurrencyCode, DateFormatPref, ThemePref } from '../constants/brand';
import { DEFAULT_CLOUD_BACKUP_CONFIG, CloudBackupConfig } from '../storage/cloudBackup';
import { ExtractionResult } from '../extraction/types';

export interface AppLockState {
  isLocked: boolean;
  biometricEnabled: boolean;
  lockTimeoutSec: number; // 0 = immediate, 60 = 1 min, 300 = 5 min
  screenshotProtection: boolean;
  lastBackgroundedAt: number | null;
}

export interface PendingCaptureDraft {
  sourceUri: string;
  mimeType: string;
  originalName: string;
  sourceHashSha256: string;
  wasPwdLocked: boolean;
  storedUnlocked?: boolean;
  unlockedPdfBytes?: Uint8Array;
  extraction: ExtractionResult;
}

interface AppStoreState {
  // Boot & DB encryption status
  isBooted: boolean;
  cipherVersion: string | null;
  onboardingComplete: boolean;
  deviceId: string | null;

  // Preferences
  currency: CurrencyCode;
  dateFormat: DateFormatPref;
  themePref: ThemePref;
  cloudConfig: CloudBackupConfig;

  // Lock state
  lock: AppLockState;

  // Ephemeral UI draft (never persisted unencrypted)
  pendingCapture: PendingCaptureDraft | null;
  // Prevents RootLayout from deleting decrypted temp file during external PDF/Share handoff
  externalViewerActive: boolean;
  dbRevision: number; // Incremented on mutations to refresh queries

  // Actions
  setBooted: (payload: { cipherVersion: string; onboardingComplete: boolean; deviceId: string }) => void;
  completeOnboarding: (currency: CurrencyCode, dateFormat: DateFormatPref, biometricEnabled: boolean) => void;
  setCurrency: (currency: CurrencyCode) => void;
  setDateFormat: (dateFormat: DateFormatPref) => void;
  setThemePref: (themePref: ThemePref) => void;
  setLocked: (isLocked: boolean) => void;
  setBiometricEnabled: (enabled: boolean) => void;
  setScreenshotProtection: (enabled: boolean) => void;
  setLockTimeoutSec: (sec: number) => void;
  recordBackgrounded: () => void;
  setPendingCapture: (draft: PendingCaptureDraft | null) => void;
  setExternalViewerActive: (active: boolean) => void;
  bumpDbRevision: () => void;
}

export const useAppStore = create<AppStoreState>((set) => ({
  isBooted: false,
  cipherVersion: null,
  onboardingComplete: false,
  deviceId: null,

  currency: 'INR',
  dateFormat: 'DMY',
  themePref: 'system',
  cloudConfig: DEFAULT_CLOUD_BACKUP_CONFIG,

  lock: {
    isLocked: false,
    biometricEnabled: false,
    lockTimeoutSec: 60,
    screenshotProtection: true,
    lastBackgroundedAt: null,
  },

  pendingCapture: null,
  externalViewerActive: false,
  dbRevision: 0,

  setBooted: ({ cipherVersion, onboardingComplete, deviceId }) =>
    set({ isBooted: true, cipherVersion, onboardingComplete, deviceId }),

  completeOnboarding: (currency, dateFormat, biometricEnabled) =>
    set((s) => ({
      onboardingComplete: true,
      currency,
      dateFormat,
      lock: { ...s.lock, biometricEnabled, isLocked: false },
    })),

  setCurrency: (currency) => set({ currency }),
  setDateFormat: (dateFormat) => set({ dateFormat }),
  setThemePref: (themePref) => set({ themePref }),

  setLocked: (isLocked) => set((s) => ({ lock: { ...s.lock, isLocked } })),
  setBiometricEnabled: (biometricEnabled) =>
    set((s) => ({ lock: { ...s.lock, biometricEnabled } })),
  setScreenshotProtection: (screenshotProtection) =>
    set((s) => ({ lock: { ...s.lock, screenshotProtection } })),
  setLockTimeoutSec: (lockTimeoutSec) =>
    set((s) => ({ lock: { ...s.lock, lockTimeoutSec } })),
  recordBackgrounded: () =>
    set((s) => ({ lock: { ...s.lock, lastBackgroundedAt: Date.now() } })),

  setPendingCapture: (pendingCapture) => set({ pendingCapture }),
  setExternalViewerActive: (externalViewerActive) => set({ externalViewerActive }),
  bumpDbRevision: () => set((s) => ({ dbRevision: s.dbRevision + 1 })),
}));
