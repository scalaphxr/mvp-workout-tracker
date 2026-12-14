import { randomUUID } from 'node:crypto';

import {
  activityLogs, bodyLogs, coachClients, createDb, type DbHandle, diaryEntries, emailCodes, exercises, intervalPresets,
  nutritionGoals, programs, programShares, recipes, refreshTokens, sessionExercises, sessionPositionOutcomes,
  sessions, setLogs, sql, users,
} from '@mvp/db';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { type AccountExportResponse, ACCOUNT_EXPORT_MAX_ROWS, exportAccount } from '../src/account-export';
import { createApp } from '../src/app';

const secret = 'account-export-integration-secret';
const time = new Date('2026-11-27T20:00:00Z');
const date = '2026-11-27';
const url = '/v1/me/export';
const requestUser = async (id: string) => {
  const token = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(id)
    .setExpirationTime(time.getTime() / 1000 + 300).sign(new TextEncoder().encode(secret));
  return { Authorization: `Bearer ${token}` };
};

let database: DbHandle;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  database = await createDb('pglite://memory');
  await database.migrate();
  app = createApp({ db: database.db, jwtSecret: secret, now: () => time, adminToken: undefined, mailer: { async sendLoginCode() {} } });
}, 20_000);
afterAll(async () => database?.close());

it('requires a valid access token and disallows caching on errors', async () => {
  const attempts = [new Headers(), new Headers({ Authorization: 'Bearer invalid' })];
  for (const headers of attempts) {
    const response = await app.request(url, { headers });
    expect(response.status).toBe(401);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toMatchObject({ error: { code: 'unauthorized' } });
  }
});

it('returns a versioned empty export and no-store for a new account', async () => {
  const id = randomUUID();
  await database.db.insert(users).values({ id, createdAt: time, updatedAt: time });
  const response = await app.request(url, { headers: await requestUser(id) });
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(response.headers.get('Content-Type')).toContain('application/json');
  expect(response.headers.get('Content-Disposition')).toBe('attachment; filename="mvp-account-export.json"');
  expect(await response.json()).toEqual({
    version: 1,
    profile: { id, email: null, display_name: null, locale: 'en', units: 'kg', ai_enabled: false, default_rest_sec: 120,
      created_at: time.toISOString(), updated_at: time.toISOString() },
    workouts: { sessions: [], exercises: [], sets: [], position_outcomes: [] },
    body_logs: [], activity_logs: [], interval_presets: [], diary_entries: [], recipes: [], nutrition_goals: null,
  } satisfies AccountExportResponse);
});

