import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createDb, eq, foodMarketEvidence, foodNutritionHistory, foods, foodServings, users, type DbHandle } from '@mvp/db';
import { BarcodeResultSchema, DiaryResponseSchema, FoodListSchema } from '@mvp/schemas';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { mapOpenFoodFacts } from '@mvp/domain';

import { importFoodRows } from '../scripts/food-import';
import { mapUsda, readOff, type FoodImport, type ImportRow } from '../scripts/food-sources';
import { createApp } from '../src/app';

let database: DbHandle;
beforeAll(async () => {
  database = await createDb(process.env.FOOD_IMPORT_TEST_DATABASE_URL ?? 'pglite://memory');
  await database.migrate();
}, 20_000);
afterAll(async () => database?.close());

async function* rows(...items: ImportRow[]) {
  yield* items;
}

const usda = (fdcId: number, servingSizeUnit = 'ML') => ({
  fdcId, description: 'Sample milk', brandName: ' Sample  brand ', servingSize: 175, servingSizeUnit,
  gtinUpc: '012345678905', modifiedDate: '2026-10-29',
  foodNutrients: [{ nutrient: { id: 1008, unitName: 'kcal' }, amount: 48 },
    { nutrient: { id: 1003, unitName: 'g' }, amount: 3 },
    { nutrient: { id: 1004, unitName: 'g' }, amount: 0 },
    { nutrient: { id: 1005, unitName: 'g' }, amount: null }],
});

it('preserves audited package and portion data through import, search, scan and diary', async () => {
  const raw = { code: '4650075427750', product_name_ru: 'Добрый Кола', brands: 'Добрый',
    nutrition_data_per: '100ml', quantity: '1 л', nutriments: { 'energy-kcal_100g': 42, carbohydrates_100g: 10.6 } };
  const mapped = mapOpenFoodFacts(raw, raw.code)!;
  const product: FoodImport = { food: { ...mapped.food, source: 'off', source_key: `off:${raw.code}` },
    servings: [mapped.serving!] };
  expect(await importFoodRows(database.db, rows(product))).toMatchObject({ added: 1 });
  expect(await importFoodRows(database.db, rows(product))).toMatchObject({ skipped: 1, updated: 0 });

  const owner = randomUUID();
  await database.db.insert(users).values({ id: owner });
  const jwtSecret = 'food-import-tests-secret';
  const now = () => new Date('2026-12-01T10:00:00Z');
  const app = createApp({ db: database.db, jwtSecret, now, adminToken: undefined, mailer: { async sendLoginCode() {} } });
  const search = await app.request('/api/foods/search?q=' + encodeURIComponent('Добрый Кола'));
  expect(FoodListSchema.parse(await search.json()).foods).toEqual(expect.arrayContaining([
    expect.objectContaining({ barcode: raw.code, package_quantity: 1000, unknown_macros: [] }),
  ]));
  const scan = BarcodeResultSchema.parse(await (await app.request('/api/foods/barcode/' + raw.code)).json());
  if (!scan.found) throw new Error('Expected to find the imported product');
  expect(scan.food).toMatchObject({ package_quantity: 1000, serving_unit: 'ml', protein: 0, fat: 0, unknown_macros: [] });
  expect(scan.food.servings).toEqual(expect.arrayContaining([expect.objectContaining({ grams: 250, label: '250 мл' })]));

  const token = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(owner)
    .setExpirationTime(now().getTime() / 1000 + 600).sign(new TextEncoder().encode(jwtSecret));
  const saved = await app.request('/api/diary', { method: 'POST', headers: {
    Authorization: 'Bearer ' + token, 'Content-Type': 'application/json',
  }, body: JSON.stringify({ date: '2026-12-01', meal_type: 'lunch', food_id: scan.food.id, grams: 250 }) });
  expect(saved.status).toBe(201);
  expect(await saved.json()).toMatchObject({ kcal: 105, protein: 0, fat: 0, carbs: 26.5, grams: 250, serving_unit: 'ml' });
});

it('retains the audited USDA wrap macros while normalizing the source-specific sodium anomaly', () => {
  const wrap = { ...usda(1914089, 'g'), gtinUpc: '857898004265', description: 'TUNA SALAD WRAP',
    foodNutrients: [...usda(1914089).foodNutrients, { nutrient: { id: 1093, unitName: 'mg' }, amount: 324000 }] };
  expect(mapUsda(wrap, true)?.food.sodium_mg).toBe(324);
  expect(mapUsda({ ...wrap, fdcId: 90030 }, true)?.food.sodium_mg).toBeNull();
});

