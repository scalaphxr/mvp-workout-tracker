import { AppIcon as Ionicons } from '@/components/app-icon';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { PageTransition } from '@/components/motion';
import { ScrollEdge } from '@/components/scroll-edge';
import { useScreenScroll } from '@/components/scroll-motion';
import { EntranceView } from '@/components/entrance';
import { ThemedText } from '@/components/themed-text';
import { ScreenGlow } from '@/components/gradients';
import { ScreenHeader } from '@/components/screen-header';
import { Button } from '@/components/button';
import { LinkRow, Panel, ScreenActions } from '@/components/ui';
import { ContentLayout, Layout, Radius, Spacing, Typography } from '@/constants/theme';
import { workoutCalendarDays, workoutsBetween } from '@/data/history';
import { useFoodCalendarDays } from '@/hooks/use-food-calendar-days';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { useAppleHealthMonth } from '@/lib/apple-health';
import { toLocalDate } from '@/lib/format';
import { useLocal } from '@/lib/local';
import { monthWeeks, parseWeekDate } from '@/lib/week';

export default function CalendarScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { pickActivity, id, date, source } = useLocalSearchParams<{
    pickActivity?: string; id?: string; date?: string; source?: string;
  }>();
  const picking = pickActivity === '1';
  const food = !picking && source === 'food';
  const locale = useLocale();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const trackScroll = useScreenScroll();
  const { width } = useWindowDimensions();
  const compactGrid = width - insets.left - insets.right <
    2 * (Layout.gutter + Layout.cardPadding) + 7 * Layout.touchTarget;
  const today = toLocalDate(new Date());
  const trainingDays = useLocal((ctx) => food ? undefined : workoutCalendarDays(ctx), [food]);
  const initialDate = () => (date && parseWeekDate(date)) || new Date();
  const [month, setMonth] = useState(initialDate);
  const [selected, setSelected] = useState(initialDate);
  const health = useAppleHealthMonth(month, !food);
  const foodCalendar = useFoodCalendarDays(toLocalDate(month), 'month', food);
  const markerColor = food ? theme.nutritionInk : theme.accent;
  const markerBackground = food ? theme.nutritionSoft : theme.accentSoft;
  const weeks = monthWeeks(month);
  const monthLabel = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(month);
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const full = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' });
  const selectedDay = toLocalDate(selected);
  const dayStart = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate()).toISOString();
  const dayEnd = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate() + 1).toISOString();
  const selectedWorkouts = useLocal((ctx) => food || picking ? [] : workoutsBetween(ctx, dayStart, dayEnd),
    [food, picking, dayStart, dayEnd]);
  const openSelectedDay = () => router.dismissTo({ pathname: food ? '/food' : '/', params: { calendarDate: selectedDay } });
  const shiftMonth = (step: number) => setMonth(
    (current) => new Date(current.getFullYear(), current.getMonth() + step, 1),
  );

  return (
    <PageTransition>
      <SafeAreaView edges={picking ? ['top'] : ['top', 'bottom']}
        style={[styles.fill, { backgroundColor: theme.background }]}>
        <ScreenGlow />
        <ScreenHeader title={t(picking ? 'stitch.chooseActivityDate' : food ? 'food.calendarTitle' : 'week.calendarTitle')}
          safeTop={false} topSpacing={Spacing.lg} backInTitle onBack={picking ? () => router.back() : openSelectedDay} />
        <ScrollEdge>
          <Animated.ScrollView
            onScroll={trackScroll}
            scrollEventThrottle={16}
            style={{ marginLeft: insets.left, marginRight: insets.right }}
            contentContainerStyle={ContentLayout.screen}>
            <View style={[styles.grid, compactGrid && styles.compactGrid, { backgroundColor: theme.backgroundElement }]}>
              <View style={[styles.row, compactGrid && styles.compactMonthRow]}>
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
                    const hasRecord = food ? foodCalendar.days.has(key)
                      : (picking ? trainingDays?.recorded : trainingDays?.workouts)?.has(key) || health.data?.has(key);

                    return (
                      <Pressable
                        key={key}
                        accessibilityRole="button"
                        disabled={picking && key > today}
                        accessibilityState={{ selected: isSelected, disabled: picking && key > today }}
                        accessibilityLabel={[
                          full.format(date), isToday && t('tabs.today'), hasRecord && t(food ? 'food.loggedDay' : 'week.trained'),
                        ].filter(Boolean).join(', ')}
                        onPress={() => setSelected(date)}
                        style={({ pressed }) => [
                          styles.day,
                          (isSelected || hasRecord) && { backgroundColor: markerBackground },
                          isSelected && { borderColor: markerColor },
                          picking && key > today && styles.disabled,
                          pressed && styles.pressed,
                        ]}>
                        <ThemedText type="smallBold" themeColor={isToday ? 'accent' : 'text'}>{date.getDate()}</ThemedText>
                        {hasRecord && (
                          <View style={[styles.dot, styles.marker, { backgroundColor: markerColor }]} />
                        )}
                      </Pressable>
                    );
                  })}
                </EntranceView>
              ))}
            </View>
            {food && <Panel title={full.format(selected)}>
              {foodCalendar.isLoading && <ThemedText type="small" themeColor="textSecondary">{t('food.calendarLoading')}</ThemedText>}
              {foodCalendar.isError && <>
                <ThemedText type="small" themeColor="danger" accessibilityRole="alert">{t('food.calendarError')}</ThemedText>
                <Button compact variant="secondary" title={t('food.retry')} onPress={() => void foodCalendar.refetch()} />
              </>}
              <LinkRow icon="restaurant-outline" title={t('food.openDiaryDay')} onPress={openSelectedDay} />
            </Panel>}
            {!food && !picking && <Panel title={full.format(selected)}>
              {selectedWorkouts.map((workout) => (
                <LinkRow key={workout.session.id} icon="barbell-outline"
                  title={workout.dayTitle || t('workout.freeTitle')} subtitle={workout.programTitle ?? undefined}
                  onPress={() => router.push({ pathname: '/workout/summary/[id]', params: { id: workout.session.id } })} />
              ))}
              <LinkRow icon="calendar-outline" title={t('week.title')}
                onPress={() => router.push({ pathname: '/week/[date]', params: { date: selectedDay } })} />
            </Panel>}
            {!picking && <View style={[styles.row, styles.legend]}>
              <View style={[styles.dot, { backgroundColor: markerColor }]} />
              <ThemedText type="small" themeColor="textSecondary">{t(food ? 'food.loggedDays' : 'week.recordedDays')}</ThemedText>
            </View>}
          </Animated.ScrollView>
        </ScrollEdge>
        {picking && <ScreenActions>
          <Button title={t('stitch.chooseActivityDate')} onPress={() => router.dismissTo({
            pathname: '/activity', params: { id, date: selectedDay },
          })} />
        </ScreenActions>}
      </SafeAreaView>
    </PageTransition>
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
  row: { flexDirection: 'row', alignItems: 'center' },
  grid: { ...ContentLayout.card, gap: Spacing.xs },
  compactGrid: { paddingHorizontal: Spacing.sm },
  compactMonthRow: { paddingHorizontal: Spacing.sm },
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  month: { flex: 1, minWidth: 0, ...Typography.subheading },
  weekday: { flex: 1, textAlign: 'center', paddingVertical: Spacing.sm },
  day: { flex: 1, minWidth: 0, minHeight: Layout.touchTarget, borderRadius: Radius.control, borderWidth: 1, borderColor: 'transparent',
    overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  dot: { width: 5, height: 5, borderRadius: Radius.control },
  marker: { position: 'absolute', bottom: Spacing.xs },
  legend: { gap: Spacing.sm },
  pressed: { opacity: 0.68 },
  disabled: { opacity: 0.4 },
});
