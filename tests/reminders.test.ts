import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeNextRecurrence,
  getReminderBucket,
  planRollingNotificationQueue,
  ReminderRecord,
} from '../src/reminders/engine';

test('computes RRULE recurrence with month-end and leap-year clamping', () => {
  const jan31NonLeap = Date.UTC(2025, 0, 31);
  const febNonLeap = computeNextRecurrence(jan31NonLeap, 'FREQ=MONTHLY;INTERVAL=1');
  assert.equal(new Date(febNonLeap!).toISOString().slice(0, 10), '2025-02-28');

  const jan31Leap = Date.UTC(2024, 0, 31);
  const febLeap = computeNextRecurrence(jan31Leap, 'FREQ=MONTHLY;INTERVAL=1');
  assert.equal(new Date(febLeap!).toISOString().slice(0, 10), '2024-02-29');

  const yearly = computeNextRecurrence(Date.UTC(2024, 1, 29), 'FREQ=YEARLY;INTERVAL=1');
  assert.equal(new Date(yearly!).toISOString().slice(0, 10), '2025-02-28');
});

test('buckets reminders accurately into overdue, today, upcoming, and done', () => {
  const now = new Date(2026, 11, 25, 12, 0, 0).getTime();
  const base: Omit<ReminderRecord, 'id' | 'fireAt' | 'status'> = {
    title: 'Test',
    reminderType: 'warranty',
    dueAt: now,
    leadOffsetDays: 0,
    localHour: 9,
    localMinute: 0,
  };

  assert.equal(getReminderBucket({ ...base, id: '1', fireAt: now - 2 * 86_400_000, status: 'active' }, now), 'overdue');
  assert.equal(getReminderBucket({ ...base, id: '2', fireAt: now + 3_600_000, status: 'active' }, now), 'today');
  assert.equal(getReminderBucket({ ...base, id: '3', fireAt: now + 5 * 86_400_000, status: 'active' }, now), 'upcoming');
  assert.equal(getReminderBucket({ ...base, id: '4', fireAt: now - 86_400_000, status: 'done' }, now), 'done');
});

test('rolling scheduler caps iOS pending notifications at 60 soonest active alerts', () => {
  const now = Date.UTC(2026, 11, 25);
  const reminders: ReminderRecord[] = Array.from({ length: 85 }, (_, i) => ({
    id: `r-${i}`,
    title: `Alert ${i}`,
    reminderType: 'warranty',
    dueAt: now + (i + 1) * 86_400_000,
    leadOffsetDays: 0,
    fireAt: now + (i + 1) * 86_400_000,
    localHour: 9,
    localMinute: 0,
    status: i === 84 ? 'done' : 'active',
    osNotifId: i === 80 || i === 84 ? `os-${i}` : null,
  }));

  const plan = planRollingNotificationQueue(reminders, now, 60);
  assert.equal(plan.toSchedule.length, 60);
  assert.equal(plan.overflowDeferredCount, 24); // 84 active - 60 scheduled
  assert.equal(plan.toSchedule[0].id, 'r-0');
  assert.equal(plan.toSchedule[59].id, 'r-59');
  // r-80 fell outside top 60 & r-84 is done -> both cancelled
  assert.deepEqual(plan.toCancelNotifIds.sort(), ['os-80', 'os-84']);
});
