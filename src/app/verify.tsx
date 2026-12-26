import React from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { openEncryptedVaultDb } from '@/db/client';
import {
  assignReminderOsNotifId,
  listDocumentFingerprints,
  listReminders,
  saveVerifiedDocument,
} from '@/repositories/vaultRepository';
import { encryptAndStoreBlob, encryptAndStoreFromUri } from '@/storage/blobStore';
import { detectDuplicates, DuplicateMatch } from '@/extraction/dedupe';
import { reconcileNativeNotificationQueue } from '@/reminders/scheduler';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/hooks/useTheme';
import { addMonthsClamped, parseLocaleDate } from '@/utils/dates';
import { formatMinorAmount, parseAmountToMinor } from '@/utils/currency';
import { normalizeMimeType } from '@/utils/files';
import { RADIUS, SPACING } from '@/constants/theme';

export default function VerifyScreen() {
  const theme = useTheme();
  const pending = useAppStore((s) => s.pendingCapture);
  const setPendingCapture = useAppStore((s) => s.setPendingCapture);
  const deviceId = useAppStore((s) => s.deviceId) ?? 'local-device';
  const dateFormat = useAppStore((s) => s.dateFormat);
  const bumpDbRevision = useAppStore((s) => s.bumpDbRevision);

  const ext = pending?.extraction;
  const [title, setTitle] = React.useState(
    ext?.fields.merchant?.value
      ? `${String(ext.fields.merchant.value)} — ${pending?.originalName ?? 'Record'}`
      : pending?.originalName ?? 'New Document'
  );
  const [merchant, setMerchant] = React.useState(String(ext?.fields.merchant?.value ?? ''));
  const [docNumber, setDocNumber] = React.useState(String(ext?.fields.docNumber?.value ?? ''));
  const [dateInput, setDateInput] = React.useState(String(ext?.fields.docDate?.value ?? ''));
  const [taxId, setTaxId] = React.useState(String(ext?.fields.taxId?.value ?? ''));
  const [serialNumber, setSerialNumber] = React.useState(String(ext?.fields.serialNumber?.value ?? ''));
  const [amountInput, setAmountInput] = React.useState(
    typeof ext?.fields.totalAmount?.value === 'number'
      ? (ext.fields.totalAmount.value / 100).toFixed(2)
      : ''
  );
  const [splitAssets, setSplitAssets] = React.useState((ext?.lineItems.length ?? 0) > 0);
  const [autoReminders, setAutoReminders] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [dupWarning, setDupWarning] = React.useState<DuplicateMatch | null>(null);

  React.useEffect(() => {
    if (!pending) return;
    let active = true;
    (async () => {
      const { raw } = await openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ });
      const fps = await listDocumentFingerprints(raw);
      const parsedDate = parseLocaleDate(dateInput, dateFormat)?.epochMs ?? null;
      const matches = detectDuplicates(
        {
          merchant,
          docNumber,
          docDate: parsedDate,
          amountMinor: parseAmountToMinor(amountInput),
          sourceHashSha256: pending.sourceHashSha256,
        },
        fps
      );
      if (active) setDupWarning(matches[0] ?? null);
    })();
    return () => {
      active = false;
    };
  }, [pending, merchant, docNumber, dateInput, amountInput, dateFormat]);

  if (!pending || !ext) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg, justifyContent: 'center', alignItems: 'center' }]}>
        <Text style={{ color: theme.textMuted }}>No pending capture to verify.</Text>
        <Pressable onPress={() => router.back()} style={{ marginTop: 12 }}>
          <Text style={{ color: theme.primary, fontWeight: '700' }}>Close</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  const levelColor = (key: string) => {
    const lvl = ext.fields[key]?.level ?? 'low';
    if (lvl === 'high') return theme.success;
    if (lvl === 'medium') return theme.warning;
    return theme.danger;
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const { raw } = await openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ });
      const parsedDate = parseLocaleDate(dateInput, dateFormat)?.epochMs ?? Date.now();
      const amountMinor = parseAmountToMinor(amountInput);

      // Encrypt actual document bytes into app-private blob store (envelope DEK wrapped by File KEK)
      const normalizedMime = normalizeMimeType(pending.mimeType, pending.originalName);
      let encryptedFileMeta;
      const isVirtual =
        pending.sourceUri.startsWith('sample://') || pending.sourceUri.startsWith('paste://');
      if (pending.unlockedPdfBytes) {
        const stored = await encryptAndStoreBlob(pending.unlockedPdfBytes);
        encryptedFileMeta = {
          ...stored,
          mimeType: normalizedMime,
          originalName: pending.originalName,
          wasPwdLocked: true,
          storedUnlocked: true,
        };
      } else if (!isVirtual && pending.sourceUri.length > 0) {
        const stored = await encryptAndStoreFromUri(pending.sourceUri);
        encryptedFileMeta = {
          ...stored,
          mimeType: normalizedMime,
          originalName: pending.originalName,
          wasPwdLocked: pending.wasPwdLocked,
          storedUnlocked: pending.storedUnlocked ?? true,
        };
      }

      const newAssets =
        splitAssets && ext.lineItems.length > 0
          ? ext.lineItems.map((item, idx) => ({
              name: item.label,
              category: 'appliance',
              priceMinor: item.unitPriceMinor ?? null,
              serialNumber: idx === 0 && serialNumber ? serialNumber : null,
              warranties:
                idx === 0 && ext.warrantyHints.length > 0
                  ? ext.warrantyHints.map((h) => ({
                      componentName: h.componentName,
                      warrantyType: h.componentName.toLowerCase().includes('comp') ? 'manufacturer' : 'component',
                      startDate: parsedDate,
                      endDate: addMonthsClamped(parsedDate, h.durationMonths),
                      provider: merchant || null,
                    }))
                  : [],
            }))
          : [];

      const remindersToCreate =
        autoReminders && ext.warrantyHints.length > 0
          ? ext.warrantyHints.slice(0, 2).flatMap((h) => {
              const expiryMs = addMonthsClamped(parsedDate, h.durationMonths);
              return [
                {
                  title: `${merchant || title} · ${h.componentName} warranty expires`,
                  reminderType: 'warranty' as const,
                  dueAt: expiryMs,
                  leadOffsetDays: 30,
                },
                {
                  title: `${merchant || title} · ${h.componentName} warranty (7d left)`,
                  reminderType: 'warranty' as const,
                  dueAt: expiryMs,
                  leadOffsetDays: 7,
                },
              ];
            })
          : [];

      const docId = await saveVerifiedDocument(raw, {
        deviceId,
        categoryId: ext.suggestedCategoryId,
        docType: ext.docType,
        title: title.trim() || pending.originalName,
        merchant: merchant.trim() || null,
        docNumber: docNumber.trim() || null,
        docDate: parsedDate,
        amountMinor,
        taxId: taxId.trim() || null,
        currency: ext.currency,
        ocrStatus: ext.engine,
        rawOcrText: ext.rawText,
        fieldsJson: JSON.stringify(ext.fields),
        overallConfidence: ext.overallConfidence,
        engine: ext.engine,
        templateId: ext.templateId,
        sourceHashSha256: encryptedFileMeta?.sha256Plain ?? pending.sourceHashSha256,
        encryptedFile: encryptedFileMeta,
        newAssets,
        reminders: remindersToCreate,
      });

      // Immediately reconcile offline OS notification queue (iOS 60-slot rolling cap)
      const allReminders = await listReminders(raw);
      await reconcileNativeNotificationQueue(
        allReminders.map((r) => ({
          id: r.id,
          title: r.title,
          reminderType: r.reminder_type,
          dueAt: r.due_at,
          leadOffsetDays: r.lead_offset_days,
          fireAt: r.fire_at,
          localHour: r.local_hour,
          localMinute: r.local_minute,
          rrule: r.rrule,
          status: r.status,
          snoozedUntil: r.snoozed_until,
          osNotifId: r.os_notif_id,
          deletedAt: r.deleted_at,
        })),
        (id, osId) => assignReminderOsNotifId(raw, id, osId)
      ).catch(() => {
        // Non-fatal in simulator / permission-denied state
      });

      bumpDbRevision();
      setPendingCapture(null);
      router.replace(`/document/${docId}` as never);
    } catch (err) {
      Alert.alert('Could not save document', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()}>
          <Text style={{ color: theme.primary, fontWeight: '600' }}>Cancel</Text>
        </Pressable>
        <Text style={[styles.title, { color: theme.text }]}>Verify Extraction</Text>
        <Text style={{ color: theme.success, fontSize: 12, fontWeight: '700' }}>
          {Math.round(ext.overallConfidence * 100)}% match
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.banner, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.bannerTitle, { color: theme.text }]}>
            Type: {ext.docType.toUpperCase()} · Engine: {ext.engine}
            {pending.wasPwdLocked ? ' · Unlocked PDF' : ''}
          </Text>
          {ext.templateId ? (
            <Text style={[styles.bannerSub, { color: theme.success }]}>Template matched: {ext.templateId}</Text>
          ) : (
            <Text style={[styles.bannerSub, { color: theme.textMuted }]}>Generic locale-aware rules applied</Text>
          )}
        </View>

        {dupWarning ? (
          <View style={[styles.banner, { backgroundColor: theme.card, borderColor: theme.warning }]}>
            <Text style={[styles.bannerTitle, { color: theme.warning }]}>Possible Duplicate Detected</Text>
            <Text style={[styles.bannerSub, { color: theme.textMuted }]}>
              Matches “{dupWarning.title}”: {dupWarning.reason}
            </Text>
          </View>
        ) : null}

        <FieldInput label="Record Title" value={title} onChangeText={setTitle} color={theme.primary} theme={theme} />
        <FieldInput label="Merchant / Provider" value={merchant} onChangeText={setMerchant} color={levelColor('merchant')} theme={theme} />
        <FieldInput label="Invoice / Policy #" value={docNumber} onChangeText={setDocNumber} color={levelColor('docNumber')} theme={theme} />
        <FieldInput label="Date (YYYY-MM-DD / DD/MM/YYYY)" value={dateInput} onChangeText={setDateInput} color={levelColor('docDate')} theme={theme} />
        <FieldInput label={`Amount (${ext.currency})`} value={amountInput} onChangeText={setAmountInput} color={levelColor('totalAmount')} theme={theme} />
        <FieldInput label="GSTIN / VAT ID" value={taxId} onChangeText={setTaxId} color={levelColor('taxId')} theme={theme} />
        <FieldInput label="Serial / IMEI" value={serialNumber} onChangeText={setSerialNumber} color={levelColor('serialNumber')} theme={theme} placeholder="Optional — add for faster claims" />

        {ext.lineItems.length > 0 ? (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.switchRow}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>
                Multi-Asset Split ({ext.lineItems.length} items)
              </Text>
              <Switch value={splitAssets} onValueChange={setSplitAssets} />
            </View>
            {ext.lineItems.map((item, idx) => (
              <Text key={idx} style={[styles.itemText, { color: theme.textMuted }]}>
                • {item.label} ({formatMinorAmount(item.unitPriceMinor, ext.currency, { hideDecimalsIfWhole: true })})
              </Text>
            ))}
          </View>
        ) : null}

        {ext.warrantyHints.length > 0 ? (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.switchRow}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>
                Tiered Warranties & Auto-Reminders ({ext.warrantyHints.length})
              </Text>
              <Switch value={autoReminders} onValueChange={setAutoReminders} />
            </View>
            {ext.warrantyHints.map((h, idx) => (
              <Text key={idx} style={[styles.itemText, { color: theme.success }]}>
                ✓ {h.componentName}: {h.durationMonths} months
              </Text>
            ))}
          </View>
        ) : null}

        <Pressable
          onPress={() => void handleSave()}
          disabled={saving}
          style={[styles.saveBtn, { backgroundColor: theme.primary }]}
        >
          <Text style={[styles.saveText, { color: theme.primaryText }]}>
            {saving ? 'Encrypting & Saving…' : 'Confirm & Save to Keepora Vault'}
          </Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

