import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, StyleSheet, View } from 'react-native';

import { ContentLayout, Spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { useAuthStore } from '@/lib/auth-store';
import { allowReminders } from '@/lib/feedback';
import { formatDuration } from '@/lib/format';
import { type Preferences, usePreferences } from '@/lib/preferences';
import { useUnits } from '@/lib/units';
import { useWeeklyGoal } from '@/lib/weekly-goal';

import { Chip } from './chip';
import { ProfileDivider, type ProfileOption, ProfileOptions, ProfileRow } from './profile-layout';
import { ToggleSwitch } from './toggle-switch';
import { ThemedText } from './themed-text';
import { ThemedView } from './themed-view';
import { useThemeTransition } from './theme-transition-context';
import { Stepper } from './ui';

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
const DAY_MINUTES = 24 * 60;
const themeOptions = [
  { value: 'light', icon: 'sunny-outline' },
  { value: 'dark', icon: 'moon-outline' },
  { value: 'system', icon: 'contrast-outline' },
] as const satisfies readonly Omit<ProfileOption<Preferences['theme']>, 'label'>[];

const toMinutes = (time: string) => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return hours * 60 + minutes;
};
const toTime = (minutes: number) => {
  const wrapped = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  return `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`;
};

/** A setting turned on and off, with a line that explains it. */
function Toggle({
  title,
  hint,
  value,
  onChange,
}: {
  title: string;
  hint?: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <View style={styles.toggle}>
      <View style={styles.grow}>
        <ThemedText>{title}</ThemedText>
        {hint !== undefined && (
          <ThemedText type="small" themeColor="textSecondary">
            {hint}
          </ThemedText>
        )}
      </View>
      <ToggleSwitch
        label={title}
        value={value}
        onValueChange={onChange}
      />
    </View>
  );
}

/** Settings the account keeps on the server too; a failure is not worth bothering the user. */
function saveOnServer(update: Parameters<typeof api.updateMe>[0]) {
  if (useAuthStore.getState().session) api.updateMe(update).catch(() => {});
}

/** Units of weight, the goal of a week for the series and the rest of new exercises. */
export function TrainingSettings() {
  const { t } = useTranslation();
  const goal = useWeeklyGoal();
  const units = useUnits();
  const own = usePreferences((state) => state.weeklyGoal);
  const rest = usePreferences((state) => state.defaultRestSec);
  const restAlerts = usePreferences((state) => state.restAlerts);
  const set = usePreferences((state) => state.set);
  const [detail, setDetail] = useState<'rest' | 'streak' | null>(null);
  const restText = rest === null ? t('settings.restAuto') : formatDuration(t, rest);

  return (
    <>
      <ProfileRow icon="resize-outline" title={t('settings.units')} trailing={
        <ProfileOptions compact value={units}
          options={(['kg', 'lb'] as const).map((value) => ({ value, label: t(`settings.${value}`) }))}
          onChange={(value) => {
            set({ units: value });
            saveOnServer({ units: value });
          }} />
      } />
      <ProfileDivider />
      <ProfileRow icon="timer-outline" title={t('settings.defaultRest')} expanded={detail === 'rest'}
        value={restText} onPress={() => setDetail(detail === 'rest' ? null : 'rest')} />
      {detail === 'rest' && <View style={styles.stack}>
        <Stepper label={t('settings.defaultRest')} value={rest ?? 0} text={restText} min={0} max={600} step={15}
          onChange={(value) => {
            set({ defaultRestSec: value === 0 ? null : value });
            if (value > 0) saveOnServer({ default_rest_sec: value });
          }} />
        <ThemedText type="small" themeColor="textSecondary">{t('settings.defaultRestHint')}</ThemedText>
      </View>}
      <ProfileDivider />
      <ProfileRow icon="phone-portrait-outline" title={t('stitch.restAlerts')}
        trailing={<ToggleSwitch label={t('stitch.restAlerts')} value={restAlerts}
          onValueChange={(value) => set({ restAlerts: value })} />} />
      <ProfileDivider />
      <ProfileRow icon="flame-outline" title={t('streak.goal')} expanded={detail === 'streak'}
        onPress={() => setDetail(detail === 'streak' ? null : 'streak')} />
      {detail === 'streak' && <View style={styles.stack}>
        <Stepper label={t('streak.goal')} value={goal ?? 3} min={1} max={7}
          onChange={(weeklyGoal) => set({ weeklyGoal })} />
        <ThemedText type="small" themeColor="textSecondary">{t('streak.goalHint')}</ThemedText>
        {own !== null && <View style={styles.chips}>
          <Chip label={t('streak.goalAuto')} selected={false} onCard onPress={() => set({ weeklyGoal: null })} />
        </View>}
      </View>}
    </>
  );
}

export function AppearanceSettings() {
  const { t } = useTranslation();
  const theme = usePreferences((state) => state.theme);
  const changeTheme = useThemeTransition();
  return (
    <View style={styles.stack}>
      <View style={styles.themeRow}>
        <ThemedText style={styles.grow}>{t('profile.appTheme')}</ThemedText>
        <ThemedText type="smallBold" themeColor="accent">{t(`settings.themes.${theme}`)}</ThemedText>
      </View>
      <ProfileOptions value={theme} options={themeOptions.map((option) => ({
        ...option, label: t(`settings.themes.${option.value}`),
      }))} onChange={changeTheme} />
      <ThemedText type="small" themeColor="textSecondary">{t('profile.appearanceHint')}</ThemedText>
    </View>
  );
}

