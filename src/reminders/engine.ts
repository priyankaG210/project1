import { APP_BRAND, REMINDER_DEFAULT_OFFSETS_DAYS, ReminderType } from '../constants/brand';
import { addDays, addMonthsClamped } from '../utils/dates';

export type ReminderStatus = 'active' | 'snoozed' | 'done' | 'dismissed';
export type ReminderBucket = 'overdue' | 'today' | 'upcoming' | 'done';

export interface ReminderRecord {
  id: string;
  title: string;
  reminderType: ReminderType;
  dueAt: number;
  leadOffsetDays: number;
  fireAt: number;
  localHour: number;
  localMinute: number;
  rrule?: string | null;
  status: ReminderStatus;
  snoozedUntil?: number | null;
  osNotifId?: string | null;
  deletedAt?: number | null;
}

export interface ScheduledSlotPlan {
  toSchedule: ReminderRecord[];
  toCancelNotifIds: string[];
  overflowDeferredCount: number;
}

export function computeFireAt(dueAtMs: number, leadOffsetDays: number, localHour = 9, localMinute = 0): number {
  const base = addDays(dueAtMs, -leadOffsetDays);
  const d = new Date(base);
  // Set local notification wall-clock time
  d.setHours(localHour, localMinute, 0, 0);
  return d.getTime();
}

/**
 * Classifies a reminder into dashboard buckets (Overdue / Due Today / Upcoming / Done).
 */
export function getReminderBucket(r: ReminderRecord, nowMs: number = Date.now()): ReminderBucket {
  if (r.status === 'done' || r.status === 'dismissed') return 'done';
  const effectiveTarget = r.status === 'snoozed' && r.snoozedUntil ? r.snoozedUntil : r.fireAt;

  const nowDate = new Date(nowMs);
  const startOfToday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate(), 0, 0, 0, 0).getTime();
  const endOfToday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate(), 23, 59, 59, 999).getTime();

  if (effectiveTarget < startOfToday) return 'overdue';
  if (effectiveTarget <= endOfToday) return 'today';
  return 'upcoming';
}

/**
 * Computes next occurrence from a minimal RRULE string:
 * Supports FREQ=DAILY|WEEKLY|MONTHLY|QUARTERLY|YEARLY;INTERVAL=N
 * Uses month-end / leap-year clamping so Jan 31 -> Feb 28/29 -> Mar 31 cleanly.
 */
export function computeNextRecurrence(dueAtMs: number, rrule?: string | null): number | null {
  if (!rrule) return null;
  const parts = Object.fromEntries(
    rrule
      .toUpperCase()
      .split(';')
      .map((kv) => kv.split('='))
      .filter((pair): pair is [string, string] => pair.length === 2)
  );
  const freq = parts.FREQ;
  const interval = Math.max(1, Number(parts.INTERVAL ?? 1) || 1);

  switch (freq) {
    case 'DAILY':
      return addDays(dueAtMs, interval);
    case 'WEEKLY':
      return addDays(dueAtMs, interval * 7);
    case 'MONTHLY':
      return addMonthsClamped(dueAtMs, interval);
    case 'QUARTERLY':
      return addMonthsClamped(dueAtMs, interval * 3);
    case 'YEARLY':
      return addMonthsClamped(dueAtMs, interval * 12);
    default:
      return null;
  }
}

/**
 * Generates default reminder offset presets for a verified document/warranty deadline.
 */
export function suggestReminderOffsets(type: ReminderType): number[] {
  return [...(REMINDER_DEFAULT_OFFSETS_DAYS[type] ?? [0])];
}

/**
 * Rolling Window OS Scheduler Planner:
 * Respects iOS's hard 64 pending local-notification cap by keeping only the
 * soonest 60 active/snoozed future reminders scheduled at any moment (leaving 4 buffer slots).
 */
export function planRollingNotificationQueue(
  reminders: ReminderRecord[],
  nowMs: number = Date.now(),
  maxSlots: number = APP_BRAND.iosMaxPendingNotifications
): ScheduledSlotPlan {
  const eligible = reminders
    .filter((r) => !r.deletedAt && (r.status === 'active' || r.status === 'snoozed'))
    .map((r) => ({
      record: r,
      triggerAt: r.status === 'snoozed' && r.snoozedUntil ? r.snoozedUntil : r.fireAt,
    }))
    .filter((item) => item.triggerAt > nowMs)
    .sort((a, b) => a.triggerAt - b.triggerAt);

  const selected = eligible.slice(0, maxSlots);
  const selectedIds = new Set(selected.map((s) => s.record.id));
  const overflowDeferredCount = Math.max(0, eligible.length - selected.length);

  const toCancelNotifIds: string[] = [];
  for (const r of reminders) {
    if (!r.osNotifId) continue;
    const isDropped = r.deletedAt || r.status === 'done' || r.status === 'dismissed' || !selectedIds.has(r.id);
    if (isDropped) {
      toCancelNotifIds.push(r.osNotifId);
    }
  }

  return {
    toSchedule: selected.map((s) => s.record),
    toCancelNotifIds,
    overflowDeferredCount,
  };
}
