import { useTranslation } from 'react-i18next';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Typeface } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { toLocalDate } from '@/lib/format';

import { ThemedText } from './themed-text';

export type ProgressRecord = Readonly<{
  kind: 'best' | 'volume' | 'repetitions';
  label: string;
  value?: string;
  unit?: string;
  date?: Date;
}>;

const icons = {
  best: 'M12 3.2 19 5l1 8-6.8 5.5-8.3-3.6-1-7.6zm-3.5 9.2 2.1 2.4 4.2-5M9 17l-1.9 4.2m8.9-3.7 2 3.4',
  repetitions: 'M4.2 12c0-5 4.3-7.6 8.8-7.6l4.5.8m-2.1-3 2.5 3.2-3.3 3.2m5 3c.1 4.2-3.2 8.1-8.8 8l-4.1-1m1.6 3-2.8-3 3.8-2.8',
};
const volumeIcon = 'M200 120Q167 120 143.5 143.5Q120 167 120 200V760Q120 793 143.5 816.5Q167 840 200 840H760Q793 840 816.5 816.5Q840 793 840 760V200Q840 167 816.5 143.5Q793 120 760 120ZM691 200H760Q760 200 760 200V269ZM234 200H307L427 320H512L392 200H456L576 320H661L541 200H606L726 320H760V760Q760 760 760 760H200Q200 760 200 760V251L269 320H354ZM306 400 250 456 427 633 507 553 654 700 710 644 507 440 427 520Z';

function RecordIcon({ kind, color }: Pick<ProgressRecord, 'kind'> & { color: string }) {
  if (kind === 'volume') return (
    <Svg width={20} height={20} viewBox="0 -960 960 960" aria-hidden>
      <Path d={volumeIcon} fill={color} transform="translate(-18 6) rotate(-2 480 -480) scale(1 -1)" />
    </Svg>
  );

  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" aria-hidden>
      <Path d={icons[kind]} fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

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
              <RecordIcon kind={record.kind} color={colors[record.kind]} />
              <ThemedText type="small" numberOfLines={1} adjustsFontSizeToFit
                style={[styles.label, width <= 340 && styles.compactLabel, secondary]}>{record.label}</ThemedText>
            </View>
            <View style={styles.details}>
              <View style={styles.measure}>
                <ThemedText type="metric" numberOfLines={1} adjustsFontSizeToFit style={styles.value}>{record.value ?? '—'}</ThemedText>
                {record.value && record.unit && <ThemedText type="small" style={[styles.unit, secondary]}>{record.unit}</ThemedText>}
              </View>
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
    ...Platform.select({
      web: { boxShadow: '0 1px 2px rgba(0, 0, 0, 0.05)' },
      default: { elevation: 1, shadowColor: '#000000', shadowOpacity: 0.05, shadowRadius: 2, shadowOffset: { width: 0, height: 1 } },
    }),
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
