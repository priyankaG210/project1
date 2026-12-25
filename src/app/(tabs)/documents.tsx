import React from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SYSTEM_CATEGORIES } from '@/constants/brand';
import { openEncryptedVaultDb } from '@/db/client';
import { DocumentRow, listDocuments, softDeleteDocument } from '@/repositories/vaultRepository';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/hooks/useTheme';
import { formatMinorAmount } from '@/utils/currency';
import { formatDatePref } from '@/utils/dates';
import { RADIUS, SPACING } from '@/constants/theme';

export default function DocumentsScreen() {
  const theme = useTheme();
  const dbRevision = useAppStore((s) => s.dbRevision);
  const bumpDbRevision = useAppStore((s) => s.bumpDbRevision);
  const dateFormat = useAppStore((s) => s.dateFormat);

  const [query, setQuery] = React.useState('');
  const [categoryId, setCategoryId] = React.useState('all');
  const [docs, setDocs] = React.useState<DocumentRow[]>([]);

  React.useEffect(() => {
    let active = true;
    (async () => {
      const { raw } = await openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ });
      const rows = await listDocuments(raw, { categoryId, query });
      if (active) setDocs(rows);
    })();
    return () => {
      active = false;
    };
  }, [categoryId, query, dbRevision]);

  const handleTrash = async (id: string) => {
    const { raw } = await openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ });
    await softDeleteDocument(raw, id);
    bumpDbRevision();
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg }]} edges={['top']}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.text }]}>Documents</Text>
        <Text style={[styles.sub, { color: theme.textMuted }]}>FTS5 Offline</Text>
      </View>

      <View style={styles.padH}>
        <View style={[styles.searchBar, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Ionicons name="search-outline" size={16} color={theme.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search merchant, serial #, GSTIN, OCR text…"
            placeholderTextColor={theme.textMuted}
            style={[styles.input, { color: theme.text }]}
          />
          {query ? (
            <Pressable onPress={() => setQuery('')}>
              <Ionicons name="close-circle" size={16} color={theme.textMuted} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        <Chip label="All" active={categoryId === 'all'} onPress={() => setCategoryId('all')} theme={theme} />
        {SYSTEM_CATEGORIES.slice(0, 7).map((cat) => (
          <Chip
            key={cat.id}
            label={cat.name.split(' ')[0]}
            active={categoryId === cat.id}
            onPress={() => setCategoryId(cat.id)}
            theme={theme}
          />
        ))}
      </ScrollView>

      <FlatList
        data={docs}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => router.push(`/document/${item.id}` as never)}
            style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}
          >
            <View style={[styles.thumb, { backgroundColor: theme.surface }]}>
              <Ionicons name="document-text-outline" size={20} color={theme.primary} />
            </View>
            <View style={styles.body}>
              <Text style={[styles.docTitle, { color: theme.text }]} numberOfLines={1}>
                {item.title}
              </Text>
              <Text style={[styles.docMeta, { color: theme.textMuted }]}>
                {item.merchant ?? item.doc_type} · {formatDatePref(item.doc_date, dateFormat)}
              </Text>
              {item.doc_number ? (
                <Text style={[styles.docTag, { color: theme.textMuted }]}>#{item.doc_number}</Text>
              ) : null}
            </View>
            <View style={styles.right}>
              <Text style={[styles.amt, { color: theme.text }]}>
                {formatMinorAmount(item.amount_minor, item.currency, { hideDecimalsIfWhole: true })}
              </Text>
              <Pressable onPress={() => void handleTrash(item.id)} hitSlop={8}>
                <Ionicons name="trash-outline" size={16} color={theme.textMuted} />
              </Pressable>
            </View>
          </Pressable>
        )}
        ListEmptyComponent={
          <Text style={[styles.empty, { color: theme.textMuted }]}>
            {query ? 'No encrypted records match your search.' : 'No documents yet. Tap + Scan below to add one.'}
          </Text>
        }
      />
    </SafeAreaView>
  );
}

function Chip({
  label,
  active,
  onPress,
  theme,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  theme: ReturnType<typeof useTheme>;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: active ? theme.primary : theme.card,
          borderColor: active ? theme.primary : theme.border,
        },
      ]}
    >
      <Text style={[styles.chipText, { color: active ? theme.primaryText : theme.textMuted }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', padding: SPACING.lg, paddingBottom: SPACING.sm },
  title: { fontSize: 24, fontWeight: '800' },
  sub: { fontSize: 12, fontWeight: '600' },
  padH: { paddingHorizontal: SPACING.lg },
  searchBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderRadius: RADIUS.md, borderWidth: 1, height: 42 },
  input: { flex: 1, fontSize: 13 },
  chipRow: { paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md, gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: RADIUS.pill, borderWidth: 1 },
  chipText: { fontSize: 12, fontWeight: '600' },
  list: { paddingHorizontal: SPACING.lg, gap: SPACING.sm, paddingBottom: 32 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1 },
  thumb: { width: 42, height: 48, borderRadius: RADIUS.sm, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, gap: 2 },
  docTitle: { fontSize: 14, fontWeight: '600' },
  docMeta: { fontSize: 12 },
  docTag: { fontSize: 11, fontWeight: '500' },
  right: { alignItems: 'flex-end', gap: 6 },
  amt: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  empty: { textAlign: 'center', fontSize: 13, marginTop: 40 },
});
