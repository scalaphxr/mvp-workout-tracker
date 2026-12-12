import { MealSchema, type Meal } from '@mvp/schemas';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppIcon } from '@/components/app-icon';
import { Layout, Radius, Spacing, Typeface } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { type FoodCopy, nutritionNumber } from '@/lib/food-copy';

import { type homeFoodModel } from './home-food-model';
import { ThemedText } from './themed-text';

type Props = {
  date: string;
  interactive: boolean;
  locale: string;
  labels: FoodCopy;
  copy: { add: string; diary: string; noTarget: string };
  subtitle: string;
  model: ReturnType<typeof homeFoodModel> | null;
  historicalGoal: boolean;
  onDiary: () => void;
  onAdd: (meal: Meal) => void;
};

export function HomeFoodPanel({ date, interactive, locale, labels, copy, subtitle, model, historicalGoal, onDiary, onAdd }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [choosingDate, setChoosingDate] = useState<string | null>(null);
  const choosing = interactive && choosingDate === date;
  const number = (amount: number, precision = 0, partial = false) =>
    `${partial ? '≥' : ''}${nutritionNumber(partial ? Math.floor(amount * 10 ** precision) / 10 ** precision : amount, locale, precision)}`;
  return (
    <View testID={interactive ? 'home-food-summary' : undefined}
      style={[styles.panel, { backgroundColor: theme.backgroundElement, borderColor: theme.separator }]}>
      <View style={styles.heading}>
        <View style={styles.headingText}>
          <ThemedText accessibilityRole="header" style={styles.title} themeColor="nutritionInk">{t('food.home')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary" accessibilityLiveRegion="polite">{subtitle}</ThemedText>
        </View>
        <Pressable accessibilityRole="link" disabled={!interactive} onPress={onDiary}
          testID={interactive ? 'home-food-diary' : undefined}
          style={({ pressed }) => [styles.diary, pressed && styles.pressed]}>
          <ThemedText type="smallBold" themeColor="accent" style={styles.flexLabel}>{copy.diary}</ThemedText>
          <AppIcon name="arrow-forward" size={16} color={theme.accent} />
        </Pressable>
      </View>
      {model && <>
        <View style={styles.energy}>
          <ThemedText type="smallBold" themeColor="textSecondary">{labels.eaten}</ThemedText>
          <View style={styles.energyLine}>
            <ThemedText style={styles.energyValue}>{model.calories.amount === undefined ? '—' : number(model.calories.amount, 0, model.calories.partial)}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">{model.calories.amount === undefined ? t('food.unknown') : labels.kcal}</ThemedText>
          </View>
          {model.calories.ratio !== undefined && <View aria-hidden style={[styles.track, { backgroundColor: theme.separator }]}>
            <View style={[styles.fill, { backgroundColor: theme.accent, width: `${model.calories.ratio * 100}%` }]} />
          </View>}
          <View style={styles.energyMeta}>
            <ThemedText type="small" themeColor="textSecondary">{model.calories.target === undefined ? copy.noTarget
              : t('nutritionSetup.kcalGoal', { target: number(model.calories.target) })}</ThemedText>
            {model.balance && <ThemedText type="smallBold" themeColor={model.balance.kind === 'over' ? 'highlight' : 'textSecondary'}>
              {model.balance.kind === 'over' ? labels.excess : labels.remaining} · {number(model.balance.amount, 0, model.balance.partial)} {labels.kcal}
            </ThemedText>}
          </View>
        </View>
        <View style={[styles.macros, { borderTopColor: theme.separator }]}>
          {model.macros.map(({ key, amount, target, partial }) => <View key={key} style={styles.macro}>
            <ThemedText type="small" themeColor="textSecondary">{labels[key]}</ThemedText>
            <View style={styles.macroLine}>
              <ThemedText type="smallBold" style={styles.tabular}
                accessibilityLabel={amount === undefined ? `${labels[key]} · ${t('food.unknown')}` : undefined}>
                {amount === undefined ? '—' : `${number(amount, 1, partial)}${target === undefined ? ` ${labels.grams}` : ''}`}
              </ThemedText>
              {target !== undefined && <ThemedText type="small" themeColor="textSecondary">/ {number(target, 1)} {labels.grams}</ThemedText>}
            </View>
          </View>)}
        </View>
        {(model.calories.partial || model.macros.some(({ partial }) => partial)) &&
          <ThemedText type="small" themeColor="textSecondary">{t('food.partial')}</ThemedText>}
        {historicalGoal && <ThemedText type="small" themeColor="textSecondary">{labels.currentGoal}</ThemedText>}
      </>}
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: choosing, disabled: !interactive }}
        disabled={!interactive} testID={interactive ? 'home-food-add' : undefined}
        onPress={() => setChoosingDate(choosing ? null : date)}
        style={({ pressed }) => [styles.primary, { backgroundColor: theme.accent }, pressed && styles.pressed]}>
        <AppIcon name="add" size={20} color={theme.onAccent} />
        <ThemedText type="smallBold" style={styles.flexLabel} themeColor="onAccent">{copy.add}</ThemedText>
      </Pressable>
      {choosing && <View style={[styles.meals, { borderTopColor: theme.separator }]}>
        {MealSchema.options.map((meal) => <Pressable key={meal} accessibilityRole="button"
          accessibilityLabel={`${copy.add} · ${labels.meals[meal]}`} testID={`home-add-${meal}`}
          onPress={() => { setChoosingDate(null); onAdd(meal); }}
          style={({ pressed }) => [styles.meal, pressed && styles.pressed]}>
          <ThemedText type="smallBold" themeColor="accent">{labels.meals[meal]}</ThemedText>
        </Pressable>)}
      </View>}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { padding: Layout.cardPadding, borderRadius: Radius.card, borderWidth: StyleSheet.hairlineWidth, gap: Spacing.md },
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: Spacing.sm },
  headingText: { flexGrow: 1, flexShrink: 1, gap: Spacing.xs },
  title: { fontFamily: Typeface.display, fontSize: 20, letterSpacing: 0.6, textTransform: 'uppercase' },
  diary: { flexDirection: 'row', alignItems: 'center', minHeight: Layout.touchTarget, gap: Spacing.xs, flexShrink: 1 },
  flexLabel: { flexShrink: 1 },
  energy: { gap: Spacing.xs },
  energyLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: Spacing.sm },
  energyValue: { fontFamily: Typeface.display, fontSize: 44, lineHeight: 50, fontVariant: ['tabular-nums'] },
  energyMeta: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: Spacing.sm },
  track: { height: 4, borderRadius: 2, overflow: 'hidden', marginVertical: Spacing.xs },
  fill: { height: '100%', borderRadius: 2 },
  macros: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.sm, flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  macro: { flexGrow: 1, flexBasis: 68, gap: 2 },
  macroLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: Spacing.xs },
  tabular: { fontVariant: ['tabular-nums'] },
  primary: { minHeight: Layout.touchTarget, borderRadius: Radius.control, padding: Spacing.sm, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'center', gap: Spacing.xs },
  meals: { flexDirection: 'row', flexWrap: 'wrap', borderTopWidth: StyleSheet.hairlineWidth, columnGap: Spacing.md },
  meal: { minHeight: Layout.touchTarget, justifyContent: 'center', paddingHorizontal: Spacing.xs, flexGrow: 1, flexBasis: 95 },
  pressed: { opacity: 0.68 },
});
