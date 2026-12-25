import React from 'react';
import {
  ActivityIndicator,
  Modal,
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
import * as ImagePicker from 'expo-image-picker';
import { useTheme } from '@/hooks/useTheme';
import { useAppStore } from '@/store/useAppStore';
import { parseDocumentText } from '@/extraction/parser';
import { EncryptedPdfError, runOnDeviceExtraction } from '@/extraction/pipeline';
import { detectDuplicates } from '@/extraction/dedupe';
import { sha256OfUri } from '@/storage/blobStore';
import { openEncryptedVaultDb } from '@/db/client';
import { listDocumentFingerprints } from '@/repositories/vaultRepository';
import { isVaultPdfAvailable, vaultPdfAdapter } from '../../modules/vault-pdf/src';
import { isVaultOcrAvailable, vaultOcrAdapter } from '../../modules/vault-ocr/src';
import { RADIUS, SPACING } from '@/constants/theme';

const SAMPLE_INVOICE_TEXT = `TAX INVOICE
Infiniti Retail Ltd - Croma
GSTIN: 29AABCI1234F1Z5
Invoice Number: CRM-2026-88412
Invoice Date: 15/06/2026
LG 1.5T Dual Inverter AC 1 42,990.00
V-Guard Stabilizer VG-400 1 3,200.00
Warranty: 1 year comprehensive warranty, 5 years PCB warranty, 10 years compressor warranty
Grand Total: ₹46,190.00`;

interface LockedPdfPromptState {
  uri: string;
  mimeType: string;
  name: string;
  sha256: string;
}

export default function CaptureScreen() {
  const theme = useTheme();
  const currency = useAppStore((s) => s.currency);
  const dateFormat = useAppStore((s) => s.dateFormat);
  const setPendingCapture = useAppStore((s) => s.setPendingCapture);

  const [pastedText, setPastedText] = React.useState('');
  const [busyLabel, setBusyLabel] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  // Password-protected PDF unlock modal state
  const [lockedPdf, setLockedPdf] = React.useState<LockedPdfPromptState | null>(null);
  const [pdfPassword, setPdfPassword] = React.useState('');
  const [storeUnlocked, setStoreUnlocked] = React.useState(true);
  const [pdfError, setPdfError] = React.useState<string | null>(null);

  const nativeReady = isVaultPdfAvailable() && isVaultOcrAvailable();

  const ingestFile = async (
    sourceUri: string,
    mimeType: string,
    originalName: string,
    opts?: { password?: string; unlockedPdfBytes?: Uint8Array; knownSha256?: string; wasPwdLocked?: boolean; storeUnlocked?: boolean }
  ) => {
    setNotice(null);
    setBusyLabel('Checking duplicates & extracting offline…');
    try {
      const sourceHashSha256 = opts?.knownSha256 ?? (await sha256OfUri(sourceUri).catch(() => `hash-${Date.now()}`));

      // Exact SHA-256 duplicate check before OCR
      if (!opts?.password) {
        const { raw } = await openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ });
        const fingerprints = await listDocumentFingerprints(raw);
        const exactMatch = detectDuplicates({ sourceHashSha256 }, fingerprints).find((m) => m.kind === 'exact_file');
        if (exactMatch) {
          setNotice(`Duplicate skipped: "${exactMatch.title}" is already in your vault (SHA-256 match).`);
          return;
        }
      }

      const extraction = await runOnDeviceExtraction({
        uri: sourceUri,
        mimeType,
        pdfPassword: opts?.password,
        defaultCurrency: currency,
        dateFormatPref: dateFormat,
        pdfAdapter: vaultPdfAdapter,
        ocrAdapter: vaultOcrAdapter,
      });

      setPendingCapture({
        sourceUri,
        mimeType,
        originalName,
        sourceHashSha256,
        wasPwdLocked: Boolean(opts?.wasPwdLocked),
        storedUnlocked: opts?.storeUnlocked ?? true,
        unlockedPdfBytes: opts?.unlockedPdfBytes,
        extraction,
      });
      router.replace('/verify');
    } catch (err) {
      if (err instanceof EncryptedPdfError) {
        const hash = opts?.knownSha256 ?? (await sha256OfUri(sourceUri).catch(() => `hash-${Date.now()}`));
        setPdfPassword('');
        setPdfError(null);
        setLockedPdf({ uri: sourceUri, mimeType, name: originalName, sha256: hash });
        return;
      }
      setNotice(err instanceof Error ? err.message : 'Unable to process document.');
    } finally {
      setBusyLabel(null);
    }
  };

  const handleUnlockPdf = async () => {
    if (!lockedPdf || !pdfPassword) return;
    setPdfError(null);
    setBusyLabel('Unlocking PDF strictly in RAM…');
    try {
      const unlockedBytes =
        storeUnlocked && vaultPdfAdapter
          ? await vaultPdfAdapter.unlockInMemory(lockedPdf.uri, pdfPassword)
          : undefined;

      const target = lockedPdf;
      const pwd = pdfPassword;
      const keepUnlocked = storeUnlocked;
      setLockedPdf(null);
      await ingestFile(target.uri, target.mimeType, target.name, {
        password: pwd,
        unlockedPdfBytes: unlockedBytes,
        knownSha256: target.sha256,
        wasPwdLocked: true,
        storeUnlocked: keepUnlocked,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setPdfError(
        msg.includes('WRONG_PDF_PASSWORD')
          ? 'Incorrect password. Please try again.'
          : msg || 'Failed to unlock PDF.'
      );
      setBusyLabel(null);
    }
  };

  const openTextVerify = (sourceUri: string, mimeType: string, originalName: string, text: string) => {
    const extraction = parseDocumentText(text, {
      engine: sourceUri === 'sample://invoice' ? 'pdf_text' : 'manual',
      defaultCurrency: currency,
      dateFormatPref: dateFormat,
    });
    setPendingCapture({
      sourceUri,
      mimeType,
      originalName,
      sourceHashSha256: `text-${Date.now()}`,
      wasPwdLocked: false,
      extraction,
    });
    router.replace('/verify');
  };

  const handleCamera = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      setNotice('Camera permission is required to scan physical documents.');
      return;
    }
    const res = await ImagePicker.launchCameraAsync({ quality: 0.85, allowsEditing: true });
    if (!res.canceled && res.assets[0]) {
      const a = res.assets[0];
      await ingestFile(a.uri, a.mimeType ?? 'image/jpeg', a.fileName ?? 'scan.jpg');
    }
  };

  const handlePickPdf = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/*'],
      copyToCacheDirectory: true,
    });
    if (!res.canceled && res.assets[0]) {
      const a = res.assets[0];
      await ingestFile(a.uri, a.mimeType ?? 'application/pdf', a.name);
    }
  };

  const handleGallery = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ quality: 0.9 });
    if (!res.canceled && res.assets[0]) {
      const a = res.assets[0];
      await ingestFile(a.uri, a.mimeType ?? 'image/jpeg', a.fileName ?? 'photo.jpg');
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.text }]}>Add to Keepora Vault</Text>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Ionicons name="close" size={24} color={theme.text} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.engineBadge, { backgroundColor: theme.card, borderColor: nativeReady ? theme.success : theme.warning }]}>
          <Ionicons
            name={nativeReady ? 'hardware-chip-outline' : 'information-circle-outline'}
            size={16}
            color={nativeReady ? theme.success : theme.warning}
          />
          <Text style={[styles.engineText, { color: theme.textMuted }]}>
            {nativeReady
              ? 'Native offline PDFKit/PDFBox + Vision/ML Kit OCR active.'
              : 'Preview runtime detected — build a Dev Client to enable native PDF unlock & Vision/ML Kit OCR.'}
          </Text>
        </View>

        {busyLabel ? (
          <View style={[styles.busyCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <ActivityIndicator color={theme.primary} />
            <Text style={[styles.sub, { color: theme.text }]}>{busyLabel}</Text>
          </View>
        ) : null}

        {notice ? (
          <View style={[styles.noticeCard, { backgroundColor: theme.card, borderColor: theme.warning }]}>
            <Text style={[styles.noticeText, { color: theme.warning }]}>{notice}</Text>
          </View>
        ) : null}

        <View style={styles.grid}>
          <ActionTile
            icon="camera-outline"
            title="Scan Document"
            subtitle="Camera capture"
            primary
            theme={theme}
            onPress={() => void handleCamera()}
          />
          <ActionTile
            icon="document-lock-outline"
            title="Import PDF"
            subtitle="Unlock & text-first"
            theme={theme}
            onPress={() => void handlePickPdf()}
          />
          <ActionTile
            icon="images-outline"
            title="Import Photo"
            subtitle="JPG / PNG / HEIC"
            theme={theme}
            onPress={() => void handleGallery()}
          />
          <ActionTile
            icon="flask-outline"
            title="Try Sample Bill"
            subtitle="AC + Stabilizer GST"
            theme={theme}
            onPress={() => openTextVerify('sample://invoice', 'application/pdf', 'Croma_AC_Invoice.pdf', SAMPLE_INVOICE_TEXT)}
          />
        </View>

        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Paste Bill / Policy Text</Text>
          <TextInput
            multiline
            numberOfLines={4}
            value={pastedText}
            onChangeText={setPastedText}
            placeholder="Paste invoice or insurance text to test offline regex & template extraction…"
            placeholderTextColor={theme.textMuted}
            style={[styles.textarea, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text }]}
          />
          <Pressable
            onPress={() => openTextVerify('paste://manual', 'text/plain', 'Pasted_Record.txt', pastedText)}
            style={[styles.btn, { backgroundColor: theme.primary, opacity: pastedText.trim() ? 1 : 0.5 }]}
            disabled={!pastedText.trim()}
          >
            <Text style={[styles.btnText, { color: theme.primaryText }]}>Extract Fields Locally</Text>
          </Pressable>
        </View>
      </ScrollView>

      {/* Password-Protected PDF Unlock Modal */}
      <Modal visible={Boolean(lockedPdf)} transparent animationType="fade" onRequestClose={() => setLockedPdf(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.modalTitle, { color: theme.text }]}>Unlock Password-Protected PDF</Text>
            <Text style={[styles.sub, { color: theme.textMuted }]}>
              {lockedPdf?.name} is encrypted. Decryption happens strictly in memory on your phone.
            </Text>
            <TextInput
              secureTextEntry
              value={pdfPassword}
              onChangeText={setPdfPassword}
              placeholder="Enter PDF password (e.g., DDMMYYYY)"
              placeholderTextColor={theme.textMuted}
              style={[styles.pwdInput, { backgroundColor: theme.surface, borderColor: pdfError ? theme.danger : theme.border, color: theme.text }]}
              autoFocus
            />
            {pdfError ? <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '600' }}>{pdfError}</Text> : null}
            <View style={styles.switchRow}>
              <Text style={[styles.switchLabel, { color: theme.text }]}>
                Store unlocked inside encrypted vault (recommended)
              </Text>
              <Switch value={storeUnlocked} onValueChange={setStoreUnlocked} />
            </View>
            <View style={styles.modalBtns}>
              <Pressable
                onPress={() => setLockedPdf(null)}
                style={[styles.modalBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
              >
                <Text style={{ color: theme.text, fontWeight: '600' }}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleUnlockPdf()}
                style={[styles.modalBtn, { backgroundColor: theme.primary, borderColor: theme.primary }]}
              >
                <Text style={{ color: theme.primaryText, fontWeight: '700' }}>Unlock & Extract</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function ActionTile({
  icon,
  title,
  subtitle,
  primary,
  theme,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  primary?: boolean;
  theme: ReturnType<typeof useTheme>;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.tile,
        {
          backgroundColor: primary ? theme.primary : theme.card,
          borderColor: primary ? theme.primary : theme.border,
        },
      ]}
    >
      <Ionicons name={icon} size={26} color={primary ? theme.primaryText : theme.primary} />
      <Text style={[styles.tileTitle, { color: primary ? theme.primaryText : theme.text }]}>{title}</Text>
      <Text style={[styles.tileSub, { color: primary ? theme.primaryText : theme.textMuted, opacity: primary ? 0.85 : 1 }]}>
        {subtitle}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: SPACING.lg, paddingBottom: SPACING.sm },
  title: { fontSize: 20, fontWeight: '800' },
  content: { padding: SPACING.lg, gap: SPACING.md },
  sub: { fontSize: 13, lineHeight: 19 },
  engineBadge: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: SPACING.sm, borderRadius: RADIUS.md, borderWidth: 1 },
  engineText: { flex: 1, fontSize: 11, lineHeight: 16 },
  busyCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1 },
  noticeCard: { padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1 },
  noticeText: { fontSize: 12, fontWeight: '600', lineHeight: 17 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  tile: { width: '48.6%', padding: SPACING.lg, borderRadius: RADIUS.lg, borderWidth: 1, gap: 6 },
  tileTitle: { fontSize: 14, fontWeight: '700' },
  tileSub: { fontSize: 12 },
  card: { padding: SPACING.md, borderRadius: RADIUS.lg, borderWidth: 1, gap: SPACING.sm },
  cardTitle: { fontSize: 14, fontWeight: '700' },
  textarea: { borderRadius: RADIUS.md, borderWidth: 1, padding: SPACING.md, minHeight: 92, fontSize: 13, textAlignVertical: 'top' },
  btn: { paddingVertical: 12, borderRadius: RADIUS.md, alignItems: 'center' },
  btnText: { fontSize: 14, fontWeight: '700' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: SPACING.lg },
  modalCard: { borderRadius: RADIUS.xl, borderWidth: 1, padding: SPACING.lg, gap: SPACING.sm },
  modalTitle: { fontSize: 17, fontWeight: '800' },
  pwdInput: { borderRadius: RADIUS.md, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12, fontSize: 14 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  switchLabel: { flex: 1, fontSize: 12, fontWeight: '500' },
  modalBtns: { flexDirection: 'row', gap: 10, marginTop: 6 },
  modalBtn: { flex: 1, paddingVertical: 12, borderRadius: RADIUS.md, borderWidth: 1, alignItems: 'center' },
});
