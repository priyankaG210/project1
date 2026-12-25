import React from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { openEncryptedVaultDb } from '@/db/client';
import { listReminders, ReminderRow, updateReminderStatus } from '@/repositories/vaultRepository';
import { getReminderBucket, ReminderBucket } from '@/reminders/engine';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/hooks/useTheme';
import { formatDatePref } from '@/utils/dates';
import { RADIUS, SPACING } from '@/constants/theme';

const BUCKETS: Array<{ id: ReminderBucket; label: string }> = [
  { id: 'overdue', label: 'Overdue' },
  { id: 'today', label: 'Today' },
  { id: 'upcoming', label: 'Soon' },
  { id: 'done', label: 'Done' },
];

export default function RemindersScreen() {
  const theme = useTheme();
  const dbRevision = useAppStore((s) => s.dbRevision);
  const bumpDbRevision = useAppStore((s) => s.bumpDbRevision);
  const dateFormat = useAppStore((s) => s.dateFormat);

  const [bucket, setBucket] = React.useState<ReminderBucket>('upcoming');
  const [rows, setRows] = React.useState<ReminderRow[]>([]);

  React.useEffect(() => {
    let active = true;
    (async () => {
      const { raw } = await openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ });
      const data = await listReminders(raw);
      if (active) setRows(data);
    })();
    return () => {
      active = false;
    };
  }, [dbRevision]);

  const toRecord = (r: ReminderRow) => ({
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
  });

  const filtered = rows.filter((r) => getReminderBucket(toRecord(r)) === bucket);

  const handleSnooze7d = async (id: string) => {
    const { raw } = await openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ });
    await updateReminderStatus(raw, id, 'snoozed', Date.now() + 7 * 86_400_000);
    bumpDbRevision();
  };

  const handleDone = async (id: string, isDone: boolean) => {
    const { raw } = await openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ });
    await updateReminderStatus(raw, id, isDone ? 'active' : 'done', null);
    bumpDbRevision();
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg }]} edges={['top']}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.text }]}>Reminders</Text>
        <Text style={[styles.badge, { color: theme.success }]}>● Offline Active</Text>
      </View>

      <View style={[styles.segment, { backgroundColor: theme.card, borderColor: theme.border }]}>
        {BUCKETS.map((b) => {
          const count = rows.filter((r) => getReminderBucket(toRecord(r)) === b.id).length;
          const active = bucket === b.id;
          return (
            <Pressable
              key={b.id}
              onPress={() => setBucket(b.id)}
              style={[styles.segBtn, active && { backgroundColor: theme.primary }]}
            >
              <Text style={[styles.segText, { color: active ? theme.primaryText : theme.textMuted }]}>
                {b.label} ({count})
              </Text>
            </Pressable>
          );
        })}
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => {
          const isDone = item.status === 'done';
          return (
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <View style={styles.rowTop}>
                <Text style={[styles.cardTitle, { color: theme.text }]} numberOfLines={2}>
                  {item.title}
                </Text>
                <Text style={[styles.typeTag, { color: theme.textMuted, backgroundColor: theme.surface }]}>
                  {item.reminder_type}
                </Text>
              </View>
              <Text style={[styles.meta, { color: theme.textMuted }]}>
                Due {formatDatePref(item.due_at, dateFormat)} · Notify −{item.lead_offset_days}d
              </Text>
              <View style={styles.actions}>
                {!isDone ? (
                  <Pressable
                    onPress={() => void handleSnooze7d(item.id)}
                    style={[styles.btn, { borderColor: theme.border, backgroundColor: theme.surface }]}
                  >
                    <Text style={[styles.btnText, { color: theme.text }]}>Snooze 7d</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={() => void handleDone(item.id, isDone)}
                  style={[styles.btn, { borderColor: theme.success, backgroundColor: isDone ? theme.surface : theme.success }]}
                >
                  <Text style={[styles.btnText, { color: isDone ? theme.text : '#FFFFFF' }]}>
                    {isDone ? 'Undo' : 'Mark Done'}
                  </Text>
                </Pressable>
              </View>
            </View>
          );
        }}
        ListEmptyComponent={
          <Text style={[styles.empty, { color: theme.textMuted }]}>
            No reminders in {bucket}. Save a bill or insurance policy to auto-create alerts.
          </Text>
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: SPACING.lg, paddingBottom: SPACING.sm },
  title: { fontSize: 24, fontWeight: '800' },
  badge: { fontSize: 12, fontWeight: '700' },
  segment: { flexDirection: 'row', marginHorizontal: SPACING.lg, padding: 4, borderRadius: RADIUS.md, borderWidth: 1, marginBottom: SPACING.md },
  segBtn: { flex: 1, paddingVertical: 8, borderRadius: RADIUS.sm, alignItems: 'center' },
  segText: { fontSize: 11, fontWeight: '700' },
  list: { paddingHorizontal: SPACING.lg, gap: SPACING.sm, paddingBottom: 32 },
  card: { padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1, gap: 6 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  cardTitle: { flex: 1, fontSize: 14, fontWeight: '700' },
  typeTag: { fontSize: 11, fontWeight: '600', paddingHorizontal: 8, paddingVertical: 2, borderRadius: RADIUS.sm, textTransform: 'capitalize' },
  meta: { fontSize: 12 },
  actions: { flexDirection: 'row', gap: 8, justifyContent: 'flex-end', marginTop: 4 },
  btn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: RADIUS.sm, borderWidth: 1 },
  btnText: { fontSize: 12, fontWeight: '700' },
  empty: { textAlign: 'center', fontSize: 13, marginTop: 40, paddingHorizontal: 24 },
});
