export const APP_BRAND = {
  name: 'Keepora',
  slug: 'keepora',
  bundleId: 'com.keepora.vault',
  scheme: 'keepora',
  vaultMagic: 'KPRA', // 4-byte magic header for .vault archives
  vaultExtension: '.vault',
  vaultFormatVersion: 1,
  defaultCloudProvider: 'cloudflare-r2' as const, // Phase 2 default ($0 egress)
  trashRetentionDays: 30,
  iosMaxPendingNotifications: 60, // Leave 4 slots buffer under iOS hard cap of 64
  maxUploadBytes: 50 * 1024 * 1024, // 50 MB
  ocrAutoPageLimit: 5,
  pdfTextMinCharsPerPage: 40,
} as const;

export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP';
export type DateFormatPref = 'DMY' | 'MDY' | 'YMD';
export type ThemePref = 'system' | 'light' | 'dark';

export interface CurrencyConfig {
  code: CurrencyCode;
  symbol: string;
  label: string;
  locale: string;
  minorUnits: number;
}

export const SUPPORTED_CURRENCIES: Record<CurrencyCode, CurrencyConfig> = {
  INR: { code: 'INR', symbol: '₹', label: 'Indian Rupee (INR)', locale: 'en-IN', minorUnits: 2 },
  USD: { code: 'USD', symbol: '$', label: 'US Dollar (USD)', locale: 'en-US', minorUnits: 2 },
  EUR: { code: 'EUR', symbol: '€', label: 'Euro (EUR)', locale: 'de-DE', minorUnits: 2 },
  GBP: { code: 'GBP', symbol: '£', label: 'British Pound (GBP)', locale: 'en-GB', minorUnits: 2 },
};

export type DocumentType =
  | 'invoice'
  | 'warranty'
  | 'insurance'
  | 'vehicle'
  | 'subscription'
  | 'medical'
  | 'identity'
  | 'tax'
  | 'receipt'
  | 'other';

export type AssetCategory =
  | 'electronics'
  | 'appliance'
  | 'vehicle'
  | 'computer'
  | 'furniture'
  | 'tool'
  | 'other';

export type ReminderType =
  | 'warranty'
  | 'insurance'
  | 'subscription'
  | 'return'
  | 'anniversary'
  | 'vehicle'
  | 'service'
  | 'medical'
  | 'custom';

export interface SystemCategoryDef {
  id: string;
  name: string;
  icon: string;
  colorToken: string;
  docType: DocumentType;
  sortOrder: number;
}

export const SYSTEM_CATEGORIES: SystemCategoryDef[] = [
  { id: 'invoices', name: 'Invoices & Bills', icon: 'receipt-outline', colorToken: 'primary', docType: 'invoice', sortOrder: 1 },
  { id: 'warranties', name: 'Warranties', icon: 'shield-checkmark-outline', colorToken: 'success', docType: 'warranty', sortOrder: 2 },
  { id: 'insurance', name: 'Insurance', icon: 'umbrella-outline', colorToken: 'info', docType: 'insurance', sortOrder: 3 },
  { id: 'vehicle', name: 'Vehicle', icon: 'car-outline', colorToken: 'warning', docType: 'vehicle', sortOrder: 4 },
  { id: 'subscriptions', name: 'Subscriptions', icon: 'repeat-outline', colorToken: 'accent', docType: 'subscription', sortOrder: 5 },
  { id: 'medical', name: 'Medical', icon: 'medkit-outline', colorToken: 'danger', docType: 'medical', sortOrder: 6 },
  { id: 'tax', name: 'Tax & Financial', icon: 'calculator-outline', colorToken: 'muted', docType: 'tax', sortOrder: 7 },
  { id: 'identity', name: 'ID & Legal', icon: 'document-lock-outline', colorToken: 'primary', docType: 'identity', sortOrder: 8 },
  { id: 'receipts', name: 'Receipts', icon: 'card-outline', colorToken: 'muted', docType: 'receipt', sortOrder: 9 },
  { id: 'other', name: 'Other', icon: 'folder-outline', colorToken: 'muted', docType: 'other', sortOrder: 10 },
];

export const REMINDER_DEFAULT_OFFSETS_DAYS: Record<ReminderType, number[]> = {
  warranty: [30, 7, 0],
  insurance: [30, 14, 3],
  subscription: [3, 1],
  return: [2, 0],
  anniversary: [7, 0],
  vehicle: [15, 3],
  service: [15, 3],
  medical: [3, 0],
  custom: [0],
};
