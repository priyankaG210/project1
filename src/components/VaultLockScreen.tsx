import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as LocalAuthentication from 'expo-local-authentication';
import { useTheme } from '../hooks/useTheme';
import { APP_BRAND } from '../constants/brand';
import { RADIUS, SPACING } from '../constants/theme';

interface VaultLockScreenProps {
  onUnlock: () => void;
}

export function VaultLockScreen({ onUnlock }: VaultLockScreenProps) {
  const theme = useTheme();
  const [error, setError] = React.useState<string | null>(null);

  const attemptBiometric = React.useCallback(async () => {
    setError(null);
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    const enrolled = await LocalAuthentication.isEnrolledAsync();
    if (!hasHardware || !enrolled) {
      onUnlock();
      return;
    }

    const res = await LocalAuthentication.authenticateAsync({
      promptMessage: `Unlock ${APP_BRAND.name} Vault`,
      fallbackLabel: 'Use Device Passcode',
      disableDeviceFallback: false,
    });

    if (res.success) {
      onUnlock();
    } else if (res.error !== 'user_cancel') {
      setError('Authentication failed. Please try again.');
    }
  }, [onUnlock]);

  React.useEffect(() => {
    void attemptBiometric();
  }, [attemptBiometric]);

  return (
    <View style={[styles.container, { backgroundColor: theme.bg }]}>
      <View style={[styles.badge, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Ionicons name="shield-checkmark" size={40} color={theme.primary} />
      </View>
      <Text style={[styles.title, { color: theme.text }]}>{APP_BRAND.name} is Locked</Text>
      <Text style={[styles.subtitle, { color: theme.textMuted }]}>
        Your encrypted documents and OCR records stay protected on this device.
      </Text>
      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}
      <Pressable
        onPress={attemptBiometric}
        style={[styles.button, { backgroundColor: theme.primary }]}
        accessibilityRole="button"
        accessibilityLabel="Unlock vault with biometrics"
      >
        <Ionicons name="finger-print-outline" size={20} color={theme.primaryText} />
        <Text style={[styles.buttonText, { color: theme.primaryText }]}>Unlock Vault</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.xxl, gap: SPACING.md },
  badge: { width: 80, height: 80, borderRadius: 24, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 22, fontWeight: '700', marginTop: SPACING.sm },
  subtitle: { fontSize: 14, textAlign: 'center', maxWidth: 280, lineHeight: 20 },
  error: { fontSize: 13, fontWeight: '500' },
  button: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 24, paddingVertical: 14, borderRadius: RADIUS.md, marginTop: SPACING.md },
  buttonText: { fontSize: 15, fontWeight: '700' },
});
