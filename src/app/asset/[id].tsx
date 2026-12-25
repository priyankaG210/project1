import React from 'react';
import {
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
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { openEncryptedVaultDb } from '@/db/client';
import {
  addAssetServiceLog,
  addAssetWarranty,
  AssetDetailBundle,
  getAssetDetail,
} from '@/repositories/vaultRepository';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/hooks/useTheme';
import { formatMinorAmount, parseAmountToMinor } from '@/utils/currency';
import { addMonthsClamped, daysUntil, formatDatePref } from '@/utils/dates';
import { RADIUS, SPACING } from '@/constants/theme';

export default function AssetDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const dateFormat = useAppStore((s) => s.dateFormat);
  const dbRevision = useAppStore((s) => s.dbRevision);
  const bumpDbRevision = useAppStore((s) => s.bumpDbRevision);

  const [bundle, setBundle] = React.useState<AssetDetailBundle | null>(null);

  // Add warranty tier modal
  const [showWarrModal, setShowWarrModal] = React.useState(false);
  const [compName, setCompName] = React.useState('Extended Warranty');
  const [monthsText, setMonthsText] = React.useState('24');

  // Add service log modal
  const [showSvcModal, setShowSvcModal] = React.useState(false);
  const [issue, setIssue] = React.useState('');
  const [center, setCenter] = React.useState('');
  const [costText, setCostText] = React.useState('0');
  const [underWarr, setUnderWarr] = React.useState(true);

  React.useEffect(() => {
    if (!id) return;
    let active = true;
    (async () => {
      const { raw } = await openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ });
      const data = await getAssetDetail(raw, id);
      if (active) setBundle(data);
    })();
    return () => {
      active = false;
    };
  }, [id, dbRevision]);

  const handleAddWarranty = async () => {
    if (!bundle) return;
    const months = Math.max(1, Number(monthsText) || 12);
    const start = bundle.asset.purchase_date ?? Date.now();
    const { raw } = await openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ });
    await addAssetWarranty(raw, {
      assetId: bundle.asset.id,
      componentName: compName.trim() || 'Extended Warranty',
      warrantyType: 'extended',
      startDate: start,
      endDate: addMonthsClamped(start, months),
      provider: bundle.asset.merchant,
    });
    setShowWarrModal(false);
    bumpDbRevision();
  };

  const handleAddService = async () => {
    if (!bundle || !issue.trim()) return;
    const { raw } = await openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ });
    await addAssetServiceLog(raw, {
      assetId: bundle.asset.id,
      serviceDate: Date.now(),
      serviceCenter: center.trim() || null,
      issueSummary: issue.trim(),
      costMinor: parseAmountToMinor(costText) ?? 0,
      currency: bundle.asset.currency,
      underWarranty: underWarr,
    });
    setIssue('');
    setCenter('');
    setCostText('0');
    setShowSvcModal(false);
    bumpDbRevision();
  };

  if (!bundle) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg, justifyContent: 'center', alignItems: 'center' }]}>
        <Text style={{ color: theme.textMuted }}>Loading asset…</Text>
      </SafeAreaView>
    );
  }

  const { asset, warranties, linkedDocuments, serviceLogs } = bundle;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <Ionicons name="arrow-back" size={22} color={theme.text} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: theme.text }]}>Asset Detail</Text>
        <View style={{ width: 22 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.name, { color: theme.text }]}>{asset.name}</Text>
          <Text style={[styles.price, { color: theme.primary }]}>
            {formatMinorAmount(asset.price_minor, asset.currency, { hideDecimalsIfWhole: true })}
          </Text>
          <Text style={[styles.muted, { color: theme.textMuted }]}>
            {asset.category} · Purchased {formatDatePref(asset.purchase_date, dateFormat)}
            {asset.merchant ? ` · ${asset.merchant}` : ''}
          </Text>
          {asset.serial_number ? (
            <Text selectable style={[styles.serial, { color: theme.textMuted }]}>
              S/N: {asset.serial_number}
            </Text>
          ) : null}
        </View>

        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <View style={styles.rowBetween}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>
              Tiered Warranties ({warranties.length})
            </Text>
            <Pressable onPress={() => setShowWarrModal(true)}>
              <Text style={{ color: theme.primary, fontSize: 12, fontWeight: '700' }}>+ Add Tier</Text>
            </Pressable>
          </View>
          {warranties.length === 0 ? (
            <Text style={[styles.muted, { color: theme.textMuted }]}>No warranties tracked yet.</Text>
          ) : (
            warranties.map((w) => {
              const totalMs = Math.max(1, w.end_date - w.start_date);
              const elapsedPct = Math.min(100, Math.max(0, ((Date.now() - w.start_date) / totalMs) * 100));
              const leftDays = daysUntil(w.end_date);
              const barColor =
                leftDays < 0 ? theme.danger : leftDays <= 30 ? theme.warning : theme.success;

              return (
                <View key={w.id} style={styles.tierRow}>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.tierName, { color: theme.text }]}>{w.component_name}</Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: barColor }}>
                      {leftDays < 0 ? 'Expired' : `${leftDays}d left`}
                    </Text>
                  </View>
                  <View style={[styles.track, { backgroundColor: theme.surface }]}>
                    <View style={[styles.fill, { width: `${elapsedPct}%`, backgroundColor: barColor }]} />
                  </View>
                  <Text style={[styles.muted, { color: theme.textMuted }]}>
                    {formatDatePref(w.start_date, dateFormat)} → {formatDatePref(w.end_date, dateFormat)} · {w.warranty_type}
                  </Text>
                </View>
              );
            })
          )}
        </View>

        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>
            Linked Documents ({linkedDocuments.length})
          </Text>
          {linkedDocuments.map((d) => (
            <Pressable
              key={d.id}
              onPress={() => router.push(`/document/${d.id}` as never)}
              style={[styles.linkRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={[styles.tierName, { color: theme.text }]} numberOfLines={1}>
                  {d.title}
                </Text>
                <Text style={[styles.muted, { color: theme.textMuted }]}>
                  {d.doc_type} · {formatDatePref(d.doc_date, dateFormat)}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={theme.textMuted} />
            </Pressable>
          ))}
        </View>

        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <View style={styles.rowBetween}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>
              Service & Repair History ({serviceLogs.length})
            </Text>
            <Pressable onPress={() => setShowSvcModal(true)}>
              <Text style={{ color: theme.primary, fontSize: 12, fontWeight: '700' }}>+ Log Service</Text>
            </Pressable>
          </View>
          {serviceLogs.length === 0 ? (
            <Text style={[styles.muted, { color: theme.textMuted }]}>No repairs or servicing logged yet.</Text>
          ) : (
            serviceLogs.map((s) => (
              <View key={s.id} style={[styles.svcRow, { borderColor: theme.border }]}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.tierName, { color: theme.text }]}>{s.issue_summary}</Text>
                  <Text style={[styles.tierName, { color: s.under_warranty ? theme.success : theme.text }]}>
                    {s.under_warranty ? 'Warranty' : formatMinorAmount(s.cost_minor, s.currency, { hideDecimalsIfWhole: true })}
                  </Text>
                </View>
                <Text style={[styles.muted, { color: theme.textMuted }]}>
                  {formatDatePref(s.service_date, dateFormat)}
                  {s.service_center ? ` · ${s.service_center}` : ''}
                </Text>
              </View>
            ))
          )}
        </View>
      </ScrollView>

      {/* Add Warranty Tier Modal */}
      <Modal visible={showWarrModal} transparent animationType="fade" onRequestClose={() => setShowWarrModal(false)}>
        <View style={styles.backdrop}>
          <View style={[styles.modal, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>Add Warranty Tier</Text>
            <TextInput
              value={compName}
              onChangeText={setCompName}
              placeholder="Component (e.g., Compressor, Battery, Extended)"
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.text, backgroundColor: theme.surface, borderColor: theme.border }]}
            />
            <TextInput
              value={monthsText}
              onChangeText={setMonthsText}
              keyboardType="number-pad"
              placeholder="Duration in months (e.g., 24)"
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.text, backgroundColor: theme.surface, borderColor: theme.border }]}
            />
            <View style={styles.modalBtns}>
              <Pressable onPress={() => setShowWarrModal(false)} style={[styles.mBtn, { borderColor: theme.border }]}>
                <Text style={{ color: theme.text }}>Cancel</Text>
              </Pressable>
              <Pressable onPress={() => void handleAddWarranty()} style={[styles.mBtn, { backgroundColor: theme.primary, borderColor: theme.primary }]}>
                <Text style={{ color: theme.primaryText, fontWeight: '700' }}>Save Tier</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Log Service Modal */}
      <Modal visible={showSvcModal} transparent animationType="fade" onRequestClose={() => setShowSvcModal(false)}>
        <View style={styles.backdrop}>
          <View style={[styles.modal, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>Log Service / Repair</Text>
            <TextInput
              value={issue}
              onChangeText={setIssue}
              placeholder="Work done / issue summary"
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.text, backgroundColor: theme.surface, borderColor: theme.border }]}
            />
            <TextInput
              value={center}
              onChangeText={setCenter}
              placeholder="Service center (optional)"
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.text, backgroundColor: theme.surface, borderColor: theme.border }]}
            />
            <TextInput
              value={costText}
              onChangeText={setCostText}
              keyboardType="decimal-pad"
              placeholder="Cost"
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.text, backgroundColor: theme.surface, borderColor: theme.border }]}
            />
            <View style={styles.rowBetween}>
              <Text style={[styles.muted, { color: theme.text }]}>Covered under warranty?</Text>
              <Switch value={underWarr} onValueChange={setUnderWarr} />
            </View>
            <View style={styles.modalBtns}>
              <Pressable onPress={() => setShowSvcModal(false)} style={[styles.mBtn, { borderColor: theme.border }]}>
                <Text style={{ color: theme.text }}>Cancel</Text>
              </Pressable>
              <Pressable onPress={() => void handleAddService()} style={[styles.mBtn, { backgroundColor: theme.primary, borderColor: theme.primary }]}>
                <Text style={{ color: theme.primaryText, fontWeight: '700' }}>Save Log</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: SPACING.lg, paddingBottom: SPACING.sm },
  headerTitle: { fontSize: 17, fontWeight: '800' },
  content: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 40 },
  card: { padding: SPACING.md, borderRadius: RADIUS.lg, borderWidth: 1, gap: SPACING.sm },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  name: { fontSize: 19, fontWeight: '800' },
  price: { fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] },
  serial: { fontSize: 12, fontFamily: 'monospace' },
  muted: { fontSize: 12 },
  sectionTitle: { fontSize: 14, fontWeight: '700' },
  tierRow: { gap: 4, paddingVertical: 4 },
  tierName: { fontSize: 13, fontWeight: '600' },
  track: { height: 6, borderRadius: 4, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4 },
  linkRow: { flexDirection: 'row', alignItems: 'center', padding: SPACING.sm, borderRadius: RADIUS.md, borderWidth: 1 },
  svcRow: { paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, gap: 2 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: SPACING.lg },
  modal: { borderRadius: RADIUS.xl, borderWidth: 1, padding: SPACING.lg, gap: SPACING.sm },
  input: { borderRadius: RADIUS.md, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13 },
  modalBtns: { flexDirection: 'row', gap: 10, marginTop: 6 },
  mBtn: { flex: 1, paddingVertical: 11, borderRadius: RADIUS.md, borderWidth: 1, alignItems: 'center' },
});
