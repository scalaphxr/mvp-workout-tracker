import { AppIcon as Ionicons } from '@/components/app-icon';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { ContentLayout, Radius, Spacing, Typography } from '@/constants/theme';
import { startSession } from '@/data/sessions';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { formatNumber, toLocalDate } from '@/lib/format';
import { mutate } from '@/lib/local';
import { weekOf } from '@/lib/week';

import { GraffitiIcon } from './graffiti-icon';
import { Button } from './button';
import { ThemedText } from './themed-text';

export function ProgramWeekCard({ program, nextDay, activeWorkoutId, selectedDate, todayDate, workouts, streak, interactive }: {
  program: { id: string; title: string } | null;
  nextDay: { id: string; title: string } | null;
  activeWorkoutId?: string;
  selectedDate: Date;
  todayDate: string;
  workouts: ReadonlySet<string>;
  streak: number;
  interactive: boolean;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const locale = useLocale();
  const selected = toLocalDate(selectedDate);
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const fullDate = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' });
  const label = t('today.mainProgram');
  const title = program?.title ?? t('today.chooseProgram');
  const streakColor = streak > 0 ? 'highlight' : 'textSecondary';
  const streakLabel = t('today.workoutWeekStreak', { count: streak });
  const programId = program?.id;
  const dayTitle = nextDay?.title;
  const startLabel = t(activeWorkoutId ? 'today.resumeWorkout' : 'today.start');
  const openWorkout = () => {
    const id = activeWorkoutId ?? (programId && nextDay ? mutate((ctx) => startSession(ctx, programId, nextDay.id)).id : null);
    if (id) router.navigate({ pathname: '/workout/[id]', params: { id } });
  };

  return (
    <View
      testID={interactive ? 'home-program-week' : undefined}
      style={[styles.card, { backgroundColor: theme.backgroundElement, borderColor: theme.separator }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[label, title, dayTitle, streakLabel].filter(Boolean).join(', ')}
        focusable={interactive}
        onPress={() => {
          if (program) router.push({ pathname: '/program/[id]', params: { id: program.id } });
          else router.navigate('/(tabs)/programs');
        }}
        style={({ pressed }) => [styles.header, pressed && styles.pressed]}>
        <View style={[styles.icon, { backgroundColor: theme.accentSoft }]}>
          <GraffitiIcon name="programs" color={theme.accent} size={22} />
        </View>
        <View style={styles.heading}>
          <ThemedText type="small" themeColor="textSecondary" style={styles.label}>{label}</ThemedText>
          <View style={styles.titleRow}>
            <ThemedText type="section" numberOfLines={2} style={styles.title}>{title}</ThemedText>
            {dayTitle && (
              <View style={[styles.workoutDay, { backgroundColor: theme.accentSoft }]}>
                <ThemedText type="small" themeColor="accent" style={styles.label} numberOfLines={2}>{dayTitle}</ThemedText>
              </View>
            )}
          </View>
        </View>
        <View aria-hidden style={styles.streak}>
          <GraffitiIcon name="calories" color={theme[streakColor]} size={17} />
          <ThemedText type="smallBold" themeColor={streakColor}>
            {formatNumber(streak, locale)}
          </ThemedText>
        </View>
        <Ionicons name="chevron-forward" size={18} color={theme.accent} aria-hidden />
      </Pressable>

      <View style={styles.week}>
        {weekOf(selectedDate).map((day) => {
          const date = toLocalDate(day);
          const done = date <= todayDate && workouts.has(date);
          const past = date < todayDate;
          const focused = date === selected;
          return (
            <View
              key={date}
              accessible
              accessibilityLabel={`${fullDate.format(day)}, ${t(done ? 'today.workoutDayDone' : 'today.workoutDayEmpty')}`}
              accessibilityState={{ selected: focused }}
              style={[
                styles.day,
                {
                  backgroundColor: done ? theme.accentSoft : theme.background,
                  borderColor: focused ? theme.accent : 'transparent',
                },
              ]}>
              <ThemedText type="smallBold" themeColor={done ? 'accent' : 'textSecondary'} style={styles.weekday}>
                {weekday.format(day)}
              </ThemedText>
              {done || past ? (
                <GraffitiIcon
                  name={done ? 'workout' : 'sleep'}
                  size={16}
                  color={done ? theme.accent : theme.textSecondary}
                />
              ) : (
                <Ionicons name="remove" size={16} color={theme.textSecondary} aria-hidden />
              )}
            </View>
          );
        })}
      </View>
      {(activeWorkoutId || (programId && nextDay)) && (
        <Button compact title={startLabel}
          accessibilityLabel={!activeWorkoutId && dayTitle ? `${startLabel}, ${dayTitle}` : startLabel}
          disabled={!interactive} onPress={openWorkout} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, ...ContentLayout.card, gap: Spacing.sm },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: Spacing.sm, borderRadius: Radius.control },
  pressed: { opacity: 0.68 },
  icon: { width: 40, height: 40, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  heading: { flex: 1, minWidth: 0 },
  label: { ...Typography.caption },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  title: { ...Typography.subheading, flexShrink: 1, minWidth: 0 },
  workoutDay: {
    maxWidth: '48%',
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
    borderRadius: Radius.control,
  },
  week: { flexDirection: 'row', gap: Spacing.xs },
  day: { flex: 1, minWidth: 0, alignItems: 'center', paddingVertical: Spacing.xs, borderWidth: 1, borderRadius: Radius.control },
  weekday: { ...Typography.caption },
  streak: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
});
