import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Radius, Spacing } from '@/constants/theme';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { formatNumber } from '@/lib/format';
import { macroKeys, type summarizeNutrition } from '@/lib/nutrition';
import type { NutritionTargets } from '@/lib/nutrition-targets';

import { ThemedText } from './themed-text';

interface NutritionProgressProps {
  readonly summary: ReturnType<typeof summarizeNutrition>;
  readonly targets: NutritionTargets;
}

export function NutritionProgress({ summary, targets }: NutritionProgressProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const shades = [theme.accent, theme.activityInk, theme.highlight, theme.nutritionInk];
  const number = (value: number) => formatNumber(Math.round(value), locale);
  const rows = macroKeys.map((key, index) => {
    const amount = summary.count === 0 ? 0 : summary.amounts[key];
    const target = targets[key];
    const partial = (summary.coverage[key] ?? 0) < summary.count;
    const round = partial ? Math.floor : Math.round;
    const percent = target && amount !== undefined ? round(amount / target * 100) : null;
    return { key, target, partial, percent, amount, color: shades[index]!,
      consumed: amount === undefined ? '—' : `${partial ? '≥' : ''}${number(round(amount))}` };
  });
  const calories = rows[0]!;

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
          <ThemedText type="metric" style={styles.gaugeValue}>{calories.consumed}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {calories.target ? t('nutritionSetup.kcalGoal', { target: number(calories.target) }) : t('food.short.kcal')}
          </ThemedText>
        </View>
      </View>
      <View style={[styles.breakdown, { backgroundColor: theme.background }]}>
        {rows.map(({ key, target, color, consumed, percent, partial }) => {
          const value = target ? `${consumed} / ${number(target)}` : consumed;
          return (
            <View key={key} style={styles.nutrient} accessible
              accessibilityLabel={[t(`food.nutrients.${key}`), value, partial && t('food.partial')].filter(Boolean).join(', ')}>
              <View style={[styles.dot, { backgroundColor: color }]} />
              <View style={styles.nutrientText}>
                <ThemedText type="smallBold">{key === 'kcal' ? t('nutritionSetup.calories') : t(`food.short.${key}`)}</ThemedText>
                <ThemedText type="small">{value}</ThemedText>
                {percent !== null && <ThemedText type="small" themeColor="textSecondary">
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
      {ratio > 0 && <Path d={path} fill="none" stroke={color} strokeWidth={7} strokeLinecap="round"
        strokeDasharray={[length, length]} strokeDashoffset={length * (1 - ratio)} />}
    </>
  );
}

const styles = StyleSheet.create({
  gauge: { width: '100%', maxWidth: 240, aspectRatio: 240 / 128, alignSelf: 'center', justifyContent: 'flex-end' },
  energy: { alignItems: 'center', marginBottom: Spacing.one },
  gaugeValue: { fontSize: 32, lineHeight: 35 },
  breakdown: { padding: Spacing.two, borderRadius: Radius.field, flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  nutrient: { flexBasis: '46%', flexGrow: 1, flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.one },
  nutrientText: { flex: 1, minWidth: 0 },
  dot: { width: Spacing.one, height: Spacing.one, marginTop: Spacing.two, borderRadius: Radius.pill },
});
