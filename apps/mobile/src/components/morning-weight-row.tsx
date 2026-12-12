import { AppIcon as Ionicons } from '@/components/app-icon';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { ContentLayout, Layout, Radius, Spacing } from '@/constants/theme';
import { latestWeightBefore, loggedWeightOn } from '@/data/body';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { useLocal } from '@/lib/local';
import { usePreferences } from '@/lib/preferences';
import { useWeightFormat } from '@/lib/units';
import { weightCheckInState } from '@/lib/weight-check-in';
import { calendarDayIndex, parseWeekDate } from '@/lib/week';

import { Button } from './button';
import { ThemedText } from './themed-text';
import { LinkRow } from './ui';

export function MorningWeightRow({ date, now, time, receiptUntil }: {
  date: string; now: Date; time: string; receiptUntil?: number;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const locale = useLocale();
  const theme = useTheme();
  const formatWeight = useWeightFormat();
  const skippedOn = usePreferences((state) => state.weightCheckInSkippedOn);
  const saved = useLocal((ctx) => loggedWeightOn(ctx, date), [date]);
  const state = weightCheckInState({ date, now, time, logged: saved !== null, skippedOn, receiptUntil });
  const last = useLocal((ctx) => state === 'due' ? latestWeightBefore(ctx, date) : undefined, [date, state]);
  if (state === 'hidden') return null;

  const lastDate = last && parseWeekDate(last.date);
  const lastWhen = lastDate && (calendarDayIndex(now) - calendarDayIndex(lastDate) === 1
    ? new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-1, 'day')
    : new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(lastDate));
  const subtitle = last && lastWhen
    ? t('weight.checkIn.last', { weight: formatWeight(last.weight_kg), date: lastWhen })
    : t('weight.checkIn.hint');
  const confirmed = state === 'saved' && saved !== null;

  return (
    <View testID="home-weight-check-in" style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
      <View style={styles.heading}>
        <View style={[styles.icon, { backgroundColor: theme.accentSoft }]}>
          <Ionicons name={confirmed ? 'checkmark' : 'scale-outline'} size={20} color={theme.accent} aria-hidden />
        </View>
        <View style={styles.text}>
          <ThemedText type="smallBold" accessibilityLiveRegion="polite" themeColor={confirmed ? 'accent' : undefined}>
            {confirmed ? t('weight.checkIn.saved', { weight: formatWeight(saved) }) : t('today.morningWeight')}
          </ThemedText>
          {!confirmed && <ThemedText type="small" themeColor="textSecondary">{subtitle}</ThemedText>}
        </View>
      </View>
      {!confirmed && <View style={styles.actions}>
        <Button compact title={t('weight.checkIn.log')} testID="home-log-weight"
          onPress={() => router.navigate({ pathname: '/log-weight', params: { date, source: 'home' } })} />
        <Pressable accessibilityRole="button" testID="home-skip-weight"
          onPress={() => usePreferences.getState().set({ weightCheckInSkippedOn: date })}
          style={({ pressed }) => [styles.skip, pressed && styles.pressed]}>
          <ThemedText type="smallBold" themeColor="textSecondary">{t('weight.checkIn.skip')}</ThemedText>
        </Pressable>
      </View>}
    </View>
  );
}

/** Backfilling a day is still possible, but is not a reminder. */
export function PastWeightAction({ date }: { date: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const saved = useLocal((ctx) => loggedWeightOn(ctx, date), [date]);
  return saved === null ? <LinkRow icon="scale-outline" title={t('weight.checkIn.log')}
    onPress={() => router.navigate({ pathname: '/log-weight', params: { date } })} /> : null;
}

const styles = StyleSheet.create({
  card: { ...ContentLayout.card, paddingVertical: Spacing.md, gap: Spacing.sm },
  heading: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  icon: { width: 36, height: 36, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.sm },
  skip: { minHeight: Layout.touchTarget, justifyContent: 'center', paddingHorizontal: Spacing.sm },
  pressed: { opacity: 0.65 },
});