it('exports only live owner rows with stable ordering and explicit SQL and nested JSON allowlists', async () => {
  const { db } = database;
  const owner = randomUUID();
  const other = randomUUID();
  const email = 'owner@example.test';
  await db.insert(users).values([
    { id: owner, email, displayName: 'Owner', units: 'lb', appleSub: 'SECRET_APPLE_SUB', googleSub: 'SECRET_GOOGLE_SUB' },
    { id: other, email: 'OTHER_ACCOUNT_EMAIL@example.test', displayName: 'OTHER_ACCOUNT_PROFILE' },
  ]);
  // Even an active coach relationship must not give access to a client's export rows.
  await db.insert(coachClients).values({ id: randomUUID(), coachId: owner, clientId: other, status: 'active' });
  await db.insert(emailCodes).values({ id: randomUUID(), email, codeHash: 'SECRET_CODE_HASH', expiresAt: time });
  await db.insert(refreshTokens).values({ id: randomUUID(), userId: owner, familyId: randomUUID(), tokenHash: 'SECRET_REFRESH_HASH', expiresAt: time });
  const programId = randomUUID();
  await db.insert(programs).values({ id: programId, ownerId: owner, title: 'Training plan' });
  await db.insert(programShares).values({ code: 'SECRET_SHARE_CODE', programId, createdBy: owner });

  const exerciseId = randomUUID();
  await db.insert(exercises).values({ id: exerciseId, slug: 'export-test-exercise', kind: 'strength',
    tracking: 'weight_reps', movementPattern: 'squat', mechanics: 'compound', level: 'beginner' });
  const commonWorkout = { cycleNumber: 1, startedAt: time, finishedAt: time, status: 'finished' as const };
  const [workout, deletedWorkout, otherWorkout] = [randomUUID(), randomUUID(), randomUUID()] as const;
  await db.insert(sessions).values([
    { ...commonWorkout, id: workout, ownerId: owner, programId, notes: 'Owner workout' },
    { ...commonWorkout, id: deletedWorkout, ownerId: owner, deletedAt: time, notes: 'HIDDEN_WORKOUT' },
    { ...commonWorkout, id: otherWorkout, ownerId: other, notes: 'OTHER_ACCOUNT_WORKOUT' },
  ]);
  const [liveExercise, deletedExercise, underDeletedWorkout, underOtherWorkout, otherExercise] =
    [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()] as const;
  await db.insert(sessionExercises).values([
    { id: liveExercise, exerciseId, ownerId: owner, sessionId: workout, position: 0 },
    { id: deletedExercise, exerciseId, ownerId: owner, sessionId: workout, position: 1, deletedAt: time },
    { id: underDeletedWorkout, exerciseId, ownerId: owner, sessionId: deletedWorkout, position: 0 },
    { id: underOtherWorkout, exerciseId, ownerId: owner, sessionId: otherWorkout, position: 0 },
    { id: otherExercise, exerciseId, ownerId: other, sessionId: workout, position: 2 },
  ]);
  const [liveSet, deletedSet, underDeletedExercise, underDeletedWorkoutSet, underOtherExercise, otherSet] =
    [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()] as const;
  await db.insert(setLogs).values([
    { id: liveSet, ownerId: owner, sessionExerciseId: liveExercise },
    { id: deletedSet, ownerId: owner, sessionExerciseId: liveExercise, deletedAt: time },
    { id: underDeletedExercise, ownerId: owner, sessionExerciseId: deletedExercise },
    { id: underDeletedWorkoutSet, ownerId: owner, sessionExerciseId: underDeletedWorkout },
    { id: randomUUID(), ownerId: owner, sessionExerciseId: underOtherWorkout },
    { id: underOtherExercise, ownerId: owner, sessionExerciseId: otherExercise },
    { id: otherSet, ownerId: other, sessionExerciseId: liveExercise },
  ].map((row, i) => ({ ...row, setNumber: i + 1, completedAt: time, reps: 8, weightKg: 45 })));
  const [outcome, deletedOutcome, hiddenOutcome, otherOutcome] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()] as const;
  await db.insert(sessionPositionOutcomes).values([
    { id: outcome, ownerId: owner, sessionId: workout },
    { id: deletedOutcome, ownerId: owner, sessionId: workout, deletedAt: time },
    { id: hiddenOutcome, ownerId: owner, sessionId: deletedWorkout },
    { id: randomUUID(), ownerId: owner, sessionId: otherWorkout },
    { id: otherOutcome, ownerId: other, sessionId: workout },
  ].map((row) => ({ ...row, outcome: 'skipped' as const, programItemId: randomUUID() })));

  // Deliberately insert rows in reverse UUID order across multiple export batches.
  const bodyIds = Array.from({ length: 270 }, () => randomUUID()).sort();
  await db.insert(bodyLogs).values([
    ...bodyIds.slice().reverse().map((id) => ({ id, ownerId: owner })),
    { id: randomUUID(), ownerId: owner, deletedAt: time }, { id: randomUUID(), ownerId: other },
  ].map((row) => ({ ...row, date, weightKg: 73, measuredAt: time })));
  const activityId = randomUUID();
  const activity = { activityType: 'walk', startedAt: time, durationSec: 600 };
  await db.insert(activityLogs).values([
    { ...activity, id: activityId, ownerId: owner },
    { ...activity, id: randomUUID(), ownerId: owner, deletedAt: time, notes: 'HIDDEN_ACTIVITY' },
    { ...activity, id: randomUUID(), ownerId: other, notes: 'OTHER_ACCOUNT_ACTIVITY' },
  ]);
  const presetId = randomUUID();
  const preset = { workSec: 20, restSec: 10, rounds: 8, cycles: 1, cycleRestSec: 0 };
  await db.insert(intervalPresets).values([
    { ...preset, id: presetId, ownerId: owner, title: 'Intervals' },
    { ...preset, id: randomUUID(), ownerId: owner, deletedAt: time, title: 'HIDDEN_PRESET' },
    { ...preset, id: randomUUID(), ownerId: other, title: 'OTHER_ACCOUNT_PRESET' },
  ]);

  const { diaryId, recipeId, manualRecipeId } = await seedNutrition(owner, other);
  const headers = await requestUser(owner);
  // Input user IDs, including header/query variants, cannot select an account.
  const response = await app.request(`${url}?user_id=${other}`, { headers: { ...headers, 'X-User-Id': other } });
  expect(response.status).toBe(200);
  const text = await response.text();
  expect(await (await app.request(url, { headers })).text()).toBe(text);
  expect((await app.request(url, { headers, method: 'POST' })).status).toBe(404);
  const data = JSON.parse(text) as AccountExportResponse;
  expect(data.profile).toMatchObject({ id: owner, email, display_name: 'Owner', units: 'lb' });
  expect(data.workouts.sessions).toMatchObject([{ id: workout, status: 'finished', started_at: time.toISOString(), notes: 'Owner workout' }]);
  expect(data.workouts.exercises).toMatchObject([{ id: liveExercise, session_id: workout, exercise_id: exerciseId }]);
  expect(data.workouts.sets).toMatchObject([{ id: liveSet, session_exercise_id: liveExercise, weight_kg: 45, reps: 8 }]);
  expect(data.workouts.position_outcomes).toMatchObject([{ id: outcome, session_id: workout, outcome: 'skipped' }]);
  expect(data.body_logs.map(({ id }) => id)).toEqual(bodyIds);
  expect(data.activity_logs).toMatchObject([{ id: activityId, activity_type: 'walk', duration_sec: 600 }]);
  expect(data.interval_presets).toMatchObject([{ id: presetId, title: 'Intervals' }]);
  expect(data.diary_entries).toMatchObject([{ id: diaryId, date, grams: 100, kcal: 160,
    serving_snapshot: { option: 'cup', conversion: { kind: 'household' } }, micronutrients_snapshot: { iron_mg: 2 } }]);
  expect(data.recipes.map(({ id }) => id)).toEqual([recipeId, manualRecipeId].sort());
  expect(data.recipes.find(({ id }) => id === recipeId)?.ingredients).toEqual([
    { text: 'Grain', food_id: null, quantity: 100, unit: 'g', density: null },
  ]);
  expect(data.recipes.find(({ id }) => id === manualRecipeId)?.manual_nutrition?.micronutrients).toEqual({ iron_mg: 2 });
  expect(data.nutrition_goals).toEqual({ kcal_target: 2100, protein_g: 130, fat_g: 60, carbs_g: 260,
    training_day_kcal_delta: null, training_day_carbs_delta: null, micro_targets: { fiber: 25 } });
  expect(text).not.toContain(other);
  expect(text).not.toMatch(/SECRET_|OTHER_ACCOUNT_|HIDDEN_|https:\/\/|"(?:owner_id|user_id|sync_seq|source_id|deleted_at|apple_sub|google_sub|password|token_hash)"/);
});

