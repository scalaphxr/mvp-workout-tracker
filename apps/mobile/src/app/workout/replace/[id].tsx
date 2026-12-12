import { AppIcon as Ionicons } from '@/components/app-icon';
import { rankAlternatives } from '@mvp/domain';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { EmptyState } from '@/components/empty-state';
import { ExerciseBrowser } from '@/components/exercise-browser';
import { ThemedText } from '@/components/themed-text';
import { Layout, Radius, Spacing } from '@/constants/theme';
import { activeSession, getSession, replaceWorkoutExercise } from '@/data/sessions';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { useCatalog } from '@/lib/catalog';
import { haptic } from '@/lib/feedback';
import { mutate, useLocal } from '@/lib/local';
import { useWorkoutExerciseFocus } from '@/lib/workout-exercise-focus';

export default function WorkoutReplacementScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const router = useRouter();
  const { catalog, exerciseById } = useCatalog();
  const [onlyAlternatives, setOnlyAlternatives] = useState(false);
  const row = useLocal((ctx) => {
    const session = activeSession(ctx);
    return session && getSession(ctx, session.id)?.exercises
      .find((entry) => entry.exercise.id === id)?.exercise;
  }, [id]);
  const exerciseId = row?.exercise_id;
  const exercise = exerciseId ? exerciseById.get(exerciseId) : undefined;
  const alternatives = useMemo(() => exercise
    ? rankAlternatives(exercise, catalog.exercises, {
        equipment: new Set(catalog.exercises.flatMap((candidate) => candidate.equipment)),
      }).map((candidate) => candidate.exercise)
    : [], [exercise, catalog]);
  const candidates = useMemo(
    () => catalog.exercises.filter((candidate) => candidate.id !== exerciseId),
    [catalog, exerciseId],
  );

  if (!row) {
    return <EmptyState title={t('workout.notFoundTitle')} text={t('workout.notFoundText')} />;
  }

  return (
    <ExerciseBrowser
      selection={{
        exercises: onlyAlternatives ? alternatives : candidates,
        controls: (
          <View style={styles.controls}>
            <ThemedText type="heading">
              {t('replace.instead', { name: exercise?.translations[locale].name ?? t('program.unknownExercise') })}
            </ThemedText>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: onlyAlternatives }}
              onPress={() => {
                haptic('tap');
                setOnlyAlternatives((checked) => !checked);
              }}
              style={({ pressed }) => [
                styles.checkbox,
                { backgroundColor: onlyAlternatives ? theme.accentSoft : theme.backgroundElement },
                pressed && styles.pressed,
              ]}>
              <Ionicons
                name={onlyAlternatives ? 'checkbox' : 'square-outline'}
                size={21}
                color={onlyAlternatives ? theme.accent : theme.textSecondary}
              />
              <ThemedText type="smallBold" themeColor={onlyAlternatives ? 'accent' : 'text'}>
                {t('workout.onlyAlternatives')}
              </ThemedText>
            </Pressable>
          </View>
        ),
      }}
      onSelect={(candidate) => {
        const replacement = mutate((ctx) => replaceWorkoutExercise(ctx, id, candidate.id, row.updated_at));
        if (replacement) useWorkoutExerciseFocus.getState().set(replacement);
        router.back();
      }}
    />
  );
}

const styles = StyleSheet.create({
  controls: { paddingHorizontal: Layout.gutter, paddingBottom: Spacing.sm, gap: Spacing.sm },
  checkbox: {
    minHeight: 44,
    alignSelf: 'flex-start',
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.control,
  },
  pressed: { opacity: 0.7 },
});
