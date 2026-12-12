import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Layout, MaxContentWidth, Spacing, type ThemeColor } from '@/constants/theme';
import { useLocale } from '@/hooks/use-locale';
import { diaryGoalShare } from '@/lib/food-copy';
import { formatNumber } from '@/lib/format';
import { macroKeys, microKeys, microUnits, type summarizeNutrition } from '@/lib/nutrition';

import { ThemedText } from './themed-text';

export function FoodTotals({ summary, micros = false, microsOnly = false, compact = false, headline = false, columns,
  calorieGoal,
}: {
  summary: ReturnType<typeof summarizeNutrition>;
  micros?: boolean;
  microsOnly?: boolean;
  compact?: boolean;
  headline?: boolean;
  columns?: 'day' | 'meal' | 'product';
  calorieGoal?: number | null;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { width, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const hasGoal = calorieGoal !== undefined;
  const columnCount = hasGoal ? macroKeys.length + 1 : macroKeys.length;
  const columnGap = hasGoal ? Spacing.xs : Spacing.sm;
  const gridWidth = Math.min(width - insets.left - insets.right, MaxContentWidth) - 2 * (Layout.gutter + Spacing.md);
  const effectiveColumnWidth = (gridWidth - (columnCount - 1) * columnGap) / columnCount / Math.max(1, fontScale);
  const dense = effectiveColumnWidth < 60;
  const shortLabels = effectiveColumnWidth < 50;
  const incomplete = macroKeys.some((key) => (summary.coverage[key] ?? 0) < summary.count);
  const goalValue = hasGoal ? diaryGoalShare(summary, calorieGoal, locale) : null;

  return (
    <View style={[styles.block, columns && styles.columnInset]}>
      {!microsOnly && <View style={[styles.macros, headline && styles.headline, columns && styles.columns,
        columns && hasGoal && styles.goalColumns]}>
        {macroKeys.map((key) => {
          const amount = summary.count > 0 ? summary.amounts[key] : undefined;
          const partial = summary.count > (summary.coverage[key] ?? 0);
          const scale = key === 'kcal' || compact ? 1 : 10;
          const round = partial && (compact || columns) ? Math.floor : Math.round;
          const value = amount === undefined ? null : formatNumber(round(amount * scale) / scale, locale);
          const spoken = t('food.nutrientSpoken', {
            label: t(`food.nutrients.${key}`),
            value: value === null ? t('food.unknown') : partial ? `${value}. ${t('food.partial')}` : value,
          });
          if (columns) {
            const label = shortLabels || key === 'kcal' ? t(`food.short.${key}`) : t(`food.macroNames.${key}`);
            const displayValue = value === null ? null : `${partial ? '≥' : ''}${value}`;
            const emphasized = columns !== 'product';
            return (
              <Fragment key={key}>
                <MetricColumn label={columns === 'day' ? label : undefined} accessibilityLabel={spoken} dense={dense}
                  emphasized={emphasized}
                  color={columns === 'product' ? key === 'kcal' ? 'nutritionEnergyInk' : 'textSecondary' : undefined}
                  value={key === 'kcal' || displayValue === null ? displayValue : t('food.weight', { value: displayValue })} />
                {key === 'kcal' && hasGoal && (
                  <MetricColumn label={columns === 'day' ? t('nutritionSetup.calorieGoalLabel') : undefined}
                    value={goalValue} dense={dense} emphasized={emphasized}
                    accessibilityLabel={`${t('nutritionSetup.calorieGoalShare')}: ${goalValue ?? t('food.unknown')}`} />
                )}
              </Fragment>
            );
          }
          if (headline && key === 'kcal') {
            return (
              <View key={key} style={styles.energy} accessible accessibilityLabel={spoken}>
                <ThemedText type="metric" themeColor="accent" style={styles.energyValue}>
                  {value === null ? '–' : compact && partial ? `≥${value}` : value}
                  <ThemedText type="smallBold" themeColor="accent">{` ${t('food.short.kcal')}`}</ThemedText>
                </ThemedText>
              </View>
            );
          }
          return (
            <ThemedText
              key={key}
              type="smallBold"
              accessibilityLabel={spoken}>
              {t(`food.short.${key}`)} {value === null ? '–' : compact && partial ? `≥${value}` : value}
            </ThemedText>
          );
        })}
      </View>}
      {!microsOnly && incomplete && !compact && columns !== 'product' &&
        <ThemedText type="small" themeColor="textSecondary">{t('food.partial')}</ThemedText>}
      {micros && microKeys.map((key) => {
        const value = summary.amounts[key];
        const coverage = summary.coverage[key] ?? 0;
        return (
          <View key={key} style={styles.micro}>
            <ThemedText type="small">{t(`food.nutrients.${key}`)}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {value === undefined ? t('food.unknown') : t(`food.${microUnits[key]}`, {
                value: formatNumber(Math.round(value * 100) / 100, locale),
              })}
              {coverage > 0 && coverage < summary.count ? ` · ${coverage}/${summary.count}` : ''}
            </ThemedText>
          </View>
        );
      })}
    </View>
  );
}

function MetricColumn({ label, value, accessibilityLabel, color, dense, emphasized }: {
  label?: string; value: string | null; accessibilityLabel: string; color?: ThemeColor; dense: boolean; emphasized: boolean;
}) {
  return (
    <View style={styles.column} accessible accessibilityLabel={accessibilityLabel}>
      {label !== undefined && <ThemedText type="small" themeColor="textSecondary"
        style={[styles.columnText, dense && styles.denseLabel]}>{label}</ThemedText>}
      <ThemedText type={emphasized ? 'smallBold' : 'small'} themeColor={color}
        style={[styles.columnText, styles.entryValue, emphasized && styles.columnValue, dense && styles.denseValue]}>
        {value ?? '—'}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: Spacing.xs },
  columnInset: { paddingHorizontal: Spacing.md },
  macros: { flexDirection: 'row', flexWrap: 'wrap', columnGap: Spacing.sm, rowGap: Spacing.xs },
  headline: { justifyContent: 'center', rowGap: Spacing.sm },
  columns: { flexWrap: 'nowrap' },
  goalColumns: { columnGap: Spacing.xs },
  column: { flex: 1, minWidth: 0, gap: Spacing.xs },
  columnText: { textAlign: 'center', lineHeight: 18, includeFontPadding: false },
  columnValue: { fontSize: 16, lineHeight: 20 },
  entryValue: { fontVariant: ['tabular-nums'] },
  denseLabel: { fontSize: 12, lineHeight: 16 },
  denseValue: { fontSize: 14, lineHeight: 18 },
  energy: { flexBasis: '100%', alignItems: 'center' },
  energyValue: { textAlign: 'center' },
  micro: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: Spacing.sm },
});
