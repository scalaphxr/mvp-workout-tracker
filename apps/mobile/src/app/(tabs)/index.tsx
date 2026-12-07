import { consecutiveWorkoutWeeks } from '@mvp/domain';
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import type { SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DayCounters } from '@/components/day-counters';
import { ScreenGlow } from '@/components/gradients';
import { HomeFood } from '@/components/home-food';
import { MorningWeightRow } from '@/components/morning-weight-row';
import { ProgramWeekCard } from '@/components/program-week-card';
import { ScreenHeader } from '@/components/screen-header';
import { ScrollReveal } from '@/components/motion';
import { ScrollEdge } from '@/components/scroll-edge';
import { useScreenScroll } from '@/components/scroll-motion';
import { SwipePage, SwipeViewport, useSwipePager } from '@/components/swipe-pager';
import { Card, LinkRow } from '@/components/ui';
import { DateHeaderStrip } from '@/components/week-strip';
import { ContentLayout, FloatingTabBarAddonSpace, FloatingTabBarSpace, Spacing } from '@/constants/theme';
import { workoutCalendarDays } from '@/data/history';
import { getProgram, listPrograms } from '@/data/programs';
import { activeSession, lastFinishedSession, nextWorkoutStartDay } from '@/data/sessions';
import { useTheme } from '@/hooks/use-theme';
import { toLocalDate } from '@/lib/format';
import { useActiveProgram, useLocal, useLocalAlways } from '@/lib/local';
import { usePreferences } from '@/lib/preferences';
import { calendarDayIndex, dateFromCalendarDay, parseWeekDate } from '@/lib/week';

export default function TodayScreen() {
  const onboarded = usePreferences((state) => state.onboarded);
  const fresh = useLocal((ctx) => !onboarded && listPrograms(ctx).length === 0 && lastFinishedSession(ctx) === null, [onboarded]);

  if (!onboarded && fresh) return <Redirect href="/onboarding" />;

  return (
    <GestureHandlerRootView style={styles.fill}>
      <DayPager />
    </GestureHandlerRootView>
  );
}

function DayPager() {
  const router = useRouter();
  const { calendarDate } = useLocalSearchParams<{ calendarDate?: string }>();
  const theme = useTheme();
  const today = calendarDayIndex(new Date());
  const todayDate = toLocalDate(dateFromCalendarDay(today));
  const { page: day, position, width, gesture, jumpTo, turnTo } = useSwipePager(today, { interruptible: true });
  const { recorded, workouts } = useLocal(workoutCalendarDays);
  const streak = consecutiveWorkoutWeeks(workouts, todayDate);
  const activeId = useActiveProgram((state) => state.id);
  // Keep the small start-button read current while this tab is behind another screen.
  const { program, nextDay, activeWorkoutId } = useLocalAlways((ctx) => {
    const program = activeId ? getProgram(ctx, activeId) : null;
    return {
      program,
      nextDay: program ? nextWorkoutStartDay(ctx, program.id) : null,
      activeWorkoutId: activeSession(ctx)?.id,
    };
  }, [activeId]);

  useFocusEffect(useCallback(() => {
    if (!calendarDate) return;
    const date = parseWeekDate(calendarDate);
    if (date) jumpTo(calendarDayIndex(date));
    router.setParams({ calendarDate: undefined });
  }, [calendarDate, jumpTo, router]));

  return (
    <View style={[styles.fill, { backgroundColor: theme.background }]}>
      <ScreenGlow />
      <ScreenHeader title="MVP" titleStyle={styles.title} solid>
        <DateHeaderStrip today={today} selected={day} position={position} recorded={recorded} onSelect={turnTo}
          calendarTestID="open-workout-calendar"
          onOpenCalendar={() => {
            router.navigate('/calendar');
            jumpTo(calendarDayIndex(new Date()));
          }} />
      </ScreenHeader>
      <ScrollEdge>
        <SwipeViewport gesture={gesture}>
          {[-2, -1, 0, 1, 2].map((offset) => (
            <DayPage
              key={day + offset}
              day={day + offset}
              offset={offset}
              position={position}
              width={width}
              program={program}
              nextDay={day + offset === today ? nextDay : null}
              activeWorkoutId={day + offset === today ? activeWorkoutId : undefined}
              workouts={workouts}
              streak={streak}
              todayDate={todayDate}
            />
          ))}
        </SwipeViewport>
      </ScrollEdge>
    </View>
  );
}

function DayPage({ day, offset, position, width, program, nextDay, activeWorkoutId, workouts, streak, todayDate }: {
  day: number; offset: number; position: SharedValue<number>; width: number;
  program: ReturnType<typeof getProgram>; nextDay: ReturnType<typeof nextWorkoutStartDay>;
  activeWorkoutId?: string;
  workouts: ReadonlySet<string>; streak: number;
  todayDate: string;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const trackScroll = useScreenScroll();
  const selectedDate = dateFromCalendarDay(day);
  const date = toLocalDate(selectedDate);
  return (
    <SwipePage index={day} active={offset === 0} position={position} width={width}>
      {Math.abs(offset) <= 1 && (
        <ScrollView
          onScroll={offset === 0 ? trackScroll : undefined}
          scrollEventThrottle={16}
          style={{ marginLeft: insets.left, marginRight: insets.right }}
          contentContainerStyle={[
            ContentLayout.screen,
            { paddingTop: Spacing.sm, paddingBottom: insets.bottom + FloatingTabBarSpace + FloatingTabBarAddonSpace },
          ]}>
          <View style={styles.dayOverview}>
            <ScrollReveal><DayCounters date={date} /></ScrollReveal>
            <ScrollReveal index={1}><ProgramWeekCard
              program={program}
              nextDay={nextDay}
              activeWorkoutId={activeWorkoutId}
              selectedDate={selectedDate}
              todayDate={todayDate}
              workouts={workouts}
              streak={streak}
              interactive={offset === 0}
            /></ScrollReveal>
          </View>
          {date <= todayDate && <ScrollReveal index={2}><HomeFood date={date} interactive={offset === 0} /></ScrollReveal>}
          {offset === 0 && date <= todayDate && <ScrollReveal index={3}><MorningWeightRow date={date} /></ScrollReveal>}
          {offset === 0 && (
            <Card>
              <LinkRow icon="timer-outline" title={t('interval.title')} onPress={() => router.push('/interval')} />
            </Card>
          )}
        </ScrollView>
      )}
    </SwipePage>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  title: { transform: [{ skewX: '-32deg' }] },
  dayOverview: { gap: Spacing.md },
});
