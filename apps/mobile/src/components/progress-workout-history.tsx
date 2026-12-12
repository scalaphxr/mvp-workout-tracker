import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { I18nManager, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { Layout, Radius, Spacing } from '@/constants/theme';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { activityName, formatCardio, formatNumber, toLocalDate } from '@/lib/format';
import { type JournalActivity, type JournalWorkout, formatJournalDuration, workoutJournalMonths, workoutJournalTitle } from '@/lib/workout-journal';

import { ThemedText } from './themed-text';

interface ProgressWorkoutHistoryProps {
  workouts: readonly JournalWorkout[];
  activities: readonly JournalActivity[];
  limit: number;
  preview?: { total: number; onOpenHistory: () => void };
}

/** A compact calendar journal shared by the Progress preview and full history tab. */
export function ProgressWorkoutHistory({ workouts, activities, limit, preview }: ProgressWorkoutHistoryProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const locale = useLocale();
  const { fontScale } = useWindowDimensions();
  const dateWidth = Math.min(64, 42 * Math.max(1, fontScale));
  const months = workoutJournalMonths(workouts, activities, limit);
  const monthFormat = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' });
  const dayFormat = new Intl.DateTimeFormat(locale, { day: 'numeric' });
  const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const fullDate = new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeStyle: 'short' });
  const forward = I18nManager.isRTL ? 'chevron-back' : 'chevron-forward';
  const heading = t(preview ? 'progress.workoutHistory' : 'progress.history');

  return (
    <View style={styles.section}>
      {preview ? (
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('progress.openWorkoutHistory')}
            onPress={preview.onOpenHistory} style={({ pressed }) => [styles.historyLink, pressed && styles.pressed]}>
            <ThemedText type="section" accessibilityRole="header" style={styles.heading}>{heading}</ThemedText>
            <Ionicons aria-hidden name={forward} size={18} color={theme.accent} />
          </Pressable>
          {preview.total > 0 && <ThemedText type="small" themeColor="textSecondary">
            {t('workoutHistoryJournal.workoutCount', { total: formatNumber(preview.total, locale) })}
          </ThemedText>}
        </View>
      ) : <ThemedText type="section" accessibilityRole="header" style={styles.month}>{heading}</ThemedText>}
      {months.map(([month, entries]) => (
        <View key={month} style={styles.group}>
          <ThemedText type="heading" accessibilityRole="header" style={styles.month}>
            {monthFormat.format(entries[0]!.date)}
          </ThemedText>
          <View style={styles.group}>
            {entries.map((entry, index) => {
              const workout = entry.kind === 'workout' ? entry.workout : null;
              const activity = entry.kind === 'activity' ? entry.activity : null;
              const label = workout ? workoutJournalTitle(workout.dayTitle, workout.programTitle,
                t(workout.session.program_id ? 'workoutHistoryJournal.workoutTitle' : 'workout.freeTitle')) : null;
              const title = label?.title ?? (activity ? activityName(t, activity.activity_type) : '');
              const details = workout ? [
                formatJournalDuration(t, workout.durationSec),
                t('workoutHistoryJournal.exerciseCount', { total: formatNumber(workout.exerciseCount, locale) }),
              ].join(' · ') : activity ? [
                t('workoutHistoryJournal.activity'), formatJournalDuration(t, activity.duration_sec),
                formatCardio(t, locale, { ...activity, duration_sec: null }),
                activity.intensity !== null ? t('activity.intensityValue', { value: activity.intensity }) : null,
              ].filter(Boolean).join(' · ') : '';
              const open = () => {
                if (workout) router.push({ pathname: '/workout/summary/[id]', params: { id: workout.session.id } });
                else if (activity) router.push({ pathname: '/activity', params: { id: activity.id } });
              };
              const previous = entries[index - 1];
              const firstOfDay = !previous || toLocalDate(previous.date) !== toLocalDate(entry.date);
              return (
                <Pressable key={`${entry.kind}:${workout?.session.id ?? activity?.id}`} accessibilityRole="button"
                  accessibilityLabel={[title, fullDate.format(entry.date), label?.program, details].filter(Boolean).join(', ')}
                  onPress={open} style={styles.row}>
                  {({ pressed }) => <>
                    <View style={[styles.date, { width: dateWidth }]}>
                      {firstOfDay && <>
                        <ThemedText type="heading">{dayFormat.format(entry.date)}</ThemedText>
                        <ThemedText type="small" themeColor="textSecondary">{weekdayFormat.format(entry.date)}</ThemedText>
                      </>}
                    </View>
                    <View style={[styles.entry, {
                      borderColor: theme.separator,
                      backgroundColor: pressed ? theme.backgroundSelected : theme.backgroundElement,
                    }]}>
                      <Ionicons aria-hidden name={workout ? 'barbell-outline' : 'walk-outline'} size={20}
                        color={workout ? theme.accent : theme.activityInk} />
                      <View style={styles.content}>
                        <ThemedText type="smallBold">{title}</ThemedText>
                        {!!label?.program && <ThemedText type="small" themeColor="textSecondary">{label.program}</ThemedText>}
                        <ThemedText type="small" themeColor="textSecondary">{details}</ThemedText>
                      </View>
                      <Ionicons aria-hidden name={forward} size={16} color={theme.textSecondary} />
                    </View>
                  </>}
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: Spacing.md },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: Spacing.xs },
  historyLink: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, flexShrink: 1, minHeight: Math.max(48, Layout.touchTarget) },
  heading: { flexShrink: 1 },
  pressed: { opacity: 0.7 },
  group: { gap: Spacing.xs },
  month: { paddingHorizontal: Spacing.xs },
  row: { minHeight: Math.max(56, Layout.touchTarget), flexDirection: 'row', gap: Spacing.xs },
  date: { alignItems: 'center', paddingTop: Spacing.sm },
  entry: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, padding: Spacing.sm,
    borderWidth: StyleSheet.hairlineWidth, borderRadius: Radius.control },
  content: { flex: 1, minWidth: 0 },
});
