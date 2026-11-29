import { rankAlternatives } from '@mvp/domain';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Switch, View } from 'react-native';

import { Button } from '@/components/button';
import { EmptyState } from '@/components/empty-state';
import { ThemedText } from '@/components/themed-text';
import { CardLabel, LinkRow, Panel, Screen, ScreenActions, Section } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { getItem, replaceExerciseWithPlan } from '@/data/programs';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { useCatalog } from '@/lib/catalog';
import { formatItemPlan } from '@/lib/format';
import { useGym } from '@/lib/gym';
import { mutate, useLocal } from '@/lib/local';

/** Replacements for an exercise of a program, picked for the main gym, best first. */
export default function ReplaceExerciseScreen() {
  const { id, exerciseId } = useLocalSearchParams<{ id: string; exerciseId?: string }>();
  const { t } = useTranslation();
  const locale = useLocale();
  const router = useRouter();
  const theme = useTheme();
  const { catalog, exerciseById, muscleByCode } = useCatalog();
  const gym = useGym();
  const item = useLocal((ctx) => getItem(ctx, id), [id]);
  const [selected, setSelected] = useState<string | null>(null);
  const [carry, setCarry] = useState(false);

  const exercise = item && exerciseById.get(item.exercise_id);
  if (!item || !exercise || !gym) {
    return <EmptyState title={t('program.notFoundTitle')} text={t('program.notFoundText')} />;
  }
  const alternatives = rankAlternatives(exercise, catalog.exercises, { equipment: gym.equipment });
  const selectedId = exerciseId || selected;
  const candidate = selectedId ? exerciseById.get(selectedId) : undefined;
  const canConfirm = !!candidate && candidate.id !== exercise.id;
  const comparable = canConfirm && candidate.tracking === exercise.tracking &&
    (candidate.tracking === 'weight_reps' || candidate.tracking === 'reps');

  const fromLibrary = (
    <Button
      variant="secondary"
      title={t('replace.fromLibrary')}
      onPress={() => router.push({ pathname: '/exercise-picker',
        params: { itemId: item.id, confirmReplacement: '1', exclude: exercise.id } })}
    />
  );

  return (
    <Screen footer={<ScreenActions>
      <Button title={t('stitch.confirmReplacement')} disabled={!canConfirm}
        onPress={() => {
          if (!canConfirm) return;
          const ratio = exercise.alternatives.find((alternative) => alternative.slug === candidate.slug)?.weight_ratio ?? 1;
          mutate((ctx) => replaceExerciseWithPlan(ctx, item.id, candidate.id, comparable && carry ? ratio : null));
          router.back();
        }} />
    </ScreenActions>}>
      <Panel title={t('stitch.replacing')}>
        <ThemedText type="heading">{exercise.translations[locale].name}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">{formatItemPlan(t, item, exercise)}</ThemedText>
      </Panel>

      {alternatives.length === 0 ? (
        <Panel>
          <ThemedText type="smallBold">{t('replace.noneTitle')}</ThemedText>
          <ThemedText themeColor="textSecondary">{t('replace.noneText')}</ThemedText>
        </Panel>
      ) : (
        <Section title={t('stitch.recommendations')}>
          <CardLabel icon="business-outline" title={gym.profile.name} />
          {alternatives.map(({ exercise: option }) => (
            <Panel key={option.id}>
              <LinkRow
                icon={option.id === selectedId ? 'checkmark-circle' : 'barbell-outline'}
                selected={option.id === selectedId}
                title={option.translations[locale].name}
                subtitle={option.primary_muscles
                  .map((code) => muscleByCode.get(code)?.name[locale])
                  .join(', ')}
                onPress={() => {
                  if (exerciseId) router.setParams({ exerciseId: '' });
                  setSelected(option.id);
                }}
              />
            </Panel>
          ))}
        </Section>
      )}
      {fromLibrary}
      {canConfirm && !alternatives.some(({ exercise: option }) => option.id === candidate.id) && (
        <Panel><CardLabel icon="checkmark-circle" title={candidate.translations[locale].name} color={theme.accent} /></Panel>
      )}
      {comparable && <Panel>
        <View style={styles.toggle}>
          <ThemedText type="smallBold" style={styles.label}>{t('stitch.carryWorkoutPlan')}</ThemedText>
          <Switch accessibilityLabel={t('stitch.carryWorkoutPlan')} value={carry} onValueChange={setCarry}
            trackColor={{ true: theme.accent }} />
        </View>
        <ThemedText type="small" themeColor="textSecondary">{t('stitch.carryWorkoutPlanHint')}</ThemedText>
      </Panel>}
    </Screen>
  );
}

const styles = StyleSheet.create({
  toggle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  label: { flex: 1 },
});
