import {
  activityLogs, and, asc, bodyLogs, type Db, diaryEntries, eq, gt, intervalPresets, isNull,
  nutritionGoals, type PgColumn, recipes, sessionExercises, sessionPositionOutcomes, sessions, setLogs, users,
} from '@mvp/db';
import {
  dailyNutrientKeys, type FoodAmounts, foodMacroKeys, micronutrientKeys, optionalFoodNutrientKeys,
} from '@mvp/schemas';

import { ApiError } from './errors';

// A synchronous export is complete or fails explicitly. Batches bound the work and data
// loaded before a budget check; the byte limit also covers text-heavy records.
export const ACCOUNT_EXPORT_MAX_BYTES = 8 * 1024 * 1024;
export const ACCOUNT_EXPORT_MAX_ROWS = 25_000;
const BATCH_SIZE = 128;

const tooLarge = () => new ApiError(413, 'validation_error', 'Account data exceeds the limit for a single export');

function budget() {
  let rows = 0;
  let bytes = 1024; // Reserve space for the v1 envelope, property names and separators.
  return (value: object) => {
    bytes += Buffer.byteLength(JSON.stringify(value), 'utf8') + 1;
    if (++rows > ACCOUNT_EXPORT_MAX_ROWS || bytes > ACCOUNT_EXPORT_MAX_BYTES) throw tooLarge();
  };
}

type JsonValue<T> = T extends Date ? string : T;
type JsonRow<T> = { [K in keyof T]: JsonValue<T[K]> };

/** The column projection is the allowlist. Normalize SQL timestamps to ISO UTC. */
function jsonRow<T extends object>(row: T): JsonRow<T> {
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [
    key, value instanceof Date ? value.toISOString() : value,
  ])) as JsonRow<T>;
}

function timestamps<Id extends PgColumn, Created extends PgColumn, Updated extends PgColumn>(
  table: { id: Id; createdAt: Created; updatedAt: Updated },
) {
  return { id: table.id, created_at: table.createdAt, updated_at: table.updatedAt };
}

// JSONB types are not a runtime privacy boundary. Reconstruct the nested records and
// emit nutrient maps in a fixed key order, without provider metadata or source URLs.
function nutrientValues<K extends string>(keys: readonly K[], input: Partial<Record<K, number>>) {
  const values: Partial<Record<K, number>> = {};
  for (const key of keys) {
    const value = input[key];
    if (typeof value === 'number' && Number.isFinite(value)) values[key] = value;
  }
  return values;
}

// A malformed JSONB scalar can itself contain an entire provider payload. Fail the
// export rather than leaking it, logging the value or inventing replacement data.
function scalarFields<T extends Record<string, string | number | boolean | null | undefined>>(fields: T): T {
  if (Object.values(fields).some((value) => value !== null && typeof value === 'object')) {
    throw new Error('Invalid nested value in account export');
  }
  return fields;
}

function amounts(row: FoodAmounts): FoodAmounts {
  return {
    ...scalarFields({
      kcal: row.kcal, protein: row.protein, fat: row.fat, carbs: row.carbs,
      fiber: row.fiber ?? null, sugar: row.sugar ?? null, saturated_fat: row.saturated_fat ?? null,
      sodium_mg: row.sodium_mg ?? null,
    }),
    micronutrients: nutrientValues(micronutrientKeys, row.micronutrients ?? {}),
  };
}

