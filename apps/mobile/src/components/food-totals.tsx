import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useLocale } from '@/hooks/use-locale';
import { formatNumber } from '@/lib/format';
import { macroKeys, microKeys, microUnits, type summarizeNutrition } from '@/lib/nutrition';

import { ThemedText } from './themed-text';

export function FoodTotals({ summary, micros = false, microsOnly = false, compact = false, headline = false }: {
  summary: ReturnType<typeof summarizeNutrition>;
  micros?: boolean;
  microsOnly?: boolean;
  compact?: boolean;
  headline?: boolean;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const incomplete = macroKeys.some((key) => (summary.coverage[key] ?? 0) < summary.count);

  return (
    <View style={styles.block}>
      {!microsOnly && <View style={[styles.macros, headline && styles.headline]}>
        {macroKeys.map((key) => {
          const amount = summary.amounts[key];
          const partial = summary.count > (summary.coverage[key] ?? 0);
          const value = amount === undefined ? null : formatNumber(key === 'kcal' || compact
            ? (compact && partial ? Math.floor(amount) : Math.round(amount))
            : Math.round(amount * 10) / 10, locale);
          const spoken = t('food.nutrientSpoken', {
            label: t(`food.nutrients.${key}`),
            value: value === null ? t('food.unknown') : partial ? `${value}. ${t('food.partial')}` : value,
          });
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
      {!microsOnly && incomplete && !compact && <ThemedText type="small" themeColor="textSecondary">{t('food.partial')}</ThemedText>}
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

const styles = StyleSheet.create({
  block: { gap: Spacing.one },
  macros: { flexDirection: 'row', flexWrap: 'wrap', columnGap: Spacing.two, rowGap: Spacing.half },
  headline: { justifyContent: 'center', rowGap: Spacing.two },
  energy: { flexBasis: '100%', alignItems: 'center' },
  energyValue: { textAlign: 'center' },
  micro: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: Spacing.two },
});
