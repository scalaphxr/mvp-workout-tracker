import Ionicons from '@expo/vector-icons/Ionicons';
import { searchExercises } from '@mvp/domain';
import type { Exercise } from '@mvp/schemas';
import { useRouter } from 'expo-router';
import { type ReactNode, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Image, Pressable, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Pictures } from '@/constants/pictures';
import { FloatingTabBarAddonSpace, FloatingTabBarSpace, MaxContentWidth, Radius, Spacing, Typeface } from '@/constants/theme';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { useCatalog } from '@/lib/catalog';
import { activeFilterCount, useFoundExercises, useLibraryFilters } from '@/lib/library-filters';
import { useRestTimer } from '@/lib/rest-timer';

import { Button } from './button';
import { CategoryFilter } from './category-filter';
import { EntranceView } from './entrance';
import { ScreenGlow } from './gradients';
import { ScreenHeader } from './screen-header';
import { ThemedText } from './themed-text';
import { Chip } from './chip';
import { CardLabel, IconPlate } from './ui';

const rowLineHeight = 20;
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
  const insets = useSafeAreaInsets();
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
  const rowHeight = Spacing.two * 2 + (nameLines + 1) * Math.ceil(rowLineHeight * fontScale);
  const rowStride = rowHeight + Spacing.one;

  const renderExercise = ({ item }: { item: Exercise }) => (
    <Pressable
      accessibilityRole={checked ? 'checkbox' : 'button'}
      accessibilityState={checked ? { checked: checked.has(item.id) } : undefined}
      onPress={() => onSelect(item)}
      style={({ pressed }) => [
        styles.row,
        { height: rowHeight, backgroundColor: checked?.has(item.id) ? theme.accentSoft : theme.backgroundElement },
        pressed && styles.pressed,
      ]}>
      <IconPlate icon="barbell-outline" size={36} />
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
    </Pressable>
  );

  return (
    <EntranceView screen style={[styles.fill, { backgroundColor: theme.background }]}>
      <ScreenGlow />
      {title !== undefined && <ScreenHeader title={title} showReminders />}
      <View style={[styles.screen, { paddingLeft: insets.left, paddingRight: insets.right }]}>
        {title !== undefined && (
          <View style={styles.catalog}>
            <ThemedText type="section" accessibilityRole="header">{t('stitch.catalog')}</ThemedText>
            <CardLabel icon="library-outline" title={t('exercises.found', { count: catalog.exercises.length })} color={theme.accent} />
          </View>
        )}
        <View style={styles.header}>
          <View style={[styles.search, {
            backgroundColor: theme.backgroundElement,
            borderColor: focused ? theme.accent : 'transparent',
          }]}>
            <Ionicons name="search" size={20} color={theme.textSecondary} />
            <TextInput
              style={[styles.searchInput, { color: theme.text }]}
              value={searchValue}
              onChangeText={setSearchValue}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder={t('exercises.searchPlaceholder')}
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
              styles.filterButton,
              { backgroundColor: filterCount > 0 ? theme.accentSoft : theme.backgroundElement },
              pressed && styles.pressed,
            ]}>
            <Ionicons
              name="options-outline"
              size={20}
              color={filterCount > 0 ? theme.accent : theme.text}
            />
            {filterCount > 0 && <ThemedText type="small" themeColor="accent">{filterCount}</ThemedText>}
          </Pressable>}
        </View>
        {selection ? selection.controls : (
          <>
            <CategoryFilter />
            <View style={styles.libraryActions}>
              {title !== undefined && (
                <Chip label={t('stitch.favorites')} selected={filters.onlyFavorites} onPress={filters.toggleFavorites} />
              )}
              <Pressable accessibilityRole="button" accessibilityLabel={t('customExercise.create')}
                onPress={() => router.push({ pathname: '/custom-exercise', params: { picker: title === undefined ? '1' : '0' } })}
                style={({ pressed }) => [styles.create, { backgroundColor: theme.accentSoft }, pressed && styles.pressed]}>
                <Ionicons name="add-circle-outline" size={19} color={theme.accent} />
                <ThemedText type="smallBold" themeColor="accent" style={styles.createLabel}>{t('customExercise.create')}</ThemedText>
              </Pressable>
            </View>
          </>
        )}

        <FlatList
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
            title === undefined && footer === undefined && { paddingBottom: Spacing.four + insets.bottom },
            title !== undefined && {
              paddingBottom: insets.bottom + FloatingTabBarSpace + (resting ? FloatingTabBarAddonSpace : 0),
            },
          ]}
          ItemSeparatorComponent={() => (
            <View style={styles.separator} />
          )}
          ListHeaderComponent={
            found.length > 0 ? (
              <ThemedText
                type="small"
                themeColor="textSecondary"
                style={styles.count}
                onLayout={({ nativeEvent }) => setHeaderHeight(nativeEvent.layout.height)}>
                {t('exercises.found', { count: found.length })}
              </ThemedText>
            ) : undefined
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
      </View>
      {footer}
    </EntranceView>
  );
}

const styles = StyleSheet.create({
  catalog: { paddingHorizontal: Spacing.three, paddingTop: Spacing.two, gap: Spacing.one },
  fill: { flex: 1 },
  screen: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  search: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: 48,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.field,
    borderWidth: 1,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    fontSize: 16,
    fontFamily: Typeface.medium,
  },
  clear: { width: 44, height: 44, marginRight: -Spacing.two, alignItems: 'center', justifyContent: 'center' },
  libraryActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.two,
    paddingHorizontal: Spacing.three, paddingTop: Spacing.one },
  create: { minHeight: 44, paddingHorizontal: Spacing.two, borderRadius: Radius.field, flexDirection: 'row',
    alignItems: 'center', gap: Spacing.one },
  createLabel: { flexShrink: 1 },
  filterButton: {
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: 48,
    minWidth: 48,
    justifyContent: 'center',
    paddingHorizontal: Spacing.two,
    borderRadius: Radius.field,
  },
  pressed: {
    opacity: 0.7,
  },
  list: {
    paddingBottom: Spacing.four,
    paddingHorizontal: Spacing.three,
  },
  count: {
    paddingVertical: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two,
    borderRadius: Radius.field,
  },
  rowText: {
    flex: 1,
  },
  rowLabel: {
    lineHeight: rowLineHeight,
  },
  rowName: { fontFamily: Typeface.display },
  separator: {
    height: Spacing.one,
  },
  empty: {
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.four,
    paddingTop: Spacing.six,
  },
  emptyPicture: {
    width: 104,
    height: 104,
  },
  emptyTitle: {
    fontSize: 20,
    lineHeight: 28,
    fontWeight: 600,
  },
  emptyText: {
    textAlign: 'center',
    marginBottom: Spacing.two,
  },
});
