import { MUSCLE_CATEGORIES, MUSCLE_CATEGORY_KEYS } from '@mvp/domain';
import { LEVELS } from '@mvp/schemas';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { ToggleSwitch } from '@/components/toggle-switch';
import { ThemedText } from '@/components/themed-text';
import { CardLabel, Panel, Screen, ScreenActions } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useLocale } from '@/hooks/use-locale';
import { useCatalog } from '@/lib/catalog';
import { activeFilterCount, useFoundExercises, useLibraryFilters } from '@/lib/library-filters';

export default function ExerciseFiltersScreen() {
  const { t } = useTranslation();
  const locale = useLocale();
  const router = useRouter();
  const { catalog, muscleByCode } = useCatalog();
  const filters = useLibraryFilters();

  const found = useFoundExercises().length;

  return (
    <Screen avoidKeyboard={false} footer={(
      <ScreenActions>
        <View style={styles.footer}>
          <Button
            variant="secondary"
            title={t('filters.reset')}
            disabled={activeFilterCount(filters) === 0 && filters.sort === 'popularity'}
            onPress={filters.reset}
          />
          <View style={styles.grow}>
            <Button title={t('filters.show', { count: found })} onPress={() => router.back()} />
          </View>
        </View>
      </ScreenActions>
    )}>
      <Panel>
        <CardLabel icon="options-outline" title={t('stitch.selectedCount_other', { count: activeFilterCount(filters) })} />
        <ThemedText type="small" themeColor="textSecondary">{t('exercises.found', { count: found })}</ThemedText>
      </Panel>
      <Section title={t('filters.sort')}>
        <Chip
          label={t('filters.sortPopularity')}
          selected={filters.sort === 'popularity'}
          onPress={() => filters.setSort('popularity')}
        />
        <Chip
          label={t('filters.sortAlphabet')}
          selected={filters.sort === 'alphabet'}
          onPress={() => filters.setSort('alphabet')}
        />
        <Chip label={t('stitch.sortFrequency')} selected={filters.sort === 'frequency'}
          onPress={() => filters.setSort('frequency')} />
      </Section>

      <Panel title={t('filters.availability')}>
        <View style={styles.switchRow}>
          <ThemedText type="small" style={styles.grow}>{t('filters.onlyMyGym')}</ThemedText>
          <ToggleSwitch label={t('filters.onlyMyGym')} value={filters.onlyMyGym}
            onValueChange={filters.toggleOnlyMyGym} />
        </View>
        <View style={styles.switchRow}>
          <ThemedText type="small" style={styles.grow}>{t('stitch.favorites')}</ThemedText>
          <ToggleSwitch label={t('stitch.favorites')} value={filters.onlyFavorites}
            onValueChange={filters.toggleFavorites} />
        </View>
      </Panel>

      <Section title={t('filters.level')}>
        {LEVELS.map((level) => (
          <Chip
            key={level}
            label={t(`level.${level}`)}
            selected={filters.level === level}
            onPress={() => filters.setLevel(filters.level === level ? null : level)}
          />
        ))}
      </Section>

      {MUSCLE_CATEGORY_KEYS.map((category) => (
        <Section key={category} title={t(`muscleCategories.${category}`)}>
          {MUSCLE_CATEGORIES[category].map((code) => (
            <Chip
              key={code}
              label={muscleByCode.get(code)?.name[locale] ?? code}
              selected={filters.muscles.includes(code)}
              onPress={() => filters.toggleMuscle(code)}
            />
          ))}
        </Section>
      ))}

      <Section title={t('filters.equipment')}>
        {catalog.equipment.map((item) => (
          <Chip
            key={item.code}
            label={item.name[locale]}
            selected={filters.equipment.includes(item.code)}
            onPress={() => filters.toggleEquipment(item.code)}
          />
        ))}
      </Section>
    </Screen>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Panel title={title}>
      <View style={styles.chips}>{children}</View>
    </Panel>
  );
}

const styles = StyleSheet.create({
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  footer: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  grow: {
    flex: 1,
  },
});
