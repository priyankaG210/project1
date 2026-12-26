import React from 'react';
import { ScrollView, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { openEncryptedVaultDb } from '@/db/client';
import { DashboardStats, DocumentRow, getDashboardStats, listDocuments } from '@/repositories/vaultRepository';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/hooks/useTheme';
import { APP_BRAND } from '@/constants/brand';
import { formatMinorAmount } from '@/utils/currency';
import { formatDatePref } from '@/utils/dates';
import { RADIUS, SPACING } from '@/constants/theme';

export default function HomeScreen() {
  const theme = useTheme();
  const dbRevision = useAppStore((s) => s.dbRevision);
  const cipherVersion = useAppStore((s) => s.cipherVersion);
  const dateFormat = useAppStore((s) => s.dateFormat);

  const [stats, setStats] = React.useState<DashboardStats>({
    totalDocuments: 0,
    activeWarranties: 0,
    expiringWarranties30d: 0,
    insuranceRenewals30d: 0,
    dueRemindersCount: 0,
    totalAssets: 0,
  });
  const [recentDocs, setRecentDocs] = React.useState<DocumentRow[]>([]);

  React.useEffect(() => {
    let active = true;
    (async () => {
      const { raw } = await openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ });
      const [s, docs] = await Promise.all([
        getDashboardStats(raw),
        listDocuments(raw, { limit: 5 }),
      ]);
      if (active) {
        setStats(s);
        setRecentDocs(docs);
      }
    })();
    return () => {
      active = false;
    };
  }, [dbRevision]);

  const isEncrypted = Boolean(cipherVersion && !cipherVersion.startsWith('UNENCRYPTED'));

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <View>
            <View style={styles.statusRow}>
              <Ionicons
                name={isEncrypted ? 'lock-closed' : 'warning-outline'}
                size={12}
                color={isEncrypted ? theme.success : theme.warning}
              />
              <Text style={[styles.statusText, { color: isEncrypted ? theme.success : theme.warning }]}>
                {isEncrypted ? 'Encrypted · On-Device Only' : 'Dev Fallback (Use Dev Build for SQLCipher)'}
              </Text>
            </View>
            <Text style={[styles.title, { color: theme.text }]}>{APP_BRAND.name}</Text>
          </View>
          <Pressable
            onPress={() => router.push('/settings')}
            style={[styles.iconBtn, { backgroundColor: theme.card, borderColor: theme.border }]}
            accessibilityLabel="Settings and backup"
          >
            <Ionicons name="settings-outline" size={20} color={theme.text} />
          </Pressable>
        </View>

        <Pressable
          onPress={() => router.push('/(tabs)/documents')}
          style={[styles.searchBox, { backgroundColor: theme.card, borderColor: theme.border }]}
        >
          <Ionicons name="search-outline" size={16} color={theme.textMuted} />
          <Text style={[styles.searchPlaceholder, { color: theme.textMuted }]}>
            Search bills, serial #, warranties, OCR text…
          </Text>
        </Pressable>

        <View style={styles.kpiGrid}>
          <KpiCard label="Documents" value={String(stats.totalDocuments)} accent={theme.primary} theme={theme} />
          <KpiCard label="Active Warranties" value={String(stats.activeWarranties)} accent={theme.success} theme={theme} />
          <KpiCard label="Expiring (< 30days)" value={String(stats.expiringWarranties30d)} accent={theme.warning} theme={theme} />
          <KpiCard label="Alerts Due" value={String(stats.dueRemindersCount)} accent={theme.danger} theme={theme} />
        </View>

        {recentDocs.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Ionicons name="scan-outline" size={32} color={theme.primary} />
            <Text style={[styles.emptyTitle, { color: theme.text }]}>Your private vault is ready</Text>
            <Text style={[styles.emptySub, { color: theme.textMuted }]}>
              Scan a bill, warranty card, or import a password-protected PDF. Everything stays offline on your phone — no account required.
            </Text>
            <Pressable
              onPress={() => router.push('/capture')}
              style={[styles.cta, { backgroundColor: theme.primary }]}
            >
              <Text style={[styles.ctaText, { color: theme.primaryText }]}>Scan or Import First Document</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.section}>
            <View style={styles.sectionHead}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>Recently Added</Text>
              <Pressable onPress={() => router.push('/(tabs)/documents')}>
                <Text style={[styles.link, { color: theme.primary }]}>View all</Text>
              </Pressable>
            </View>
            {recentDocs.map((doc) => (
              <Pressable
                key={doc.id}
                onPress={() => router.push(`/document/${doc.id}` as never)}
                style={[styles.docRow, { backgroundColor: theme.card, borderColor: theme.border }]}
              >
                <View style={styles.docInfo}>
                  <Text style={[styles.docTitle, { color: theme.text }]} numberOfLines={1}>
                    {doc.title}
                  </Text>
                  <Text style={[styles.docMeta, { color: theme.textMuted }]}>
                    {doc.merchant ?? doc.doc_type} · {formatDatePref(doc.doc_date, dateFormat)}
                  </Text>
                </View>
                <Text style={[styles.docAmt, { color: theme.text }]}>
                  {formatMinorAmount(doc.amount_minor, doc.currency, { hideDecimalsIfWhole: true })}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function KpiCard({
  label,
  value,
  accent,
  theme,
}: {
  label: string;
  value: string;
  accent: string;
  theme: ReturnType<typeof useTheme>;
}) {
  return (
    <View style={[styles.kpiCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <Text style={[styles.kpiLabel, { color: theme.textMuted }]}>{label}</Text>
      <Text style={[styles.kpiVal, { color: accent }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: SPACING.lg, gap: SPACING.lg, paddingBottom: 40 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 2 },
  statusText: { fontSize: 11, fontWeight: '600' },
  title: { fontSize: 26, fontWeight: '800', letterSpacing: -0.5 },
  iconBtn: { width: 42, height: 42, borderRadius: RADIUS.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 12, borderRadius: RADIUS.md, borderWidth: 1 },
  searchPlaceholder: { fontSize: 13 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  kpiCard: { width: '48.6%', padding: SPACING.md, borderRadius: RADIUS.lg, borderWidth: 1, gap: 4 },
  kpiLabel: { fontSize: 12, fontWeight: '500' },
  kpiVal: { fontSize: 24, fontWeight: '800', fontVariant: ['tabular-nums'] },
  emptyCard: { padding: SPACING.xl, borderRadius: RADIUS.xl, borderWidth: 1, alignItems: 'center', gap: SPACING.sm },
  emptyTitle: { fontSize: 17, fontWeight: '700' },
  emptySub: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
  cta: { marginTop: SPACING.sm, paddingHorizontal: 20, paddingVertical: 12, borderRadius: RADIUS.md },
  ctaText: { fontSize: 14, fontWeight: '700' },
  section: { gap: SPACING.sm },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionTitle: { fontSize: 15, fontWeight: '700' },
  link: { fontSize: 13, fontWeight: '600' },
  docRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1 },
  docInfo: { flex: 1, marginRight: 12 },
  docTitle: { fontSize: 14, fontWeight: '600' },
  docMeta: { fontSize: 12, marginTop: 2 },
  docAmt: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
