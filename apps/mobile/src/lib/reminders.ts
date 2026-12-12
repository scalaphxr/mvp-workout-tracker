import * as Notifications from 'expo-notifications';
import { useRootNavigationState, useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';

import { listWeights, loggedWeightOn } from '@/data/body';
import { finishedWorkoutTimes } from '@/data/history';
import i18n from '@/i18n';

import { data } from './db';
import { replaceReminders } from './feedback';
import { toLocalDate } from './format';
import { useActiveProgram, useLocalAlways } from './local';
import { usePreferences } from './preferences';
import { planReminders, type ReminderKind } from './reminder-plan';
import { weeklyGoalOf } from './weekly-goal';
import { weightReminderDate } from './weight-check-in';

const TEXTS: Record<ReminderKind, { title: string; body: string }> = {
  workout: { title: 'reminders.workoutTitle', body: 'reminders.workoutBody' },
  weight: { title: 'reminders.weightTitle', body: 'reminders.weightBody' },
  inactive: { title: 'reminders.inactiveTitle', body: 'reminders.inactiveBody' },
};

// Serialise cancel-and-replace so foregrounding and saving a check-in cannot race each other.
let scheduling: Promise<void> = Promise.resolve();
export function rescheduleReminders(): Promise<void> {
  scheduling = scheduling.catch(() => {}).then(scheduleCurrentReminders);
  return scheduling;
}

async function scheduleCurrentReminders(): Promise<void> {
  if (Platform.OS === 'web') return;
  const ctx = data();
  const { reminders, weeklyGoal, weightCheckInSkippedOn } = usePreferences.getState();
  const now = new Date();
  const today = toLocalDate(now);
  const weightToday = loggedWeightOn(ctx, today) !== null;
  const planned = planReminders(reminders, {
    now,
    workouts: finishedWorkoutTimes(ctx).map((time) => new Date(time)),
    weightToday,
    weightCheckInSkippedOn,
    weeklyGoal: weeklyGoalOf(ctx, weeklyGoal, useActiveProgram.getState().id),
  });
  await replaceReminders(
    planned.map(({ kind, at }) => ({
      kind,
      at,
      title: i18n.t(TEXTS[kind].title as 'reminders.workoutTitle'),
      body: i18n.t(TEXTS[kind].body as 'reminders.workoutBody'),
    })),
    i18n.t('reminders.channel'),
    (weightToday || weightCheckInSkippedOn === today) ? now : undefined,
  );
}

/**
 * Keeps the reminders in step with the data: a workout done or a weight entered takes back
 * the reminder it made pointless. Runs at launch, on every change and back from the background.
 */
export function useReminderDriver(): void {
  const reminders = usePreferences((state) => state.reminders);
  const weightCheckInSkippedOn = usePreferences((state) => state.weightCheckInSkippedOn);
  const goal = usePreferences((state) => state.weeklyGoal);
  const programId = useActiveProgram((state) => state.id);
  // What the plan depends on, as one value that changes when any of it does.
  const key = useLocalAlways((ctx) => {
    const times = finishedWorkoutTimes(ctx);
    const weights = listWeights(ctx);
    return `${times.length}:${times.at(-1)}:${weights.length}:${weights.at(-1)?.date}`;
  });

  useEffect(() => {
    void rescheduleReminders().catch(() => {});
  }, [reminders, goal, programId, key, weightCheckInSkippedOn]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void rescheduleReminders().catch(() => {});
    });
    return () => subscription.remove();
  }, []);
}

export function useWeightReminderNavigation(): void {
  const router = useRouter();
  const ready = !!useRootNavigationState()?.key;
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!ready || Platform.OS === 'web') return;
    function open(response: Notifications.NotificationResponse) {
      if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
      const request = response.notification.request;
      const date = weightReminderDate(request.content.data, new Date());
      if (!date || handled.current === request.identifier) return;
      handled.current = request.identifier;
      // Consume this response even if the check-in has since been logged or skipped.
      if (Notifications.getLastNotificationResponse()?.notification.request.identifier === request.identifier) {
        Notifications.clearLastNotificationResponse();
      }
      const preferences = usePreferences.getState();
      if (!preferences.reminders.weight.enabled || preferences.weightCheckInSkippedOn === date || loggedWeightOn(data(), date) !== null) return;
      router.navigate({ pathname: '/log-weight', params: { date, source: 'reminder' } });
    }
    const subscription = Notifications.addNotificationResponseReceivedListener(open);
    const last = Notifications.getLastNotificationResponse();
    if (last) open(last);
    return () => subscription.remove();
  }, [ready, router]);
}
