import { type StepGroup, stepGroup } from '@mvp/domain';
import {
  type Equipment,
  EQUIPMENT_CATEGORIES,
  LOCATION_TYPES,
  type LocationType,
} from '@mvp/schemas';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { EmptyState } from '@/components/empty-state';
import { ThemedText } from '@/components/themed-text';
import { ConfirmButton, Panel, Screen, StepButton, TextField } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import {
  deleteGymProfile,
  listGymProfiles,
  setDefaultGym,
  setGymEquipment,
  updateGymProfile,
} from '@/data/gym';
import { useLocale } from '@/hooks/use-locale';
import { useCatalog } from '@/lib/catalog';
import { defaultSteps, presetSelection, stepsOf, useGym } from '@/lib/gym';
import { mutate, useLocal } from '@/lib/local';
import { fromUnits, useUnits, useWeightFormat } from '@/lib/units';

/**
 * The steps a gym can be set to, in the user's units. For a barbell the step is two of the
 * lightest plates.
 */
const STEP_OPTIONS: Record<'kg' | 'lb', Record<StepGroup, readonly number[]>> = {
  kg: { dumbbells: [0.5, 1, 2, 2.5], plates: [0.5, 1, 2.5, 5], stack: [2.5, 5, 10] },
  lb: { dumbbells: [2.5, 5, 10], plates: [2.5, 5, 10], stack: [5, 10, 15] },
};

/** Steps are stored in kilograms; one made of pounds is a long fraction of them. */
const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;

const STEP_TITLES = {
  dumbbells: 'gym.stepDumbbells',
  plates: 'gym.stepPlates',
  stack: 'gym.stepStack',
} as const;

export default function GymProfileScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const locale = useLocale();
  const router = useRouter();
  const { catalog } = useCatalog();
  const gym = useGym(id);
  const units = useUnits();
  const weight = useWeightFormat();
  const isOnly = useLocal((ctx) => listGymProfiles(ctx).length === 1);
  // The name is saved as it is typed; an empty one is not saved and the last good name stays.
  const [name, setName] = useState(gym?.profile.name ?? '');

  if (!gym) return <EmptyState title={t('gym.notFoundTitle')} text={t('gym.notFoundText')} />;
  const { profile } = gym;
  const steps = stepsOf(catalog, gym, units);

  /** The step stored for a piece of equipment: nothing when it is the default of the units. */
  const stored = (item: Equipment, chosen: Record<StepGroup, number>) => {
    const group = stepGroup(item);
    if (!group || same(chosen[group], defaultSteps(units)[group])) return null;
    return chosen[group];
  };

  const save = (owned: (item: Equipment) => boolean, chosen = steps) =>
    mutate((ctx) =>
      setGymEquipment(
        ctx,
        profile.id,
        new Map(catalog.equipment.filter(owned).map((item) => [item.id, stored(item, chosen)])),
      ),
    );

  const toggle = (item: Equipment) =>
    save((candidate) => gym.equipment.has(candidate.code) !== (candidate.id === item.id));

  const applyPreset = (location: LocationType | null) => {
    const preset = location ? presetSelection(catalog, location) : new Map<string, null>();
    save((item) => preset.has(item.id));
  };

  const rename = (text: string) => {
    setName(text);
    if (text.trim()) mutate((ctx) => updateGymProfile(ctx, profile.id, { name: text }));
  };

  return (
    <Screen>
      <Panel title={t('stitch.nameAndType')}>
        <TextField label={t('gym.nameLabel')} value={name} onChangeText={rename} maxLength={80} />
        <View style={styles.chips}>
          {LOCATION_TYPES.map((location) => (
            <Chip
              key={location}
              label={t(`gym.location.${location}`)}
              selected={profile.location_type === location}
              onPress={() =>
                mutate((ctx) => updateGymProfile(ctx, profile.id, { location_type: location }))
              }
            />
          ))}
        </View>
      {profile.is_default ? (
        <ThemedText type="small" themeColor="textSecondary">
          {t('gym.isDefault')}
        </ThemedText>
      ) : (
        <Button
          variant="secondary"
          title={t('gym.makeDefault')}
          onPress={() => mutate((ctx) => setDefaultGym(ctx, profile.id))}
        />
      )}
      </Panel>

      <Panel title={t('gym.steps')}>
        {(['dumbbells', 'plates', 'stack'] as const).map((group) => {
          const current = steps[group];
          const options = STEP_OPTIONS[units][group].map((option) => fromUnits(option, units));
          const lower = options.findLast((value) => value < current && !same(value, current));
          const higher = options.find((value) => value > current && !same(value, current));
          const adjust = (value: number | undefined) => {
            if (value !== undefined) save((item) => gym.equipment.has(item.code), { ...steps, [group]: value });
          };
          return <View key={group} style={styles.step}>
            <View style={styles.stepRow}>
              <ThemedText style={styles.stepName}>{t(STEP_TITLES[group])}</ThemedText>
              <StepButton icon="remove" label={`${t(STEP_TITLES[group])} −`} disabled={lower === undefined} onPress={() => adjust(lower)} />
              <ThemedText type="smallBold">{weight(current)}</ThemedText>
              <StepButton icon="add" label={`${t(STEP_TITLES[group])} +`} disabled={higher === undefined} onPress={() => adjust(higher)} />
            </View>
            {group === 'plates' && (
              <ThemedText type="small" themeColor="textSecondary">
                {t(units === 'lb' ? 'gym.stepPlatesHintLb' : 'gym.stepPlatesHint')}
              </ThemedText>
            )}
          </View>;
        })}
      </Panel>

      <Panel title={t('gym.presets')}>
        <View style={styles.chips}>
          <Button variant="secondary" title={t('gym.presetFull')} onPress={() => applyPreset('gym')} />
          <Button variant="secondary" title={t('gym.presetHome')} onPress={() => applyPreset('home')} />
          <Button variant="secondary" title={t('gym.presetNone')} onPress={() => applyPreset(null)} />
        </View>
      </Panel>

      {EQUIPMENT_CATEGORIES.map((category) => {
        const items = catalog.equipment.filter((item) => item.category === category);
        if (items.length === 0) return null;
        return (
          <Panel key={category} title={t(`gym.category.${category}`)}>
            <View style={styles.chips}>
              {items.map((item) => {
                const owned = gym.equipment.has(item.code);
                return (
                  <Chip
                    key={item.id}
                    label={item.name[locale]}
                    selected={owned}
                    onCard
                    onPress={() => toggle(item)}
                  />
                );
              })}
            </View>
          </Panel>
        );
      })}

      {!isOnly && (
        <ConfirmButton
          title={t('gym.delete')}
          onConfirm={() => {
            mutate((ctx) => deleteGymProfile(ctx, profile.id));
            router.back();
          }}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  step: {
    gap: Spacing.two,
    marginBottom: Spacing.two,
  },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  stepName: { flex: 1, flexShrink: 1, minWidth: 0 },
});