it('skips the first identical reimport of verified USDA records after a JSONB round trip', async () => {
  const sample = () => mapUsda({ ...usda(90083, 'g'), gtinUpc: undefined, description: 'Cooked barley' }, false)!;
  expect(await importFoodRows(database.db, rows(sample()))).toMatchObject({ added: 1 });
  expect(await importFoodRows(database.db, rows(sample()))).toMatchObject({ added: 0, updated: 0, skipped: 1 });
});

it('keeps the Russian name and imports source aliases once on repeated source refreshes', async () => {
  const mapped = mapUsda({ ...usda(90082, 'g'), gtinUpc: undefined, description: 'Sample barley grain' }, false)!;
  const original = { ...mapped, food: { ...mapped.food, name: 'Перловая крупа', name_ru: 'Перловая крупа', aliases: 'перловка' } };
  await importFoodRows(database.db, rows(original));
  const [before] = await database.db.select().from(foods).where(eq(foods.source_key, mapped.food.source_key));
  const refresh = { ...mapped, food: { ...mapped.food, aliases: 'pearl barley' } };
  expect(await importFoodRows(database.db, rows(refresh))).toMatchObject({ added: 0, updated: 1 });
  expect(await importFoodRows(database.db, rows(refresh))).toMatchObject({ added: 0, updated: 0 });
  const [after] = await database.db.select().from(foods).where(eq(foods.source_key, mapped.food.source_key));
  expect(after).toMatchObject({ id: before?.id, name_ru: 'Перловая крупа', aliases: 'перловка pearl barley' });
});

it('preserves USDA reference values and retains ambiguous vitamin A IU for review', () => {
  const mapped = mapUsda({ ...usda(90032, 'g'), description: 'Generic beans', ingredients: 'Beans, water',
    publicationDate: '2026-01-03', foodNutrients: [
      { nutrient: { id: 1062, unitName: 'kJ' }, amount: 418.4 },
      { nutrient: { id: 1003, unitName: 'MG' }, amount: 3500 },
      { nutrient: { id: 1004, unitName: 'g' }, amount: -2 },
      { nutrient: { id: 1104, unitName: 'IU' }, amount: 500 },
      { nutrient: { id: 1100, unitName: 'µg' }, amount: 15 },
      { nutrient: { id: 1093, unitName: 'g' }, amount: 0.1 },
    ], modifiedDate: undefined }, false)!;
  expect(mapped.food).toMatchObject({ kcal: expect.closeTo(100), protein: 3.5, fat: null, carbs: null, sodium_mg: 100,
    micronutrients: { iodine_mcg: 15 }, nutrition_record: { source_id: '90032', source_date: '2026-01-03',
      label: { ingredients: 'Beans, water', contains: null, may_contain: null } } });
  const panel = mapped.food.nutrition_record!.profiles.as_sold;
  expect(panel.state).toBe('review');
  expect(panel.origins).toMatchObject({ protein: 'reference_based', fat: 'unknown', vit_a_mcg: 'unknown' });
  expect(panel.observations).toEqual(expect.arrayContaining([
    expect.objectContaining({ field: 'foodNutrients.1104', value: 500, unit: 'IU' }),
    expect.objectContaining({ field: 'foodNutrients.1004', value: -2, unit: 'g' }),
  ]));
});