async function seedNutrition(owner: string, other: string) {
  const { db } = database;
  const macros = { kcal: 160, protein: 8, fat: 4, carbs: 20 };
  const micro = { iron_mg: 2, secret: 'SECRET_MICRONUTRIENTS' };
  const amounts = { ...macros, fiber: null, sugar: null, saturated_fat: null, sodium_mg: null,
    micronutrients: micro, photo: 'SECRET_RAW_IMAGE' };
  const entry = { ...macros, date, grams: 100, meal_type: 'lunch' as const, per_100_snapshot: amounts,
    micronutrients_snapshot: micro };
  const serving = { option: 'cup', quantity: 1, label: 'Cup', conversion: { kind: 'household' as const,
    source_url: 'https://example.test/SECRET_MEDIA', estimated: false, audio: 'SECRET_AUDIO' } };
  const diaryId = randomUUID();
  await db.insert(diaryEntries).values([
    { ...entry, id: diaryId, user_id: owner, food_name_snapshot: 'Owner diary entry', source_id: 'SECRET_INTERNAL_DIARY_KEY', serving_snapshot: serving },
    { ...entry, user_id: owner, food_name_snapshot: 'HIDDEN_DIARY_ENTRY', deleted_at: time },
    { ...entry, user_id: other, food_name_snapshot: 'OTHER_ACCOUNT_DIARY_ENTRY' },
  ]);
  const recipeId = randomUUID();
  const manualRecipeId = randomUUID();
  const ingredient = { text: 'Grain', food_id: null, quantity: 100, unit: 'g' as const, density: null, media: 'SECRET_RECIPE_MEDIA' };
  await db.insert(recipes).values([
    { id: recipeId, source: 'user', owner_id: owner, name: 'Owner recipe', servings: 2, ingredients: [ingredient] },
    { id: manualRecipeId, source: 'user', owner_id: owner, name: 'Owner manual recipe', servings: 3, ingredients: [], manual_nutrition: amounts },
    { source: 'user', owner_id: other, name: 'OTHER_ACCOUNT_RECIPE', servings: 1, ingredients: [] },
    { source: 'usda_fndds', name: 'OTHER_ACCOUNT_PUBLIC_CATALOG_RECIPE', external_id: randomUUID(), servings: 1, ingredients: [] },
  ]);
  const goal = { kcal_target: 2100, protein_g: 130, fat_g: 60, carbs_g: 260 };
  const micro_targets = { fiber: 25, upload: 'SECRET_GOAL_UPLOAD' };
  await db.insert(nutritionGoals).values([
    { ...goal, user_id: owner, micro_targets }, { ...goal, user_id: other, kcal_target: 1800 },
  ]);
  return { diaryId, recipeId, manualRecipeId };
}

