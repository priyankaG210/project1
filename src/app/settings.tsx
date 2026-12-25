import React from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/hooks/useTheme';
import { useAppStore } from '@/store/useAppStore';
import { APP_BRAND, CurrencyCode, DateFormatPref, ThemePref } from '@/constants/brand';
import { generateRecoveryKey } from '@/utils/id';
import { sendTestOfflineNotification } from '@/reminders/scheduler';
import { RADIUS, SPACING } from '@/constants/theme';

const CURRENCIES: CurrencyCode[] = ['INR', 'USD', 'EUR', 'GBP'];
const DATE_FMTS: DateFormatPref[] = ['DMY', 'MDY', 'YMD'];
const THEMES: ThemePref[] = ['system', 'light', 'dark'];

export default function SettingsScreen() {
  const theme = useTheme();
  const currency = useAppStore((s) => s.currency);
  const dateFormat = useAppStore((s) => s.dateFormat);
  const themePref = useAppStore((s) => s.themePref);
  const lock = useAppStore((s) => s.lock);
  const setCurrency = useAppStore((s) => s.setCurrency);
  const setDateFormat = useAppStore((s) => s.setDateFormat);
  const setThemePref = useAppStore((s) => s.setThemePref);
  const setBiometricEnabled = useAppStore((s) => s.setBiometricEnabled);
  const setScreenshotProtection = useAppStore((s) => s.setScreenshotProtection);

  const [recoveryKey, setRecoveryKey] = React.useState<string | null>(null);
  const [notifMsg, setNotifMsg] = React.useState<string | null>(null);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={theme.text} />
        </Pressable>
        <Text style={[styles.title, { color: theme.text }]}>Security & Settings</Text>
        <View style={{ width: 32 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.statusCard, { backgroundColor: theme.card, borderColor: theme.success }]}>
          <Ionicons name="shield-checkmark" size={22} color={theme.success} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: theme.success }]}>Local-Only Vault Active</Text>
            <Text style={[styles.sub, { color: theme.textMuted }]}>
              Phase 2 Cloudflare R2 cloud backup is OFF by default. Zero data leaves this phone.
            </Text>
          </View>
        </View>

        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Encrypted Backup (.vault · Magic: {APP_BRAND.vaultMagic})</Text>
          <Text style={[styles.sub, { color: theme.textMuted }]}>
            Strict zero-knowledge Argon2id + AES-256-GCM archive protected by your passphrase and Emergency Recovery Key.
          </Text>
          <Pressable
            onPress={() => router.push('/backup' as never)}
            style={[styles.btn, { backgroundColor: theme.primary }]}
          >
            <Text style={[styles.btnText, { color: theme.primaryText }]}>Open Export & Restore (.vault)</Text>
          </Pressable>
          <Pressable
            onPress={() => setRecoveryKey(generateRecoveryKey())}
            style={[styles.outlineBtn, { borderColor: theme.border, backgroundColor: theme.surface }]}
          >
            <Text style={[styles.rowLabel, { color: theme.text }]}>Quick-Generate Recovery Key</Text>
          </Pressable>
          {recoveryKey ? (
            <View style={[styles.rkBox, { backgroundColor: theme.surface, borderColor: theme.warning }]}>
              <Text style={[styles.rkLabel, { color: theme.warning }]}>Save this key offline (paper / password manager)</Text>
              <Text selectable style={[styles.rkText, { color: theme.text }]}>
                {recoveryKey}
              </Text>
            </View>
          ) : null}
          <Pressable
            onPress={() => router.push('/trash' as never)}
            style={[styles.outlineBtn, { borderColor: theme.border, backgroundColor: theme.surface }]}
          >
            <Text style={[styles.rowLabel, { color: theme.text }]}>Trash & 30-Day Recovery →</Text>
          </Pressable>
        </View>

        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Security</Text>
          <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: theme.text }]}>Biometric App Lock</Text>
            <Switch value={lock.biometricEnabled} onValueChange={setBiometricEnabled} />
          </View>
          <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: theme.text }]}>Screenshot Protection (Android)</Text>
            <Switch value={lock.screenshotProtection} onValueChange={setScreenshotProtection} />
          </View>
        </View>

        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Region & Display</Text>
          <PillRow label="Currency" options={CURRENCIES} value={currency} onSelect={setCurrency} theme={theme} />
          <PillRow label="Date Format" options={DATE_FMTS} value={dateFormat} onSelect={setDateFormat} theme={theme} />
          <PillRow label="Theme" options={THEMES} value={themePref} onSelect={setThemePref} theme={theme} />
        </View>

        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Notification Health</Text>
          <Pressable
            onPress={async () => {
              await sendTestOfflineNotification();
              setNotifMsg('Scheduled offline test notification in 2 seconds.');
            }}
            style={[styles.outlineBtn, { borderColor: theme.border, backgroundColor: theme.surface }]}
          >
            <Text style={[styles.rowLabel, { color: theme.text }]}>Send Test Offline Notification</Text>
          </Pressable>
          {notifMsg ? <Text style={[styles.sub, { color: theme.success }]}>{notifMsg}</Text> : null}
        </View>

        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>DPDP Act 2023 & Rules 2025 Privacy</Text>
          <Text style={[styles.sub, { color: theme.textMuted }]}>
            Phase 1 processes all documents strictly on-device. Bundle ID: {APP_BRAND.bundleId}.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function PillRow<T extends string>({
  label,
  options,
  value,
  onSelect,
  theme,
}: {
  label: string;
  options: T[];
  value: T;
  onSelect: (v: T) => void;
  theme: ReturnType<typeof useTheme>;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={[styles.sub, { color: theme.textMuted }]}>{label}</Text>
      <View style={styles.pillRow}>
        {options.map((opt) => {
          const active = opt === value;
          return (
            <Pressable
              key={opt}
              onPress={() => onSelect(opt)}
              style={[
                styles.pill,
                {
                  backgroundColor: active ? theme.primary : theme.surface,
                  borderColor: active ? theme.primary : theme.border,
                },
              ]}
            >
              <Text style={[styles.pillText, { color: active ? theme.primaryText : theme.text }]}>{opt.toUpperCase()}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: SPACING.lg, paddingBottom: SPACING.sm },
  backBtn: { width: 32, height: 32, justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '800' },
  content: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 40 },
  statusCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: SPACING.md, borderRadius: RADIUS.lg, borderWidth: 1 },
  card: { padding: SPACING.md, borderRadius: RADIUS.lg, borderWidth: 1, gap: SPACING.sm },
  cardTitle: { fontSize: 14, fontWeight: '700' },
  sub: { fontSize: 12, lineHeight: 17 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rowLabel: { fontSize: 13, fontWeight: '600' },
  btn: { paddingVertical: 12, borderRadius: RADIUS.md, alignItems: 'center' },
  btnText: { fontSize: 13, fontWeight: '700' },
  outlineBtn: { paddingVertical: 10, borderRadius: RADIUS.md, borderWidth: 1, alignItems: 'center' },
  rkBox: { padding: SPACING.sm, borderRadius: RADIUS.md, borderWidth: 1, gap: 4 },
  rkLabel: { fontSize: 11, fontWeight: '700' },
  rkText: { fontSize: 12, fontFamily: 'monospace', fontWeight: '700' },
  pillRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  pill: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: RADIUS.pill, borderWidth: 1 },
  pillText: { fontSize: 12, fontWeight: '700' },
});
