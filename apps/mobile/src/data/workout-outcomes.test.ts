import { eq, progression_state, session_exercises, session_position_outcomes, set_logs, sql } from '@mvp/db/sqlite';
import { createTestDb } from '@mvp/db/sqlite/testing';
import { uuidv7 } from '@mvp/domain';
import { expect, it } from 'vitest';

import type { DataContext } from './context';
import { addDay, addItem, createProgram, getProgramTree } from './programs';
import {
  abandonSession, addFreeExercise, finishSession, getSession, logSet,
  removeWorkoutExercise, replaceWorkoutExercise, startFreeSession, startSession,
} from './sessions';
import { getSyncState, markPushed, pendingChanges, runSync, setSyncState, wipeLocalData } from './sync';
import { discardWorkoutRoster } from './workout-outcomes';

async function setup() {
  let tick = Date.UTC(2026, 0, 1);
  const ctx: DataContext = {
    db: await createTestDb(),
    now: () => new Date(++tick).toISOString(),
    newId: () => uuidv7(++tick, new Uint8Array(10)),
  };
  const program = createProgram(ctx, { title: 'Program', firstDayTitle: 'Day' });
  const day = getProgramTree(ctx, program.id)!.days[0]!;
  const params = { sets: 3, rep_min: 8, rep_max: 10, rest_sec: 60, target_rir: null };
  // Repeated exercise IDs must not conflate distinct program positions.
  const exerciseId = ctx.newId();
  const items = Array.from({ length: 5 }, () => addItem(ctx, day.id, exerciseId, params));
  return { ctx, program, day, items, params };
}

it('captures ordinary planned workouts and persists outcomes for the starting roster at finish', async () => {
  const { ctx, program, day, items, params } = await setup();
  const shared = addDay(ctx, program.id, 'Every workout', 'every_session');
  const sharedItem = addItem(ctx, shared.id, ctx.newId(), params);
  const session = startSession(ctx, program.id, day.id);
  const entries = getSession(ctx, session.id)!.exercises.map(({ exercise }) => exercise);
  const split = entries[0]!;
  const work = logSet(ctx, split.id, { weight_kg: 80, reps: 10 });
  const replacementId = ctx.newId();
  const replacement = replaceWorkoutExercise(ctx, split.id, replacementId, split.updated_at)!;
  expect(replacement).not.toBe(split.id);
  logSet(ctx, replacement, { weight_kg: 20, reps: 8 });

  const replaced = getSession(ctx, session.id)!.exercises.find(({ exercise }) => exercise.id === entries[1]!.id)!.exercise;
  const warmup = logSet(ctx, replaced.id, { weight_kg: 40, reps: 10 });
  ctx.db.update(set_logs).set({ is_warmup: true }).where(eq(set_logs.id, warmup.id)).run();
  expect(replaceWorkoutExercise(ctx, replaced.id, replacementId, replaced.updated_at)).not.toBeNull();
  expect(removeWorkoutExercise(ctx, entries[2]!.id)).toBe(true);
  addFreeExercise(ctx, session.id, ctx.newId());
  expect(new Map(getProgramTree(ctx, program.id)?.items.map(({ id, exercise_id }) => [id, exercise_id])))
    .toEqual(new Map([...items, sharedItem].map(({ id, exercise_id }) => [id, exercise_id])));
  addItem(ctx, day.id, ctx.newId(), params); // A later plan edit is not part of this workout.
  expect(startSession(ctx, program.id, day.id).id).toBe(session.id);
  // Emulate an unobserved lineage change; it must not be interpreted as a skip.
  ctx.db.update(session_exercises).set({ program_item_id: null }).where(eq(session_exercises.id, entries[4]!.id)).run();
  expect(ctx.db.select().from(session_position_outcomes).all()).toEqual([]);

  const finish = () => finishSession(ctx, session.id, () => ({ step_kg: 2.5, progresses: true }), { smart: false });
  ctx.db.run(sql`create trigger block_outcome before insert on session_position_outcomes begin select raise(abort, 'test rollback'); end`);
  expect(finish).toThrow();
  expect(getSession(ctx, session.id)?.session.status).toBe('active');
  expect(ctx.db.select().from(session_position_outcomes).all()).toEqual([]);
  ctx.db.run(sql`drop trigger block_outcome`);
  finish();
  const snapshots = ctx.db.select().from(session_position_outcomes).all();
  expect(new Map(snapshots.map((row) => [row.program_item_id, [row.outcome, row.replacement_exercise_id]]))).toEqual(new Map([
    [items[0]!.id, ['performed', null]], [items[1]!.id, ['replaced', replacementId]],
    [items[2]!.id, ['removed', null]], [items[3]!.id, ['skipped', null]], [items[4]!.id, ['unknown', null]],
    [sharedItem.id, ['skipped', null]],
  ]));
  expect(snapshots.every((row) => row.session_id === session.id && row.slot_revision !== null)).toBe(true);
  expect(getSession(ctx, session.id)?.exercises.find(({ exercise }) => exercise.id === split.id)?.sets).toEqual([work]);
  expect(ctx.db.select().from(progression_state).all()).toEqual([]);
  finish();
  expect(ctx.db.select().from(session_position_outcomes).all()).toEqual(snapshots);

  const { sent } = pendingChanges(ctx);
  expect(sent.findIndex((entry) => entry.table === 'sessions')).toBeLessThan(
    sent.findIndex((entry) => entry.table === 'session_position_outcomes'),
  );
  const id = snapshots[0]!.id;
  markPushed(ctx, sent, { accepted: sent.filter((entry) => entry.id !== id).map((entry) => entry.id),
    rejected: [{ id, code: 'unknown_table' }], cursor: '0' });
  expect(pendingChanges(ctx).sent.map((entry) => entry.id)).toEqual([id]);
});

