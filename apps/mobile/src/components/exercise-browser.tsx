import Ionicons from '@expo/vector-icons/Ionicons';
import { searchExercises } from '@mvp/domain';
import type { Exercise } from '@mvp/schemas';
import { useRouter } from 'expo-router';
import { type ReactNode, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Image, Pressable, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ScrollEdge } from '@/components/scroll-edge';
import { useScreenScroll } from '@/components/scroll-motion';
import { Pictures } from '@/constants/pictures';
import { CardShadow, ContentLayout, FloatingTabBarAddonSpace, FloatingTabBarSpace, Layout, Radius, Spacing, Typeface, Typography } from '@/constants/theme';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { useCatalog } from '@/lib/catalog';
import { activeFilterCount, useFoundExercises, useLibraryFilters } from '@/lib/library-filters';
import { useRestTimer } from '@/lib/rest-timer';

import { Button } from './button';
import { CategoryFilter } from './category-filter';
import { EntranceView } from './entrance';
import { exerciseCategory, ExerciseCategoryIcon, useExerciseCategoryColors } from './exercise-category-icon';
import { GraffitiIcon } from './graffiti-icon';
import { ScreenGlow } from './gradients';
import { ScreenHeader } from './screen-header';
import { ThemedText } from './themed-text';
import { CardLabel } from './ui';

const rowLineHeight = Typography.small.lineHeight;
const nameLines = 2;

/**
 * The exercise library: search, filters and the list. `onSelect` decides what a tap does.
 * A title adds the tab header and room for bottom navigation.
 */
