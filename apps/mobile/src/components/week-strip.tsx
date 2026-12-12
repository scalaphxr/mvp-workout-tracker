import { AppIcon as Ionicons } from '@/components/app-icon';
import { useRouter } from 'expo-router';
import { type PropsWithChildren, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle } from 'react-native-reanimated';

import { horizontalClip, Layout, Radius, Spacing, Typography } from '@/constants/theme';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { toLocalDate } from '@/lib/format';
import { usePlannedWorkouts } from '@/lib/planned-workouts';
import { dateFromCalendarDay } from '@/lib/week';

import { HeaderStrip, HeaderUnderline } from './header-strip';
import { ThemedText } from './themed-text';

export function DateHeaderStrip({ onOpenCalendar, calendarTestID, kind = 'workout', ...week }: {
  today: number;
  selected: number;
  position: SharedValue<number>;
  recorded: ReadonlySet<string>;
  onSelect: (day: number) => void;
  onOpenCalendar: () => void;
  calendarTestID?: string;
  kind?: 'workout' | 'food';
}) {
  const { t } = useTranslation();
  const theme = useTheme();

  return (
    <HeaderStrip>
      <WeekStrip {...week} kind={kind} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(kind === 'food' ? 'food.openCalendar' : 'week.openTodayCalendar')}
        testID={calendarTestID}
        onPress={onOpenCalendar}
        style={({ pressed }) => [styles.calendarButton, pressed && styles.pressed]}>
        <Ionicons name="calendar-outline" color={theme.accent} size={18} />
      </Pressable>
    </HeaderStrip>
  );
}

function WeekStrip({
  today, selected, position, recorded, onSelect, kind,
}: {
  today: number;
  selected: number;
  position: SharedValue<number>;
  recorded: ReadonlySet<string>;
  onSelect: (day: number) => void;
  kind: 'workout' | 'food';
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const theme = useTheme();
  const router = useRouter();
  const plans = usePlannedWorkouts((state) => kind === 'workout' ? state.plans : undefined);
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const trackStart = selected - 2;
  const cell = width / 3;
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const short = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
  const full = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' });
  const nearbyLabels = [t('week.yesterday'), t('tabs.today'), t('week.tomorrow')];

  return (
    <View
      style={[styles.viewport, { minHeight: Layout.touchTarget * Math.max(1, fontScale) }]}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
      {cell > 0 && <HeaderUnderline center={width / 2} />}
      {cell > 0 && Array.from({ length: 5 }, (_, offset) => trackStart + offset).map((index) => {
        const day = dateFromCalendarDay(index);
        const date = toLocalDate(day);
        const focused = index === selected;
        const visible = Math.abs(index - selected) <= 1;
        const nearbyLabel = nearbyLabels[index - today + 1];
        const done = recorded.has(date);
        const plan = plans?.[date];
        return (
          <DateCell key={date} index={index} cell={cell} position={position}>
            <Pressable
              pointerEvents={visible ? 'auto' : 'none'}
              focusable={visible}
              accessibilityElementsHidden={!visible}
              importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
              accessibilityRole="button"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={[
                full.format(day),
                nearbyLabel,
                done && t(kind === 'food' ? 'food.loggedDay' : 'week.trained'),
                plan && t('week.plannedAt', { time: plan.time }),
              ].filter(Boolean).join(', ')}
              accessibilityActions={focused ? [
                { name: 'previousDay', label: t('week.previousDay') },
                { name: 'nextDay', label: t('week.nextDay') },
              ] : undefined}
              onAccessibilityAction={({ nativeEvent: { actionName } }) => {
                if (actionName === 'previousDay') onSelect(selected - 1);
                if (actionName === 'nextDay') onSelect(selected + 1);
              }}
              onPress={() => {
                if (!focused) onSelect(index);
                else if (kind === 'workout') router.push({ pathname: '/week/[date]', params: { date } });
              }}
              style={({ pressed }) => [
                styles.day,
                pressed && styles.pressed,
              ]}>
              <ThemedText type="small" numberOfLines={1} adjustsFontSizeToFit themeColor="textSecondary"
                style={styles.dayLabel}>
                {nearbyLabel ?? weekday.format(day)}
              </ThemedText>
              <View style={styles.dateRow}>
                <ThemedText type="smallBold" numberOfLines={1} adjustsFontSizeToFit={kind === 'food'} style={styles.label}>
                  {short.format(day)}
                </ThemedText>
                {done && <View style={[styles.dot, { backgroundColor: kind === 'food' ? theme.nutritionInk : theme.accent }]} />}
                {plan && <Ionicons name="time" size={10} color={theme.highlight} />}
              </View>
            </Pressable>
          </DateCell>
        );
      })}
    </View>
  );
}

function DateCell({ index, cell, position, children }: PropsWithChildren<{
  index: number;
  cell: number;
  position: SharedValue<number>;
}>) {
  // Positions stay stable when the set of rendered dates changes after a swipe.
  const slide = useAnimatedStyle(() => ({
    transform: [{ translateX: (index - position.get()) * cell }],
  }));
  return (
    <Animated.View pointerEvents="box-none" style={[styles.cell, { left: cell, width: cell }, slide]}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  calendarButton: {
    width: Layout.touchTarget + Spacing.md,
    minHeight: Layout.touchTarget + Spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewport: { flex: 1, minWidth: 0, ...horizontalClip },
  cell: { position: 'absolute', top: 0, bottom: 0 },
  day: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xs,
    borderRadius: Radius.control,
  },
  dateRow: {
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
  },
  dayLabel: { fontSize: 11, lineHeight: 14 },
  label: { ...Typography.caption, flexShrink: 1 },
  pressed: { opacity: 0.68 },
  dot: { width: 6, height: 6, borderRadius: Radius.control },
});