it('separates capable and legacy cursors, does not requeue pulls, and explicitly wipes outcomes', async () => {
  const { ctx } = await setup();
  ctx.db.run(sql`pragma foreign_keys = on`);
  setSyncState(ctx, 'pull_cursor', '42');
  const sessionId = ctx.newId();
  const itemId = ctx.newId();
  const stamp = ctx.now();
  const stamps = { created_at: stamp, updated_at: stamp, deleted_at: null };
  const outcome = {
    ...stamps, id: ctx.newId(), session_id: sessionId, program_item_id: itemId,
    outcome: 'skipped', replacement_exercise_id: null,
  };
  const push = async () => ({ accepted: pendingChanges(ctx).sent.map(({ id }) => id), rejected: [], cursor: '0' });
  await runSync(ctx, {
    push,
    pull: async (cursor, outcomeCursor) => {
      expect([cursor, outcomeCursor]).toEqual(['42', null]);
      return { changes: [], cursor: '43', has_more: false };
    },
  });
  await runSync(ctx, {
    push,
    pull: async (cursor, outcomeCursor) => {
      expect([cursor, outcomeCursor]).toEqual(['43', null]);
      return { session_position_outcomes: '1', cursor: '4', has_more: false, changes: [
        { table: 'sessions', row: { ...stamps, id: sessionId, status: 'finished', started_at: stamp, finished_at: stamp,
          program_id: ctx.newId(), program_day_id: ctx.newId(), cycle_number: 1, notes: '', wellbeing: null } },
        { table: 'session_position_outcomes', row: outcome },
      ] };
    },
  });
  expect(getSyncState(ctx, 'pull_cursor')).toBe('43');
  expect(getSyncState(ctx, 'pull_cursor_with_position_outcomes')).toBe('4');
  expect(ctx.db.select().from(session_position_outcomes).all()).toEqual([{ ...outcome, slot_revision: null }]);
  expect(pendingChanges(ctx).sent).toEqual([]);
  ctx.db.run(sql`pragma foreign_keys = off`);
  wipeLocalData(ctx);
  expect(ctx.db.select().from(session_position_outcomes).all()).toEqual([]);
  expect(getSyncState(ctx, 'pull_cursor_with_position_outcomes')).toBeNull();
});

it('does not reconstruct a roster when resuming a legacy active workout', async () => {
  const { ctx, program, day } = await setup();
  const session = startSession(ctx, program.id, day.id);
  discardWorkoutRoster(ctx, session.id); // Pre-capture session: workout rows, but no staged roster.
  expect(startSession(ctx, program.id, day.id).id).toBe(session.id);
  finishSession(ctx, session.id, () => null, { smart: false });
  expect(getSession(ctx, session.id)?.session.status).toBe('finished');
  expect(ctx.db.select().from(session_position_outcomes).all()).toEqual([]);
});

it('finishes a pre-revision staged roster without assigning it a revision', async () => {
  const { ctx, program, day, items } = await setup();
  const session = startSession(ctx, program.id, day.id);
  const key = `workout-outcome-lineage:${session.id}`;
  const roster = JSON.parse(getSyncState(ctx, key)!) as { slotRevision?: string }[];
  for (const position of roster) delete position.slotRevision;
  setSyncState(ctx, key, JSON.stringify(roster));
  expect(startSession(ctx, program.id, day.id).id).toBe(session.id);
  finishSession(ctx, session.id, () => null, { smart: false });
  const outcomes = ctx.db.select().from(session_position_outcomes).all();
  expect(outcomes).toHaveLength(items.length);
  expect(outcomes.every(({ slot_revision }) => slot_revision === null)).toBe(true);
});

it('does not stage or persist outcomes for historical planned or free workouts', async () => {
  const { ctx, program, day } = await setup();
  const free = startFreeSession(ctx);
  const freeExercise = addFreeExercise(ctx, free.id, ctx.newId());
  logSet(ctx, freeExercise.id, { weight_kg: 20, reps: 10 });
  // A planned start while a free workout is in progress just returns the existing workout.
  expect(startSession(ctx, program.id, day.id).id).toBe(free.id);
  const historical = startSession(ctx, program.id, day.id, { historical: true });
  for (const session of [historical, free]) {
    expect(getSyncState(ctx, `workout-outcome-lineage:${session.id}`)).toBeNull();
    finishSession(ctx, session.id, () => null, { smart: false, updateProgram: false });
    expect(getSession(ctx, session.id)?.session.status).toBe('finished');
  }
  expect(ctx.db.select().from(session_position_outcomes).all()).toEqual([]);
});

it('discards the roster when cancelling a split workout without persisting or queuing outcomes', async () => {
  const { ctx, program, day } = await setup();
  const session = startSession(ctx, program.id, day.id);
  const { exercise } = getSession(ctx, session.id)!.exercises[0]!;
  logSet(ctx, exercise.id, { weight_kg: 80, reps: 10 });
  const replacement = replaceWorkoutExercise(ctx, exercise.id, ctx.newId(), exercise.updated_at);
  expect(replacement).not.toBeNull();
  expect(replacement).not.toBe(exercise.id);
  const rosterKey = `workout-outcome-lineage:${session.id}`;
  expect(getSyncState(ctx, rosterKey)).not.toBeNull();

  abandonSession(ctx, session.id);
  finishSession(ctx, session.id, () => null, { smart: false });
  expect(getSession(ctx, session.id)?.session.status).toBe('abandoned');
  expect(getSyncState(ctx, rosterKey)).toBeNull();
  expect(ctx.db.select().from(session_position_outcomes).all()).toEqual([]);
  expect(pendingChanges(ctx).sent.some(({ table }) => table === 'session_position_outcomes')).toBe(false);
});
