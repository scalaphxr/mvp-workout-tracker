import { readFile } from 'node:fs/promises';

import { createDb, eq, foodImportRuns, foodNutritionHistory, foods, sql } from '@mvp/db';
import { BarcodeResultSchema, FoodDetailSchema, FoodListSchema } from '@mvp/schemas';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';

import { createApp } from '../src/app';
import { cisCatalogScopeKey } from '../src/food-catalog-visibility';

const products = [
  { code: '4630038940809', query: 'Рябинушка', brand: 'Тагилхлеб', net: 330, macros: { kcal: 260, protein: 8, fat: 2, carbs: 53 } },
  { code: '4602481108686', query: 'Спираль', brand: "O'Green", net: 400, macros: { kcal: 350, protein: 12, fat: 1.5, carbs: 71 } },
  { code: '4602433000075', query: 'Кефир Ирбитский', brand: 'Ирбитский молочный завод', net: 500, macros: { kcal: 51, protein: 3, fat: 2.5, carbs: 4 } },
] as const;

let database: Awaited<ReturnType<typeof createDb>>;
const foodLookupFetch = vi.fn(async () => new Response(null, { status: 404 }));
const api = () => createApp({ db: database.db, now: () => new Date('2026-12-13T00:00:00Z'), mailer: { async sendLoginCode() {} },
  jwtSecret: 'test-secret-test-secret-test-secret', foodLookupFetch });

beforeAll(async () => {
  database = await createDb('pglite://memory');
  await database.migrate();
  await database.migrate();
}, 30_000);
afterAll(async () => { await database?.close(); });
afterEach(() => vi.unstubAllEnvs());

it('serves the same reviewed package by Russian name, GTIN and detail, with a mass-only panel', async () => {
  const app = api();
  for (const { code, query, brand, net, macros } of products) {
    const search = await app.request(`/api/foods/search?q=${encodeURIComponent(query)}`);
    expect(search.status).toBe(200);
    const hits = FoodListSchema.parse(await search.json()).foods.filter((food) => food.barcode === code);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ ...macros, brand, serving_unit: 'g', unknown_macros: [], verified: true });
    const id = hits[0]!.id;
    const lookup = await app.request(`/api/foods/barcode/${code}`);
    expect(lookup.status).toBe(200);
    expect(BarcodeResultSchema.parse(await lookup.json())).toMatchObject({ found: true, source: 'local', food: { id } });
    const response = await app.request(`/api/foods/${id}`);
    expect(response.status).toBe(200);
    const detail = FoodDetailSchema.parse(await response.json());
    expect(detail).toMatchObject({ package_quantity: net, gtin_key: `0${code}`, fiber: null, micronutrients: {},
      markets: [{ country: 'RU', source: 'open_prices' }], servings: [{ label: '100 г', grams: 100, is_default: true }],
      nutrition: { source_id: code, source_date: '2026-11-21', source_url: `https://world.openfoodfacts.org/product/${code}`,
        density: null, profiles: { as_sold: { state: 'ready', reference: { amount: 100, basis: 'mass', unit: 'g' },
          normalized: { amount: 100, unit: 'g' }, origins: { kcal: 'declared', iron_mg: 'unknown' } } } } });
    const panel = detail.nutrition!.profiles.as_sold;
    expect(panel.values).toEqual(macros);
    expect(panel.observations).toHaveLength(4);
    expect(panel.observations).toEqual(expect.arrayContaining(Object.entries(macros).map(([nutrient, value]) =>
      expect.objectContaining({ nutrient, value, reference: panel.reference, source_url: expect.stringContaining('images.openfoodfacts.org') }))));
    expect(detail.nutrition!.label.photos).toHaveLength(3);
  }
  expect(foodLookupFetch).not.toHaveBeenCalled();
});

it('repairs a partial OFF card in place, skips a conflicting basis and keeps the CIS fallback blocked', async () => {
  vi.stubEnv('OFF_RU_LOOKUP', undefined);
  const [bread, pasta, kefir] = products;
  const breadRow = (await database.db.select().from(foods).where(eq(foods.barcode, bread.code)))[0]!;
  const previous = structuredClone(breadRow.nutrition_record!);
  const panel = previous.profiles.as_sold;
  delete panel.values.protein;
  panel.origins.protein = 'unknown';
  panel.observations = panel.observations.filter(({ nutrient }) => nutrient !== 'protein');
  await database.db.update(foods).set({ protein: null, verified: false, nutrition_record: previous }).where(eq(foods.id, breadRow.id));
  // Simulate an existing, hidden, conflicting row. The migration must neither rewrite nor duplicate it.
  await database.db.update(foods).set({ verified: false, serving_unit: 'ml', catalog_hidden: true }).where(eq(foods.barcode, kefir.code));
  await database.db.delete(foods).where(eq(foods.barcode, pasta.code));
  await database.db.insert(foodImportRuns).values({ id: cisCatalogScopeKey, consumed: 0, report: {}, finished: true });

  const file = new URL('../../../packages/db/drizzle/0040_reviewed_ru_retail_batch.sql', import.meta.url);
  const migration = sql.raw(await readFile(file, 'utf8'));
  await database.db.execute(migration);
  await database.db.execute(migration);

  const repaired = await database.db.select().from(foods).where(eq(foods.barcode, bread.code));
  expect(repaired).toHaveLength(1);
  expect(repaired[0]).toMatchObject({ id: breadRow.id, verified: true, ...bread.macros });
  const history = await database.db.select().from(foodNutritionHistory).where(eq(foodNutritionHistory.food_id, breadRow.id));
  expect(history).toHaveLength(2); // Fixture edit and the migration's repair, not the replay.
  expect(history.filter((row) => row.nutrition_record.profiles.as_sold.values.protein === undefined)
    .map((row) => row.nutrition_record)).toEqual([previous]);
  const conflicting = await database.db.select().from(foods).where(eq(foods.barcode, kefir.code));
  expect(conflicting).toHaveLength(1);
  expect(conflicting[0]).toMatchObject({ serving_unit: 'ml', catalog_hidden: true, verified: false });

  const app = api();
  for (const [code, found] of [[bread.code, true], [pasta.code, true], [kefir.code, false], ['4006381333931', false]] as const) {
    const response = await app.request(`/api/foods/barcode/${code}`);
    expect(response.status).toBe(200);
    expect(BarcodeResultSchema.parse(await response.json()).found).toBe(found);
  }
  expect(foodLookupFetch).not.toHaveBeenCalled();
});
