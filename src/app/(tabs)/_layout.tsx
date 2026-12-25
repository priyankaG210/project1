import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Tabs, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/hooks/useTheme';
import { RADIUS } from '@/constants/theme';

export default function TabsLayout() {
  const theme = useTheme();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.primary,
        tabBarInactiveTintColor: theme.textMuted,
        tabBarStyle: {
          backgroundColor: theme.tabBar,
          borderTopColor: theme.border,
          height: 68,
          paddingBottom: 8,
          paddingTop: 6,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, size }) => <Ionicons name="home-outline" color={typeof color === 'string' ? color : theme.textMuted} size={size} />,
        }}
      />
      <Tabs.Screen
        name="documents"
        options={{
          title: 'Docs',
          tabBarIcon: ({ color, size }) => <Ionicons name="document-text-outline" color={typeof color === 'string' ? color : theme.textMuted} size={size} />,
        }}
      />
      <Tabs.Screen
        name="scan-placeholder"
        options={{
          title: 'Scan',
          tabBarButton: () => (
            <View style={styles.fabWrap}>
              <Pressable
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  router.push('/capture');
                }}
                style={[styles.fab, { backgroundColor: theme.primary }]}
                accessibilityRole="button"
                accessibilityLabel="Scan or upload document"
              >
                <Ionicons name="add" size={28} color={theme.primaryText} />
              </Pressable>
              <Text style={[styles.fabLabel, { color: theme.primary }]}>Scan</Text>
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="reminders"
        options={{
          title: 'Alerts',
          tabBarIcon: ({ color, size }) => <Ionicons name="notifications-outline" color={typeof color === 'string' ? color : theme.textMuted} size={size} />,
        }}
      />
      <Tabs.Screen
        name="assets"
        options={{
          title: 'Assets',
          tabBarIcon: ({ color, size }) => <Ionicons name="cube-outline" color={typeof color === 'string' ? color : theme.textMuted} size={size} />,
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  fabWrap: { alignItems: 'center', justifyContent: 'center', top: -18 },
  fab: {
    width: 52,
    height: 52,
    borderRadius: RADIUS.lg,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  fabLabel: { fontSize: 11, fontWeight: '700', marginTop: 2 },
});
