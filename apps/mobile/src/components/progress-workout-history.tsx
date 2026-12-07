import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { CardShadow, Layout, Spacing, WorkoutHistoryTheme } from '@/constants/theme';
import type { WorkoutTotals } from '@/data/history';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { formatNumber, formatTotalTime, toLocalDate } from '@/lib/format';
import { useWeightFormat } from '@/lib/units';

import { ThemedText } from './themed-text';

const icons = {
  timer: 'M5 16c-2-8 5-12 11-10 6 2 7 10 3 14-5 5-13 1-14-4zm8-10V2m-3 .4 6-.2m-3 7-.4 5.2 3.6 1.4M3 8l2-2',
  volume: 'M4 6l15.6-.5 1 14.1L4.7 20zm3.5 2.6 8.2-.3-.2 5.1-7.6.2zm4.2 3.4 1.5-1.7',
  exercises: 'M5 5l14-.7 1 16-15 .7zm-2 4 5-.3m-5 5 5-.3m-5 5 5-.3m2-10 6-.2m-6 5 5-.2',
  chevron: 'm9 6 6 6-6 6',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
} as const;

const uppercaseWeekdays = new Set(['пн', 'сб', 'чт']);

export interface ProgressWorkoutHistoryProps {
  readonly workouts: readonly WorkoutTotals[];
  readonly total: number;
  readonly onOpenHistory: () => void;
}

export function ProgressWorkoutHistory({ workouts, total, onOpenHistory }: ProgressWorkoutHistoryProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const locale = useLocale();
  const palette = WorkoutHistoryTheme[useColorScheme() === 'dark' ? 'dark' : 'light'];
  const weight = useWeightFormat();
  const dateFormat = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'long' });
  const timeFormat = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' });
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const todayKey = toLocalDate(today);
  const yesterdayKey = toLocalDate(yesterday);

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('progress.openWorkoutHistory')}
          onPress={onOpenHistory} style={({ pressed }) => [styles.historyLink, pressed && styles.pressed]}>
          <ThemedText type="section" accessibilityRole="header" style={styles.heading}>
            {t('progress.workoutHistory')}
          </ThemedText>
          <HistoryIcon icon="arrow" color={theme.accent} />
        </Pressable>
        <ThemedText type="small" style={{ color: palette.secondaryText }}>
          {t('progress.workoutHistoryTotal', { total: formatNumber(total, locale) })}
        </ThemedText>
      </View>
      <View style={styles.list}>
        {workouts.map((workout, index) => {
          const date = new Date(workout.session.started_at);
          const key = toLocalDate(date);
          const dayLabel = key === todayKey ? t('tabs.today') : key === yesterdayKey ? t('week.yesterday') : null;
          const dateLabel = dayLabel
            ? `${dayLabel.toLocaleLowerCase(locale)}, ${timeFormat.format(date)}`
            : dateFormat.formatToParts(date).map(({ type, value }) =>
              type === 'weekday' && uppercaseWeekdays.has(value.toLocaleLowerCase(locale))
                ? value.toLocaleUpperCase(locale) : value,
            ).join('');
          const defaultDayTitle = workout.dayNumber === null
            ? '' : t('programs.dayTitle', { number: workout.dayNumber });
          const badgeText = (workout.dayTitle !== defaultDayTitle && workout.dayTitle)
            || workout.programTitle || t('workout.freeTitle').toLocaleLowerCase(locale);
          const badge = palette.badges[index % palette.badges.length]!;
          const metrics = [
            { icon: 'timer', label: formatTotalTime(t, workout.durationSec) },
            { icon: 'volume', label: weight(Math.round(workout.volumeKg)) },
            { icon: 'exercises', label: t('progress.workoutHistoryExerciseCount', {
              total: formatNumber(workout.exerciseCount, locale),
            }) },
          ] as const;

          return (
            <Pressable key={workout.session.id} accessibilityRole="button"
              accessibilityLabel={[dateLabel, badgeText, ...metrics.map(({ label }) => label)].join(', ')}
              onPress={() => router.push({ pathname: '/workout/summary/[id]', params: { id: workout.session.id } })}
              style={({ pressed }) => [styles.card, {
                backgroundColor: pressed ? theme.backgroundSelected : theme.backgroundElement,
              }]}>
              <View style={styles.cardHeader}>
                <View style={styles.date}>
                  <View aria-hidden style={[styles.dot, { backgroundColor: badge.color }]} />
                  <ThemedText type="smallBold" numberOfLines={1} style={styles.dateText}>
                    {dateLabel}
                  </ThemedText>
                </View>
                <View style={[styles.badge, { backgroundColor: badge.backgroundColor }]}>
                  <ThemedText type="smallBold" numberOfLines={1} style={{ color: badge.color }}>
                    {badgeText}
                  </ThemedText>
                </View>
              </View>
              <View style={styles.cardFooter}>
                <View style={styles.metrics}>
                  {metrics.map(({ icon, label }) => (
                    <View key={icon} style={styles.metric}>
                      <HistoryIcon icon={icon} color={palette.icon} />
                      <ThemedText type={icon === 'volume' ? 'smallBold' : 'small'}
                        style={icon !== 'volume' && { color: palette.secondaryText }}>
                        {label}
                      </ThemedText>
                    </View>
                  ))}
                </View>
                <HistoryIcon icon="chevron" color={palette.secondaryText} />
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function HistoryIcon({ icon, color }: { icon: keyof typeof icons; color: string }) {
  const size = icon === 'chevron' ? 18 : 17;
  return (
    <Svg aria-hidden width={size} height={size} viewBox="0 0 24 24">
      <Path d={icons[icon]} fill="none" stroke={color} strokeWidth={1.9}
        strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  section: { gap: Spacing.xs, marginTop: Spacing.xs },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    columnGap: Spacing.sm, flexWrap: 'wrap', paddingHorizontal: Spacing.xs },
  historyLink: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, flexShrink: 1,
    minHeight: Layout.touchTarget },
  heading: { fontSize: 18, lineHeight: 26, letterSpacing: 0.45, flexShrink: 1 },
  pressed: { opacity: 0.7 },
  list: { gap: Spacing.sm },
  card: { ...CardShadow, padding: Spacing.lg, borderRadius: Spacing.sm, gap: Spacing.xs },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.xs },
  date: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  dateText: { flexShrink: 1, fontSize: 17, lineHeight: 24, fontWeight: '700' },
  dot: { width: 10, height: 10, borderRadius: 5 },
  badge: { maxWidth: '44%', borderRadius: 2, paddingHorizontal: Spacing.sm, paddingVertical: 2 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingTop: Spacing.xs },
  metrics: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between',
    columnGap: Spacing.sm, rowGap: Spacing.xs },
  metric: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
});
