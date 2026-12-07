import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet } from 'react-native';

import { Typography } from '@/constants/theme';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Screen } from '@/components/ui';
import type { WorkoutLogImport } from '@/data/workout-log';
import { importWorkoutLog } from '@/data/workout-log';
import { fullbodyAesthetics } from '@/dev/fullbody-aesthetics';
import { useCatalog } from '@/lib/catalog';
import { mutate } from '@/lib/local';
import { syncNow } from '@/lib/sync';
import { useExerciseFacts } from '@/lib/workout';

const log = { ...fullbodyAesthetics, weights: [] };
const setCount = log.workouts.reduce(
  (sum, workout) => sum + workout.exercises.reduce((n, exercise) => n + exercise.sets.length, 0),
  0,
);

/**
 * Development only: imports the completed workouts in «Фулбоди_эстетика_6.numbers».
 */
export default function DevImportScreen() {
  const router = useRouter();
  const { catalog } = useCatalog();
  const facts = useExerciseFacts();
  const [result, setResult] = useState<WorkoutLogImport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  if (!__DEV__) return <Redirect href="/(tabs)" />;

  const load = async () => {
    setImporting(true);
    try {
      await syncNow();
      const done = mutate((ctx) => importWorkoutLog(ctx, log, catalog.exercises, facts));
      setResult(done);
      setError(null);
      void syncNow();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setImporting(false);
    }
  };

  return (
    <Screen>
      <ThemedText style={styles.title}>{log.program.title}</ThemedText>
      <ThemedText themeColor="textSecondary">
        Из таблицы «Фулбоди_эстетика_6.numbers» — {log.workouts.length} тренировок
        ({setCount} подходов) с 26 октября по 19 ноября. Совпадения в истории будут пропущены.
      </ThemedText>

      {result ? (
        <>
          <ThemedText testID="dev-import-done" style={styles.done}>
            Добавлено тренировок — {result.workouts}. Подходов — {result.sets}.
            Пропущено совпадений — {result.skippedWorkouts}.
          </ThemedText>
          <Button
            title="Открыть программу"
            onPress={() => router.replace({ pathname: '/program/[id]', params: { id: result.program.id } })}
          />
          <Button title="На главный экран" variant="secondary" onPress={() => router.replace('/(tabs)')} />
        </>
      ) : (
        <Button
          testID="dev-import-load"
          title={importing ? 'Сверяем историю…' : 'Добавить недостающие тренировки'}
          disabled={importing}
          onPress={load}
        />
      )}
      {error && <ThemedText themeColor="danger">{error}</ThemedText>}
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { ...Typography.title, fontWeight: '700' },
  done: { fontWeight: '600' },
});
