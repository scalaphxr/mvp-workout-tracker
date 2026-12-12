import { eq, progression_state, session_exercises, session_position_outcomes, set_logs, sql } from '@mvp/db/sqlite';
import { createTestDb } from '@mvp/db/sqlite/testing';
import { uuidv7 } from '@mvp/domain';
import { expect, it } from 'vitest';

import type { DataContext } from './context';
import { addItem, createProgram, getProgramTree } from './programs';
import { finishSession, getSession, logSet, removeWorkoutExercise, replaceWorkoutExercise, startSession } from './sessions';
import { getSyncState, markPushed, pendingChanges, runSync, setSyncState, wipeLocalData } from './sync';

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
  return { ctx, program, day, items };
}

it('persists explicit outcomes at finish, preserving split sets and progression behavior', async () => {
  const { ctx, program, day, items } = await setup();
  const session = startSession(ctx, program.id, day.id, { capturePositionOutcomes: true });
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
  ]));
  expect(snapshots.every((row) => row.session_id === session.id)).toBe(true);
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
  expect(ctx.db.select().from(session_position_outcomes).all()).toEqual([outcome]);
  expect(pendingChanges(ctx).sent).toEqual([]);
  ctx.db.run(sql`pragma foreign_keys = off`);
  wipeLocalData(ctx);
  expect(ctx.db.select().from(session_position_outcomes).all()).toEqual([]);
  expect(getSyncState(ctx, 'pull_cursor_with_position_outcomes')).toBeNull();
});

it('does not infer outcomes for workouts without a captured roster', async () => {
  const { ctx, program, day } = await setup();
  const session = startSession(ctx, program.id, day.id);
  finishSession(ctx, session.id, () => null, { smart: false });
  expect(getSession(ctx, session.id)?.session.status).toBe('finished');
  expect(ctx.db.select().from(session_position_outcomes).all()).toEqual([]);
});
