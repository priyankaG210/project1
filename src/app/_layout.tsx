import '@/crypto/polyfill';
import React from 'react';
import { AppState, AppStateStatus, ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { openEncryptedVaultDb } from '@/db/client';
import { getOrCreateDeviceId } from '@/crypto/keyManager';
import { configureNotificationCategories } from '@/reminders/scheduler';
import { wipeEphemeralCache } from '@/storage/blobStore';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/hooks/useTheme';
import { VaultLockScreen } from '@/components/VaultLockScreen';

export default function RootLayout() {
  const theme = useTheme();
  const isBooted = useAppStore((s) => s.isBooted);
  const lock = useAppStore((s) => s.lock);
  const setBooted = useAppStore((s) => s.setBooted);
  const setLocked = useAppStore((s) => s.setLocked);
  const recordBackgrounded = useAppStore((s) => s.recordBackgrounded);
  const [bootError, setBootError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    (async () => {
      try {
        wipeEphemeralCache(); // Always scrub any leftover decrypted temp share/preview files
        const [{ cipherVersion }, deviceId] = await Promise.all([
          openEncryptedVaultDb({ allowUnencryptedDevFallback: __DEV__ }),
          getOrCreateDeviceId(),
        ]);
        try {
          await configureNotificationCategories();
        } catch {
          // Non-fatal: Expo Go on Android may restrict notification channels/categories
        }
        if (active) {
          setBooted({ cipherVersion, onboardingComplete: true, deviceId });
        }
      } catch (err) {
        if (active) {
          setBootError(err instanceof Error ? err.message : 'Failed to unlock local vault.');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [setBooted]);

  // Enforce biometric auto-lock and wipe decrypted share cache safely
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      const store = useAppStore.getState();
      if (nextState === 'background' || nextState === 'inactive') {
        // Do NOT delete the decrypted temp file while handing off to an external PDF viewer / share sheet
        if (!store.externalViewerActive) {
          wipeEphemeralCache();
        }
        store.recordBackgrounded();
      } else if (nextState === 'active') {
        if (store.externalViewerActive) {
          // User returned from external viewer — safe to scrub temp plaintext now
          store.setExternalViewerActive(false);
          wipeEphemeralCache();
        } else if (store.lock.biometricEnabled) {
          const bgAt = store.lock.lastBackgroundedAt;
          if (bgAt && Date.now() - bgAt >= store.lock.lockTimeoutSec * 1000) {
            setLocked(true);
          }
        }
      }
    });
    return () => sub.remove();
  }, [recordBackgrounded, setLocked]);

  if (bootError) {
    return (
      <SafeAreaProvider>
        <View style={[styles.center, { backgroundColor: theme.bg }]}>
          <Text style={[styles.errTitle, { color: theme.danger }]}>Vault Security Halt</Text>
          <Text style={[styles.errBody, { color: theme.textMuted }]}>{bootError}</Text>
        </View>
      </SafeAreaProvider>
    );
  }

  if (!isBooted) {
    return (
      <SafeAreaProvider>
        <View style={[styles.center, { backgroundColor: theme.bg }]}>
          <ActivityIndicator size="large" color={theme.primary} />
          <Text style={[styles.errBody, { color: theme.textMuted }]}>Opening encrypted Keepora vault…</Text>
        </View>
      </SafeAreaProvider>
    );
  }

  if (lock.isLocked && lock.biometricEnabled) {
    return (
      <SafeAreaProvider>
        <StatusBar style={theme.mode === 'dark' ? 'light' : 'dark'} />
        <VaultLockScreen onUnlock={() => setLocked(false)} />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style={theme.mode === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: theme.bg },
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="capture" options={{ presentation: 'modal', headerShown: false }} />
        <Stack.Screen name="verify" options={{ presentation: 'modal', headerShown: false }} />
        <Stack.Screen name="document/[id]" options={{ presentation: 'card', headerShown: false }} />
        <Stack.Screen name="asset/[id]" options={{ presentation: 'card', headerShown: false }} />
        <Stack.Screen name="backup" options={{ presentation: 'card', headerShown: false }} />
        <Stack.Screen name="trash" options={{ presentation: 'card', headerShown: false }} />
        <Stack.Screen name="settings" options={{ presentation: 'card', headerShown: false }} />
      </Stack>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  errTitle: { fontSize: 18, fontWeight: '700' },
  errBody: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
});
