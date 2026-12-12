import { useTranslation } from 'react-i18next';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { Layout, MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { activeSecondsBetween } from '@/data/history';
import { useDiaryDay, useNutritionAccount } from '@/hooks/use-diary-day';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { useAppleHealthSteps } from '@/lib/apple-health';
import { foodSummary, readFoodEntries } from '@/lib/food-log';
import { hasUnclaimedGuestGoals } from '@/lib/food-goals';
import { formatNumber, toLocalDate } from '@/lib/format';
import { useLocal } from '@/lib/local';
import { circleProgressPath } from '@/lib/motion';
import { usePreferences } from '@/lib/preferences';
import { parseWeekDate } from '@/lib/week';

import { GraffitiIcon } from './graffiti-icon';
import { AnimatedNumber, AnimatedProgressPath } from './motion';
import { ThemedText } from './themed-text';

const STEP_SCALE = 10_000;
const RING_MAX_SIZE = 64;
const RING_RADIUS = 43;
const RING_WIDTH = 6;
const CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const ACTIVITY_SCALE = 35;

export function DayCounters({ date }: { date: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const steps = useAppleHealthSteps(date);
  const kcalGoal = usePreferences((state) => state.nutritionGoals.kcal);
  const account = useNutritionAccount();
  const { data, goals } = useDiaryDay(date);
  const { calories, mealCount, activityMinutes } = useLocal((ctx) => {
    const entries = account ? [] : readFoodEntries(date);
    const start = parseWeekDate(date);
    const activitySeconds = start ? activeSecondsBetween(ctx, start.toISOString(),
      new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1).toISOString()) : 0;
    return {
      calories: foodSummary(entries).amounts.kcal ?? null,
      mealCount: entries.length,
      activityMinutes: Math.round(activitySeconds / 60),
    };
  }, [date, account]);
  // Preview the four rings without writing sample activity or food to the diary.
  const preview = __DEV__ && date === toLocalDate(new Date());
  const counters = [
    {
      icon: 'steps', amount: preview ? 7350 : steps, label: t('appleHealth.metrics.steps'),
      color: theme.accent, track: theme.accentSoft, scale: STEP_SCALE,
    },
    {
      icon: 'calories', amount: preview ? 980 : data?.totals.kcal ?? calories, label: t('today.counterCalories'),
      color: theme.highlight, track: theme.highlightSoft,
      scale: preview ? 2200 : account ? goals?.kcal_target : hasUnclaimedGuestGoals() ? kcalGoal : undefined,
    },
    {
      icon: 'activity', amount: preview ? 29 : activityMinutes, label: t('stitch.activityMinutes'),
      color: theme.activityInk, track: theme.activitySoft, scale: ACTIVITY_SCALE,
    },
    {
      icon: 'food', amount: preview ? 1 : data ? Object.values(data.meals).reduce((total, meal) => total + meal.length, 0) : mealCount,
      label: t('today.counterFood'),
      color: theme.nutritionInk, track: theme.nutritionSoft, scale: 3,
    },
  ] as const;
  const contentWidth = Math.min(width - insets.left - insets.right, MaxContentWidth) - 2 * Layout.gutter;
  const ringSpace = contentWidth - 2 * Spacing.sm - (counters.length - 1) * Spacing.xs;
  const ringSize = Math.min(RING_MAX_SIZE, ringSpace / counters.length);

  const rings = (
    <View style={styles.row}>
      {counters.map(({ icon, amount: total, label, color, track, scale }) => {
        const value = total === null ? '—' : formatNumber(Math.round(total), locale);
        const progress = total === null || !scale ? null : Math.max(0, Math.min(total / scale, 1));
        const spokenValue = total === null ? t('today.counterUnavailable') : value;
        const valueSize = Math.min(Typography.subheading.fontSize, ringSize * 0.32, ringSize / (value.length * 0.85));

        return (
          <View
            key={icon}
            accessible
            accessibilityRole={progress === null ? undefined : 'progressbar'}
            accessibilityLabel={[label, spokenValue, preview && t('today.counterPreview')].filter(Boolean).join(', ')}
            aria-valuemin={progress === null ? undefined : 0}
            aria-valuemax={progress === null ? undefined : 100}
            aria-valuenow={progress === null ? undefined : Math.round(progress * 100)}
            style={styles.counter}>
            <View style={styles.ring}>
              <Svg width="100%" height="100%" viewBox="0 0 100 100" style={StyleSheet.absoluteFill} aria-hidden>
                <Circle cx={50} cy={50} r={RING_RADIUS} fill="none" stroke={track} strokeWidth={RING_WIDTH} />
                {progress !== null && progress > 0 && (
                  <AnimatedProgressPath path={circleProgressPath(50, RING_RADIUS)}
                    length={CIRCUMFERENCE} progress={progress} width={RING_WIDTH} color={color} />
                )}
              </Svg>
              <GraffitiIcon name={icon} color={color} size={16} />
              <View style={styles.valueFrame}>
                <AnimatedNumber
                  value={value}
                  adjustsFontSizeToFit
                  style={[styles.value, {
                    color: total === null ? theme.textSecondary : color,
                    fontSize: valueSize,
                    lineHeight: Math.ceil(valueSize * 1.17),
                  }]} />
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
  return preview ? <View>
    {rings}
    <ThemedText type="small" themeColor="textSecondary" style={styles.previewLabel}>{t('today.counterPreview')}</ThemedText>
  </View> : rings;
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.sm,
  },
  previewLabel: { ...Typography.caption, textAlign: 'center', marginTop: Spacing.xs },
  counter: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
  },
  ring: {
    width: '100%',
    maxWidth: RING_MAX_SIZE,
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  valueFrame: { width: '74%' },
  value: { textAlign: 'center', includeFontPadding: false },
});
