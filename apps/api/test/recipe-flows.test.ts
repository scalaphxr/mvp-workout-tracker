import { randomUUID } from 'node:crypto';
import { createDb, eq, foods, recipes, users, type DbHandle } from '@mvp/db';
import { recipePortion } from '@mvp/domain';
import { DiaryResponseSchema, RecipeDetailSchema, RecipeListSchema, type RecipeDetail } from '@mvp/schemas';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { importRecipes } from '../scripts/recipe-import';
import { createApp } from '../src/app';

let database: DbHandle;
let app: ReturnType<typeof createApp>;
const secret = 'recipe-integration-test-secret';
const owner = randomUUID();
const stranger = randomUUID();
const date = '2026-11-27';
const now = () => new Date(date + 'T20:00:00Z');

beforeAll(async () => {
  database = await createDb(process.env.FOOD_RECIPE_TEST_DATABASE_URL ?? 'pglite://memory');
  await database.migrate();
  await database.db.insert(users).values([{ id: owner }, { id: stranger }]);
  app = createApp({ db: database.db, jwtSecret: secret, now, adminToken: undefined, mailer: { async sendLoginCode() {} } });
}, 20_000);
afterAll(async () => database?.close());

async function request(path: string, method = 'GET', body?: unknown, account = owner) {
  const token = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(account)
    .setExpirationTime(now().getTime() / 1000 + 300).sign(new TextEncoder().encode(secret));
  return app.request('/api/' + path, { method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function snapshot(recipe: RecipeDetail, grams: number, unit: 'g' | 'portion', meal_type: 'lunch' | 'dinner') {
  return { source_id: randomUUID(), date, meal_type, grams, snapshot: {
    name: recipe.name, unit, amounts: recipePortion(recipe, grams, unit), unknown_macros: recipe.unknown_macros,
    partial_macros: recipe.partial_macros, partial_nutrients: recipe.partial_nutrients,
  } };
}
const ingredient = (food_id: string | null, text: string, quantity: number, unit: 'g' | 'ml' = 'g', density?: number) =>
  ({ food_id, text, quantity, unit, density: density ?? null });

it('logs grams and fractional servings of a private recipe and preserves both after edits and deletes', async () => {
  const [a, b] = await database.db.insert(foods).values([
    { source: 'user', owner_id: owner, name: 'Private grain', kcal: 160, protein: 8, fat: 4, carbs: 20 },
    { source: 'usda', name: 'Cooking liquid', serving_unit: 'ml', kcal: 40, protein: 4, fat: 0, carbs: 5 },
  ]).returning();
  const name = 'Test private pilaf ' + owner;
  const input = { name, servings: 4, finished_weight: 450, instructions: 'Mix and cook.',
    ingredients: [ingredient(a!.id, a!.name, 250), ingredient(b!.id, b!.name, 200, 'ml')] };
  const created = await request('recipes', 'POST', input);
  expect(created.status).toBe(201);
  const recipe = RecipeDetailSchema.parse(await created.json());
  expect(recipe.nutrition).toMatchObject({ kcal: 480, protein: 28, fat: 10, carbs: 60 });
  expect(recipePortion(recipe, 1, 'portion')).toMatchObject({ kcal: 120, protein: 7, fat: 2.5, carbs: 15 });
  expect(recipePortion(recipe, 0.5, 'portion')).toMatchObject({ kcal: 60, protein: 3.5, fat: 1.25, carbs: 7.5 });
  expect(recipePortion(recipe, 180, 'g')).toMatchObject({ kcal: 192, protein: 11.2, fat: 4, carbs: 24 });
  expect(recipePortion(recipe, 100, 'g')?.kcal).toBe(106.666667);
  expect((await request('recipes/' + recipe.id)).status).toBe(200);
  expect((await request('recipes/' + recipe.id, 'GET', undefined, stranger)).status).toBe(404);
  expect((await request('recipes/' + recipe.id, 'PUT', input, stranger)).status).toBe(404);
  expect((await request('recipes/' + recipe.id, 'DELETE', undefined, stranger)).status).toBe(404);
  expect((await request('recipes', 'POST', input, stranger)).status).toBe(400);
  const search = 'recipes?' + new URLSearchParams({ q: name, scope: 'mine' });
  expect(RecipeListSchema.parse(await (await request(search)).json()).recipes[0]?.id).toBe(recipe.id);
  expect(RecipeListSchema.parse(await (await request(search, 'GET', undefined, stranger)).json()).recipes).toEqual([]);
  expect((await request('diary', 'POST', snapshot(recipe, 180, 'g', 'lunch'))).status).toBe(201);
  expect((await request('diary', 'POST', snapshot(recipe, 0.5, 'portion', 'dinner'))).status).toBe(201);
  const readDay = async () => DiaryResponseSchema.parse(await (await request('diary?date=' + date)).json());
  const original = await readDay();
  expect(original.totals).toMatchObject({ kcal: 252, protein: 14.7, fat: 5.25, carbs: 31.5 });
  const updated = await request('recipes/' + recipe.id, 'PUT', { ...input, ingredients: [ingredient(a!.id, a!.name, 100)] });
  expect(RecipeDetailSchema.parse(await updated.json()).nutrition.kcal).toBe(160);
  await database.db.update(foods).set({ kcal: 125 }).where(eq(foods.id, a!.id));
  expect(RecipeDetailSchema.parse(await (await request('recipes/' + recipe.id)).json()).nutrition.kcal).toBe(125);
  await database.db.delete(foods).where(eq(foods.id, a!.id));
  expect(RecipeDetailSchema.parse(await (await request('recipes/' + recipe.id)).json()).ingredients[0]?.status).toBe('unresolved');
  expect((await request('recipes/' + recipe.id, 'DELETE')).status).toBe(200);
  expect(await readDay()).toEqual(original);
});

it('persists private manual whole-dish nutrition and scales it without guessing weight', async () => {
  const manual = { kcal: 800, protein: 48, fat: 20, carbs: 112, sugar: 0, micronutrients: { iron_mg: 8 } };
  const input = { name: 'Manual dish ' + owner, servings: 6, finished_weight: null, instructions: null,
    manual_nutrition: manual };
  const ingredients = [ingredient(null, 'Unresolved', 100)];
  expect((await request('recipes', 'POST', { ...input, ingredients })).status).toBe(400);
  expect((await request('recipes', 'POST', { ...input, manual_nutrition: null })).status).toBe(400);
  expect((await app.request('/api/recipes', { method: 'POST', body: JSON.stringify(input) })).status).toBe(401);
  const created = await request('recipes', 'POST', input);
  expect(created.status).toBe(201);
  const saved = RecipeDetailSchema.parse(await created.json());
  const path = 'recipes/' + saved.id;
  const [stored] = await database.db.select().from(recipes).where(eq(recipes.id, saved.id));
  expect(stored).toMatchObject({ owner_id: owner, ingredients: [], manual_nutrition: manual });
  const persisted = RecipeDetailSchema.parse(await (await request(path)).json());
  expect(persisted).toMatchObject({ ingredients: [], nutrition: manual, unknown_macros: [], partial_macros: [] });
  expect(recipePortion(persisted, 1, 'portion')?.kcal).toBe(133.333333);
  expect(recipePortion(persisted, 1.5, 'portion')).toMatchObject({ kcal: 200, protein: 12, sugar: 0,
    fiber: null, micronutrients: { iron_mg: 2 } });
  expect(recipePortion(persisted, 100, 'g')).toBeNull();
  const logged = await request('diary', 'POST', snapshot(persisted, 1.5, 'portion', 'lunch'));
  expect(logged.status).toBe(201);
  expect(await logged.json()).toMatchObject({ grams: 1.5, serving_unit: 'portion', kcal: 200,
    food_id: null, micronutrients_snapshot: { iron_mg: 2 } });
  const mine = new URLSearchParams({ q: input.name, scope: 'mine' });
  expect(RecipeListSchema.parse(await (await request('recipes?' + mine)).json()).recipes).toMatchObject([{ id: saved.id }]);
  expect((await app.request('/api/' + path)).status).toBe(404);
  expect((await request(path, 'GET', undefined, stranger)).status).toBe(404);
  expect((await request(path, 'PUT', input, stranger)).status).toBe(404);
  expect((await request(path, 'DELETE', undefined, stranger)).status).toBe(404);
  for (const [scope, account] of [['catalog', owner], ['mine', stranger]] as const) {
    const query = new URLSearchParams({ q: input.name, scope });
    expect(RecipeListSchema.parse(await (await request('recipes?' + query, 'GET', undefined, account)).json()).recipes).toEqual([]);
  }
  expect((await request(path, 'PUT', { ...input, manual_nutrition: undefined, ingredients })).status).toBe(404);
  const updated = await request(path, 'PUT', { ...input, finished_weight: 400 });
  expect(updated.status).toBe(200);
  const weighed = RecipeDetailSchema.parse(await updated.json());
  expect(recipePortion(weighed, 100, 'g')).toEqual(recipePortion(weighed, 1.5, 'portion'));
  const converted = await request(path, 'PUT', { ...input, manual_nutrition: null, ingredients });
  expect(converted.status).toBe(200);
  expect(RecipeDetailSchema.parse(await converted.json()).manual_nutrition).toBeNull();
});

it('keeps unresolved ingredients, missing conversion and known zero distinct', async () => {
  const [food] = await database.db.insert(foods).values({
    source: 'user', owner_id: stranger, name: 'Partial product', kcal: 80, protein: 0, fat: null, carbs: 10, fiber: 0,
  }).returning();
  const id = food!.id;
  const response = await request('recipes', 'POST', { name: 'Incomplete recipe', servings: 2, finished_weight: null,
    instructions: null, ingredients: [ingredient(id, 'Known zero protein', 80, 'ml', 1.25),
      ingredient(id, 'Density absent', 20, 'ml'), ingredient(null, 'Ambiguous cream', 75)] }, stranger);
  const recipe = RecipeDetailSchema.parse(await response.json());
  expect(recipe.ingredients.map(({ status }) => status)).toEqual(['matched', 'conversion_missing', 'unresolved']);
  expect(recipe.nutrition).toMatchObject({ kcal: 80, protein: 0, fiber: 0 });
  expect(recipe.unknown_macros).toEqual(['fat']);
  expect(recipe.partial_macros).toEqual(['kcal', 'protein', 'carbs']);
  expect(recipe.partial_nutrients).toContain('fiber');
  expect(recipePortion(recipe, 180, 'g')).toBeNull();
});

it('reimports an attributed recipe by source ID and keeps its older diary snapshot', async () => {
  const product = { name: 'Source ingredient', kcal: 70, protein: 4, fat: 1, carbs: 10 };
  const imported = { external_id: '98998912', name: 'Imported integration stew',
    ingredients: [{ code: '98911', text: 'Source ingredient', quantity: 150, product },
      { code: '98912', text: 'Cheese, unknown type', quantity: 80, product: null }] };
  async function* lines(record: unknown) { yield record; }
  expect(await importRecipes(database.db, lines(imported), true)).toMatchObject({ added: 1, matched: 1, complete: 0 });
  expect(await importRecipes(database.db, lines(imported))).toMatchObject({ added: 1, matched: 1 });
  expect(await importRecipes(database.db, lines(imported))).toMatchObject({ added: 0, skipped: 1 });
  const found = RecipeListSchema.parse(await (await request('recipes?q=Integration%20stew')).json()).recipes[0]!;
  const recipe = RecipeDetailSchema.parse(await (await request('recipes/' + found.id)).json());
  expect(recipe).toMatchObject({ source: 'usda_fndds', external_id: imported.external_id, finished_weight: null,
    ingredients: [{ status: 'matched' }, { text: 'Cheese, unknown type', status: 'unresolved' }] });
  const entry = snapshot(recipe, 0.5, 'portion', 'lunch');
  const destination = '2026-11-28';
  expect((await request('diary', 'POST', { ...entry, date: destination }, stranger)).status).toBe(201);
  expect(await importRecipes(database.db, lines({ ...imported, name: imported.name + ' updated' }))).toMatchObject({ updated: 1 });
  expect(RecipeDetailSchema.parse(await (await request('recipes/' + found.id)).json()).name).toMatch(/updated$/);
  const day = DiaryResponseSchema.parse(await (await request('diary?date=' + destination, 'GET', undefined, stranger)).json());
  expect(day.meals.lunch).toMatchObject([{ date: destination, kcal: 52.5, food_name_snapshot: imported.name, serving_unit: 'portion',
    partial_macros: ['kcal', 'protein', 'fat', 'carbs'] }]);
});
