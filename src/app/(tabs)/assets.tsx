import React from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { openEncryptedVaultDb } from '@/db/client';
import { AssetRow, listAssetsWithSummary } from '@/repositories/vaultRepository';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/hooks/useTheme';
import { formatMinorAmount } from '@/utils/currency';
import { daysUntil, formatDatePref } from '@/utils/dates';
import { RADIUS, SPACING } from '@/constants/theme';

export default function AssetsScreen() {
  const theme = useTheme();
  const dbRevision = useAppStore((s) => s.dbRevision);
  const dateFormat = useAppStore((s) => s.dateFormat);
  const [assets, setAssets] = React.useState<AssetRow[]>([]);

  React.useEffect(() => {
    let active = true;
    (async () => {
      const { raw } = await openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ });
      const data = await listAssetsWithSummary(raw);
      if (active) setAssets(data);
    })();
    return () => {
      active = false;
    };
  }, [dbRevision]);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg }]} edges={['top']}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.text }]}>My Assets</Text>
        <Text style={[styles.sub, { color: theme.textMuted }]}>{assets.length} tracked</Text>
      </View>

      <FlatList
        data={assets}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => {
          const daysLeft = item.next_warranty_end ? daysUntil(item.next_warranty_end) : null;
          const isSoon = daysLeft !== null && daysLeft <= 30;
          return (
            <Pressable
              onPress={() => router.push(`/asset/${item.id}` as never)}
              style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}
            >
              <View style={styles.topRow}>
                <Text style={[styles.name, { color: theme.text }]} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={[styles.price, { color: theme.text }]}>
                  {formatMinorAmount(item.price_minor, item.currency, { hideDecimalsIfWhole: true })}
                </Text>
              </View>
              <Text style={[styles.meta, { color: theme.textMuted }]}>
                {item.category} · {item.doc_count ?? 0} linked doc(s) · {item.active_warranty_count ?? 0}/
                {item.total_warranty_count ?? 0} warranty tier(s) active
              </Text>
              {item.serial_number ? (
                <Text style={[styles.serial, { color: theme.textMuted }]}>S/N: {item.serial_number}</Text>
              ) : null}
              {item.next_warranty_end ? (
                <Text style={[styles.warrantyPill, { color: isSoon ? theme.warning : theme.success }]}>
                  ● Next expiry: {formatDatePref(item.next_warranty_end, dateFormat)} ({daysLeft}d left)
                </Text>
              ) : null}
            </Pressable>
          );
        }}
        ListEmptyComponent={
          <Text style={[styles.empty, { color: theme.textMuted }]}>
            No assets recorded yet. When you verify an invoice, Keepora splits products and tiered warranties automatically.
          </Text>
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', padding: SPACING.lg, paddingBottom: SPACING.sm },
  title: { fontSize: 24, fontWeight: '800' },
  sub: { fontSize: 12, fontWeight: '600' },
  list: { paddingHorizontal: SPACING.lg, gap: SPACING.sm, paddingBottom: 32 },
  card: { padding: SPACING.md, borderRadius: RADIUS.lg, borderWidth: 1, gap: 4 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 15, fontWeight: '700' },
  price: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  meta: { fontSize: 12, textTransform: 'capitalize' },
  serial: { fontSize: 11, fontFamily: 'monospace' },
  warrantyPill: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  empty: { textAlign: 'center', fontSize: 13, marginTop: 40, paddingHorizontal: 24 },
});
