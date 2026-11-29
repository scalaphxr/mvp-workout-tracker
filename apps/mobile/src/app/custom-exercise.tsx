import {
  EXERCISE_KINDS,
  LEVELS,
  MECHANICS,
  MOVEMENT_PATTERNS,
  type CustomExerciseDefinition,
  type ExerciseKind,
  type MovementPattern,
} from '@mvp/schemas';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { ThemedText } from '@/components/themed-text';
import { Panel, Screen, ScreenActions, TextField } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { createCustomExercise, listCustomExercises } from '@/data/custom-exercises';
import { useLocale } from '@/hooks/use-locale';
import { setCustomExercises, useCatalog } from '@/lib/catalog';
import { useLibraryFilters } from '@/lib/library-filters';
import { mutate } from '@/lib/local';
import { syncNow } from '@/lib/sync';

const TRACKING = {
  strength: 'weight_reps',
  bodyweight: 'reps',
  cardio: 'distance_time',
  timed: 'time',
  stretch: 'time',
} as const;

const STRENGTH_PATTERNS = MOVEMENT_PATTERNS.filter((pattern) => pattern !== 'cardio' && pattern !== 'mobility');

function toggle(values: string[], value: string, limit: number) {
  if (values.includes(value)) return values.filter((other) => other !== value);
  return values.length < limit ? [...values, value] : values;
}

export default function CustomExerciseScreen() {
  const { picker } = useLocalSearchParams<{ picker?: string }>();
  const { t } = useTranslation();
  const locale = useLocale();
  const router = useRouter();
  const { catalog } = useCatalog();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [technique, setTechnique] = useState('');
  const [kind, setKind] = useState<ExerciseKind>('strength');
  const [pattern, setPattern] = useState<MovementPattern | null>(null);
  const [level, setLevel] = useState<CustomExerciseDefinition['level']>('beginner');
  const [mechanics, setMechanics] = useState<CustomExerciseDefinition['mechanics']>('compound');
  const [muscles, setMuscles] = useState<string[]>([]);
  const [equipment, setEquipment] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const movement = kind === 'cardio' ? 'cardio' : kind === 'stretch' ? 'mobility' : pattern;
  const canSave = !!movement && muscles.length > 0 && [name, description, technique].every((value) => value.trim() !== '');

  function save() {
    if (!canSave || !movement) return;
    try {
      const row = mutate((ctx) => {
        const exercise = createCustomExercise(ctx, {
          name, description, technique, kind, tracking: TRACKING[kind],
          movement_pattern: movement, mechanics, level, primary_muscles: muscles, equipment,
        });
        setCustomExercises(listCustomExercises(ctx));
        return exercise;
      });
      void syncNow();
      if (picker === '1' && router.canGoBack()) {
        const filters = useLibraryFilters.getState();
        filters.reset();
        filters.setQuery(row.definition.name);
        router.back();
      } else {
        router.replace({ pathname: '/exercise/[id]', params: { id: row.id } });
      }
    } catch {
      setFailed(true);
    }
  }

  return (
    <Screen footer={<ScreenActions>
      <Button title={t('customExercise.create')} disabled={!canSave} onPress={save} />
    </ScreenActions>}>
      <Panel title={t('customExercise.title')}>
        <TextField label={t('customExercise.name')} placeholder={t('customExercise.name')} value={name}
          maxLength={80} onChangeText={setName} />
        <TextField label={t('customExercise.description')} placeholder={t('customExercise.description')}
          value={description} multiline maxLength={1000} onChangeText={setDescription} style={styles.multiline} />
        <TextField label={t('exercise.technique')} placeholder={t('exercise.technique')} value={technique}
          multiline maxLength={1000} onChangeText={setTechnique} style={styles.multiline} />
      </Panel>
      <Panel title={t('customExercise.kind')}>
        <View style={styles.chips}>
          {EXERCISE_KINDS.map((key) => (
            <Chip key={key} label={t(`kind.${key}`)} selected={kind === key} onPress={() => setKind(key)} onCard />
          ))}
        </View>
      </Panel>
      {kind !== 'stretch' && kind !== 'cardio' && (
        <Panel title={t('customExercise.pattern')}>
          <View style={styles.chips}>
            {STRENGTH_PATTERNS.map((key) => (
              <Chip key={key} label={t(`customExercise.patterns.${key}`)} selected={pattern === key}
                onPress={() => setPattern(key)} onCard />
            ))}
          </View>
        </Panel>
      )}
      <Panel title={t('exercise.primaryMuscles')}>
        <View style={styles.chips}>
          {catalog.muscles.map((muscle) => (
            <Chip key={muscle.code} label={muscle.name[locale]} selected={muscles.includes(muscle.code)} onCard
              onPress={() => setMuscles((current) => toggle(current, muscle.code, 8))} />
          ))}
        </View>
      </Panel>
      <Panel title={t('exercise.equipment')}>
        <View style={styles.chips}>
          {catalog.equipment.map((item) => (
            <Chip key={item.code} label={item.name[locale]} selected={equipment.includes(item.code)} onCard
              onPress={() => setEquipment((current) => toggle(current, item.code, 16))} />
          ))}
        </View>
      </Panel>
      <Panel title={t('filters.level')}>
        <View style={styles.chips}>
          {LEVELS.map((key) => <Chip key={key} label={t(`level.${key}`)} onCard selected={level === key}
            onPress={() => setLevel(key)} />)}
        </View>
      </Panel>
      {kind === 'strength' && <Panel title={t('customExercise.mechanics')}>
        <View style={styles.chips}>
          {MECHANICS.map((key) => <Chip key={key} label={t(`mechanics.${key}`)} onCard
            selected={mechanics === key} onPress={() => setMechanics(key)} />)}
        </View>
      </Panel>}
      {failed && <ThemedText themeColor="danger" accessibilityRole="alert">{t('customExercise.failed')}</ThemedText>}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  multiline: { minHeight: 88, paddingVertical: Spacing.two, textAlignVertical: 'top' },
});
