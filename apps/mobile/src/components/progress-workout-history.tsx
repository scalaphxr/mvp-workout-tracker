import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { I18nManager, Pressable, StyleSheet, View } from 'react-native';

import { AppIcon } from '@/components/app-icon';
import { Layout, Spacing } from '@/constants/theme';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { activityName, formatCardio, formatDistance, formatNumber } from '@/lib/format';
import { type JournalActivity, type JournalWorkout, formatJournalDuration, workoutLedger, workoutJournalTitle } from '@/lib/workout-journal';

import { ThemedText } from './themed-text';

interface ProgressWorkoutHistoryProps {
  workouts: readonly JournalWorkout[];
  activities: readonly JournalActivity[];
  limit: number;
  preview?: { total: number; onOpenHistory: () => void };
}

/** A chronological ledger with a single featured workout, never repeated below. */
export function ProgressWorkoutHistory({ workouts, activities, limit, preview }: ProgressWorkoutHistoryProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const locale = useLocale();
  const { feature, months } = workoutLedger(workouts, activities, limit, true);
  const monthFormat = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' });
  const dateFormat = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
  const timeFormat = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' });
  const fullDate = new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeStyle: 'short' });
  const forward = I18nManager.isRTL ? 'arrow-back' : 'arrow-forward';
  const heading = t(preview ? 'progress.workoutHistory' : 'progress.history');

  const renderEntry = (entry: (typeof months)[number][1][number], featured = false) => {
    const workout = entry.kind === 'workout' ? entry.workout : null;
    const activity = entry.kind === 'activity' ? entry.activity : null;
    const label = workout && workoutJournalTitle(workout.dayTitle, workout.programTitle,
      t(workout.session.program_id ? 'workoutHistoryJournal.workoutTitle' : 'workout.freeTitle'));
    const title = workout && label ? label.title : activity ? activityName(t, activity.activity_type) : '';
    const program = label ? label.program : '';
    const details = workout ? [
      formatJournalDuration(t, workout.durationSec),
      t('workoutHistoryJournal.exerciseCount', { total: formatNumber(workout.exerciseCount, locale) }),
    ] : activity ? [
      t('workoutHistoryJournal.activity'), formatJournalDuration(t, activity.duration_sec),
      activity.distance_m === null ? null : formatDistance(t, locale, activity.distance_m).replace(/ (?=\p{L})/gu, '\u00a0'),
      formatCardio(t, locale, { ...activity, duration_sec: null, distance_m: null }),
      activity.intensity !== null ? t('activity.intensityValue', { value: activity.intensity }) : null,
    ] : [];
    const latest = featured ? t('workoutHistoryJournal.latestWorkout') : null;
    const open = () => {
      if (workout) router.push({ pathname: '/workout/summary/[id]', params: { id: workout.session.id } });
      else if (activity) router.push({ pathname: '/activity', params: { id: activity.id } });
    };
    return (
      <Pressable key={`${entry.kind}:${workout?.session.id ?? activity?.id}`} accessibilityRole="button"
        accessibilityLabel={[latest, title, fullDate.format(entry.date), ...details, program].filter(Boolean).join(', ')}
        onPress={open} style={({ pressed }) => [styles.row, featured && styles.feature, {
          borderColor: featured ? theme.accent : theme.separator,
          backgroundColor: featured ? (pressed ? theme.action : theme.actionEnd) : pressed ? theme.backgroundSelected : undefined,
        }]}>
        <View style={styles.content}>
          {latest && <ThemedText type="smallBold" themeColor="onAction">{latest}</ThemedText>}
          <ThemedText type={featured ? 'heading' : 'smallBold'} style={!featured && styles.rowTitle}
            themeColor={featured ? 'onAction' : 'text'}>{title}</ThemedText>
          <ThemedText type="small" themeColor={featured ? 'onAction' : activity ? 'activityInk' : 'textSecondary'}>
            {[dateFormat.format(entry.date), timeFormat.format(entry.date), ...details].filter(Boolean).join(' · ')}
          </ThemedText>
          {!!program && <ThemedText type="small" themeColor={featured ? 'onAction' : 'textSecondary'}>{program}</ThemedText>}
        </View>
        {activity && <AppIcon aria-hidden name="walk-outline" size={18} color={theme.activityInk} />}
        <AppIcon aria-hidden name={forward} size={18} color={featured ? theme.onAction : theme.textSecondary} />
      </Pressable>
    );
  };

  return (
    <View style={styles.section}>
      {preview ? (
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('progress.openWorkoutHistory')}
            onPress={preview.onOpenHistory} style={({ pressed }) => [styles.historyLink, pressed && styles.pressed]}>
            <ThemedText type="section" style={styles.heading}>{heading}</ThemedText>
            <AppIcon aria-hidden name={forward} size={18} color={theme.accent} />
          </Pressable>
          {preview.total > 0 && <ThemedText type="small" themeColor="textSecondary">
            {t('workoutHistoryJournal.workoutCount', { total: formatNumber(preview.total, locale) })}
          </ThemedText>}
        </View>
      ) : <ThemedText type="section" accessibilityRole="header">{heading}</ThemedText>}
      {feature && renderEntry(feature, true)}
      {months.map(([month, entries]) => (
        <View key={month}>
          <ThemedText type="smallBold" themeColor="textSecondary" accessibilityRole="header" style={styles.month}>
            {monthFormat.format(entries[0]!.date).toLocaleUpperCase(locale)}
          </ThemedText>
          <View style={[styles.feed, { borderColor: theme.separator }]}>
            {entries.map((entry) => renderEntry(entry))}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: Spacing.md },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: Spacing.sm },
  historyLink: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, flexShrink: 1, minHeight: Layout.touchTarget },
  heading: { flexShrink: 1 },
  pressed: { opacity: 0.7 },
  month: { paddingBottom: Spacing.xs, letterSpacing: 0.6 },
  feed: { borderBottomWidth: StyleSheet.hairlineWidth },
  row: {
    minHeight: Layout.controlHeight, flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    paddingVertical: Spacing.sm, borderTopWidth: StyleSheet.hairlineWidth,
  },
  feature: { minHeight: 96, borderTopWidth: 0, borderStartWidth: 3, borderRadius: 10, padding: Spacing.lg },
  content: { flex: 1, minWidth: 0, gap: Spacing.xs },
  rowTitle: { fontSize: 18, lineHeight: 24 },
});
