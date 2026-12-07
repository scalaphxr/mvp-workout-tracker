import { catalogSeed } from '@mvp/content';
import { progression_state, session_exercises, sessions, set_logs } from '@mvp/db/sqlite';
import { createTestDb } from '@mvp/db/sqlite/testing';
import { setsByMuscleGroup, uuidv7 } from '@mvp/domain';
import { beforeEach, describe, expect, it } from 'vitest';

import { fullbodyAesthetics } from '../dev/fullbody-aesthetics';
import { listWeights } from './body';
import type { DataContext } from './context';
import { listWorkoutTotals, listWorkouts, type WorkoutTotals, workoutTotalsSince, workoutsSince } from './history';
import { getProgramTree, listPrograms } from './programs';
import { activeSession, type ExerciseFacts, getSession, nextWorkout, startSession } from './sessions';
import { at, importWorkoutLog, type WorkoutLog } from './workout-log';

const exercises = catalogSeed.exercises;
const byId = new Map(exercises.map((exercise) => [exercise.id, exercise]));
const bySlug = new Map(exercises.map((exercise) => [exercise.slug, exercise]));
const slugOf = (id: string) => byId.get(id)?.slug;

// What the workout screen tells progression: the step of the item wins over the equipment's.
const facts: ExerciseFacts = (exerciseId) => {
  const exercise = byId.get(exerciseId);
  if (!exercise) return null;
  return { step_kg: null, progresses: exercise.tracking === 'weight_reps' || exercise.tracking === 'reps' };
};

let ctx: DataContext;

beforeEach(async () => {
  let ids = 0;
  ctx = {
    db: await createTestDb(),
    now: () => '2026-11-11T20:00:00.000Z',
    newId: () => uuidv7(Date.UTC(2026, 10, 11) + ++ids, new Uint8Array(10)),
  };
});

const tiny: WorkoutLog = {
  program: {
    title: 'Тест',
    description: '',
    goal: null,
    level: null,
    days_per_week: 2,
    days: [
      {
        title: 'День 1',
        items: [
          { slug: 'barbell-bench-press', sets: 3, rep_min: 8, rep_max: 10, rest_sec: 120, target_rir: 1, increment_kg: 2.5, notes: 'Пауза на груди' },
          { slug: 'dumbbell-hammer-curl', sets: 2, rep_min: 12, rep_max: 15, rest_sec: 0, target_rir: 1, increment_kg: null, notes: '' },
          { slug: 'cable-rope-pushdown', sets: 2, rep_min: 12, rep_max: 15, rest_sec: 60, target_rir: 1, increment_kg: null, notes: '', superset: true },
        ],
      },
      { title: 'День 2', items: [{ slug: 'leg-press', sets: 3, rep_min: 10, rep_max: 12, rest_sec: 150, target_rir: 1, increment_kg: 10, notes: '' }] },
    ],
  },
  workouts: [
    { date: '2026-10-01', notes: 'До программы', exercises: [{ slug: 'barbell-bench-press', sets: at(70, 10, 10, 9) }] },
    { date: '2026-10-03', day: 0, notes: '', exercises: [{ item: 0, sets: at(75, 10, 10, 10) }] },
    { date: '2026-10-05', day: 0, notes: 'Скамья занята', exercises: [{ item: 0, slug: 'incline-dumbbell-press', sets: at(30, 10, 9, 8) }] },
  ],
  weights: [{ date: '2026-10-02', weight_kg: 80.4 }],
};