it.each(['manual_nutrition', 'ingredients', 'serving_snapshot'] as const)(
  'fails closed when a scalar in %s contains nested provider data', async (field) => {
    const { db } = database;
    const owner = randomUUID();
    const other = randomUUID();
    await db.insert(users).values([{ id: owner }, { id: other }]);
    const { diaryId, recipeId, manualRecipeId } = await seedNutrition(owner, other);
    // Bypass compile-time JSONB types to model a malformed stored snapshot.
    if (field === 'manual_nutrition') {
      await db.execute(sql`update recipes set manual_nutrition = jsonb_set(manual_nutrition,
        '{kcal}', '{"source_url":"SECRET_PROVIDER"}'::jsonb) where id = ${manualRecipeId}`);
    } else if (field === 'ingredients') {
      await db.execute(sql`update recipes set ingredients = jsonb_set(ingredients,
        '{0,text}', '[{"photo":"SECRET_PROVIDER"}]'::jsonb) where id = ${recipeId}`);
    } else {
      await db.execute(sql`update diary_entries set serving_snapshot = jsonb_set(serving_snapshot,
        '{conversion,count}', '{"audio":"SECRET_PROVIDER"}'::jsonb) where id = ${diaryId}`);
    }
    await expect(exportAccount(db, owner)).rejects.toThrow(/^Invalid nested value in account export$/);
    const response = await app.request(url, { headers: await requestUser(owner) });
    expect(response.status).toBe(500);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.text()).not.toContain('SECRET_PROVIDER');
    expect((await exportAccount(db, other)).profile.id).toBe(other);
  },
);

it('rejects stale access tokens for deleted accounts', async () => {
  const id = randomUUID();
  await database.db.insert(users).values({ id });
  const headers = await requestUser(id);
  expect((await app.request('/v1/me', { method: 'DELETE', headers })).status).toBe(204);
  const response = await app.request(url, { headers });
  expect(response.status).toBe(401);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
});

it('fails oversized exports without returning partial history', async () => {
  const id = randomUUID();
  await database.db.insert(users).values({ id });
  // Under the row ceiling, but over the UTF-8 byte budget (3 bytes per character).
  await database.db.execute(sql`
    insert into recipes (owner_id, name, servings, instructions, ingredients, source)
    select ${id}, 'Large recipe', 1, repeat('界', 8000), '[]'::jsonb, 'user'
    from generate_series(1, 400)
  `);
  const response = await app.request(url, { headers: await requestUser(id) });
  expect(response.status).toBe(413);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(await response.json()).toEqual({ error: { code: 'validation_error', message: 'Account data exceeds the limit for a single export' } });
});

it('bounds large histories by total row count even when the payload fits the byte budget', async () => {
  const id = randomUUID();
  await database.db.insert(users).values({ id });
  // The profile consumes one row of budget too.
  await database.db.execute(sql`
    insert into body_logs (id, user_id, date, weight_kg, measured_at)
    select gen_random_uuid(), ${id}, ${date}::date, 73, ${time.toISOString()}::timestamptz
    from generate_series(1, ${ACCOUNT_EXPORT_MAX_ROWS})
  `);
  const response = await app.request(url, { headers: await requestUser(id) });
  expect(response.status).toBe(413);
  expect(await response.json()).toMatchObject({ error: { code: 'validation_error' } });
}, 15_000);
