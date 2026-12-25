import React from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Sharing from 'expo-sharing';
import { openEncryptedVaultDb } from '@/db/client';
import {
  DocumentDetailBundle,
  DocumentFileRow,
  getDocumentDetail,
  softDeleteDocument,
  updateDocumentMetadata,
} from '@/repositories/vaultRepository';
import {
  readDecryptedBlob,
  wipeEphemeralCache,
  writeEphemeralPlaintextFile,
} from '@/storage/blobStore';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/hooks/useTheme';
import { formatMinorAmount } from '@/utils/currency';
import { formatDatePref } from '@/utils/dates';
import { RADIUS, SPACING } from '@/constants/theme';

export default function DocumentDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const dateFormat = useAppStore((s) => s.dateFormat);
  const dbRevision = useAppStore((s) => s.dbRevision);
  const bumpDbRevision = useAppStore((s) => s.bumpDbRevision);

  const [bundle, setBundle] = React.useState<DocumentDetailBundle | null>(null);
  const [editing, setEditing] = React.useState(false);
  const [editTitle, setEditTitle] = React.useState('');
  const [editMerchant, setEditMerchant] = React.useState('');
  const [editNotes, setEditNotes] = React.useState('');
  const [showOcr, setShowOcr] = React.useState(false);
  const [statusMsg, setStatusMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!id) return;
    let active = true;
    (async () => {
      const { raw } = await openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ });
      const data = await getDocumentDetail(raw, id);
      if (active && data) {
        setBundle(data);
        setEditTitle(data.document.title);
        setEditMerchant(data.document.merchant ?? '');
        setEditNotes(data.document.notes ?? '');
      }
    })();
    return () => {
      active = false;
    };
  }, [id, dbRevision]);

  const decryptToTemp = async (f: DocumentFileRow) => {
    const bytes = await readDecryptedBlob({
      fileId: f.id,
      relativePath: f.relative_path,
      fileKeyWrap: f.file_key_wrap,
      cipherNonce: f.cipher_nonce,
    });
    return writeEphemeralPlaintextFile({ filename: f.original_name, bytes });
  };

  const handlePreview = async (f: DocumentFileRow) => {
    try {
      setStatusMsg('Decrypting into ephemeral cache…');
      const tempFile = await decryptToTemp(f);
      if (await tempFile.canPreview({ mimeType: f.mime_type })) {
        await tempFile.preview({ title: f.original_name, mimeType: f.mime_type });
      } else {
        setStatusMsg('Device cannot preview this file type directly. Try Share Copy.');
      }
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Preview failed.');
    }
  };

  const handleShare = async (f: DocumentFileRow) => {
    try {
      const tempFile = await decryptToTemp(f);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(tempFile.uri, {
          mimeType: f.mime_type,
          dialogTitle: `Share ${f.original_name}`,
        });
      }
      // Wipe decrypted plaintext from temp cache right after share sheet returns
      wipeEphemeralCache();
      setStatusMsg('Shared copy wiped from temporary cache.');
    } catch (err) {
      wipeEphemeralCache();
      setStatusMsg(err instanceof Error ? err.message : 'Share failed.');
    }
  };

  const handleSaveMeta = async () => {
    if (!bundle) return;
    const { raw } = await openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ });
    await updateDocumentMetadata(raw, bundle.document.id, {
      title: editTitle.trim() || bundle.document.title,
      merchant: editMerchant.trim() || null,
      notes: editNotes.trim() || null,
    });
    setEditing(false);
    bumpDbRevision();
  };

  const handleMoveToTrash = () => {
    if (!bundle) return;
    Alert.alert('Move to Trash?', 'This document can be restored from Trash for 30 days.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Move to Trash',
        style: 'destructive',
        onPress: async () => {
          const { raw } = await openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ });
          await softDeleteDocument(raw, bundle.document.id);
          bumpDbRevision();
          router.back();
        },
      },
    ]);
  };

  if (!bundle) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg, justifyContent: 'center', alignItems: 'center' }]}>
        <Text style={{ color: theme.textMuted }}>Loading encrypted record…</Text>
      </SafeAreaView>
    );
  }

  const doc = bundle.document;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <Ionicons name="arrow-back" size={22} color={theme.text} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: theme.text }]} numberOfLines={1}>
          Document Detail
        </Text>
        <Pressable onPress={handleMoveToTrash} hitSlop={8}>
          <Ionicons name="trash-outline" size={20} color={theme.danger} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {statusMsg ? (
          <View style={[styles.notice, { backgroundColor: theme.card, borderColor: theme.primary }]}>
            <Text style={{ color: theme.primary, fontSize: 12, fontWeight: '600' }}>{statusMsg}</Text>
          </View>
        ) : null}

        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <View style={styles.rowBetween}>
            <Text style={[styles.badge, { color: theme.primary, backgroundColor: theme.surface }]}>
              {doc.doc_type.toUpperCase()}
            </Text>
            <Pressable onPress={() => setEditing(!editing)}>
              <Text style={{ color: theme.primary, fontSize: 12, fontWeight: '700' }}>
                {editing ? 'Cancel' : 'Edit'}
              </Text>
            </Pressable>
          </View>

          {editing ? (
            <View style={{ gap: 8 }}>
              <TextInput
                value={editTitle}
                onChangeText={setEditTitle}
                style={[styles.input, { color: theme.text, backgroundColor: theme.surface, borderColor: theme.border }]}
                placeholder="Title"
                placeholderTextColor={theme.textMuted}
              />
              <TextInput
                value={editMerchant}
                onChangeText={setEditMerchant}
                style={[styles.input, { color: theme.text, backgroundColor: theme.surface, borderColor: theme.border }]}
                placeholder="Merchant / Provider"
                placeholderTextColor={theme.textMuted}
              />
              <TextInput
                value={editNotes}
                onChangeText={setEditNotes}
                multiline
                style={[styles.input, { color: theme.text, backgroundColor: theme.surface, borderColor: theme.border, minHeight: 72 }]}
                placeholder="Notes…"
                placeholderTextColor={theme.textMuted}
              />
              <Pressable onPress={() => void handleSaveMeta()} style={[styles.primaryBtn, { backgroundColor: theme.primary }]}>
                <Text style={{ color: theme.primaryText, fontWeight: '700' }}>Save Changes</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <Text style={[styles.title, { color: theme.text }]}>{doc.title}</Text>
              <Text style={[styles.amount, { color: theme.text }]}>
                {formatMinorAmount(doc.amount_minor, doc.currency)}
              </Text>
              <MetaRow label="Merchant" value={doc.merchant ?? '—'} theme={theme} />
              <MetaRow label="Invoice / Policy #" value={doc.doc_number ?? '—'} theme={theme} />
              <MetaRow label="Date" value={formatDatePref(doc.doc_date, dateFormat)} theme={theme} />
              {doc.tax_id ? <MetaRow label="GSTIN / VAT" value={doc.tax_id} theme={theme} /> : null}
              <MetaRow label="Extraction Engine" value={doc.ocr_status} theme={theme} />
              {doc.notes ? <Text style={[styles.notes, { color: theme.textMuted }]}>{doc.notes}</Text> : null}
            </>
          )}
        </View>

        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Encrypted Files ({bundle.files.length})</Text>
          {bundle.files.length === 0 ? (
            <Text style={[styles.muted, { color: theme.textMuted }]}>Metadata-only record (no attached file).</Text>
          ) : (
            bundle.files.map((f) => (
              <View key={f.id} style={[styles.fileRow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.fileName, { color: theme.text }]} numberOfLines={1}>
                    🔒 {f.original_name}
                  </Text>
                  <Text style={[styles.muted, { color: theme.textMuted }]}>
                    {Math.max(1, Math.round(f.byte_size / 1024))} KB · AES-256-GCM
                    {f.was_pwd_locked ? ' · Unlocked in RAM' : ''}
                  </Text>
                </View>
                <Pressable onPress={() => void handlePreview(f)} style={styles.iconAction}>
                  <Ionicons name="eye-outline" size={20} color={theme.primary} />
                </Pressable>
                <Pressable onPress={() => void handleShare(f)} style={styles.iconAction}>
                  <Ionicons name="share-outline" size={20} color={theme.primary} />
                </Pressable>
              </View>
            ))
          )}
        </View>

        {bundle.linkedAssets.length > 0 ? (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>
              Linked Assets ({bundle.linkedAssets.length})
            </Text>
            {bundle.linkedAssets.map((a) => (
              <Pressable
                key={a.id}
                onPress={() => router.push(`/asset/${a.id}` as never)}
                style={[styles.linkRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.fileName, { color: theme.text }]}>{a.name}</Text>
                  <Text style={[styles.muted, { color: theme.textMuted }]}>
                    {a.category} · {formatMinorAmount(a.allocated_minor, doc.currency, { hideDecimalsIfWhole: true })}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={theme.textMuted} />
              </Pressable>
            ))}
          </View>
        ) : null}

        {bundle.reminders.length > 0 ? (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>
              Scheduled Reminders ({bundle.reminders.length})
            </Text>
            {bundle.reminders.map((r) => (
              <View key={r.id} style={styles.remRow}>
                <Ionicons name="notifications-outline" size={16} color={theme.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.fileName, { color: theme.text }]}>{r.title}</Text>
                  <Text style={[styles.muted, { color: theme.textMuted }]}>
                    Due {formatDatePref(r.due_at, dateFormat)} · Alert −{r.lead_offset_days}d · {r.status}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {bundle.rawOcrText ? (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Pressable style={styles.rowBetween} onPress={() => setShowOcr(!showOcr)}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>Extracted OCR Text</Text>
              <Text style={{ color: theme.primary, fontSize: 12, fontWeight: '700' }}>
                {showOcr ? 'Hide' : 'Show'}
              </Text>
            </Pressable>
            {showOcr ? (
              <Text selectable style={[styles.ocrText, { color: theme.textMuted }]}>
                {bundle.rawOcrText}
              </Text>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function MetaRow({ label, value, theme }: { label: string; value: string; theme: ReturnType<typeof useTheme> }) {
  return (
    <View style={styles.metaRow}>
      <Text style={[styles.muted, { color: theme.textMuted }]}>{label}</Text>
      <Text style={[styles.metaVal, { color: theme.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: SPACING.lg, paddingBottom: SPACING.sm },
  headerTitle: { fontSize: 17, fontWeight: '800' },
  content: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 40 },
  notice: { padding: SPACING.sm, borderRadius: RADIUS.md, borderWidth: 1 },
  card: { padding: SPACING.md, borderRadius: RADIUS.lg, borderWidth: 1, gap: SPACING.sm },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badge: { fontSize: 11, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 3, borderRadius: RADIUS.sm },
  title: { fontSize: 18, fontWeight: '800' },
  amount: { fontSize: 22, fontWeight: '800', fontVariant: ['tabular-nums'] },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
  metaVal: { fontSize: 13, fontWeight: '600' },
  muted: { fontSize: 12 },
  notes: { fontSize: 13, marginTop: 4, lineHeight: 19 },
  input: { borderRadius: RADIUS.md, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13 },
  primaryBtn: { paddingVertical: 12, borderRadius: RADIUS.md, alignItems: 'center' },
  sectionTitle: { fontSize: 14, fontWeight: '700' },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: SPACING.sm, borderRadius: RADIUS.md, borderWidth: 1 },
  fileName: { fontSize: 13, fontWeight: '600' },
  iconAction: { padding: 6 },
  linkRow: { flexDirection: 'row', alignItems: 'center', padding: SPACING.sm, borderRadius: RADIUS.md, borderWidth: 1 },
  remRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  ocrText: { fontSize: 12, fontFamily: 'monospace', lineHeight: 18 },
});