export function IntervalFeedbackSettings() {
  const { t } = useTranslation();
  const feedback = usePreferences((state) => state.intervalFeedback);
  const set = usePreferences((state) => state.set);
  const change = (patch: Partial<Preferences['intervalFeedback']>) =>
    set({ intervalFeedback: { ...usePreferences.getState().intervalFeedback, ...patch } });

  return (
    <>
      <Toggle title={t('stitch.timerSound')} value={feedback.sound} onChange={(sound) => change({ sound })} />
      <Toggle title={t('stitch.timerVibration')} value={feedback.vibration}
        onChange={(vibration) => change({ vibration })} />
      <Stepper label={t('stitch.timerCountdown')} min={0} max={30} value={feedback.prepareSec}
        text={formatDuration(t, feedback.prepareSec)} onChange={(prepareSec) => change({ prepareSec })} />
    </>
  );
}

/** The reminders of spec 6.13, each one turned off on its own. */
export function ReminderSettings({ inline = false }: { inline?: boolean }) {
  const { t } = useTranslation();
  const reminders = usePreferences((state) => state.reminders);
  const set = usePreferences((state) => state.set);
  const [denied, setDenied] = useState(false);
  const [editing, setEditing] = useState<'workout' | 'weight' | null>(null);

  const change = async (patch: Partial<Preferences['reminders']>, turnedOn: boolean) => {
    // Permission is asked for when a reminder is turned on, never out of the blue. The web build
    // (for development only) has no notifications at all.
    const refused = turnedOn && Platform.OS !== 'web' && !(await allowReminders(t('reminders.channel')));
    if (refused) setDenied(true);
    set({ reminders: { ...usePreferences.getState().reminders, ...patch } });
  };

  const { workout, weight, inactive } = reminders;
  const workoutDays = WEEKDAYS.filter((day) => workout.days.includes(day))
    .map((day) => t(`reminders.weekdays.${day}`)).join(', ');
  const time = (value: string, onChange: (time: string) => void) => (
    <Stepper
      label={t('reminders.time')}
      value={toMinutes(value)}
      text={value}
      min={-30}
      max={DAY_MINUTES}
      step={30}
      onChange={(minutes) => onChange(toTime(minutes))}
    />
  );

  const content = <>
      {inline ? <ProfileRow icon="calendar-outline" title={t('reminders.workout')}
        subtitle={workout.enabled ? [workout.time, workoutDays]
          .filter(Boolean).join(' • ') : undefined}
        expanded={editing === 'workout'} onPress={() => setEditing(editing === 'workout' ? null : 'workout')}
        trailing={<ToggleSwitch label={t('reminders.workout')} value={workout.enabled}
          onValueChange={(enabled) => void change({ workout: { ...workout, enabled } }, enabled)} />} /> : <Toggle
        title={t('reminders.workout')}
        value={workout.enabled}
        onChange={(enabled) => void change({ workout: { ...workout, enabled } }, enabled)}
      />}
      {workout.enabled && (!inline || editing === 'workout') && (
        <>
          <View style={styles.chips} accessibilityLabel={t('reminders.days')}>
            {WEEKDAYS.map((day) => (
              <Chip
                key={day}
                label={t(`reminders.weekdays.${day}`)}
                selected={workout.days.includes(day)}
                onCard
                onPress={() => {
                  const days = workout.days.includes(day)
                    ? workout.days.filter((other) => other !== day)
                    : [...workout.days, day].sort();
                  void change({ workout: { ...workout, days } }, false);
                }}
              />
            ))}
          </View>
          {time(workout.time, (value) => void change({ workout: { ...workout, time: value } }, false))}
        </>
      )}

      {inline && <ProfileDivider />}
      {inline ? <ProfileRow icon="scale-outline" title={t('reminders.weight')}
        subtitle={weight.enabled ? t('profile.dailyReminder', { time: weight.time }) : undefined}
        expanded={editing === 'weight'} onPress={() => setEditing(editing === 'weight' ? null : 'weight')}
        trailing={<ToggleSwitch label={t('reminders.weight')} value={weight.enabled}
          onValueChange={(enabled) => void change({ weight: { ...weight, enabled } }, enabled)} />} /> : <Toggle
        title={t('reminders.weight')}
        value={weight.enabled}
        onChange={(enabled) => void change({ weight: { ...weight, enabled } }, enabled)}
      />}
      {weight.enabled && (!inline || editing === 'weight') &&
        time(weight.time, (value) => void change({ weight: { ...weight, time: value } }, false))}

      {!inline && <Toggle
        title={t('reminders.inactive')}
        hint={t('reminders.inactiveHint')}
        value={inactive.enabled}
        onChange={(enabled) => void change({ inactive: { enabled } }, enabled)}
      />}

      {denied && (
        <ThemedText type="small" themeColor="danger">
          {t('reminders.denied')}
        </ThemedText>
      )}
    </>;
  return inline ? content : <ThemedView type="backgroundElement" style={styles.card}>{content}</ThemedView>;
}

const styles = StyleSheet.create({
  card: {
    ...ContentLayout.card,
    gap: Spacing.sm,
  },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.lg,
    minHeight: 56,
  },
  grow: {
    flex: 1,
  },
  stack: {
    gap: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  themeRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
});