it('uses the selected profile, quarantines inconsistent fields, and converts quantity only with density evidence', async () => {
  const raw = { code: '4008400401621', product_name: 'Prepared cocoa control', quantity: '200 ml', nutrition_data_per: '100g',
    nutrition_data_prepared_per: '100ml', last_modified_t: 1700000000, ingredients_text: 'Cocoa, milk',
    allergens_tags: ['en:milk'], traces_tags: ['en:soybeans'],
    image_nutrition_url: 'https://images.openfoodfacts.org/example.jpg',
    mvpDensity: { grams_per_ml: 2, source_url: 'https://www.example.org/density' },
    nutriments: { 'energy-kcal_100g': 0, proteins_100g: 10, fat_100g: 5, carbohydrates_100g: 20,
      'saturated-fat_100g': 8, sugars_100g: 30, salt_100g: 0.25, iodine_100g: 0.00002,
      'energy-kj_prepared_100g': 418.4, proteins_prepared_100g: 3, fat_prepared_100g: 0, carbohydrates_prepared_100g: 10 } };
  const mapped = mapOpenFoodFacts(raw, raw.code)!;
  await importFoodRows(database.db, rows({ food: { ...mapped.food, source: 'off', source_key: `off:${raw.code}` }, servings: [] }));
  const owner = randomUUID();
  await database.db.insert(users).values({ id: owner });
  const jwtSecret = 'food-import-tests-secret';
  const now = () => new Date('2026-12-01T10:00:00Z');
  const app = createApp({ db: database.db, jwtSecret, now, adminToken: undefined, mailer: { async sendLoginCode() {} } });
  const scan = BarcodeResultSchema.parse(await (await app.request('/api/foods/barcode/' + raw.code)).json());
  if (!scan.found) throw new Error('Expected to find the imported product');
  expect(scan.food).toMatchObject({ unknown_macros: ['kcal'], sodium_mg: 100, saturated_fat: null, sugar: null,
    package_quantity: 400, attributes: { net_content: { amount: 200, unit: 'ml' } },
    nutrition_state: 'review', nutrition: { label: { contains: ['en:milk'], may_contain: ['en:soybeans'] }, profiles: {
      as_sold: { values: { iodine_mcg: 20, protein: 10 }, origins: { kcal: 'unknown' } },
      as_prepared: { normalized: { unit: 'ml', amount: 100 }, values: { kcal: expect.closeTo(100), fat: 0 }, origins: { fat: 'reference_based' } },
    } } });
  const token = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(owner)
    .setExpirationTime(now().getTime() / 1000 + 600).sign(new TextEncoder().encode(jwtSecret));
  const save = (extra: object) => app.request('/api/diary', { method: 'POST', headers: {
    Authorization: 'Bearer ' + token, 'Content-Type': 'application/json',
  }, body: JSON.stringify({ date: '2026-12-01', meal_type: 'lunch', food_id: scan.food.id, grams: 50, ...extra }) });
  const sold = await save({ quantity_unit: 'ml' });
  expect(sold.status).toBe(201);
  expect(await sold.json()).toMatchObject({ grams: 100, serving_unit: 'g', unknown_macros: ['kcal'], protein: 10,
    saturated_fat: null, sugar: null, micronutrients_snapshot: { iodine_mcg: 20 } });
  const half = await save({ grams: 0.5, serving_option: 'package' });
  expect(half.status).toBe(201);
  expect(await half.json()).toMatchObject({ grams: 200, protein: 20, serving_snapshot: {
    quantity: 0.5, option: 'package', conversion: { estimated: true, source_url: raw.mvpDensity.source_url },
  } });
  expect((await save({ quantity_unit: 'g', nutrition_profile: 'as_prepared' })).status).toBe(400);
  const prepared = await save({ nutrition_profile: 'as_prepared' });
  expect(prepared.status).toBe(201);
  expect(await prepared.json()).toMatchObject({ nutrition_profile: 'as_prepared', serving_unit: 'ml', kcal: 50, fat: 0 });
});

it('resumes committed batches and repeats safely while retaining the app and serving IDs', async () => {
  const first = mapUsda(usda(90001), true)!;
  const second = mapUsda({ ...usda(90002), gtinUpc: '5901234123457' }, true)!;
  const runId = randomUUID();
  async function* interrupted(): AsyncGenerator<ImportRow> {
    yield first;
    throw new Error('test interruption');
  }
  await expect(importFoodRows(database.db, interrupted(), { runId, batchSize: 1 })).rejects.toThrow('test interruption');
  const [before] = await database.db.select().from(foods).where(eq(foods.source_key, first.food.source_key));
  expect(before).toMatchObject({ barcode: '0012345678905', serving_unit: 'ml', brand: 'Sample brand', fat: 0, carbs: null });
  const [serving] = await database.db.select().from(foodServings).where(eq(foodServings.food_id, before!.id));
  const remaining = await importFoodRows(database.db, rows(first, second), { runId, batchSize: 1 });
  expect(remaining).toMatchObject({ scanned: 2, accepted: 2, added: 2, updated: 0 });
  expect(await importFoodRows(database.db, rows(first, second))).toMatchObject({ added: 0, updated: 0, skipped: 2 });

  const changed: FoodImport = { ...first, food: { ...first.food, provider_revision: first.food.provider_revision + 1, kcal: 63 } };
  expect(await importFoodRows(database.db, rows(changed), { dryRun: true })).toMatchObject({ updated: 1, conflicting: 1 });
  expect((await database.db.select().from(foods).where(eq(foods.id, before!.id)))[0]?.kcal).toBe(48);
  expect(await importFoodRows(database.db, rows(changed))).toMatchObject({ updated: 1, conflicting: 1 });
  expect((await database.db.select().from(foods).where(eq(foods.id, before!.id)))[0]?.kcal).toBe(63);
  expect((await database.db.select().from(foodServings).where(eq(foodServings.id, serving!.id)))).toHaveLength(1);
  expect(await database.db.select().from(foodNutritionHistory).where(eq(foodNutritionHistory.food_id, before!.id)))
    .toMatchObject([{ nutrition_record: { profiles: { as_sold: { values: { kcal: 48 } } } } }]);
});

