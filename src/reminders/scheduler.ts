import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { planRollingNotificationQueue, ReminderRecord } from './engine';

export const REMINDER_CHANNEL_ID = 'keepora-reminders';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export async function configureNotificationCategories(): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
      name: 'Keepora Vault Reminders',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 150, 250],
      lightColor: '#4F46E5',
    });
  }

  await Notifications.setNotificationCategoryAsync('keepora_reminder', [
    {
      identifier: 'SNOOZE_7D',
      buttonTitle: 'Snooze 7d',
      options: { opensAppToForeground: false },
    },
    {
      identifier: 'MARK_DONE',
      buttonTitle: 'Mark Done',
      options: { opensAppToForeground: false },
    },
    {
      identifier: 'OPEN_DOC',
      buttonTitle: 'Open Vault',
      options: { opensAppToForeground: true },
    },
  ]);
}

export async function requestReminderPermissions(): Promise<boolean> {
  const { status: existing } = await Notifications.getPermissionsAsync();
  if (existing === 'granted') return true;
  const { status } = await Notifications.requestPermissionsAsync();
  return status === 'granted';
}

/**
 * Reconciles SQLCipher reminders with native OS local notification slots.
 * Keeps at most 60 soonest alerts scheduled (safely inside iOS's 64-notification hard cap).
 */
export async function reconcileNativeNotificationQueue(
  reminders: ReminderRecord[],
  onAssignNotifId: (reminderId: string, osNotifId: string) => Promise<void>
): Promise<{ scheduled: number; deferred: number; cancelled: number }> {
  const plan = planRollingNotificationQueue(reminders);

  for (const oldId of plan.toCancelNotifIds) {
    try {
      await Notifications.cancelScheduledNotificationAsync(oldId);
    } catch {
      // Ignore already-fired or cleared IDs
    }
  }

  let scheduled = 0;
  for (const r of plan.toSchedule) {
    if (r.osNotifId) {
      scheduled++;
      continue;
    }
    const triggerAt = r.status === 'snoozed' && r.snoozedUntil ? r.snoozedUntil : r.fireAt;
    if (triggerAt <= Date.now()) continue;

    const notifId = await Notifications.scheduleNotificationAsync({
      content: {
        title: `Keepora · ${r.reminderType.toUpperCase()}`,
        // Privacy-first: omit amounts/policy numbers from locked screen notifications
        body: r.title,
        categoryIdentifier: 'keepora_reminder',
        data: { reminderId: r.id },
        sound: true,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(triggerAt),
        channelId: Platform.OS === 'android' ? REMINDER_CHANNEL_ID : undefined,
      },
    });
    await onAssignNotifId(r.id, notifId);
    scheduled++;
  }

  return {
    scheduled,
    deferred: plan.overflowDeferredCount,
    cancelled: plan.toCancelNotifIds.length,
  };
}

export async function sendTestOfflineNotification(): Promise<void> {
  const granted = await requestReminderPermissions();
  if (!granted) return;
  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Keepora · Reminder Check',
      body: 'Offline vault notifications are working properly on this device.',
      sound: true,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: 2,
      channelId: Platform.OS === 'android' ? REMINDER_CHANNEL_ID : undefined,
    },
  });
}