export function exportAccount(db: Db, userId: string) {
  // No coach/client access, sync cursors or catalog expansion. All rows come from the
  // same read-only snapshot, including parent checks for workout children.
  return db.transaction(async (tx) => {
    const [user] = await tx.select({
      ...timestamps(users), email: users.email, display_name: users.displayName,
      locale: users.locale, units: users.units, ai_enabled: users.aiEnabled, default_rest_sec: users.defaultRestSec,
    }).from(users).where(and(eq(users.id, userId), isNull(users.deletedAt)));
    if (!user) throw new ApiError(401, 'unauthorized', 'The account no longer exists');

    const charge = budget();
    const profile = jsonRow(user);
    charge(profile);

    async function collect<T extends { id: string }, Output extends object>(
      fetch: (after: string | undefined) => PromiseLike<T[]>,
      project: (row: T) => Output,
    ): Promise<Output[]> {
      const output: Output[] = [];
      let after: string | undefined;
      for (;;) {
        const page = await fetch(after);
        for (const row of page) {
          const item = project(row);
          charge(item);
          output.push(item);
        }
        if (page.length < BATCH_SIZE) return output;
        after = page.at(-1)!.id;
      }
    }

    const liveOwned = (table: { ownerId: PgColumn; deletedAt: PgColumn }) =>
      and(eq(table.ownerId, userId), isNull(table.deletedAt));
    const afterId = (id: PgColumn, after: string | undefined) => after === undefined ? undefined : gt(id, after);

    const workoutSessions = await collect((after) => tx.select({
      ...timestamps(sessions), program_id: sessions.programId, program_day_id: sessions.programDayId,
      cycle_number: sessions.cycleNumber, status: sessions.status, started_at: sessions.startedAt,
      finished_at: sessions.finishedAt, wellbeing: sessions.wellbeing, notes: sessions.notes,
    }).from(sessions).where(and(liveOwned(sessions), afterId(sessions.id, after)))
      .orderBy(asc(sessions.id)).limit(BATCH_SIZE), jsonRow);

    const workoutExercises = await collect((after) => tx.select({
      ...timestamps(sessionExercises), session_id: sessionExercises.sessionId, position: sessionExercises.position,
      program_item_id: sessionExercises.programItemId, exercise_id: sessionExercises.exerciseId,
      substituted_from_id: sessionExercises.substitutedFromId, planned_sets: sessionExercises.plannedSets,
    }).from(sessionExercises)
      .innerJoin(sessions, and(eq(sessionExercises.sessionId, sessions.id), liveOwned(sessions)))
      .where(and(liveOwned(sessionExercises), afterId(sessionExercises.id, after)))
      .orderBy(asc(sessionExercises.id)).limit(BATCH_SIZE), jsonRow);

    const sets = await collect((after) => tx.select({
      ...timestamps(setLogs), session_exercise_id: setLogs.sessionExerciseId, set_number: setLogs.setNumber,
      is_warmup: setLogs.isWarmup, planned_weight_kg: setLogs.plannedWeightKg, planned_rep_min: setLogs.plannedRepMin,
      planned_rep_max: setLogs.plannedRepMax, weight_kg: setLogs.weightKg, reps: setLogs.reps, rir: setLogs.rir,
      duration_sec: setLogs.durationSec, distance_m: setLogs.distanceM, speed_kmh: setLogs.speedKmh,
      incline_pct: setLogs.inclinePct, resistance_level: setLogs.resistanceLevel, avg_hr: setLogs.avgHr,
      calories: setLogs.calories, completed_at: setLogs.completedAt,
    }).from(setLogs)
      .innerJoin(sessionExercises, and(eq(setLogs.sessionExerciseId, sessionExercises.id), liveOwned(sessionExercises)))
      .innerJoin(sessions, and(eq(sessionExercises.sessionId, sessions.id), liveOwned(sessions)))
      .where(and(liveOwned(setLogs), afterId(setLogs.id, after)))
      .orderBy(asc(setLogs.id)).limit(BATCH_SIZE), jsonRow);

    const outcomes = await collect((after) => tx.select({
      ...timestamps(sessionPositionOutcomes), session_id: sessionPositionOutcomes.sessionId,
      program_item_id: sessionPositionOutcomes.programItemId, outcome: sessionPositionOutcomes.outcome,
      replacement_exercise_id: sessionPositionOutcomes.replacementExerciseId,
    }).from(sessionPositionOutcomes)
      .innerJoin(sessions, and(eq(sessionPositionOutcomes.sessionId, sessions.id), liveOwned(sessions)))
      .where(and(liveOwned(sessionPositionOutcomes), afterId(sessionPositionOutcomes.id, after)))
      .orderBy(asc(sessionPositionOutcomes.id)).limit(BATCH_SIZE), jsonRow);

    const body = await collect((after) => tx.select({
      ...timestamps(bodyLogs), date: bodyLogs.date, weight_kg: bodyLogs.weightKg, measured_at: bodyLogs.measuredAt,
    }).from(bodyLogs).where(and(liveOwned(bodyLogs), afterId(bodyLogs.id, after)))
      .orderBy(asc(bodyLogs.id)).limit(BATCH_SIZE), jsonRow);

    const activities = await collect((after) => tx.select({
      ...timestamps(activityLogs), activity_type: activityLogs.activityType, started_at: activityLogs.startedAt,
      duration_sec: activityLogs.durationSec, intensity: activityLogs.intensity, distance_m: activityLogs.distanceM,
      avg_hr: activityLogs.avgHr, calories: activityLogs.calories, notes: activityLogs.notes,
    }).from(activityLogs).where(and(liveOwned(activityLogs), afterId(activityLogs.id, after)))
      .orderBy(asc(activityLogs.id)).limit(BATCH_SIZE), jsonRow);

    const intervals = await collect((after) => tx.select({
      ...timestamps(intervalPresets), title: intervalPresets.title, work_sec: intervalPresets.workSec,
      rest_sec: intervalPresets.restSec, rounds: intervalPresets.rounds, cycles: intervalPresets.cycles,
      cycle_rest_sec: intervalPresets.cycleRestSec,
    }).from(intervalPresets).where(and(liveOwned(intervalPresets), afterId(intervalPresets.id, after)))
      .orderBy(asc(intervalPresets.id)).limit(BATCH_SIZE), jsonRow);

    const diary = await collect((after) => tx.select({
      id: diaryEntries.id, date: diaryEntries.date, meal_type: diaryEntries.meal_type,
      food_id: diaryEntries.food_id, food_name_snapshot: diaryEntries.food_name_snapshot,
      serving_unit: diaryEntries.serving_unit, nutrition_profile: diaryEntries.nutrition_profile,
      serving_snapshot: diaryEntries.serving_snapshot, unknown_macros: diaryEntries.unknown_macros,
      partial_macros: diaryEntries.partial_macros, partial_nutrients: diaryEntries.partial_nutrients,
      per_100_snapshot: diaryEntries.per_100_snapshot, grams: diaryEntries.grams, kcal: diaryEntries.kcal,
      protein: diaryEntries.protein, fat: diaryEntries.fat, carbs: diaryEntries.carbs,
      fiber: diaryEntries.fiber, sugar: diaryEntries.sugar, saturated_fat: diaryEntries.saturated_fat,
      sodium_mg: diaryEntries.sodium_mg, micronutrients_snapshot: diaryEntries.micronutrients_snapshot,
      created_at: diaryEntries.created_at,
    }).from(diaryEntries).where(and(eq(diaryEntries.user_id, userId), isNull(diaryEntries.deleted_at), afterId(diaryEntries.id, after)))
      .orderBy(asc(diaryEntries.id)).limit(BATCH_SIZE), (row) => {
      const serving = row.serving_snapshot;
      return {
        ...jsonRow(row),
        serving_snapshot: serving && {
          ...scalarFields({ option: serving.option, quantity: serving.quantity, label: serving.label }),
          conversion: scalarFields({ kind: serving.conversion.kind, estimated: serving.conversion.estimated, count: serving.conversion.count }),
        },
        unknown_macros: row.unknown_macros.filter((key) => foodMacroKeys.includes(key)),
        partial_macros: row.partial_macros.filter((key) => foodMacroKeys.includes(key)),
        partial_nutrients: row.partial_nutrients.filter((key) => optionalFoodNutrientKeys.includes(key)),
        per_100_snapshot: amounts(row.per_100_snapshot),
        micronutrients_snapshot: nutrientValues(micronutrientKeys, row.micronutrients_snapshot),
      };
    });

    const savedRecipes = await collect((after) => tx.select({
      id: recipes.id, name: recipes.name, servings: recipes.servings, finished_weight: recipes.finished_weight,
      instructions: recipes.instructions, ingredients: recipes.ingredients, manual_nutrition: recipes.manual_nutrition,
    }).from(recipes).where(and(eq(recipes.owner_id, userId), eq(recipes.source, 'user'), afterId(recipes.id, after)))
      .orderBy(asc(recipes.id)).limit(BATCH_SIZE), (row) => ({
      ...row,
      ingredients: row.ingredients.map(({ text, food_id, quantity, unit, density }) =>
        scalarFields({ text, food_id, quantity, unit, density })),
      manual_nutrition: row.manual_nutrition && amounts(row.manual_nutrition),
    }));

    const [goals] = await tx.select({
      kcal_target: nutritionGoals.kcal_target, protein_g: nutritionGoals.protein_g, fat_g: nutritionGoals.fat_g,
      carbs_g: nutritionGoals.carbs_g, training_day_kcal_delta: nutritionGoals.training_day_kcal_delta,
      training_day_carbs_delta: nutritionGoals.training_day_carbs_delta, micro_targets: nutritionGoals.micro_targets,
    }).from(nutritionGoals).where(eq(nutritionGoals.user_id, userId));
    const nutrition_goals = goals ? { ...goals, micro_targets: nutrientValues(dailyNutrientKeys, goals.micro_targets) } : null;
    if (nutrition_goals) charge(nutrition_goals);

    return {
      version: 1 as const,
      profile,
      workouts: { sessions: workoutSessions, exercises: workoutExercises, sets, position_outcomes: outcomes },
      body_logs: body,
      activity_logs: activities,
      interval_presets: intervals,
      diary_entries: diary,
      recipes: savedRecipes,
      nutrition_goals,
    };
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
}

export type AccountExportResponse = Awaited<ReturnType<typeof exportAccount>>;
