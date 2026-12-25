import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { openEncryptedVaultDb } from '@/db/client';
import {
  exportEncryptedVaultArchive,
  inspectVaultArchiveFile,
  restoreEncryptedVaultArchive,
} from '@/storage/vaultArchiveService';
import type { KeeporaVaultHeader } from '@/crypto/envelope';
import { generateRecoveryKey } from '@/utils/id';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/hooks/useTheme';
import { APP_BRAND } from '@/constants/brand';
import { RADIUS, SPACING } from '@/constants/theme';

export default function BackupScreen() {
  const theme = useTheme();
  const bumpDbRevision = useAppStore((s) => s.bumpDbRevision);
  const [tab, setTab] = React.useState<'export' | 'import'>('export');

  // Export state
  const [passphrase, setPassphrase] = React.useState('');
  const [confirmPass, setConfirmPass] = React.useState('');
  const [recoveryKey, setRecoveryKey] = React.useState(() => generateRecoveryKey());
  const [savedKeyAck, setSavedKeyAck] = React.useState(false);

  // Import state
  const [pickedUri, setPickedUri] = React.useState<string | null>(null);
  const [manifest, setManifest] = React.useState<KeeporaVaultHeader | null>(null);
  const [useRecovery, setUseRecovery] = React.useState(false);
  const [unlockInput, setUnlockInput] = React.useState('');
  const [restoreMode, setRestoreMode] = React.useState<'merge' | 'replace'>('merge');

  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<{ text: string; isError?: boolean } | null>(null);

  const handleExport = async () => {
    setMessage(null);
    if (passphrase.length < 8) {
      setMessage({ text: 'Use a strong passphrase (at least 8 characters).', isError: true });
      return;
    }
    if (passphrase !== confirmPass) {
      setMessage({ text: 'Passphrases do not match.', isError: true });
      return;
    }
    if (!savedKeyAck) {
      setMessage({ text: 'Confirm you saved your Emergency Recovery Key offline.', isError: true });
      return;
    }

    setBusy(true);
    try {
      const { raw } = await openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ });
      const res = await exportEncryptedVaultArchive(raw, {
        passphrase,
        recoveryKey,
        shareAfterCreate: true,
      });
      setMessage({
        text: `Exported ${res.filename} (${res.docCount} docs, ${res.fileCount} encrypted files, ${Math.max(1, Math.round(res.byteSize / 1024))} KB).`,
      });
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : 'Export failed.', isError: true });
    } finally {
      setBusy(false);
    }
  };

  const handlePickArchive = async () => {
    setMessage(null);
    const res = await DocumentPicker.getDocumentAsync({
      type: '*/*',
      copyToCacheDirectory: true,
    });
    if (res.canceled || !res.assets[0]) return;
    try {
      const header = await inspectVaultArchiveFile(res.assets[0].uri);
      setPickedUri(res.assets[0].uri);
      setManifest(header);
    } catch (err) {
      setManifest(null);
      setPickedUri(null);
      setMessage({ text: err instanceof Error ? err.message : 'Invalid .vault file.', isError: true });
    }
  };

  const handleRestore = async () => {
    if (!pickedUri || !unlockInput.trim()) return;
    setBusy(true);
    setMessage(null);
    try {
      const { raw } = await openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ });
      const res = await restoreEncryptedVaultArchive(raw, {
        archiveUri: pickedUri,
        credential: useRecovery ? { recoveryKey: unlockInput } : { passphrase: unlockInput },
        mode: restoreMode,
      });
      bumpDbRevision();
      setMessage({
        text: `Restored (${res.mode}): ${res.restoredDocs} docs, ${res.restoredBlobs} files, ${res.restoredAssets} assets, ${res.restoredReminders} reminders.`,
      });
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : 'Restore failed.', isError: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <Ionicons name="arrow-back" size={22} color={theme.text} />
        </Pressable>
        <Text style={[styles.title, { color: theme.text }]}>Encrypted Backup (.vault)</Text>
        <View style={{ width: 22 }} />
      </View>

      <View style={[styles.segment, { backgroundColor: theme.card, borderColor: theme.border }]}>
        {(['export', 'import'] as const).map((t) => (
          <Pressable
            key={t}
            onPress={() => {
              setTab(t);
              setMessage(null);
            }}
            style={[styles.segBtn, tab === t && { backgroundColor: theme.primary }]}
          >
            <Text style={{ fontSize: 13, fontWeight: '700', color: tab === t ? theme.primaryText : theme.textMuted }}>
              {t === 'export' ? 'Export .vault' : 'Import / Restore'}
            </Text>
          </Pressable>
        ))}
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {message ? (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: message.isError ? theme.danger : theme.success }]}>
            <Text style={{ fontSize: 12, fontWeight: '600', color: message.isError ? theme.danger : theme.success }}>
              {message.text}
            </Text>
          </View>
        ) : null}

        {busy ? <ActivityIndicator color={theme.primary} /> : null}

        {tab === 'export' ? (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.cardTitle, { color: theme.text }]}>
              Zero-Knowledge Archive (Magic: {APP_BRAND.vaultMagic})
            </Text>
            <Text style={[styles.sub, { color: theme.textMuted }]}>
              Free forever. Protected with Argon2id + AES-256-GCM. Save the resulting .vault file to Drive, iCloud, USB, or AirDrop.
            </Text>

            <TextInput
              secureTextEntry
              value={passphrase}
              onChangeText={setPassphrase}
              placeholder="Backup passphrase (min 8 chars)"
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.text, backgroundColor: theme.surface, borderColor: theme.border }]}
            />
            <TextInput
              secureTextEntry
              value={confirmPass}
              onChangeText={setConfirmPass}
              placeholder="Confirm passphrase"
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.text, backgroundColor: theme.surface, borderColor: theme.border }]}
            />

            <View style={[styles.rkBox, { backgroundColor: theme.surface, borderColor: theme.warning }]}>
              <View style={styles.rowBetween}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: theme.warning }}>
                  Emergency Recovery Key
                </Text>
                <Pressable onPress={() => setRecoveryKey(generateRecoveryKey())}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: theme.primary }}>Regenerate</Text>
                </Pressable>
              </View>
              <Text selectable style={[styles.rkText, { color: theme.text }]}>
                {recoveryKey}
              </Text>
              <Text style={[styles.sub, { color: theme.textMuted }]}>
                Unlocks this archive even if you forget your passphrase. Keepora cannot recover it for you.
              </Text>
            </View>

            <View style={styles.rowBetween}>
              <Text style={[styles.sub, { color: theme.text, flex: 1, paddingRight: 8 }]}>
                I saved this Recovery Key offline
              </Text>
              <Switch value={savedKeyAck} onValueChange={setSavedKeyAck} />
            </View>

            <Pressable onPress={() => void handleExport()} disabled={busy} style={[styles.primaryBtn, { backgroundColor: theme.primary }]}>
              <Text style={{ color: theme.primaryText, fontWeight: '700' }}>Create & Share .vault Backup</Text>
            </Pressable>
          </View>
        ) : (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Pressable onPress={() => void handlePickArchive()} style={[styles.outlineBtn, { borderColor: theme.primary, backgroundColor: theme.surface }]}>
              <Text style={{ color: theme.primary, fontWeight: '700' }}>
                {pickedUri ? 'Change .vault Archive File' : 'Select .vault Backup File'}
              </Text>
            </Pressable>

            {manifest ? (
              <View style={[styles.manifest, { backgroundColor: theme.surface, borderColor: theme.success }]}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: theme.success }}>
                  ✓ Verified Integrity ({manifest.magic} v{manifest.formatVersion})
                </Text>
                <Text style={[styles.sub, { color: theme.textMuted }]}>
                  {manifest.docCount} documents · {manifest.fileCount} encrypted files · Created{' '}
                  {new Date(manifest.createdAt).toLocaleDateString()}
                </Text>
              </View>
            ) : null}

            <View style={styles.rowBetween}>
              <Text style={[styles.sub, { color: theme.text }]}>Unlock using Emergency Recovery Key</Text>
              <Switch value={useRecovery} onValueChange={setUseRecovery} />
            </View>

            <TextInput
              secureTextEntry={!useRecovery}
              value={unlockInput}
              onChangeText={setUnlockInput}
              placeholder={useRecovery ? 'KPRA-XXXX-XXXX-…' : 'Enter archive passphrase'}
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.text, backgroundColor: theme.surface, borderColor: theme.border }]}
            />

            <View style={styles.modeRow}>
              {(['merge', 'replace'] as const).map((m) => (
                <Pressable
                  key={m}
                  onPress={() => setRestoreMode(m)}
                  style={[
                    styles.modeBtn,
                    {
                      borderColor: restoreMode === m ? theme.primary : theme.border,
                      backgroundColor: restoreMode === m ? theme.primary : theme.surface,
                    },
                  ]}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: restoreMode === m ? theme.primaryText : theme.text }}>
                    {m === 'merge' ? 'Merge Vault' : 'Replace Vault'}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Pressable
              onPress={() => void handleRestore()}
              disabled={busy || !pickedUri || !unlockInput.trim()}
              style={[styles.primaryBtn, { backgroundColor: theme.primary, opacity: pickedUri && unlockInput.trim() ? 1 : 0.5 }]}
            >
              <Text style={{ color: theme.primaryText, fontWeight: '700' }}>Decrypt & Restore Vault</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: SPACING.lg, paddingBottom: SPACING.sm },
  title: { fontSize: 17, fontWeight: '800' },
  segment: { flexDirection: 'row', marginHorizontal: SPACING.lg, padding: 4, borderRadius: RADIUS.md, borderWidth: 1, marginBottom: SPACING.sm },
  segBtn: { flex: 1, paddingVertical: 8, borderRadius: RADIUS.sm, alignItems: 'center' },
  content: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 40 },
  card: { padding: SPACING.md, borderRadius: RADIUS.lg, borderWidth: 1, gap: SPACING.sm },
  cardTitle: { fontSize: 14, fontWeight: '700' },
  sub: { fontSize: 12, lineHeight: 17 },
  input: { borderRadius: RADIUS.md, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 11, fontSize: 13 },
  rkBox: { padding: SPACING.sm, borderRadius: RADIUS.md, borderWidth: 1, gap: 6 },
  rkText: { fontSize: 12, fontFamily: 'monospace', fontWeight: '700' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  primaryBtn: { paddingVertical: 13, borderRadius: RADIUS.md, alignItems: 'center' },
  outlineBtn: { paddingVertical: 12, borderRadius: RADIUS.md, borderWidth: 1, alignItems: 'center' },
  manifest: { padding: SPACING.sm, borderRadius: RADIUS.md, borderWidth: 1, gap: 2 },
  modeRow: { flexDirection: 'row', gap: 8 },
  modeBtn: { flex: 1, paddingVertical: 10, borderRadius: RADIUS.md, borderWidth: 1, alignItems: 'center' },
});