it('keeps license sources separate at the same GTIN and preserves entries through changes of catalog composition', async () => {
  const original = mapUsda({ ...usda(90003), gtinUpc: '4006381333931' }, true)!;
  original.food.kcal = 63;
  await importFoodRows(database.db, rows(original));
  const [before] = await database.db.select().from(foods).where(eq(foods.source_key, original.food.source_key));
  const owner = randomUUID();
  await database.db.insert(users).values({ id: owner });
  const jwtSecret = 'food-import-tests-secret';
  const now = () => new Date('2026-12-01T10:00:00Z');
  const app = createApp({ db: database.db, jwtSecret, now, adminToken: undefined, mailer: { async sendLoginCode() {} } });
  const token = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(owner)
    .setExpirationTime(now().getTime() / 1000 + 600).sign(new TextEncoder().encode(jwtSecret));
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  const date = '2026-12-01';
  const save = await app.request('/api/diary', { method: 'POST', headers,
    body: JSON.stringify({ date, meal_type: 'lunch', food_id: before!.id, grams: 150 }) });
  expect(save.status).toBe(201);
  expect(await save.json()).toMatchObject({ kcal: 94.5, fat: 0, serving_unit: 'ml', unknown_macros: ['carbs'] });

  const base = await mkdtemp(join(tmpdir(), 'mvp-food-fixture-'));
  try {
    const file = join(base, 'off.jsonl');
    const portions = { code: '4006381333931', product_name_ru: 'Молоко из упаковки', nutrition_data_per: 'serving',
      serving_size: 'cup', nutriments: { 'energy-kcal_serving': 95, proteins_serving: 0, fat_serving: '' } };
    await writeFile(file, JSON.stringify(portions) + '\n{damaged\n');
    const next = await importFoodRows(database.db, readOff(file));
    expect(next).toMatchObject({ added: 1, rejected: 1, conflicting: 1,
      examples: [{ reason: 'cross_source_facts', incoming: 'off:4006381333931', selected: 'usda:90003' }] });
    const all = await database.db.select().from(foods).where(eq(foods.barcode, '4006381333931'));
    expect(all).toHaveLength(2);
    expect(all.find(({ source }) => source === 'off')).toMatchObject({ serving_unit: 'portion', kcal: 95,
      protein: 0, fat: null, provider_id: '4006381333931' });
    const off = all.find(({ source }) => source === 'off')!;
    expect((await database.db.select().from(foodServings).where(eq(foodServings.food_id, off.id)))[0])
      .toMatchObject({ grams: 1, is_default: true });
    const offSave = await app.request('/api/diary', { method: 'POST', headers,
      body: JSON.stringify({ date, meal_type: 'snack', food_id: off.id, grams: 2 }) });
    expect(offSave.status).toBe(201);
    expect(await offSave.json()).toMatchObject({ kcal: 190, serving_unit: 'portion', unknown_macros: ['fat', 'carbs'] });
    const moreRecent: FoodImport = { ...original, food: { ...original.food, provider_revision: before!.provider_revision + 1, kcal: 75 } };
    expect(await importFoodRows(database.db, rows(moreRecent))).toMatchObject({ updated: 1 });
    const incomplete: FoodImport = { ...moreRecent, food: { ...moreRecent.food,
      provider_revision: moreRecent.food.provider_revision + 1, quality: 0, fat: null } };
    expect(await importFoodRows(database.db, rows(incomplete))).toMatchObject({ updated: 0, skipped: 1 });
    expect((await database.db.select().from(foods).where(eq(foods.id, before!.id)))[0]).toMatchObject({ kcal: 75, fat: 0 });
    const day = DiaryResponseSchema.parse(await (await app.request('/api/diary?date=' + date, { headers })).json());
    expect(day.meals.lunch).toMatchObject([{ food_id: before!.id, grams: 150, kcal: 94.5,
      per_100_snapshot: { kcal: 63 }, unknown_macros: ['carbs'] }]);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

it('fills missing macros from the same label while preserving verified fields and product IDs', async () => {
  const first = mapUsda({ ...usda(90005), gtinUpc: '5000159484695' }, true)!;
  await importFoodRows(database.db, rows(first));
  const [before] = await database.db.select().from(foods).where(eq(foods.source_key, first.food.source_key));
  const incoming: FoodImport = { ...first, food: { ...first.food, quality: 0, fat: null, carbs: 6 } };
  expect(await importFoodRows(database.db, rows(incoming))).toMatchObject({ updated: 1 });
  const [after] = await database.db.select().from(foods).where(eq(foods.source_key, first.food.source_key));
  expect(after).toMatchObject({ id: before?.id, kcal: 48, protein: 3, fat: 0, carbs: 6, serving_unit: 'ml' });
  expect(await importFoodRows(database.db, rows(incoming))).toMatchObject({ updated: 0 });
});

it('imports multilingual market labels independently of GS1, keeps unknowns separate, and resumes evidence atomically', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'mvp-regional-fixture-'));
  const snapshot = '46'.repeat(20);
  const file = join(folder, 'regional.jsonl');
  const noPrefixMatch = { code: '5901234123457', product_name: 'Тестовое Чёрное печенье', product_name_ru: 'Тестовое Чёрное печенье',
    product_name_kk: 'Тәтті сынақ', brands: 'Бренд Флорида', countries_tags: ['en:russia', 'en:kazakhstan', 'en:russia'],
    last_modified_t: 1800000001, nutrition_data_per: '100ml', nutriments: { fat_100g: 0, 'energy-kcal_100g': 30 } };
  const variant = { code: '0075678164125', product_name: 'Чёрное печенье мини', brands: 'Бренд Флорида',
    countries_tags: ['en:belarus', 'en:uzbekistan'] };
  const global = mapUsda({ ...usda(90004), gtinUpc: noPrefixMatch.code, description: 'Different label' }, true)!;
  const runId = randomUUID();
  try {
    await importFoodRows(database.db, rows(global));
    await writeFile(file, [noPrefixMatch, variant, { ...variant, code: '0075678164126' },
      { ...variant, code: '4870200192159', countries_tags: undefined }].map((row) => JSON.stringify(row)).join('\n'));
    expect(await importFoodRows(database.db, readOff(file, [], snapshot), { dryRun: true, batchSize: 1 }))
      .toMatchObject({ accepted: 2, rejected: 1, marketEvidence: 4 });
    expect(await database.db.select().from(foodMarketEvidence).where(eq(foodMarketEvidence.snapshot, snapshot))).toHaveLength(0);
    async function* interrupted() {
      for await (const row of readOff(file, [], snapshot)) {
        yield row;
        throw new Error('market row interrupted');
      }
    }
    await expect(importFoodRows(database.db, interrupted(), { runId, batchSize: 1 })).rejects.toThrow('market row interrupted');
    const [before] = await database.db.select().from(foods).where(eq(foods.source_key, 'off:' + noPrefixMatch.code));
    const resumed = await importFoodRows(database.db, readOff(file, [], snapshot), { runId, batchSize: 1 });
    expect(resumed).toMatchObject({ accepted: 2, rejected: 1, marketEvidence: 4,
      examples: expect.arrayContaining([expect.objectContaining({ reason: 'cross_source_brand' }), expect.objectContaining({ reason: 'cross_source_label' })]) });
    expect(await importFoodRows(database.db, readOff(file, [], snapshot))).toMatchObject({ added: 0, updated: 0, marketEvidence: 0 });
    const [after] = await database.db.select().from(foods).where(eq(foods.source_key, 'off:' + noPrefixMatch.code));
    expect(after).toMatchObject({ id: before?.id, fat: 0, carbs: null, serving_unit: 'ml' });
    const app = createApp({ db: database.db, jwtSecret: 'regional-integration-secret', now: () => new Date(),
      adminToken: undefined, mailer: { async sendLoginCode() {} } });
    const barcode = await app.request('/api/foods/barcode/075678164125');
    expect(barcode.status).toBe(200);
    const found = BarcodeResultSchema.parse(await barcode.json());
    expect(found).toMatchObject({ found: true, source: 'local', food: {
      name: variant.product_name, brand: variant.brands, unknown_macros: ['kcal', 'protein', 'fat', 'carbs'],
      markets: [{ country: 'BY', snapshot }, { country: 'UZ', snapshot }],
    } });
    const search = async (q: string) => FoodListSchema.parse(await (await app.request('/api/foods/search?' + new URLSearchParams({ q }))).json()).foods;
    expect((await search('Черное печенье')).some(({ barcode }) => barcode === noPrefixMatch.code)).toBe(true);
    expect((await search('Бренд Флорида')).some(({ barcode }) => barcode === variant.code)).toBe(true);
    expect((await search('тәтті сынақ')).some(({ barcode }) => barcode === noPrefixMatch.code)).toBe(true);
    expect((await search('testovoe chernoe pechene')).some(({ barcode }) => barcode === noPrefixMatch.code)).toBe(true);
    expect((await search('00075678164125'))[0]?.barcode).toBe(variant.code);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
