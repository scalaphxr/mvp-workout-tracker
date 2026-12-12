import {
  eq, outbox, program_days, program_items, programs, session_exercises, session_position_outcomes, sessions, set_logs,
} from '@mvp/db/sqlite';
import { createTestDb } from '@mvp/db/sqlite/testing';
import { uuidv7 } from '@mvp/domain';
import { expect, it } from 'vitest';

import type { DataContext } from './context';
import { deleteWorkout } from './history';
import { getProgramPositionSuggestion } from './program-position-suggestion';
import { addDay, addItem, createProgram, getProgramTree, renameDay, replaceExercise } from './programs';
import {
  abandonSession, finishSession, getSession, logSet, removeWorkoutExercise, replaceWorkoutExercise,
  startFreeSession, startSession,
} from './sessions';
import { discardWorkoutRoster } from './workout-outcomes';

const params = { sets: 3, rep_min: 8, rep_max: 10, rest_sec: 60, target_rir: null };

async function setup() {
  let tick = Date.UTC(2026, 0, 1);
  const ctx: DataContext = {
    db: await createTestDb(),
    now: () => new Date(++tick).toISOString(),
    newId: () => uuidv7(++tick, new Uint8Array(10)),
  };
  const program = createProgram(ctx, { title: 'Program', firstDayTitle: 'Day one' });
  const day = getProgramTree(ctx, program.id)!.days[0]!;
  const item = addItem(ctx, day.id, ctx.newId(), params);
  const start = () => startSession(ctx, program.id, day.id);
  const finish = (id: string) => finishSession(ctx, id, () => null, { smart: false });
  const entry = (sessionId: string) => getSession(ctx, sessionId)!.exercises.find(
    ({ exercise }) => exercise.program_item_id === item.id,
  )!.exercise;
  const skip = () => {
    const { id } = start();
    finish(id);
    return id;
  };
  const suggest = () => getProgramPositionSuggestion(ctx, item.id);
  return { ctx, program, day, item, start, finish, entry, skip, suggest };
}

it('suggests the same replacement after three appearances, without writing or conflating slots', async () => {
  const { ctx, day, item, start, finish, entry, suggest } = await setup();
  const duplicate = addItem(ctx, day.id, item.exercise_id, params);
  const replacementId = ctx.newId();
  for (let count = 1; count <= 3; count++) {
    const { id } = start();
    const exercise = entry(id);
    if (count === 3) {
      const warmup = logSet(ctx, exercise.id, { weight_kg: 20, reps: 8 });
      ctx.db.update(set_logs).set({ is_warmup: true }).where(eq(set_logs.id, warmup.id)).run();
    }
    const newRowId = replaceWorkoutExercise(ctx, exercise.id, replacementId, exercise.updated_at);
    expect(newRowId).not.toBeNull();
    if (count === 3) expect(newRowId).not.toBe(exercise.id);
    else expect(newRowId).toBe(exercise.id);
    finish(id);
    if (count < 3) expect(suggest()).toBeNull();
  }
  const queued = ctx.db.select().from(outbox).all();
  const plan = ctx.db.select().from(program_items).all();
  expect(suggest()).toEqual({ kind: 'replace', replacementId });
  expect(getProgramPositionSuggestion(ctx, duplicate.id)).toEqual({ kind: 'review' });
  expect(ctx.db.select().from(outbox).all()).toEqual(queued);
  expect(ctx.db.select().from(program_items).all()).toEqual(plan);
});

it('reviews mixed changes, but a work set before a split resets the streak', async () => {
  const { ctx, start, finish, entry, skip, suggest } = await setup();
  const remove = () => {
    const { id } = start();
    expect(removeWorkoutExercise(ctx, entry(id).id)).toBe(true);
    finish(id);
  };
  const replace = (work: boolean) => {
    const { id } = start();
    const exercise = entry(id);
    if (work) logSet(ctx, exercise.id, { weight_kg: 50, reps: 8 });
    expect(replaceWorkoutExercise(ctx, exercise.id, ctx.newId(), exercise.updated_at)).not.toBeNull();
    finish(id);
  };
  skip(); remove(); replace(false);
  expect(suggest()).toEqual({ kind: 'review' });
  replace(true);
  skip(); remove();
  expect(suggest()).toBeNull();
  replace(false);
  expect(suggest()).toEqual({ kind: 'review' });
});

it.each(['legacy', 'legacy revision', 'unknown', 'deleted snapshot', 'missing lineage', 'wrong exercise', 'post-finish edit'])(
  'breaks the streak on %s and recovers after three new recorded appearances', async (gap) => {
    const { ctx, start, finish, entry, skip, suggest } = await setup();
    skip(); skip(); skip();
    expect(suggest()).toEqual({ kind: 'review' });
    const { id } = start();
    const exercise = entry(id);
    const row = eq(session_exercises.id, exercise.id);
    if (gap === 'legacy') discardWorkoutRoster(ctx, id);
    if (gap === 'unknown') ctx.db.update(session_exercises).set({ program_item_id: null }).where(row).run();
    finish(id);
    if (gap === 'legacy revision') {
      ctx.db.update(session_position_outcomes).set({ slot_revision: null })
        .where(eq(session_position_outcomes.session_id, id)).run();
    }
    if (gap === 'deleted snapshot') {
      ctx.db.update(session_position_outcomes).set({ deleted_at: ctx.now() })
        .where(eq(session_position_outcomes.session_id, id)).run();
    }
    if (gap === 'missing lineage') ctx.db.delete(session_exercises).where(row).run();
    if (gap === 'wrong exercise') ctx.db.update(session_exercises).set({ exercise_id: ctx.newId() }).where(row).run();
    if (gap === 'post-finish edit') ctx.db.update(session_exercises).set({ updated_at: ctx.now() }).where(row).run();
    expect(suggest()).toBeNull();
    skip(); skip();
    expect(suggest()).toBeNull();
    skip();
    expect(suggest()).toEqual({ kind: 'review' });
  },
);