export function ExerciseBrowser({
  onSelect,
  title,
  selection,
  checked,
  footer,
  excludeId,
}: {
  onSelect: (exercise: Exercise) => void;
  title?: string;
  selection?: { exercises: readonly Exercise[]; controls: ReactNode };
  checked?: ReadonlySet<string>;
  footer?: ReactNode;
  excludeId?: string;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const categoryColors = useExerciseCategoryColors();
  const insets = useSafeAreaInsets();
  const trackScroll = useScreenScroll();
  const resting = useRestTimer((state) => title !== undefined && state.endsAt !== null);
  const locale = useLocale();
  const router = useRouter();
  const { catalog, muscleByCode } = useCatalog();
  const filters = useLibraryFilters();
  const libraryResults = useFoundExercises(!selection);
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const searchValue = selection ? query : filters.query;
  const setSearchValue = selection ? setQuery : filters.setQuery;
  const candidates = selection?.exercises;
  const selectionResults = useMemo(
    () => candidates ? searchExercises(candidates, { query, sort: 'popularity' }, locale) : [],
    [candidates, query, locale],
  );
  const results = selection ? selectionResults : libraryResults;
  const found = excludeId ? results.filter((exercise) => exercise.id !== excludeId) : results;
  const filterCount = activeFilterCount(filters);
  const { fontScale } = useWindowDimensions();
  const [headerHeight, setHeaderHeight] = useState(0);
  const rowHeight = Spacing.sm * 2 + (nameLines + 1) * Math.ceil(rowLineHeight * fontScale);
  const rowStride = rowHeight + Spacing.xs;
  const createExercise = () => router.push({
    pathname: '/custom-exercise',
    params: { picker: title === undefined ? '1' : '0' },
  });

  const renderExercise = ({ item }: { item: Exercise }) => {
    const category = exerciseCategory(item);
    const [ink, surface] = category ? categoryColors(category) : [theme.accent, theme.accentSoft];
    return <Pressable
      accessibilityRole={checked ? 'checkbox' : 'button'}
      accessibilityState={checked ? { checked: checked.has(item.id) } : undefined}
      onPress={() => onSelect(item)}
      style={({ pressed }) => [
        styles.row,
        { height: rowHeight, backgroundColor: checked?.has(item.id) ? theme.accentSoft : theme.backgroundElement },
        pressed && styles.pressed,
      ]}>
      <View style={[styles.exerciseIcon, { backgroundColor: surface }]}>
        {category ? <ExerciseCategoryIcon category={category} size={24} color={ink} />
          : <GraffitiIcon name="workout" size={22} color={ink} />}
      </View>
      <View style={styles.rowText}>
        <ThemedText numberOfLines={nameLines} style={[styles.rowLabel, styles.rowName]}>
          {item.translations[locale].name}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1} style={styles.rowLabel}>
          {item.primary_muscles.map((code) => muscleByCode.get(code)?.name[locale]).join(', ')}
        </ThemedText>
      </View>
      <Ionicons name={checked ? checked.has(item.id) ? 'checkmark-circle' : 'add-circle-outline' : 'chevron-forward'}
        size={20} color={checked?.has(item.id) ? theme.accent : theme.textSecondary} />
    </Pressable>;
  };

  return (
    <EntranceView screen instant={title !== undefined} style={[styles.fill, { backgroundColor: theme.background }]}>
      <ScreenGlow />
      {title !== undefined && (
        <ScreenHeader
          title={title}
          titleCaption={
            <CardLabel icon="library-outline" title={t('exercises.found', { count: catalog.exercises.length })} color={theme.accent} />
          }
        />
      )}
      <View style={[styles.screen, { paddingLeft: insets.left, paddingRight: insets.right }]}>
        <View style={styles.header}>
          <View style={[styles.search, title !== undefined && styles.searchWithActions, {
            backgroundColor: theme.backgroundElement,
            borderColor: focused ? theme.accent : 'transparent',
          }]}>
            {(title === undefined || searchValue.length === 0) && (
              <Ionicons name="search" size={20} color={theme.textSecondary} />
            )}
            <TextInput
              style={[styles.searchInput, { color: theme.text }]}
              value={searchValue}
              onChangeText={setSearchValue}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder={t(title === undefined ? 'exercises.searchPlaceholder' : 'exercises.searchShort')}
              placeholderTextColor={theme.textSecondary}
              accessibilityLabel={t('exercises.searchPlaceholder')}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
            />
            {searchValue.length > 0 && <Pressable accessibilityRole="button"
              accessibilityLabel={t('stitch.clear')} onPress={() => setSearchValue('')}
              style={({ pressed }) => [styles.clear, pressed && styles.pressed]}>
              <Ionicons name="close-circle" size={20} color={theme.textSecondary} />
            </Pressable>}
          </View>
          {!selection && <Pressable
            accessibilityRole="button"
            accessibilityLabel={filterCount > 0
              ? t('exercises.filtersActive', { count: filterCount })
              : t('exercises.filters')}
            onPress={() => router.push('/exercise-filters')}
            style={({ pressed }) => [
              styles.searchAction,
              title !== undefined && styles.squareAction,
              { backgroundColor: filterCount > 0 ? theme.accentSoft : theme.backgroundElement },
              pressed && styles.pressed,
            ]}>
            <Ionicons
              name="options-outline"
              size={20}
              color={filterCount > 0 ? theme.accent : theme.text}
            />
            {filterCount > 0 && (
              <ThemedText
                type="small"
                themeColor="accent"
                style={title !== undefined && styles.filterCount}>
                {filterCount}
              </ThemedText>
            )}
          </Pressable>}
          {!selection && title !== undefined && (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('customExercise.create')}
                onPress={createExercise}
                style={({ pressed }) => [
                  styles.searchAction,
                  styles.squareAction,
                  { backgroundColor: theme.accentSoft },
                  pressed && styles.pressed,
                ]}>
                <Ionicons name="add" size={20} color={theme.accent} />
              </Pressable>
              <Pressable
                accessibilityRole="togglebutton"
                accessibilityLabel={t('stitch.favorites')}
                accessibilityState={{ checked: filters.onlyFavorites }}
                onPress={filters.toggleFavorites}
                style={({ pressed }) => [
                  styles.searchAction,
                  styles.squareAction,
                  styles.favoritesAction,
                  pressed && styles.pressed,
                ]}>
                <Ionicons name={filters.onlyFavorites ? 'heart' : 'heart-outline'} size={20} color={theme.danger} />
              </Pressable>
            </>
          )}
        </View>
        {selection?.controls}

        <ScrollEdge>
          <FlatList
            onScroll={trackScroll}
            scrollEventThrottle={16}
            data={found}
            keyExtractor={(exercise) => exercise.id}
            renderItem={renderExercise}
            getItemLayout={(_data, index) => ({
              index,
              length: index === found.length - 1 ? rowHeight : rowStride,
              offset: headerHeight + index * rowStride,
            })}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            automaticallyAdjustKeyboardInsets
            contentContainerStyle={[
              styles.list,
              title === undefined && footer === undefined && { paddingBottom: Spacing.xxl + insets.bottom },
              title !== undefined && {
                paddingBottom: insets.bottom + FloatingTabBarSpace + (resting ? FloatingTabBarAddonSpace : 0),
              },
            ]}
            ItemSeparatorComponent={() => (
              <View style={styles.separator} />
            )}
            ListHeaderComponent={
              <View onLayout={({ nativeEvent }) => setHeaderHeight(nativeEvent.layout.height)}>
                {!selection && (
                  <>
                    <CategoryFilter catalogCount={title === undefined ? undefined : catalog.exercises.length} />
                    {title === undefined && (
                      <View style={styles.libraryActions}>
                        <Pressable accessibilityRole="button" accessibilityLabel={t('customExercise.create')}
                          onPress={createExercise}
                          style={({ pressed }) => [styles.create, { backgroundColor: theme.accentSoft }, pressed && styles.pressed]}>
                          <Ionicons name="add-circle-outline" size={19} color={theme.accent} />
                          <ThemedText type="smallBold" themeColor="accent" style={styles.createLabel}>{t('customExercise.create')}</ThemedText>
                        </Pressable>
                      </View>
                    )}
                  </>
                )}
                {title === undefined && found.length > 0 && (
                  <ThemedText type="small" themeColor="textSecondary" style={styles.count}>
                    {t('exercises.found', { count: found.length })}
                  </ThemedText>
                )}
              </View>
            }
            ListEmptyComponent={
              <View style={styles.empty}>
                <Image source={Pictures.dumbbell} style={styles.emptyPicture} accessibilityIgnoresInvertColors />
                <ThemedText style={styles.emptyTitle}>{t('exercises.nothingTitle')}</ThemedText>
                <ThemedText themeColor="textSecondary" style={styles.emptyText}>
                  {t('exercises.nothingText')}
                </ThemedText>
                {!selection && filterCount > 0 && (
                  <Button variant="secondary" title={t('exercises.resetFilters')} onPress={filters.reset} />
                )}
              </View>
            }
          />
        </ScrollEdge>
      </View>
      {footer}
    </EntranceView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  screen: {
    flex: 1,
    ...ContentLayout.frame,
  },
  header: {
    flexDirection: 'row',
    gap: Spacing.sm,
    paddingHorizontal: Layout.gutter,
    paddingVertical: Spacing.sm,
  },
  search: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 48,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.control,
    borderWidth: 1,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    fontSize: Typography.body.fontSize,
    fontFamily: Typeface.medium,
  },
  searchWithActions: { gap: Spacing.xs, paddingHorizontal: Spacing.sm },
  clear: { width: 44, height: 44, marginRight: -Spacing.sm, alignItems: 'center', justifyContent: 'center' },
  libraryActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.sm,
    paddingTop: Spacing.xs },
  create: { minHeight: 44, paddingHorizontal: Spacing.sm, borderRadius: Radius.control, flexDirection: 'row',
    alignItems: 'center', gap: Spacing.xs },
  createLabel: { flexShrink: 1 },
  searchAction: {
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 48,
    minWidth: 48,
    justifyContent: 'center',
    paddingHorizontal: Spacing.sm,
    borderRadius: Radius.control,
  },
  squareAction: { width: 48 },
  favoritesAction: { backgroundColor: 'rgba(111, 21, 33, 0.28)' },
  filterCount: { ...Typography.caption, position: 'absolute', top: Spacing.xs, end: Spacing.xs },
  pressed: {
    opacity: 0.7,
  },
  list: {
    paddingBottom: Spacing.xxl,
    paddingHorizontal: Layout.gutter,
  },
  count: {
    paddingVertical: Spacing.sm,
  },
  row: {
    ...CardShadow,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Layout.cardPadding,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.card,
  },
  rowText: { flex: 1, minWidth: 0 },
  exerciseIcon: { width: 36, height: 36, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  rowLabel: {
    lineHeight: rowLineHeight,
  },
  rowName: { fontFamily: Typeface.semibold },
  separator: {
    height: Spacing.xs,
  },
  empty: {
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.xxl,
    paddingTop: Spacing.xxxl * 2,
  },
  emptyPicture: {
    width: 104,
    height: 104,
  },
  emptyTitle: {
    ...Typography.subheading,
    fontWeight: 600,
  },
  emptyText: {
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
});
