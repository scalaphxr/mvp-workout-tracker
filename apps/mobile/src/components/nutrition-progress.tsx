import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Radius, Spacing, Typography } from '@/constants/theme';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { foodCopy, nutritionNumber } from '@/lib/food-copy';
import { AnimatedNumber, AnimatedProgressPath } from './motion';
import { macroKeys, type summarizeNutrition } from '@/lib/nutrition';
import type { NutritionTargets } from '@/lib/nutrition-targets';

import { ThemedText } from './themed-text';

interface NutritionProgressProps {
  readonly summary: ReturnType<typeof summarizeNutrition>;
  readonly targets: NutritionTargets;
  readonly compactBreakdown?: boolean;
}

export function NutritionProgress({ summary, targets, compactBreakdown }: NutritionProgressProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const shades = [theme.accent, theme.activityInk, theme.highlight, theme.nutritionInk];
  const labels = foodCopy(locale);
  const number = (value: number) => nutritionNumber(value, locale);
  const rows = macroKeys.map((key, index) => {
    const amount = summary.count === 0 ? 0 : summary.amounts[key];
    const target = targets[key];
    const partial = amount !== undefined && (summary.coverage[key] ?? 0) < summary.count;
    const round = partial ? Math.floor : Math.round;
    const percent = target && amount !== undefined ? round(amount / target * 100) : null;
    return { key, target, partial, percent, amount, color: shades[index]!,
      consumed: amount === undefined ? '—' : `${partial ? '≥' : ''}${number(amount)}` };
  });
  const calories = rows[0]!;
  const breakdownRows = compactBreakdown ? rows.filter(({ key }) => key !== 'kcal') : rows;

  return (
    <>
      <View style={styles.gauge}>
        <Svg width="100%" height="100%" viewBox="0 0 240 128" aria-hidden style={StyleSheet.absoluteFill}>
          {rows.map(({ key, target, amount, color }, index) => {
            const radius = 106 - index * 17;
            const length = Math.PI * radius;
            const path = `M ${120 - radius} 118 A ${radius} ${radius} 0 0 1 ${120 + radius} 118`;
            const ratio = target && amount !== undefined ? Math.min(1, Math.max(0, amount / target)) : 0;
            return (
              <SvgArc key={key} path={path} color={color} track={theme.backgroundSelected} length={length} ratio={ratio} />
            );
          })}
        </Svg>
        <View style={styles.energy} aria-hidden>
          <AnimatedNumber value={calories.consumed} style={styles.gaugeValue} adjustsFontSizeToFit />
          <ThemedText type="small" themeColor="textSecondary">
            {calories.target ? t('nutritionSetup.kcalGoal', { target: number(calories.target) }) : t('food.short.kcal')}
          </ThemedText>
        </View>
      </View>
      <View style={[styles.breakdown, compactBreakdown && styles.compactBreakdown, { backgroundColor: theme.background }]}>
        {breakdownRows.map(({ key, target, color, consumed, percent, partial, amount }) => {
          const value = compactBreakdown ? `${consumed}/${target === undefined ? '—' : number(target)}`
            : target ? `${consumed} / ${number(target)}` : consumed;
          const name = key === 'kcal' ? t('nutritionSetup.calories')
            : t(compactBreakdown ? `food.macroNames.${key}` : `food.short.${key}`);
          return (
            <View key={key} style={[styles.nutrient, compactBreakdown && styles.compactNutrient]} accessible
              accessibilityLabel={[t(`food.nutrients.${key}`), amount === undefined ? labels.noValue : value,
                partial && labels.partialValue].filter(Boolean).join(', ')}>
              <View style={[styles.dot, compactBreakdown && styles.compactDot, { backgroundColor: color }]} />
              <View style={[styles.nutrientText, compactBreakdown && styles.compactNutrientText]}>
                <ThemedText type="smallBold" style={compactBreakdown && styles.compactName}>{name}</ThemedText>
                <ThemedText type="small" style={compactBreakdown && styles.compactValue}>{value}</ThemedText>
                {!compactBreakdown && percent !== null && <ThemedText type="small" themeColor="textSecondary">
                  {partial ? '≥' : ''}{number(percent)}%
                </ThemedText>}
              </View>
            </View>
          );
        })}
      </View>
      {rows.some(({ partial }) => partial) && <ThemedText type="small" themeColor="textSecondary">{t('food.partial')}</ThemedText>}
    </>
  );
}

function SvgArc({ path, color, track, length, ratio }: Readonly<{
  path: string; color: string; track: string; length: number; ratio: number;
}>) {
  return (
    <>
      <Path d={path} fill="none" stroke={track} strokeWidth={7} strokeLinecap="round" />
      {ratio > 0 && <AnimatedProgressPath path={path} length={length} progress={ratio} color={color} width={7} />}
    </>
  );
}

const styles = StyleSheet.create({
  gauge: { width: '100%', maxWidth: 240, aspectRatio: 240 / 128, alignSelf: 'center', justifyContent: 'flex-end' },
  energy: { alignItems: 'center', marginBottom: Spacing.xs },
  gaugeValue: { ...Typography.title },
  breakdown: { padding: Spacing.sm, borderRadius: Radius.control, flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  compactBreakdown: { flexWrap: 'nowrap', gap: Spacing.xs },
  nutrient: { flexBasis: '46%', flexGrow: 1, flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.xs },
  compactNutrient: { flex: 1, flexBasis: 0, minWidth: 0, flexDirection: 'column', alignItems: 'stretch' },
  nutrientText: { flex: 1, minWidth: 0 },
  compactNutrientText: { justifyContent: 'space-between' },
  dot: { width: Spacing.xs, height: Spacing.xs, marginTop: Spacing.sm, borderRadius: Radius.card },
  compactDot: { marginTop: 0, alignSelf: 'center' },
  compactName: { ...Typography.caption, textAlign: 'center' },
  compactValue: { textAlign: 'center', fontVariant: ['tabular-nums'] },
});
