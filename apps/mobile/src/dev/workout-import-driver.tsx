import { useEffect } from 'react';

import { importWorkoutLog } from '@/data/workout-log';
import { useCatalog } from '@/lib/catalog';
import { mutate } from '@/lib/local';
import { settingsStorage } from '@/lib/storage';
import { syncNow } from '@/lib/sync';

import { fullbodyAesthetics } from './fullbody-aesthetics';

const importKey = 'dev.numbers.fullbody-aesthetics-6.imported';
const log = { ...fullbodyAesthetics, weights: [] };

/** Apply the requested spreadsheet import once on the current Expo Go installation. */
export function WorkoutImportDriver() {
  const catalogVersion = useCatalog((state) => state.catalog.version);

  useEffect(() => {
    if (settingsStorage.get(importKey)) return;
    let cancelled = false;

    void syncNow().then(() => {
      if (cancelled || settingsStorage.get(importKey)) return;
      const { catalog, exerciseById } = useCatalog.getState();
      const result = mutate((ctx) =>
        importWorkoutLog(ctx, log, catalog.exercises, (id) => {
          const exercise = exerciseById.get(id);
          return exercise
            ? { step_kg: null, progresses: ['weight_reps', 'reps'].includes(exercise.tracking) }
            : null;
        }),
      );
      settingsStorage.set(importKey, '1');
      console.info(`[Workout import] added ${result.workouts}, skipped ${result.skippedWorkouts}`);
      if (result.workouts) void syncNow();
    }).catch((error: unknown) => console.error('[Workout import]', error));

    return () => { cancelled = true; };
  }, [catalogVersion]);

  return null;
}