it('scopes regular slots to their own day and shared slots across regular days of their own program', async () => {
  const { ctx, program, item, start, finish, skip, suggest } = await setup();
  const otherDay = addDay(ctx, program.id, 'Day two', 'regular');
  addItem(ctx, otherDay.id, item.exercise_id, params);
  const shared = addDay(ctx, program.id, 'Every session', 'every_session');
  const sharedItem = addItem(ctx, shared.id, item.exercise_id, params);
  const suggestShared = () => getProgramPositionSuggestion(ctx, sharedItem.id);
  const otherProgram = createProgram(ctx, { title: 'Other program', firstDayTitle: 'Another day' });
  const foreignDay = getProgramTree(ctx, otherProgram.id)!.days[0]!;
  addItem(ctx, foreignDay.id, item.exercise_id, params);

  skip();
  finish(startSession(ctx, program.id, otherDay.id).id);
  finish(startSession(ctx, otherProgram.id, foreignDay.id).id);
  expect(suggestShared()).toBeNull();
  skip();
  expect(suggestShared()).toEqual({ kind: 'review' });
  expect(suggest()).toBeNull();

  const removed = skip();
  deleteWorkout(ctx, removed);
  expect(suggest()).toBeNull();
  skip();
  finish(startFreeSession(ctx).id);
  abandonSession(ctx, start().id);
  const unfinished = start();
  expect(suggest()).toEqual({ kind: 'review' });
  // Even an inconsistent finished status without a completion time is not a finished appearance.
  ctx.db.update(sessions).set({ status: 'finished' }).where(eq(sessions.id, unfinished.id)).run();
  expect(suggest()).toEqual({ kind: 'review' });
  expect(suggestShared()).toEqual({ kind: 'review' });
});

it('requires a new streak after permanent replacements, including a reversion and a workout spanning the edit', async () => {
  const { ctx, item, start, finish, skip, suggest } = await setup();
  skip(); skip(); skip();
  expect(suggest()).toEqual({ kind: 'review' });
  const inFlight = start();
  const workoutClock = ctx.now;
  // The editing device's clock is behind the workout device's. B and the reversion share a tick.
  ctx.now = () => item.updated_at;
  replaceExercise(ctx, item.id, ctx.newId());
  expect(suggest()).toBeNull();
  replaceExercise(ctx, item.id, item.exercise_id);
  expect(suggest()).toBeNull();
  ctx.now = workoutClock;
  finish(inFlight.id);
  const snapshots = ctx.db.select().from(session_position_outcomes).all();
  expect(snapshots).toHaveLength(4);
  expect(snapshots.find(({ session_id }) => session_id === inFlight.id)?.slot_revision).toBe(snapshots[0]?.slot_revision);
  skip(); skip();
  expect(suggest()).toBeNull();
  skip();
  expect(suggest()).toEqual({ kind: 'review' });
});

it('binds to the owning day version even when the workout clock is behind the plan clock', async () => {
  const { ctx, day, skip, suggest } = await setup();
  // The newer day was edited on a fast device but has already reached the workout device.
  const workoutClock = ctx.now;
  const planTime = '2040-01-01T00:00:00.000Z';
  ctx.now = () => planTime;
  renameDay(ctx, day.id, 'Renamed');
  ctx.now = workoutClock;
  const ids = [skip(), skip()];
  expect(suggest()).toBeNull();
  ids.push(skip());
  expect(ctx.db.select().from(sessions).all().filter(({ id }) => ids.includes(id))
    .every(({ started_at }) => started_at < planTime)).toBe(true);
  expect(suggest()).toEqual({ kind: 'review' });
  renameDay(ctx, day.id, day.title);
  expect(suggest()).toBeNull();
});

it('does not reuse regular-day appearances when a slot is rebased to every session', async () => {
  const { ctx, program, item, skip, suggest } = await setup();
  const shared = addDay(ctx, program.id, 'Every session', 'every_session');
  skip(); skip(); skip();
  expect(suggest()).toEqual({ kind: 'review' });
  ctx.db.update(program_items).set({ program_day_id: shared.id, updated_at: ctx.now() })
    .where(eq(program_items.id, item.id)).run();
  skip(); skip();
  expect(suggest()).toBeNull();
  skip();
  expect(suggest()).toEqual({ kind: 'review' });
});

it.each(['item', 'day', 'program'])(
  'does not return a suggestion when its %s is deleted', async (kind) => {
    const { ctx, program, day, item, skip, suggest } = await setup();
    skip(); skip(); skip();
    expect(suggest()).toEqual({ kind: 'review' });
    const gone = { deleted_at: ctx.now() };
    if (kind === 'item') ctx.db.update(program_items).set(gone).where(eq(program_items.id, item.id)).run();
    if (kind === 'day') ctx.db.update(program_days).set(gone).where(eq(program_days.id, day.id)).run();
    if (kind === 'program') ctx.db.update(programs).set(gone).where(eq(programs.id, program.id)).run();
    expect(suggest()).toBeNull();
  },
);
