import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { nutritionMacroColors, Radius, Spacing, Typography } from '@/constants/theme';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { foodCopy, nutritionNumber } from '@/lib/food-copy';
import { macroKeys, nutritionProgressValue, type summarizeNutrition } from '@/lib/nutrition';
import { nutritionProgressTargets, type NutritionTargets } from '@/lib/nutrition-targets';

import { AnimatedNumber, AnimatedProgressPath } from './motion';
import { ThemedText } from './themed-text';

interface NutritionProgressProps {
  readonly summary: ReturnType<typeof summarizeNutrition>;
  readonly targets: NutritionTargets;
}

export function NutritionProgress({ summary, targets }: NutritionProgressProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const labels = foodCopy(locale);
  const number = (value: number) => nutritionNumber(value, locale);
  const { targets: displayTargets, usesReference } = nutritionProgressTargets(targets);
  const rows = macroKeys.map((key) => {
    const target = displayTargets[key];
    const value = nutritionProgressValue(summary, key, target);
    const { amount, partial } = value;
    return { key, target, ...value, color: theme[nutritionMacroColors[key]],
      consumed: amount === undefined ? '—' : `${partial ? '≥' : ''}${number(amount)}` };
  });
  const calories = rows[0]!;

  return (
    <>
      <View style={styles.gauge}>
        <Svg width="100%" height="100%" viewBox="0 0 240 128" aria-hidden style={StyleSheet.absoluteFill}>
          {rows.map(({ key, ratio, color }, index) => {
            const radius = 106 - index * 17;
            const length = Math.PI * radius;
            const path = `M ${120 - radius} 118 A ${radius} ${radius} 0 0 1 ${120 + radius} 118`;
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
      <View style={[styles.breakdown, { backgroundColor: theme.background }]}>
        {rows.map(({ key, target, color, consumed, percent, partial, amount }) => {
          const value = target ? `${consumed} / ${number(target)}` : consumed;
          const name = key === 'kcal' ? t('nutritionSetup.calories') : t(`food.short.${key}`);
          return (
            <View key={key} style={styles.nutrient} accessible
              accessibilityLabel={[t(`food.nutrients.${key}`), amount === undefined ? labels.noValue : value,
                partial && labels.partialValue].filter(Boolean).join(', ')}>
              <View style={[styles.dot, { backgroundColor: color }]} />
              <View style={styles.nutrientText}>
                <ThemedText type="smallBold">{name}</ThemedText>
                <ThemedText type="small">{value}</ThemedText>
                {percent !== null && <ThemedText type="small" themeColor="textSecondary">
                  {partial ? '≥' : ''}{number(percent)}%
                </ThemedText>}
              </View>
            </View>
          );
        })}
      </View>
      {usesReference && <ThemedText type="small" themeColor="textSecondary">{t('food.referenceProgress')}</ThemedText>}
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
  nutrient: { flexBasis: '46%', flexGrow: 1, flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.xs },
  nutrientText: { flex: 1, minWidth: 0 },
  dot: { width: Spacing.xs, height: Spacing.xs, marginTop: Spacing.sm, borderRadius: Radius.card },
});
