import { cutPace, weightStats } from '@mvp/domain';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { ContentLayout, Spacing } from '@/constants/theme';
import { listWeights } from '@/data/body';
import { getProgramTree } from '@/data/programs';
import { useLocale } from '@/hooks/use-locale';
import { formatNumber, toLocalDate } from '@/lib/format';
import { useActiveProgram, useLocal } from '@/lib/local';
import { toUnits, useUnits, useWeightFormat } from '@/lib/units';

import { Button } from './button';
import { ThemedText } from './themed-text';
import { ThemedView } from './themed-view';
import { CardLabel, Metric } from './ui';

/** The morning weight: entering today's, the 7-day average and the change over the week. */
export function WeightCard() {
  const { t } = useTranslation();
  const router = useRouter();
  const locale = useLocale();
  const today = toLocalDate(new Date());
  const weights = useLocal(listWeights);
  const programId = useActiveProgram((state) => state.id);
  const goal = useLocal((ctx) => (programId ? getProgramTree(ctx, programId)?.program.goal : null), [programId]);
  const stats = weightStats(weights, today);
  const units = useUnits();
  const weight = useWeightFormat();
  /** A number in the user's units, kept to a tenth. */
  const shown = (kg: number) => Math.round(toUnits(kg, units) * 10) / 10;

  const kg = (kilograms: number) => weight(Math.round(kilograms * 10) / 10);
  const signed = (number: number, digits: number) =>
    `${number > 0 ? '+' : number < 0 ? '−' : ''}${formatNumber(Math.abs(Number(number.toFixed(digits))), locale)}`;

  const open = () => router.navigate({ pathname: '/log-weight', params: {
    date: today, edit: stats.today !== null ? '1' : undefined,
  } });
  // The hint about the pace is for those who are cutting.
  const pace = goal === 'cut' ? cutPace(stats.change_pct) : null;

  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      <CardLabel icon="body" title={t('weight.title')} />

      {stats.today !== null ? (
        <View style={styles.row}>
          <Metric value={formatNumber(shown(stats.today), locale)}
            unit={t(units === 'lb' ? 'units.lb' : 'units.kg', { value: '' }).trim()} />
          <Button compact variant="secondary" title={t('weight.change')} onPress={open} testID="weight-card-edit" />
        </View>
      ) : <Button compact title={t('weight.checkIn.log')} onPress={open} />}

      <View>
        <ThemedText type="small">
          {stats.average7 !== null
            ? t('weight.average', { weight: kg(stats.average7) })
            : t('weight.averageNeeds')}
        </ThemedText>
        {stats.change_kg !== null && stats.change_pct !== null && (
          <ThemedText type="small" themeColor="textSecondary">
            {t('weight.weekChange', {
              change: t(units === 'lb' ? 'units.lb' : 'units.kg', {
                value: signed(toUnits(stats.change_kg, units), 1),
              }),
              percent: signed(stats.change_pct, 1),
            })}
          </ThemedText>
        )}
        {pace && (
          <ThemedText type="small" themeColor={pace === 'too_fast' ? 'danger' : 'textSecondary'}>
            {t(`weight.pace.${pace}`)}
          </ThemedText>
        )}
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  card: {
    ...ContentLayout.card,
    gap: Spacing.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
});