function FieldInput({
  label,
  value,
  onChangeText,
  color,
  theme,
  placeholder,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  color: string;
  theme: ReturnType<typeof useTheme>;
  placeholder?: string;
}) {
  return (
    <View style={[styles.fieldCard, { backgroundColor: theme.card, borderColor: color }]}>
      <View style={styles.fieldHead}>
        <Text style={[styles.fieldLabel, { color: theme.textMuted }]}>{label}</Text>
        <Text style={{ fontSize: 10, color, fontWeight: '700' }}>●</Text>
      </View>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={theme.textMuted}
        style={[styles.fieldInput, { color: theme.text }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: SPACING.lg },
  title: { fontSize: 17, fontWeight: '800' },
  content: { padding: SPACING.lg, gap: SPACING.sm, paddingBottom: 40 },
  banner: { padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1, marginBottom: 4 },
  bannerTitle: { fontSize: 13, fontWeight: '700' },
  bannerSub: { fontSize: 12, marginTop: 2 },
  fieldCard: { paddingHorizontal: SPACING.md, paddingVertical: 8, borderRadius: RADIUS.md, borderWidth: 1 },
  fieldHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  fieldLabel: { fontSize: 11, fontWeight: '600' },
  fieldInput: { fontSize: 14, fontWeight: '600', paddingVertical: 4 },
  card: { padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1, gap: 6, marginTop: 4 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontSize: 13, fontWeight: '700', flex: 1, paddingRight: 8 },
  itemText: { fontSize: 12 },
  saveBtn: { marginTop: SPACING.md, paddingVertical: 14, borderRadius: RADIUS.md, alignItems: 'center' },
  saveText: { fontSize: 15, fontWeight: '700' },
});
