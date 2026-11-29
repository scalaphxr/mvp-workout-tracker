import { MUSCLE_CATEGORIES, MUSCLE_CATEGORY_KEYS, rankForMuscle } from '@mvp/domain';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { MuscleMap } from '@/components/muscle-map';
import { ThemedText } from '@/components/themed-text';
import { CardLabel, Panel, Screen, ScreenActions } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { activeSession } from '@/data/sessions';
import { useLocale } from '@/hooks/use-locale';
import { useCatalog } from '@/lib/catalog';
import { useFocusContext, useFocusEdits } from '@/lib/focus-workout';
import { useLocal } from '@/lib/local';

/** Muscles a program can put a focus on: with more, no focus is left. */
const MAX_PROGRAM_MUSCLES = 2;
const GROUPS = [
  ['upperBody', [...MUSCLE_CATEGORIES.chest, ...MUSCLE_CATEGORIES.back, ...MUSCLE_CATEGORIES.shoulders, ...MUSCLE_CATEGORIES.arms]],
  ['lowerBody', MUSCLE_CATEGORIES.legs],
  ['coreBody', MUSCLE_CATEGORIES.core],
] as const;

/** The muscles to work on, then a workout for now or a program. */
export default function FocusScreen() {
  const { t } = useTranslation();
  const locale = useLocale();
  const router = useRouter();
  const { muscleByCode } = useCatalog();
  const context = useFocusContext();
  const running = useLocal((ctx) => activeSession(ctx) !== null);
  const [picked, setPicked] = useState<string[]>([]);

  const toggle = (code: string) =>
    setPicked(picked.includes(code) ? picked.filter((item) => item !== code) : [...picked, code]);

  const hasMissing = MUSCLE_CATEGORY_KEYS.some((category) =>
    MUSCLE_CATEGORIES[category].some((code) => rankForMuscle(code, context).length === 0),
  );
  const tooMany = picked.length > MAX_PROGRAM_MUSCLES;
  const muscles = picked.join(',');
  const selectedMuscles = picked.flatMap((code) => {
    const muscle = muscleByCode.get(code);
    return muscle ? [muscle] : [];
  });

  return (
    <Screen footer={<ScreenActions>
      <Button title={t('focus.workoutNow')} disabled={picked.length === 0 || running}
        onPress={() => {
          useFocusEdits.getState().reset();
          router.push({ pathname: '/focus/workout', params: { muscles } });
        }} />
      <Button variant="secondary" title={t('focus.program')} disabled={picked.length === 0 || tooMany}
        onPress={() => router.push({ pathname: '/questionnaire', params: { focus: muscles } })} />
    </ScreenActions>}>
      <ThemedText themeColor="textSecondary">{t('focus.intro')}</ThemedText>
      <Panel title={t('stitch.focusSession')}>
        <MuscleMap primary={selectedMuscles} secondary={[]} scale={0.32}
          label={selectedMuscles.map((muscle) => muscle.name[locale]).join(', ') || t('focus.title')} />
        <CardLabel icon="body-outline" title={t('stitch.selectedCount_other', { count: picked.length })} />
        {picked.length > 0 && <Button variant="secondary" title={t('filters.reset')} onPress={() => setPicked([])} />}
      </Panel>

      {GROUPS.map(([group, codes]) => (
        <Panel key={group} title={t(`stitch.${group}`)}>
          <View style={styles.chips}>
            {codes.map((code) => (
              <Chip
                key={code}
                label={muscleByCode.get(code)?.name[locale] ?? code}
                selected={picked.includes(code)}
                disabled={rankForMuscle(code, context).length === 0}
                onPress={() => toggle(code)}
              />
            ))}
          </View>
        </Panel>
      ))}

      {hasMissing && (
        <ThemedText type="small" themeColor="textSecondary">
          {t('focus.noExercises')}
        </ThemedText>
      )}

      <View style={styles.actions}>
        {running && (
          <ThemedText type="small" themeColor="textSecondary">
            {t('focus.running')}
          </ThemedText>
        )}
        {tooMany && (
          <ThemedText type="small" themeColor="textSecondary">
            {t('focus.tooMany', { count: MAX_PROGRAM_MUSCLES })}
          </ThemedText>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  actions: {
    gap: Spacing.two,
  },
});
