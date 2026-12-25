import React from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { openEncryptedVaultDb } from '@/db/client';
import {
  DocumentRow,
  listTrashedDocuments,
  permanentlyDeleteDocument,
  restoreTrashedDocument,
} from '@/repositories/vaultRepository';
import { deleteEncryptedBlob } from '@/storage/blobStore';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/hooks/useTheme';
import { APP_BRAND } from '@/constants/brand';
import { RADIUS, SPACING } from '@/constants/theme';

export default function TrashScreen() {
  const theme = useTheme();
  const dbRevision = useAppStore((s) => s.dbRevision);
  const bumpDbRevision = useAppStore((s) => s.bumpDbRevision);
  const [items, setItems] = React.useState<DocumentRow[]>([]);

  React.useEffect(() => {
    let active = true;
    (async () => {
      const { raw } = await openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ });
      const rows = await listTrashedDocuments(raw);
      if (active) setItems(rows);
    })();
    return () => {
      active = false;
    };
  }, [dbRevision]);

  const handleRestore = async (id: string) => {
    const { raw } = await openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ });
    await restoreTrashedDocument(raw, id);
    bumpDbRevision();
  };

  const handlePurge = (item: DocumentRow) => {
    Alert.alert(
      'Delete Forever?',
      `"${item.title}" and its encrypted files will be permanently erased from this device.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Forever',
          style: 'destructive',
          onPress: async () => {
            const { raw } = await openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ });
            const paths = await permanentlyDeleteDocument(raw, item.id);
            for (const p of paths) {
              deleteEncryptedBlob(p);
            }
            bumpDbRevision();
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <Ionicons name="arrow-back" size={22} color={theme.text} />
        </Pressable>
        <Text style={[styles.title, { color: theme.text }]}>Trash (30-Day Recovery)</Text>
        <View style={{ width: 22 }} />
      </View>

      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => {
          const deletedAt = item.deleted_at ?? Date.now();
          const daysElapsed = Math.floor((Date.now() - deletedAt) / 86_400_000);
          const daysLeft = Math.max(0, APP_BRAND.trashRetentionDays - daysElapsed);
          return (
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <Text style={[styles.docTitle, { color: theme.text }]}>{item.title}</Text>
              <Text style={{ fontSize: 12, color: theme.textMuted }}>
                Auto-purge in {daysLeft} day(s)
              </Text>
              <View style={styles.actions}>
                <Pressable
                  onPress={() => void handleRestore(item.id)}
                  style={[styles.btn, { borderColor: theme.primary, backgroundColor: theme.surface }]}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: theme.primary }}>Restore</Text>
                </Pressable>
                <Pressable
                  onPress={() => handlePurge(item)}
                  style={[styles.btn, { borderColor: theme.danger, backgroundColor: theme.surface }]}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: theme.danger }}>Delete Forever</Text>
                </Pressable>
              </View>
            </View>
          );
        }}
        ListEmptyComponent={
          <Text style={[styles.empty, { color: theme.textMuted }]}>Trash is empty.</Text>
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: SPACING.lg, paddingBottom: SPACING.sm },
  title: { fontSize: 17, fontWeight: '800' },
  list: { padding: SPACING.lg, gap: SPACING.sm },
  card: { padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1, gap: 6 },
  docTitle: { fontSize: 14, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 8, justifyContent: 'flex-end', marginTop: 4 },
  btn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: RADIUS.sm, borderWidth: 1 },
  empty: { textAlign: 'center', fontSize: 13, marginTop: 48 },
});
