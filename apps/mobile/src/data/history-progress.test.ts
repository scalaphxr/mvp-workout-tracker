import { createTestDb } from '@mvp/db/sqlite/testing';
import { epley, uuidv7 } from '@mvp/domain';
import { expect, it } from 'vitest';

import type { DataContext } from './context';
import { exerciseProgress } from './history';
import { addFreeExercise, finishSession, logSet, startFreeSession } from './sessions';

it('carries the logged set behind each e1RM and prefers the heavier set on exact ties', async () => {
  let time = Date.UTC(2026, 0, 1);
  let ids = 0;
  const ctx: DataContext = {
    db: await createTestDb(),
    now: () => new Date(time).toISOString(),
    newId: () => uuidv7(time + ++ids, new Uint8Array(10)),
  };
  const exerciseId = ctx.newId();
  const workout = (sets: { weight_kg: number; reps: number; is_warmup?: boolean }[]) => {
    const session = startFreeSession(ctx);
    const exercise = addFreeExercise(ctx, session.id, exerciseId);
    for (const set of sets) logSet(ctx, exercise.id, set);
    finishSession(ctx, session.id, () => null, { smart: false });
    time += 86_400_000;
  };

  const lighter = { weight_kg: 60, reps: 15 };
  const heavier = { weight_kg: 75, reps: 6 };
  const best = { weight_kg: 80, reps: 10 };
  workout([lighter, heavier]);
  workout([heavier, lighter]);
  workout([{ weight_kg: 100, reps: 1 }, best, { weight_kg: 200, reps: 5, is_warmup: true }]);

  expect(exerciseProgress(ctx, exerciseId)).toEqual([
    { date: '2026-01-01T00:00:00.000Z', weight_kg: 75, e1rm: 90, e1rm_set: heavier, volume_kg: 1350, ten_rep_weight_kg: 60 },
    { date: '2026-01-02T00:00:00.000Z', weight_kg: 75, e1rm: 90, e1rm_set: heavier, volume_kg: 1350, ten_rep_weight_kg: 60 },
    { date: '2026-01-03T00:00:00.000Z', weight_kg: 100, e1rm: epley(80, 10), e1rm_set: best, volume_kg: 900, ten_rep_weight_kg: 80 },
  ]);
});
