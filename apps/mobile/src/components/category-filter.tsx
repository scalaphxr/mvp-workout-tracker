import { categoryOfMuscles, MUSCLE_CATEGORIES, MUSCLE_CATEGORY_KEYS, type MuscleCategory } from '@mvp/domain';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Layout, Radius, Spacing, Surface, Typeface, Typography } from '@/constants/theme';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { useCatalog } from '@/lib/catalog';
import { useLibraryFilters } from '@/lib/library-filters';

import { Chip } from './chip';
import { ExerciseCategoryIcon, type ExerciseCategory, useExerciseCategoryColors } from './exercise-category-icon';
import { ThemedText } from './themed-text';

const catalogOrder = ['chest', 'back', 'legs', 'shoulders', 'arms', 'core'] as const satisfies readonly MuscleCategory[];
const pillHitSlop = { top: Spacing.xs, bottom: Spacing.xs };

export interface CategoryFilterProps {
  readonly catalogCount?: number;
}

function CategoryPill({ label, count, icon, selected, onPress }: Readonly<{
  label: string;
  count?: number;
  icon?: ExerciseCategory;
  selected: boolean;
  onPress: () => void;
}>) {
  const theme = useTheme();
  const categoryColors = useExerciseCategoryColors();
  const palette = icon ? categoryColors(icon) : undefined;
  const color = selected ? 'onAccent' : 'categoryLabel';
  const ink = selected ? theme.onAccent : palette?.[0] ?? theme[color];
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={count === undefined ? label : `${label}, ${count}`}
      aria-checked={selected}
      hitSlop={count === undefined ? pillHitSlop : undefined}
      onPress={onPress}
      style={({ pressed }) => [
        styles.pill,
        count !== undefined && styles.allPill,
        { backgroundColor: selected ? palette?.[0] ?? theme.categorySelected : palette?.[1] ?? theme.backgroundElement },
        selected && styles.selectedPill,
        pressed && styles.pressedPill,
      ]}>
      {icon && <ExerciseCategoryIcon category={icon} color={ink} size={19} />}
      <ThemedText numberOfLines={1} style={[styles.pillLabel, { color: ink }]}>{label}</ThemedText>
      {count !== undefined && (
        <ThemedText themeColor={color} numberOfLines={1} style={styles.pillCount}>{count}</ThemedText>
      )}
    </Pressable>
  );
}

/**
 * Categories above the exercise list: a tap shows all the muscles of a group, a second row
 * narrows it down to one. It only sets the muscle filter, so it follows the filter screen too.
 */
export function CategoryFilter({ catalogCount }: CategoryFilterProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { muscleByCode } = useCatalog();
  const muscles = useLibraryFilters((state) => state.muscles);
  const setMuscles = useLibraryFilters((state) => state.setMuscles);
  const onlyCardio = useLibraryFilters((state) => state.onlyCardio);
  const toggleCardio = useLibraryFilters((state) => state.toggleCardio);

  const active = categoryOfMuscles(muscles);
  const members: readonly string[] = active ? MUSCLE_CATEGORIES[active] : [];
  const narrowed = muscles.length < members.length;
  const isCatalog = catalogCount !== undefined;
  const choices = [
    { key: 'all', icon: undefined, label: t('stitch.allExercises'),
      selected: muscles.length === 0 && !onlyCardio, onPress: () => setMuscles([]) },
    ...(isCatalog ? catalogOrder : MUSCLE_CATEGORY_KEYS).map((category) => ({
      key: category,
      icon: category,
      label: t(`muscleCategories.${category}`),
      selected: active === category,
      onPress: () => setMuscles(active === category ? [] : [...MUSCLE_CATEGORIES[category]]),
    })),
    { key: 'cardio', icon: 'cardio' as const, label: t('kind.cardio'), selected: onlyCardio, onPress: toggleCardio },
  ];

  return (
    <View style={[styles.rows, isCatalog && styles.catalogRows]}>
      {isCatalog ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={styles.scroller}
          contentContainerStyle={styles.pillRow}>
          {choices.map(({ key, ...choice }) => (
            <CategoryPill key={key} {...choice} count={key === 'all' ? catalogCount : undefined} />
          ))}
        </ScrollView>
      ) : (
        <View style={styles.chips}>
          {choices.map(({ key, label, selected, onPress }) =>
            <Chip key={key} label={label} selected={selected} onPress={onPress} />)}
        </View>
      )}

      {members.length > 1 && (
        <View style={styles.chips}>
          {members.map((code) => {
            const selected = narrowed && muscles.includes(code);
            return (
              <Chip
                key={code}
                label={muscleByCode.get(code)?.name[locale] ?? code}
                selected={selected}
                onPress={() => setMuscles(selected ? [...members] : [code])}
              />
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  rows: {
    gap: Spacing.sm,
    paddingBottom: Spacing.sm,
  },
  catalogRows: { marginTop: Spacing.sm, paddingBottom: Spacing.lg },
  scroller: { marginStart: -Layout.gutter, marginEnd: Layout.gutter },
  pillRow: {
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Layout.gutter,
    paddingVertical: Spacing.xs,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs * 1.5,
    paddingHorizontal: 14,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.control,
  },
  allPill: { minHeight: Layout.touchTarget, paddingHorizontal: Spacing.lg },
  selectedPill: Platform.select({
    web: { boxShadow: `0 1px 2px ${Surface.shadow}0D` },
    default: {
      elevation: 1,
      shadowColor: Surface.shadow,
      shadowOpacity: 0.05,
      shadowRadius: 2,
      shadowOffset: { width: 0, height: 1 },
    },
  }),
  pressedPill: { opacity: 0.72 },
  pillLabel: { ...Typography.categoryPill, fontFamily: Typeface.semibold },
  pillCount: { ...Typography.categoryCount, fontFamily: Typeface.regular, opacity: 0.8 },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
});
