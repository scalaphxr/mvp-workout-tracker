import { useTranslation } from 'react-i18next';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { CardShadow, Typeface } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { toLocalDate } from '@/lib/format';

import { AppIcon, type AppIconName } from './app-icon';
import { ThemedText } from './themed-text';

export type ProgressRecord = Readonly<{
  kind: 'best' | 'volume' | 'repetitions';
  label: string;
  value?: string;
  unit?: string;
  date?: Date;
  detail?: string;
}>;

const icons = {
  best: 'medal',
  volume: 'weight',
  repetitions: 'repeat',
} as const satisfies Record<ProgressRecord['kind'], AppIconName>;

export function ProgressRecords({ records }: { records: readonly ProgressRecord[] }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const dark = useColorScheme() === 'dark';
  const locale = useLocale();
  const { width } = useWindowDimensions();
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const todayKey = toLocalDate(today);
  const yesterdayKey = toLocalDate(yesterday);
  const date = new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric' });
  const dayLabel = (recordDate: Date) => {
    const key = toLocalDate(recordDate);
    if (key === todayKey) return t('tabs.today');
    if (key === yesterdayKey) return t('week.yesterday');
    return date.format(recordDate);
  };
  const colors = { best: theme.highlight, volume: dark ? theme.accent : '#005D42', repetitions: dark ? '#8BD2DA' : '#15686F' };
  const secondary = { color: dark ? theme.textSecondary : '#3E4943' };

  return (
    <View style={styles.section}>
      <ThemedText accessibilityRole="header" type="section" numberOfLines={1} style={styles.title}>{t('stitch.personalRecords')}</ThemedText>
      <View style={styles.grid}>
        {records.map((record) => (
          <View key={record.kind} style={[styles.tile, { backgroundColor: theme.backgroundElement }]}>
            <View style={styles.tileHeading}>
              <AppIcon name={icons[record.kind]} color={colors[record.kind]} size={20} />
              <ThemedText type="small" numberOfLines={1} adjustsFontSizeToFit
                style={[styles.label, width <= 340 && styles.compactLabel, secondary]}>{record.label}</ThemedText>
            </View>
            <View style={styles.details}>
              <View style={styles.measure}>
                <ThemedText type="metric" numberOfLines={1} adjustsFontSizeToFit style={styles.value}>{record.value ?? '—'}</ThemedText>
                {record.value && record.unit && <ThemedText type="small" style={[styles.unit, secondary]}>{record.unit}</ThemedText>}
              </View>
              {record.detail && <ThemedText type="small" style={[styles.date, secondary]}>{record.detail}</ThemedText>}
              <ThemedText type="small" numberOfLines={1} style={[styles.date, { color: dark ? theme.textSecondary : '#6E7A73' }]}>
                {record.date ? dayLabel(record.date) : ''}
              </ThemedText>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 4 },
  title: { fontSize: 18, lineHeight: 27, letterSpacing: 0.45, paddingHorizontal: 4 },
  grid: { flexDirection: 'row', gap: 4 },
  tile: {
    flex: 1, minWidth: 0, borderRadius: 8, padding: 12, justifyContent: 'space-between',
    ...CardShadow,
  },
  tileHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 2, minHeight: 30 },
  label: { fontFamily: Typeface.bold, fontSize: 11, lineHeight: 16, flexShrink: 1, textTransform: 'uppercase', textAlign: 'right' },
  compactLabel: { fontSize: 10, letterSpacing: -0.15 },
  details: { marginTop: 8, gap: 2 },
  measure: { flexDirection: 'row', alignItems: 'baseline', gap: 2 },
  value: { fontSize: 26, lineHeight: 30, flexShrink: 1, includeFontPadding: false },
  unit: { fontSize: 12, lineHeight: 16, fontFamily: Typeface.semibold },
  date: { fontSize: 11, lineHeight: 16, minHeight: 16 },
});
