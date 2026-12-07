import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { ContentLayout, Spacing } from '@/constants/theme';
import { useDiaryDay, useNutritionAccount } from '@/hooks/use-diary-day';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { foodSummary, readFoodEntries } from '@/lib/food-log';
import { asTargets, hasUnclaimedGuestGoals } from '@/lib/food-goals';
import { diaryMacroProgress, foodCopy } from '@/lib/food-copy';
import { toLocalDate } from '@/lib/format';
import { useLocal } from '@/lib/local';
import { summarizeNutrition } from '@/lib/nutrition';
import { usePreferences } from '@/lib/preferences';

import { GraffitiIcon } from './graffiti-icon';
import { NutritionProgress } from './nutrition-progress';
import { ThemedText } from './themed-text';

const previewSummary = summarizeNutrition([{ kcal: 1260, protein: 87, fat: 36, carbs: 147 }]);
const previewTargets = { kcal: 2000, protein: 120, fat: 65, carbs: 235 };

export function HomeFood({ date, interactive }: { date: string; interactive: boolean }) {
  const { t } = useTranslation();
  const labels = foodCopy(useLocale());
  const theme = useTheme();
  const router = useRouter();
  const account = useNutritionAccount();
  const local = useLocal(() => foodSummary(account ? [] : readFoodEntries(date)), [date, account]);
  const localTargets = usePreferences((state) => state.nutritionGoals);
  const { data, goals, isError } = useDiaryDay(date, interactive);
  const targets = account ? asTargets(goals) : hasUnclaimedGuestGoals() ? localTargets : {};
  const summary = data ? diaryMacroProgress(data) : local;
  const loaded = !account || !!data;
  const today = toLocalDate(new Date());
  const showPreview = __DEV__ && loaded && date === today && summary.count === 0;

  return (
    <Pressable
      accessibilityRole="button"
      focusable={interactive}
      testID={interactive ? 'home-food-summary' : undefined}
      onPress={() => router.push({ pathname: '/food', params: { date } })}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: theme.backgroundElement, borderColor: theme.separator },
        pressed && styles.pressed,
      ]}>
      <View style={styles.heading}>
        <View style={styles.headingLabel}>
          <GraffitiIcon name="food" size={24} color={theme.nutritionInk} />
          <ThemedText type="section" style={styles.title}>{t('food.home')}</ThemedText>
        </View>
        <Ionicons name="chevron-forward" size={16} color={theme.nutritionInk} />
      </View>
      {(!loaded || summary.count > 0 || showPreview) && (
        <ThemedText type="small" themeColor="textSecondary">
          {showPreview ? t('food.progressPreview')
            : loaded ? `${t('food.entries')} · ${summary.count}` : isError ? labels.error : labels.notLoaded}
        </ThemedText>
      )}
      {loaded && (
        <NutritionProgress summary={showPreview ? previewSummary : summary}
          targets={showPreview ? { ...previewTargets, ...targets } : targets} compactBreakdown />
      )}
      {account && goals && summary.count > 0 && date < today &&
        <ThemedText type="small" themeColor="textSecondary">{labels.currentGoal}</ThemedText>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, ...ContentLayout.card, gap: Spacing.sm },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
  headingLabel: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  title: { flexShrink: 1 },
  pressed: { opacity: 0.68 },
});
