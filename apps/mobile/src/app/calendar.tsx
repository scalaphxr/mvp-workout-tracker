import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EntranceView, screenEntrance } from '@/components/entrance';
import { ThemedText } from '@/components/themed-text';
import { ScreenGlow } from '@/components/gradients';
import { ScreenHeader } from '@/components/screen-header';
import { Button } from '@/components/button';
import { LinkRow, Panel, ScreenActions } from '@/components/ui';
import { MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { recordedWorkoutDays, workoutsBetween } from '@/data/history';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { useAppleHealthMonth } from '@/lib/apple-health';
import { toLocalDate } from '@/lib/format';
import { useLocal } from '@/lib/local';
import { monthWeeks, parseWeekDate } from '@/lib/week';

export default function CalendarScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { pickActivity, id, date } = useLocalSearchParams<{ pickActivity?: string; id?: string; date?: string }>();
  const picking = pickActivity === '1';
  const locale = useLocale();
  const theme = useTheme();
  const today = toLocalDate(new Date());
  const recorded = useLocal(recordedWorkoutDays);
  const initialDate = () => picking && date ? parseWeekDate(date) ?? new Date() : new Date();
  const [month, setMonth] = useState(initialDate);
  const [selected, setSelected] = useState(initialDate);
  const health = useAppleHealthMonth(month);
  const weeks = monthWeeks(month);
  const monthLabel = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(month);
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const full = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' });
  const selectedDay = toLocalDate(selected);
  const dayStart = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate()).toISOString();
  const dayEnd = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate() + 1).toISOString();
  const selectedWorkouts = useLocal((ctx) => workoutsBetween(ctx, dayStart, dayEnd), [dayStart, dayEnd]);
  const shiftMonth = (step: number) => setMonth(
    (current) => new Date(current.getFullYear(), current.getMonth() + step, 1),
  );

  return (
    <SafeAreaView edges={picking ? ['top', 'left', 'right'] : undefined}
      style={[styles.fill, { backgroundColor: theme.background }]}>
      <ScreenGlow />
      <ScreenHeader title={t(picking ? 'stitch.chooseActivityDate' : 'week.calendarTitle')} safeTop={false}
        showProfile={!picking}
        onBack={() => {
          if (picking) router.back();
          else router.dismissTo({ pathname: '/', params: { calendarDate: selectedDay } });
        }} />
      <Animated.ScrollView entering={screenEntrance} contentContainerStyle={styles.content}>
        <View style={[styles.grid, { backgroundColor: theme.backgroundElement }]}>
          <View style={styles.row}>
            <ThemedText type="section" accessibilityLiveRegion="polite" style={styles.month}>
              {monthLabel}
            </ThemedText>
            <CalendarButton icon="chevron-back" label={t('week.previousMonth')} onPress={() => shiftMonth(-1)} />
            <CalendarButton icon="chevron-forward" label={t('week.nextMonth')} onPress={() => shiftMonth(1)} />
          </View>
          <View style={styles.row}>
            {weeks[0]!.map((date) => (
              <ThemedText key={date.getDay()} type="small" themeColor="textSecondary" style={styles.weekday}>
                {weekday.format(date)}
              </ThemedText>
            ))}
          </View>
          {weeks.map((week) => (
            <EntranceView key={toLocalDate(week[0]!)} style={styles.row}>
              {week.map((date) => {
                const key = toLocalDate(date);
                if (date.getMonth() !== month.getMonth()) return <View key={key} style={styles.day} />;
                const isToday = key === today;
                const isSelected = key === selectedDay;
                const hasRecord = recorded.has(key) || health.data?.has(key);
                const color = isToday ? theme.accent : theme.text;

                return (
                  <Pressable
                    key={key}
                    accessibilityRole="button"
                    disabled={picking && key > today}
                    accessibilityState={{ selected: isSelected, disabled: picking && key > today }}
                    accessibilityLabel={[
                      full.format(date), isToday && t('tabs.today'), hasRecord && t('week.trained'),
                    ].filter(Boolean).join(', ')}
                    onPress={() => setSelected(date)}
                    style={({ pressed }) => [
                      styles.day,
                      (isSelected || hasRecord) && { backgroundColor: theme.accentSoft },
                      isSelected && { borderColor: theme.accent },
                      picking && key > today && styles.disabled,
                      pressed && styles.pressed,
                    ]}>
                    <ThemedText type="smallBold" style={{ color }}>{date.getDate()}</ThemedText>
                    {hasRecord && (
                      <View style={[styles.dot, styles.marker, {
                        backgroundColor: theme.accent,
                      }]} />
                    )}
                  </Pressable>
                );
              })}
            </EntranceView>
          ))}
        </View>
        {!picking && <Panel title={full.format(selected)}>
          {selectedWorkouts.map((workout) => (
            <LinkRow key={workout.session.id} icon="barbell-outline"
              title={workout.dayTitle || t('workout.freeTitle')} subtitle={workout.programTitle ?? undefined}
              onPress={() => router.push({ pathname: '/workout/summary/[id]', params: { id: workout.session.id } })} />
          ))}
          <LinkRow icon="calendar-outline" title={t('week.title')}
            onPress={() => router.push({ pathname: '/week/[date]', params: { date: selectedDay } })} />
        </Panel>}
        {!picking && <View style={[styles.row, styles.legend]}>
          <View style={[styles.dot, { backgroundColor: theme.accent }]} />
          <ThemedText type="small" themeColor="textSecondary">{t('week.recordedDays')}</ThemedText>
        </View>}
      </Animated.ScrollView>
      {picking && <ScreenActions>
        <Button title={t('stitch.chooseActivityDate')} onPress={() => router.dismissTo({
          pathname: '/activity', params: { id, date: selectedDay },
        })} />
      </ScreenActions>}
    </SafeAreaView>
  );
}

function CalendarButton({
  icon, label, onPress,
}: {
  icon: 'chevron-back' | 'chevron-forward';
  label: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
      <Ionicons name={icon} size={21} color={theme.accent} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    padding: Spacing.three,
    gap: Spacing.two,
  },
  row: { flexDirection: 'row', alignItems: 'center' },
  grid: { borderRadius: Radius.card, padding: Spacing.three, gap: Spacing.half },
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  month: { flex: 1, minWidth: 0, fontSize: 20, lineHeight: 24 },
  weekday: { flex: 1, textAlign: 'center', paddingVertical: Spacing.two },
  day: { flex: 1, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: 'transparent',
    overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  dot: { width: 5, height: 5, borderRadius: 3 },
  marker: { position: 'absolute', bottom: 4 },
  legend: { gap: Spacing.two, paddingHorizontal: Spacing.two },
  pressed: { opacity: 0.68 },
  disabled: { opacity: 0.4 },
});