describe('importing a training log', () => {
  it('saves the program with its steps, notes and supersets', () => {
    const { program } = importWorkoutLog(ctx, tiny, exercises, facts);
    const tree = getProgramTree(ctx, program.id)!;

    expect(tree.days.map((day) => day.title)).toEqual(['День 1', 'День 2']);
    const items = tree.days.map((day) =>
      tree.items
        .filter((item) => item.program_day_id === day.id)
        .map((item) => [slugOf(item.exercise_id), item.increment_kg, item.notes, item.superset_group]),
    );
    expect(items).toEqual([
      [
        ['barbell-bench-press', 2.5, 'Пауза на груди', null],
        ['dumbbell-hammer-curl', null, '', 1],
        ['cable-rope-pushdown', null, '', 1],
      ],
      [['leg-press', 10, '', null]],
    ]);
  });

  it('writes every workout on its own date, a workout before the program without one', () => {
    importWorkoutLog(ctx, tiny, exercises, facts);
    const workouts = listWorkouts(ctx).reverse();

    expect(workouts.map((w) => [w.session.started_at.slice(0, 10), w.dayTitle, w.session.notes])).toEqual([
      ['2026-10-01', '', 'До программы'],
      ['2026-10-03', 'День 1', ''],
      ['2026-10-05', 'День 1', 'Скамья занята'],
    ]);
    for (const { session } of workouts) {
      expect(session.status).toBe('finished');
      expect(session.finished_at! > session.started_at).toBe(true);
    }
    // Sets are done during their workout, not on the day of the import.
    const done = ctx.db.select().from(set_logs).all().map((set) => set.completed_at.slice(0, 10));
    expect(new Set(done)).toEqual(new Set(['2026-10-01', '2026-10-03', '2026-10-05']));
  });

  it('records a replacement for one workout and leaves the plan of the item alone', () => {
    importWorkoutLog(ctx, tiny, exercises, facts);
    const last = listWorkouts(ctx)[0]!;
    const [bench] = getSession(ctx, last.session.id)!.exercises;

    expect(slugOf(bench!.exercise.exercise_id)).toBe('incline-dumbbell-press');
    expect(slugOf(bench!.exercise.substituted_from_id!)).toBe('barbell-bench-press');
    // 75 × 10/10/10 on the 3rd reached the top once; the incline press changed nothing.
    expect(bench!.plan).toMatchObject({ next_weight_kg: 75, reason_code: 'top_once' });
  });

  it('measures progress against the workouts before the program', () => {
    importWorkoutLog(ctx, tiny, exercises, facts);
    const first = listWorkouts(ctx).find((w) => w.session.started_at.startsWith('2026-10-03'))!;
    expect(first.exercises[0]!.records.map((record) => record.kind)).toContain('weight');
  });

  it('saves the morning weights', () => {
    importWorkoutLog(ctx, tiny, exercises, facts);
    expect(listWeights(ctx)).toEqual([{ date: '2026-10-02', weight_kg: 80.4 }]);
  });

  it('skips workouts already in the app even if the exercises are listed in another order', () => {
    const twoExercises = {
      ...tiny,
      workouts: tiny.workouts.map((workout, index) => index === 0 ? {
        ...workout,
        exercises: [...workout.exercises, { slug: 'dumbbell-hammer-curl', sets: at(10, 12, 12) }],
      } : workout),
    };
    const first = importWorkoutLog(ctx, twoExercises, exercises, facts);
    const reordered = {
      ...twoExercises,
      workouts: twoExercises.workouts.map((workout) => ({
        ...workout,
        exercises: [...workout.exercises].reverse(),
      })),
    };
    expect(importWorkoutLog(ctx, reordered, exercises, facts)).toMatchObject({
      program: { id: first.program.id }, workouts: 0, skippedWorkouts: 3, sets: 0, weights: 0,
    });
    expect(listPrograms(ctx)).toHaveLength(1);
    expect(listWorkouts(ctx)).toHaveLength(3);
  });

  it('preserves distinct workouts on the same date', () => {
    importWorkoutLog(ctx, tiny, exercises, facts);
    const other = {
      ...tiny,
      workouts: [{ ...tiny.workouts[0]!, exercises: [{ slug: 'barbell-bench-press', sets: at(70, 10, 10, 10) }] }],
    };
    expect(importWorkoutLog(ctx, other, exercises, facts)).toMatchObject({ workouts: 1, skippedWorkouts: 0 });
    expect(listWorkouts(ctx)).toHaveLength(4);
  });

  it('writes nothing when an exercise is not in the catalog', () => {
    const broken = { ...tiny, workouts: [{ date: '2026-10-01', notes: '', exercises: [{ slug: 'no-such-exercise', sets: at(10, 10) }] }] };
    expect(() => importWorkoutLog(ctx, broken, exercises, facts)).toThrow(/no-such-exercise/);
    expect(listPrograms(ctx)).toEqual([]);
    expect(ctx.db.select().from(sessions).all()).toEqual([]);
  });
});

const earlierLog = {
  ...fullbodyAesthetics,
  workouts: fullbodyAesthetics.workouts.filter((workout) => workout.date <= '2026-11-11'),
};

