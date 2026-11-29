import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { foodSummary, readFoodEntries } from '@/lib/food-log';
import { useLocal } from '@/lib/local';
import { usePreferences } from '@/lib/preferences';

import { NutritionProgress } from './nutrition-progress';
import { ThemedText } from './themed-text';

export function HomeFood({ date, interactive }: { date: string; interactive: boolean }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const summary = useLocal(() => foodSummary(readFoodEntries(date)), [date]);
  const targets = usePreferences((state) => state.nutritionGoals);
  const hasTargets = Object.values(targets).some((value) => value && value > 0);

  return (
    <View style={[styles.wrapper, { paddingLeft: insets.left + Spacing.three, paddingRight: insets.right + Spacing.three }]}>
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
          <ThemedText type="section">{t('food.home')}</ThemedText>
          <Ionicons name="chevron-forward" size={16} color={theme.nutritionInk} />
        </View>
        <ThemedText type="small" themeColor="textSecondary">
          {summary.count > 0 ? `${t('food.entries')} · ${summary.count}` : t('food.noEntries')}
        </ThemedText>
        {(hasTargets || summary.count > 0) && <NutritionProgress summary={summary} targets={targets} />}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', marginTop: Spacing.two },
  card: { borderWidth: 1, borderRadius: Radius.card, padding: Spacing.three, gap: Spacing.two },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pressed: { opacity: 0.68 },
});
