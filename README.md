# Keepora

**Local-First Encrypted Document Vault & Smart Reminder App** (iOS & Android — React Native + Expo SDK 58 Dev Builds).

## Key Identity & Architecture Choices
- **App Name:** Keepora
- **Bundle ID / Package:** `com.keepora.vault`
- **Portable Backup Format:** `.vault` archive with **`KPRA`** magic header (`Argon2id` + `AES-256-GCM` + `Emergency Recovery Key`)
- **Local Encrypted Database:** `expo-sqlite` (`useSQLCipher: true`, `enableFTS: true`) + **Drizzle ORM** + encrypted **FTS5** full-text search
- **Key Management:** `expo-secure-store` (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` — hardware-bound, excluded from OS backups)
- **Android Auto-Backup:** Explicitly disabled (`android.allowBackup: false`) to prevent orphaned encrypted DBs
- **Phase 2 Cloud Storage (OFF by default):** **Cloudflare R2** (`$0` egress, presigned URLs only — zero-knowledge ciphertext blobs)

## Project Layout
```text
keepora/
├── app.json                     # Keepora bundle ID, SQLCipher + FTS5 plugins, permissions
├── eas.json                     # Dev client, preview APK, production profiles
├── src/
│   ├── app/                     # Expo Router screens ((tabs), capture, verify, settings)
│   ├── components/              # VaultLockScreen (Face ID / Fingerprint / Passcode)
│   ├── constants/               # Brand, currencies (INR/USD/EUR/GBP), Light/Dark theme
│   ├── crypto/                  # Keychain/Keystore manager + KPRA .vault envelope crypto
│   ├── db/                      # Drizzle schema + idempotent SQLCipher/FTS5 DDL bootstrap
│   ├── extraction/              # PDF-text-first pipeline, classifier, templates, dedupe
│   ├── hooks/                   # useTheme
│   ├── reminders/               # RRULE recurrence engine + iOS 60-slot rolling scheduler
│   ├── repositories/            # Atomic SQLCipher + FTS5 CRUD & multi-asset saves
│   ├── storage/                 # Phase 2 Cloudflare R2 zero-knowledge backup contract
│   ├── store/                   # Zustand UI/lock/preference store
│   └── utils/                   # UUIDv7, Recovery Key, minor-unit currency, locale dates
└── tests/                       # Node test runner suite (extraction, crypto, reminders)
```

## Development Commands
```bash
# Type-check & run unit tests
npm run typecheck
npm test

# Build a native Expo Development Client (required for SQLCipher, Vision & ML Kit)
npx expo prebuild
npx eas-cli@latest build --profile development --platform all
```