it('adds just the two new spreadsheet workouts to the earlier import', () => {
  const earlier = importWorkoutLog(ctx, earlierLog, exercises, facts);
  const result = importWorkoutLog(ctx, fullbodyAesthetics, exercises, facts);
  expect(result).toMatchObject({
    program: { id: earlier.program.id }, workouts: 2, skippedWorkouts: 9, sets: 46, weights: 0,
  });
  expect(listWorkouts(ctx)).toHaveLength(11);
});

it('imports historical workouts without touching the workout in progress', () => {
  const { program } = importWorkoutLog(ctx, earlierLog, exercises, facts);
  const today = { ...ctx, now: () => '2026-11-20T12:00:00.000Z' };
  const day = getProgramTree(today, program.id)!.days[0]!;
  const running = startSession(today, program.id, day.id);
  const before = getSession(today, running.id);

  expect(importWorkoutLog(today, fullbodyAesthetics, exercises, facts)).toMatchObject({
    workouts: 2, skippedWorkouts: 9,
  });
  expect(activeSession(today)).toEqual(running);
  expect(getSession(today, running.id)).toEqual(before);
  expect(listWorkouts(today)).toHaveLength(11);
});

it('imports the full spreadsheet on a fresh device and skips it on a second import', () => {
  const source = { ...fullbodyAesthetics, weights: [] };
  expect(importWorkoutLog(ctx, source, exercises, facts)).toMatchObject({
    workouts: 11, skippedWorkouts: 0, sets: 249, weights: 0,
  });
  expect(importWorkoutLog(ctx, source, exercises, facts)).toMatchObject({
    workouts: 0, skippedWorkouts: 11, sets: 0, weights: 0,
  });
  expect(listWorkouts(ctx)).toHaveLength(11);
});

describe('«Фулбоди – эстетика» from the spreadsheet', () => {
  let programId: string;

  beforeEach(() => {
    programId = importWorkoutLog(ctx, earlierLog, exercises, facts).program.id;
  });

  /** The plan of an item: [weight, target reps, why]. */
  const planOf = (day: number, item: number) => {
    const tree = getProgramTree(ctx, programId)!;
    const row = tree.items.filter((i) => i.program_day_id === tree.days[day]!.id)[item]!;
    const plan = ctx.db.select().from(progression_state).all().find((p) => p.program_item_id === row.id);
    return plan ? [plan.next_weight_kg, plan.next_target_reps, plan.reason_code] : null;
  };

  it('knows every exercise of the spreadsheet', () => {
    const slugs = [
      ...fullbodyAesthetics.program.days.flatMap((day) => day.items.map((item) => item.slug)),
      ...fullbodyAesthetics.workouts.flatMap((w) => w.exercises.flatMap((e) => e.slug ?? [])),
    ];
    expect(slugs.filter((slug) => !bySlug.has(slug))).toEqual([]);
  });

  it('has three days of nine exercises, three sets each, curls and the rope as a superset', () => {
    const tree = getProgramTree(ctx, programId)!;
    expect(tree.days.map((day) => day.title[0])).toEqual(['A', 'B', 'C']);
    for (const day of tree.days) {
      const items = tree.items.filter((item) => item.program_day_id === day.id);
      expect(items).toHaveLength(9);
      expect(items.every((item) => item.sets === 3)).toBe(true);
      expect(items.map((item) => item.superset_group).slice(-2)).toEqual([1, 1]);
    }
    // Lateral raises every day: the first priority, the width of the shoulders.
    const laterals = tree.items.filter((item) => slugOf(item.exercise_id) === 'dumbbell-lateral-raise');
    expect(laterals).toHaveLength(3);
  });

  it('keeps every set exactly as written: 9 workouts, 203 sets', () => {
    const logged = ctx.db.select().from(set_logs).all();
    expect(logged).toHaveLength(203);
    expect(listWorkouts(ctx)).toHaveLength(9);

    for (const workout of listWorkouts(ctx)) {
      const date = workout.session.started_at.slice(0, 10);
      const source = fullbodyAesthetics.workouts.find((w) => w.date === date)!;
      const written = source.exercises.map((e) => e.sets.map((s) => [s.weight_kg, s.reps]));
      const saved = workout.exercises
        .filter((e) => e.sets.length > 0)
        .map((e) => e.sets.map((s) => [s.weight_kg, s.reps]));
      expect(saved, date).toEqual(written);
    }
  });

  it('lists the same totals, numbers and titles without building a summary of each', () => {
    const light = (list: readonly WorkoutTotals[]) =>
      list.map(({ session, number, dayTitle, dayNumber, programTitle, exerciseCount, volumeKg, durationSec, kcal }) => ({
        id: session.id, number, dayTitle, dayNumber, programTitle, exerciseCount, volumeKg, durationSec, kcal,
      }));
    expect(light(listWorkoutTotals(ctx))).toEqual(light(listWorkouts(ctx)));
    expect(light(listWorkoutTotals(ctx, 3))).toEqual(light(listWorkouts(ctx, 3)));
    expect(listWorkoutTotals(ctx).map(({ exerciseCount }) => exerciseCount)).toEqual(
      listWorkouts(ctx).map(({ exercises }) => exercises.filter(({ sets }) => sets.length > 0).length),
    );
    const since = '2026-11-02T00:00:00.000Z';
    expect(light(workoutTotalsSince(ctx, since))).toEqual(light(workoutsSince(ctx, since)));
  });

  it('dates the workouts every other day, A → B → C', () => {
    const titles = listWorkouts(ctx)
      .reverse()
      .map((w) => `${w.session.started_at.slice(5, 10)} ${w.dayTitle[0] ?? '–'}`);
    expect(titles).toEqual([
      '10-26 –', '10-28 –', '10-30 –', '11-01 –',
      '11-03 B', '11-05 C', '11-07 A', '11-09 B', '11-11 C',
    ]);
  });

  it('lifted 20 692 kg on 11 November', () => {
    const last = listWorkouts(ctx)[0]!;
    expect(last.volumeKg).toBe(20692);
  });

  it('remembers the three replacements of 11 November, when the benches were taken', () => {
    const last = listWorkouts(ctx)[0]!;
    const swaps = ctx.db
      .select()
      .from(session_exercises)
      .all()
      .filter((e) => e.session_id === last.session.id && e.substituted_from_id)
      .map((e) => [slugOf(e.substituted_from_id!), slugOf(e.exercise_id)]);
    expect(swaps).toEqual([
      ['incline-dumbbell-press', 'barbell-bench-press'],
      ['romanian-deadlift', 'leg-press'],
      ['incline-dumbbell-curl', 'dumbbell-hammer-curl'],
    ]);
  });

  it('celebrates the records of 11 November', () => {
    const records = listWorkouts(ctx)[0]!.exercises.flatMap((e) =>
      e.records.filter((r) => r.kind !== 'e1rm').map((r) => `${slugOf(e.exercise.exercise_id)} ${r.weight_kg}×${r.reps}`),
    );
    expect(records).toEqual([
      'barbell-bench-press 80×5',
      'leg-press 180×12',
      'leg-press-calf-raise 180×20',
      'dumbbell-hammer-curl 16×12',
    ]);
  });

  it('offers day A next, in the third round', () => {
    const next = nextWorkout(ctx, programId)!;
    expect(next.day.title).toMatch(/^A/);
    expect(next.cycle).toBe(3);
  });

  it('saves the morning weights', () => {
    expect(listWeights(ctx).map((w) => w.weight_kg)).toEqual([82.5, 83.2, 85, 85.8, 84, 83.6, 83.3, 82.7]);
  });

  it('counts the calories of every workout from the nearest morning weight', () => {
    const kcal = Object.fromEntries(
      listWorkouts(ctx).map((w) => [w.session.started_at.slice(5, 10), w.kcal]),
    );
    // 11.11: 68 min 45 s with 82.7 kg (5 November) → 3.5 × 82.7 × 4125 / 3600 = 331.7.
    expect(kcal['11-11']).toBe(332);
    // 9.11: 54 min 30 s → 3.5 × 82.7 × 3270 / 3600 = 262.9.
    expect(kcal['11-09']).toBe(263);
    // 26.10 is before the first weight: the one of the next morning, 82.5 kg.
    expect(kcal['10-26']).toBe(Math.round((3.5 * 82.5 * 3375) / 3600));
  });

  it('counts the work sets of day B on 9 November per muscle group', () => {
    const b = listWorkouts(ctx).find((w) => w.session.started_at.startsWith('2026-11-09'))!;
    const groups = setsByMuscleGroup(
      b.exercises.map((e) => ({ exercise: byId.get(e.exercise.exercise_id)!, sets: e.sets.length })),
    );
    expect(groups.map((g) => [g.category, g.sets])).toEqual([
      ['chest', 6],
      ['arms', 4],
      ['back', 3],
      ['shoulders', 3],
      ['legs', 3],
      ['core', 3],
    ]);
    // The rear delts were not done that day: the shoulders are the side delts alone.
    expect(groups.find((g) => g.category === 'shoulders')!.muscles).toEqual([{ code: 'side_delts', sets: 3 }]);
    expect(groups.find((g) => g.category === 'arms')!.muscles).toEqual([
      { code: 'biceps', sets: 3 },
      { code: 'triceps', sets: 1 },
    ]);
  });

  describe('plans for the next workout, against the «План» column', () => {
    it('holds the machines of day B: 12/12/12 once is not yet a reason to add weight', () => {
      // Chest press 68 × 12/12/12 and row 72 × 12/12/12 on 9 November: the top for the first
      // time with these weights. The spreadsheet adds at once: 73 and 77.
      expect(planOf(1, 0)).toEqual([68, 12, 'top_once']);
      expect(planOf(1, 1)).toEqual([72, 12, 'top_once']);
      expect([2, 3, 4, 7, 8].map((item) => planOf(1, item)?.[0])).toEqual([63, 63, 8, 14, 23]);
    });

    it('offers no step anywhere yet: no exercise reached the top twice in a row', () => {
      const plans = ctx.db.select().from(progression_state).all();
      expect(plans.filter((p) => p.reason_code === 'increase_offer')).toEqual([]);
      const items = getProgramTree(ctx, programId)!.items;
      const once = plans
        .filter((p) => p.reason_code === 'top_once')
        .map((p) => slugOf(items.find((item) => item.id === p.program_item_id)!.exercise_id))
        .sort();
      expect(once).toEqual([
        'chest-press-machine',
        'incline-dumbbell-press',
        'leg-press-calf-raise',
        'lever-machine-row',
        'romanian-deadlift',
      ]);
    });

    it('agrees on the crunch with a plate 10 and the rope 23 on day C; calves stay at 180', () => {
      // Calves 180 × 20/15/15: the top once with 180 (on 5 November it was 160). The spreadsheet: 190.
      expect(planOf(2, 5)).toEqual([180, 15, 'top_once']);
      expect(planOf(2, 6)?.[0]).toBe(10);
      expect(planOf(2, 8)?.[0]).toBe(23);
    });

    it('keeps 22 kg on the incline press of day A: 12/11/6 did not reach 10 in every set', () => {
      // The spreadsheet says 24: its formula reads П1 and П2 only and misses the 6.
      expect(planOf(0, 0)).toEqual([22, 7, 'same']);
    });

    it('plans day C by the exercises done, not by the replacements of 11 November', () => {
      // Low incline press: 22 × 12/12/12 on 5 November, the top once → 22 (the spreadsheet agrees).
      expect(planOf(2, 0)).toEqual([22, 12, 'top_once']);
      // Romanian deadlift: 70 × 10/10/10, the top once → 70 (the spreadsheet: 185, the leg press weight).
      expect(planOf(2, 2)).toEqual([70, 10, 'top_once']);
      // Incline curls: 14 × 12/12/12 → 14, one more rep (the spreadsheet: 16, from the hammers).
      expect(planOf(2, 7)).toEqual([14, 13, 'same']);
    });

    it('keeps the weights where the spreadsheet formulas misread the cells', () => {
      // One-arm cable row: 66/66/59 × 10 → 66 kg, 11 reps (the spreadsheet: 22).
      expect(planOf(2, 3)).toEqual([66, 11, 'same']);
      // Lateral raises: 8 × 16/20/20 → 8 kg, 17 reps in the first set (the spreadsheet: 20 kg).
      expect(planOf(2, 4)).toEqual([8, 17, 'same']);
    });

    it('counts pull-ups and hanging leg raises in reps', () => {
      expect(planOf(2, 1)).toEqual([null, 6, 'reps_only']);
      expect(planOf(1, 6)).toEqual([null, 10, 'reps_only']);
    });

    it('has no plan yet for what was never done in this program', () => {
      // Calves, leg curls, the machine crunch and the superset of day A; rear delts of day B.
      expect([3, 4, 6, 7, 8].map((item) => planOf(0, item))).toEqual([null, null, null, null, null]);
      expect(planOf(1, 5)).toBeNull();
    });
  });
});
