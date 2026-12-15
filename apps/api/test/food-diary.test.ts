import { randomUUID } from 'node:crypto';

import { createDb, type DbHandle, diaryEntries, eq, foodImportRuns, foodMarketEvidence, foodMerges, foods, sessions, users } from '@mvp/db';
import { BarcodeResultSchema, DiaryEntrySchema, DiaryHistorySchema, DiaryResponseSchema,
  FoodDetailSchema, FoodListSchema, NutritionGoalsSchema, RecipeDetailSchema, RepeatMealResultSchema } from '@mvp/schemas';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app';
import { cisCatalogScopeKey } from '../src/food-catalog-visibility';
import type { FoodLookupFetch } from '../src/food-diary';

describe('product catalog and diary', () => {
  let database: DbHandle;
  let app: ReturnType<typeof createApp>;
  const user = randomUUID();
  const other = randomUUID();
  const secret = 'local-test-food-diary-jwt-secret';
  const date = '2026-11-25';
  const now = () => new Date(date + 'T12:00:00Z');
  const mockLookup = vi.fn<FoodLookupFetch>().mockResolvedValueOnce(Response.json({
    status: 1,
    product: {
      product_name: 'Test muesli', brands: 'Test', quantity: '140 g',
      nutriments: { 'energy-kcal_100g': 389, proteins_100g: 10, fat_100g: 7, carbohydrates_100g: 65, iron_100g: 0.004 },
    },
  })).mockResolvedValueOnce(new Response(null, { status: 404 }));

  beforeAll(async () => {
    database = await createDb(process.env.FOOD_SEARCH_TEST_DATABASE_URL ?? 'pglite://memory');
    await database.migrate();
    await database.db.insert(users).values([{ id: user }, { id: other }]);
    app = createApp({ db: database.db, jwtSecret: secret, now, foodLookupFetch: mockLookup,
      adminToken: undefined, mailer: { async sendLoginCode() {} } });
  }, 20_000);
  afterAll(async () => database?.close());

  async function request(path: string, method = 'GET', body?: unknown, account: string | null = user) {
    const token = account && await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(account)
      .setExpirationTime(now().getTime() / 1000 + 600).sign(new TextEncoder().encode(secret));
    return app.request('/api/' + path, {
      method,
      headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), 'Content-Type': 'application/json' },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }

  it('creates a portion, ranks exact results, and limits private products to their owner', async () => {
    const payload = { name: 'Гречка', kcal: 100, protein: 4, fat: 1, carbs: 18 };
    expect((await request('foods', 'POST', { ...payload, kcal: 991 })).status).toBe(400);
    const created = await request('foods', 'POST', payload);
    expect(created.status).toBe(201);
    const food = FoodDetailSchema.parse(await created.json());
    expect(food.servings).toMatchObject([{ label: '100 г', grams: 100, is_default: true }]);
    await database.db.insert(foods).values({ ...payload, name: 'Гречка варёная', source: 'usda', verified: true });
    expect(FoodListSchema.parse(await (await request('foods/search?q=Гречка')).json()).foods[0]?.id).toBe(food.id);
    expect(FoodListSchema.parse(await (await request('foods/search?q=Гречка', 'GET', undefined, other)).json()).foods).toHaveLength(1);
    expect((await request('foods/' + food.id, 'GET', undefined, other)).status).toBe(404);
    const typo = await request('foods/search?q=Грчка', 'GET', undefined, null);
    expect(FoodListSchema.parse(await typo.json()).foods[0]?.name).toBe('Гречка варёная');
    const transliteration = await request('foods/search?q=grechka', 'GET', undefined, null);
    expect(FoodListSchema.parse(await transliteration.json()).foods[0]?.name).toBe('Гречка варёная');
  });

  it('finds both lagman recipes with distinct traceable per-portion estimates and no invented brand', async () => {
    const response = await request('foods/search?q=лагман&limit=20', 'GET', undefined, null);
    const results = FoodListSchema.parse(await response.json()).foods;
    const ids = new Set<string>();
    for (const [name, meat, kcal, protein, fat, sodium, micros] of [
      ['Лагман с говядиной', 171794, 488.4, 31.513, 18.252, 84.8, [50.4, 5.31, 73, 746.1, 6.824, 124.1, 77.18, 0.16, 2.384]],
      ['Лагман с бараниной', 172544, 530.8, 28.633, 24.332, 80, [55.2, 4.278, 70.6, 670.9, 5.088, 121.7, 77.18, 0.24, 2.232]],
    ] as const) {
      const matches = results.filter((food) => food.names?.ru === name && food.source === 'recipe');
      expect(matches).toHaveLength(1);
      const card = matches[0]!;
      ids.add(card.id);
      expect(card).toMatchObject({ brand: null, barcode: null, serving_unit: 'portion', kcal, protein, fat, carbs: 49.249,
        sodium_mg: sodium, unknown_macros: [], package_quantity: null });
      const detail = FoodDetailSchema.parse(await (await request(`foods/${card.id}`, 'GET', undefined, null)).json());
      const panel = detail.nutrition!.profiles.as_sold;
      expect(panel.normalized).toEqual({ amount: 1, unit: 'portion' });
      expect(panel.physical_conversion).toBe('unavailable');
      expect(panel.origins.kcal).toBe('estimated');
      expect(panel.origins.fiber).toBe('unknown');
      expect(panel.values.fiber).toBeUndefined();
      expect(panel.observations.map((item) => item.source_url)).toEqual([169732, 170000, 170108, 170457, 171025, meat]
        .map((id) => `https://fdc.nal.usda.gov/food-details/${id}/nutrients`));
      const keys = ['calcium_mg', 'iron_mg', 'magnesium_mg', 'potassium_mg', 'zinc_mg', 'vit_a_mcg', 'vit_c_mg',
        'vit_d_mcg', 'vit_b12_mcg'] as const;
      expect(keys.map((key) => panel.values[key])).toEqual(micros);
      expect(keys.map((key) => card.micronutrients[key])).toEqual(micros);
    }
    expect(ids.size).toBe(2);
  });

  it('returns stored package titles and localized variants with brand in its own field', async () => {
    const barcode = '5901234123495';
    const [row] = await database.db.insert(foods).values({ source: 'off', barcode,
      name: 'Яблочный сок', name_ru: 'Сок яблочный', name_en: 'Apple juice', brand: 'Test Orchard',
      kcal: 44, protein: 0, fat: 0, carbs: 11 }).returning();
    const titles = { name: 'Яблочный сок', names: { ru: 'Сок яблочный', en: 'Apple juice' }, brand: 'Test Orchard' };
    const search = await request('foods/search?' + new URLSearchParams({ q: 'Test Orchard' }));
    expect(FoodListSchema.parse(await search.json()).foods).toContainEqual(expect.objectContaining(titles));
    expect(await (await request('foods/barcode/' + barcode)).json()).toMatchObject({ found: true, food: titles });
    expect(await (await request('foods/' + row!.id)).json()).toMatchObject(titles);
  });

  it('hides out-of-market foods from discovery without breaking old diary entries', async () => {
    const barcode = '5901234123457';
    const [food] = await database.db.insert(foods).values({
      name: 'Пробный фруктовый батончик', source: 'off', barcode, kcal: 200, protein: 5, fat: 4, carbs: 36,
    }).returning();
    await database.db.insert(foodMarketEvidence).values({
      barcode: '0' + barcode, country: 'KZ', source: 'retailer_product_page', snapshot: 'cis-catalog:test',
    });
    const day = '2026-11-09';
    const created = await request('diary', 'POST', { date: day, meal_type: 'lunch', food_id: food!.id, grams: 50 });
    expect(created.status).toBe(201);
    await database.db.update(foods).set({ catalog_hidden: true }).where(eq(foods.id, food!.id));
    await database.db.insert(foodImportRuns).values({ id: cisCatalogScopeKey, consumed: 0, report: {}, finished: true });
    vi.stubEnv('OFF_RU_LOOKUP', undefined);
    try {
      const searches = await Promise.all(['батончик', barcode].map(async (query) => {
        const response = await request('foods/search?' + new URLSearchParams({ q: query }));
        return FoodListSchema.parse(await response.json()).foods;
      }));
      expect(searches).toEqual([[], []]);
      const recent = FoodListSchema.parse(await (await request('foods/recent')).json());
      expect(recent.foods.map(({ id }) => id)).not.toContain(food!.id);
      const upstreamCalls = mockLookup.mock.calls.length;
      for (const code of [barcode, '5901234123464']) {
        expect(await (await request('foods/barcode/' + code)).json()).toEqual({ found: false, barcode: code });
      }
      expect(mockLookup).toHaveBeenCalledTimes(upstreamCalls);
      const history = DiaryResponseSchema.parse(await (await request('diary?date=' + day)).json());
      expect(history.meals.lunch).toMatchObject([{ food_id: food!.id, kcal: 100 }]);
      const details = FoodDetailSchema.parse(await (await request('foods/' + food!.id)).json());
      expect(details.markets).toMatchObject([{ country: 'KZ', source: 'retailer_product_page' }]);
    } finally {
      vi.unstubAllEnvs();
      await database.db.delete(foodImportRuns).where(eq(foodImportRuns.id, cisCatalogScopeKey));
    }
  });

  it('keeps past nutrition fixed across catalog changes, portion edits, deletion, and undo', async () => {
    const food = FoodDetailSchema.parse(await (await request('foods', 'POST', {
      name: 'Oat porridge', kcal: 90, protein: 4, fat: 2, carbs: 12, micronutrients: { iron_mg: 2 },
    })).json());
    const created = await request('diary', 'POST', { date, meal_type: 'breakfast', food_id: food.id, grams: 150 });
    expect(created.status).toBe(201);
    const entry = DiaryEntrySchema.parse(await created.json());
    expect(entry).toMatchObject({ kcal: 135, protein: 6, micronutrients_snapshot: { iron_mg: 3 } });
    await database.db.update(foods).set({ name: 'Changed', kcal: 70 }).where(eq(foods.id, food.id));
    const recent = FoodListSchema.parse(await (await request('foods/recent')).json());
    expect(recent.foods[0]?.id).toBe(food.id);
    const changed = await request('diary/' + entry.id, 'PATCH', { grams: 200, meal_type: 'lunch' });
    expect(await changed.json()).toMatchObject({ kcal: 180, food_name_snapshot: 'Oat porridge', meal_type: 'lunch' });
    await database.db.delete(foods).where(eq(foods.id, food.id));
    expect((await request('diary/' + entry.id, 'DELETE', undefined, other)).status).toBe(404);
    expect(await (await request('diary/' + entry.id, 'DELETE')).json()).toMatchObject({ food_id: null, kcal: 180 });
    expect(DiaryResponseSchema.parse(await (await request('diary?date=' + date)).json()).totals.kcal).toBe(0);
    expect((await request('diary/' + entry.id + '/restore', 'POST')).status).toBe(200);
    const day = DiaryResponseSchema.parse(await (await request('diary?date=' + date)).json());
    expect(day.meals.lunch[0]?.kcal).toBe(180);
    expect(day.totals.micronutrients).toEqual({ iron_mg: 4 });
  });

  it('holds a contradictory GTIN for review, then resolves the audited alias without changing history', async () => {
    const [main, alias] = await database.db.insert(foods).values([
      { barcode: '4600605029282', name: 'Сметана 10%', source: 'usda', kcal: 117, protein: 2.8, fat: 10, carbs: 3.9, package_quantity: 300 },
      { barcode: '04600605029282', name: 'Сметана сливочная', source: 'off', kcal: 200, protein: 3, fat: 18, carbs: 4, package_quantity: 150 },
    ]).returning();
    const stored = await request('diary', 'POST', {
      date: '2026-11-26', meal_type: 'lunch', food_id: alias!.id, grams: 30,
    });
    const entry = DiaryEntrySchema.parse(await stored.json());
    expect(entry).toMatchObject({ food_id: alias!.id, kcal: 60, grams: 30 });
    const conflict = await request('foods/barcode/4600605029282');
    expect(await conflict.json()).toMatchObject({ found: false, review_reasons: expect.arrayContaining(['package_size', 'nutrition_values']) });
    await database.db.insert(foodMerges).values({ alias_id: alias!.id, canonical_id: main!.id, gtin_key: '04600605029282',
      evidence_url: 'https://example.org/verified-label.jpg', reason: 'Reviewed test record label' });
    const scan = BarcodeResultSchema.parse(await (await request('foods/barcode/04600605029282')).json());
    expect(scan).toMatchObject({ found: true, food: { id: main!.id, package_quantity: 300 } });
    expect(await (await request('foods/' + alias!.id)).json()).toMatchObject({ id: alias!.id, canonical_id: main!.id });
    const servings = await Promise.all([
      request('diary', 'POST', { date: '2026-11-27', meal_type: 'lunch', food_id: main!.id, grams: 30 }),
      request('diary', 'POST', { date: '2026-11-27', meal_type: 'lunch', food_id: main!.id, grams: 0.5, serving_option: 'package' }),
    ]);
    expect(await servings[0]!.json()).toMatchObject({ grams: 30, kcal: 35.1 });
    expect(await servings[1]!.json()).toMatchObject({ grams: 150, kcal: 175.5, serving_snapshot: { option: 'package', quantity: 0.5 } });
    const history = DiaryResponseSchema.parse(await (await request('diary?date=2026-11-26')).json());
    expect(history.totals.kcal).toBe(60);
    expect(history.meals.lunch).toMatchObject([{ food_id: alias!.id, kcal: 60, grams: 30 }]);
  });

  it('applies training day goals without changing the base goals', async () => {
    const changed = await request('nutrition-goals', 'PUT', {
      kcal_target: 2000, protein_g: 100, fat_g: 70, carbs_g: 250,
      training_day_kcal_delta: 200, training_day_carbs_delta: 40, micro_targets: { iron_mg: 18 },
    });
    expect(changed.status).toBe(200);
    const training = DiaryResponseSchema.parse(await (await request('diary?date=' + date + '&training_planned=1')).json());
    expect(training.goals).toMatchObject({ kcal_target: 2200, carbs_g: 290 });
    expect(NutritionGoalsSchema.parse(await (await request('nutrition-goals')).json()).kcal_target).toBe(2000);
    expect((await request('diary?date=2026-02-30')).status).toBe(400);
    expect((await request('diary?date=' + date, 'GET', undefined, null)).status).toBe(401);
  });

  it('merges guest snapshots with account history, preserving meals, dates, units and unknown values', async () => {
    const oldDate = '2026-11-21';
    const payload = { grams: 150, date: oldDate, meal_type: 'lunch', source_id: 'guest:old-date:0',
      snapshot: { name: 'Local product without a catalog ID', unit: 'ml',
        amounts: { kcal: 153.12345, protein: 3, fat: 4, carbs: 12, sodium_mg: 2, micronutrients: { selenium_mcg: 7 } } } };
    const old = await request('diary', 'POST', { ...payload, source_id: 'previous-account-history',
      snapshot: { ...payload.snapshot, name: 'Previous account history' } });
    expect(old.status).toBe(201);
    const [first, parallel] = await Promise.all([request('diary', 'POST', payload), request('diary', 'POST', payload)]);
    expect([first.status, parallel.status].sort()).toEqual([200, 201]);
    const saved = DiaryEntrySchema.parse(await first.json());
    expect(DiaryEntrySchema.parse(await parallel.json()).id).toBe(saved.id);
    expect(saved).toMatchObject({ date: oldDate, meal_type: 'lunch', serving_unit: 'ml', grams: 150, food_id: null,
      kcal: 153.12345, sodium_mg: 2, micronutrients_snapshot: { selenium_mcg: 7 } });

    // The successful response may be lost. Replay returns the persisted row.
    const replay = await request('diary', 'POST', payload);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ id: saved.id, kcal: 153.12345 });
    const twin = await request('diary', 'POST', { ...payload, source_id: 'guest:old-date:1' });
    expect(twin.status).toBe(201);
    expect(DiaryEntrySchema.parse(await twin.json()).id).not.toBe(saved.id);
    const manual = await request('diary', 'POST', { ...payload, meal_type: 'dinner', grams: 1, source_id: 'guest:manual',
      snapshot: { name: 'Manual macros', unit: 'portion', unknown_macros: ['protein'],
        amounts: { kcal: 315, protein: 0, fat: 10, carbs: 30 } } });
    expect(manual.status).toBe(201);
    const legacy = await request('diary', 'POST', { ...payload, meal_type: 'snack', grams: 1, source_id: 'guest:legacy',
      snapshot: { name: 'Rice', unit: 'portion', unknown_macros: ['protein', 'fat', 'carbs'],
        amounts: { kcal: 110, protein: 0, fat: 0, carbs: 0 } } });
    expect(legacy.status).toBe(201);
    const day = DiaryResponseSchema.parse(await (await request('diary?date=' + oldDate)).json());
    expect(day.meals.lunch).toHaveLength(3);
    expect(day.meals.lunch.filter((entry) => entry.food_name_snapshot === payload.snapshot.name)).toHaveLength(2);
    expect(day.meals.lunch.find((entry) => entry.id === saved.id)).toMatchObject(saved);
    expect(day.meals.dinner).toMatchObject([{ food_name_snapshot: 'Manual macros', grams: 1, serving_unit: 'portion',
      unknown_macros: ['protein'], kcal: 315, fat: 10, carbs: 30 }]);
    expect(day.meals.snack).toMatchObject([{ food_name_snapshot: 'Rice', date: oldDate, meal_type: 'snack',
      grams: 1, serving_unit: 'portion', kcal: 110, unknown_macros: ['protein', 'fat', 'carbs'] }]);
    expect(day.totals.micronutrients.selenium_mcg).toBe(21);
    expect(DiaryResponseSchema.parse(await (await request('diary?date=' + oldDate, 'GET', undefined, other)).json())
      .meals.lunch).toEqual([]);
    expect(DiaryResponseSchema.parse(await (await request('diary?date=' + date)).json()).meals.dinner).toEqual([]);
  });

  it('initializes absent goals without replacing saved goals and updates the day with a finished workout', async () => {
    const base = { kcal_target: 2100, protein_g: 130, fat_g: 60, carbs_g: 220,
      training_day_kcal_delta: 200, training_day_carbs_delta: 30, micro_targets: { selenium_mcg: 55 } };
    expect(await (await request('nutrition-goals', 'GET', undefined, other)).json()).toBeNull();
    const initialize = (body: typeof base) => request('nutrition-goals?if_missing=1', 'PUT', body, other);
    expect(await (await initialize(base)).json()).toEqual(base);
    expect(await (await initialize({ ...base, kcal_target: 1500 })).json()).toEqual(base);
    const profileEdit = { ...base, kcal_target: 2150 };
    expect(await (await request('nutrition-goals', 'PUT', profileEdit, other)).json()).toEqual(profileEdit);
    const diaryEdit = { ...profileEdit, fat_g: 75 };
    expect(await (await request('nutrition-goals', 'PUT', diaryEdit, other)).json()).toEqual(diaryEdit);
    const readDay = async (planned = 0) => DiaryResponseSchema.parse(await (await request(
      'diary?date=' + date + '&timezone=Asia%2FYekaterinburg&training_planned=' + planned, 'GET', undefined, other,
    )).json());
    expect(await readDay()).toMatchObject({ completed_workout: false, goals: diaryEdit });
    expect(await readDay(1)).toMatchObject({ training_day: true, goals: { kcal_target: 2350, carbs_g: 250 } });
    expect(await readDay()).toMatchObject({ training_day: false, goals: { kcal_target: 2150, carbs_g: 220 } });
    await database.db.insert(sessions).values({ id: randomUUID(), ownerId: other, cycleNumber: 1,
      status: 'finished', startedAt: new Date('2026-11-24T20:00:00Z'), finishedAt: new Date('2026-11-24T20:30:00Z') });
    expect(await readDay()).toMatchObject({ training_day: true, completed_workout: true,
      goals: { kcal_target: 2350, carbs_g: 250, fat_g: 75 } });
    expect(await (await request('nutrition-goals', 'GET', undefined, other)).json()).toEqual(diaryEdit);
  });

  it('normalizes GS1, coalesces live lookups and reuses the cached product without zeros for missing micros', async () => {
    const path = 'foods/barcode/' + encodeURIComponent(']d2010460702539240821ABC');
    const [first, parallel] = await Promise.all([request(path), request(path)]);
    expect(first.status).toBe(200);
    const results = await Promise.all([first, parallel].map(async (response) => BarcodeResultSchema.parse(await response.json())));
    expect(results.every((result) => result.found)).toBe(true);
    const live = results.find((result) => result.found && result.source === 'off_live_cached');
    if (!live?.found) throw new Error('Expected cached food');
    expect(live).toMatchObject({ source: 'off_live_cached', barcode: '4607025392408',
      food: { package_quantity: 140, name: 'Test muesli', brand: 'Test' } });
    expect(live.food.micronutrients).toEqual({ iron_mg: 4 });
    expect(await (await request(path)).json()).toMatchObject({ source: 'local' });
    expect(mockLookup).toHaveBeenCalledTimes(1);
    expect((await (await request('foods/barcode/96385074')).json())).toEqual({ found: false, barcode: '96385074' });
    expect((await request('foods/barcode/fake-code')).status).toBe(400);
    expect(mockLookup).toHaveBeenCalledTimes(2);
  });

  it('distinguishes upstream timeouts, errors, and malformed product responses from confirmed misses', async () => {
    const path = 'foods/barcode/036000291452';
    mockLookup.mockImplementationOnce(async (_url, { signal }) => {
      if (!signal) throw new Error('Expected upstream deadline');
      return new Promise<Response>((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    });
    const timeout = await request(path);
    expect(timeout.status).toBe(504);
    expect(await timeout.json()).toMatchObject({ error: { code: 'food_lookup_timeout' } });

    mockLookup.mockResolvedValueOnce(new Response(null, { status: 503 }));
    const upstream = await request(path);
    expect(upstream.status).toBe(502);
    expect(await upstream.json()).toMatchObject({ error: { code: 'food_lookup_upstream' } });

    mockLookup.mockResolvedValueOnce(Response.json({ status: 1 }));
    const malformed = await request(path);
    expect(malformed.status).toBe(502);
    expect(await malformed.json()).toMatchObject({ error: { code: 'food_lookup_upstream' } });

    mockLookup.mockResolvedValueOnce(Response.json({ status: 0 }));
    expect(await (await request(path)).json()).toEqual({ found: false, barcode: '0036000291452' });
    const newFood = await request('foods', 'POST', {
      name: 'Unknown package', barcode: '0036000291452', kcal: 80, protein: 6, carbs: 10, fat: 2,
    });
    expect(newFood.status).toBe(201);
    const day = DiaryResponseSchema.parse(await (await request('diary?date=2026-11-17')).json());
    expect(Object.values(day.meals).flat()).toEqual([]);
  }, 10_000);

  it.each([
    ['g', '0000096385081', '96385081', '2026-11-18', 'lunch'],
    ['ml', '0042100005264', '0042100005264', '2026-11-19', 'dinner'],
  ] as const)('uses an exact catalog match and only saves a confirmed 150 %s serving', async (unit, storedCode, barcode, selectedDate, meal) => {
    const [food] = await database.db.insert(foods).values({
      name: 'Scan serving test ' + unit, barcode: storedCode, serving_unit: unit,
      source: 'usda', kcal: 80, protein: 6, carbs: 10, fat: 2,
    }).returning();
    const before = mockLookup.mock.calls.length;
    const scan = BarcodeResultSchema.parse(await (await request('foods/barcode/' + barcode)).json());
    expect(scan).toMatchObject({ found: true, source: 'local', barcode, food: { id: food!.id, serving_unit: unit } });
    expect(mockLookup).toHaveBeenCalledTimes(before);
    const day = () => request('diary?date=' + selectedDate).then((response) => response.json()).then(DiaryResponseSchema.parse);
    expect((await day()).meals[meal]).toEqual([]);

    const serving = { date: selectedDate, meal_type: meal, food_id: food!.id, grams: 150, source_id: 'scan:' + unit };
    const saved = await request('diary', 'POST', serving);
    expect(saved.status).toBe(201);
    expect((await request('diary', 'POST', serving)).status).toBe(200);
    expect((await day()).meals[meal]).toMatchObject([{
      date: selectedDate, meal_type: meal, serving_unit: unit, grams: 150, kcal: 120, protein: 9, carbs: 15, fat: 3,
    }]);
  });

  it('repeats saved product, manual, and deleted recipe snapshots and deduplicates each confirmation', async () => {
    const sourceDay = '2026-10-31';
    const destination = '2026-11-01';
    const meal = 'lunch';
    const food = FoodDetailSchema.parse(await (await request('foods', 'POST', {
      name: 'Beans', kcal: 80, protein: 6, carbs: 10, fat: 2, fiber: 4, sugar: 0,
    })).json());
    const recipe = RecipeDetailSchema.parse(await (await request('recipes', 'POST', {
      name: 'Bean stew', servings: 1, finished_weight: 250, instructions: null,
      ingredients: [
        { text: 'Beans', food_id: food.id, quantity: 100, unit: 'g' },
        { text: 'Unknown sauce', food_id: null, quantity: 100, unit: 'g' },
      ],
    })).json());
    expect(recipe.partial_nutrients).toEqual(['fiber', 'sugar']);
    const save = async (position: Record<string, unknown>) => DiaryEntrySchema.parse(await (await request(
      'diary', 'POST', { date: sourceDay, meal_type: meal, grams: 1, ...position },
    )).json());
    const entries = [
      await save({ food_id: food.id, grams: 150 }),
      await save({ source_id: 'history-manual', snapshot: { name: 'Manual drink', unit: 'portion',
        amounts: { kcal: 33, fat: 0, carbs: 7, protein: 0 }, unknown_macros: ['protein'] } }),
      await save({ source_id: 'recipe:history-test', snapshot: { name: recipe.name, unit: 'portion',
        amounts: recipe.nutrition, unknown_macros: recipe.unknown_macros, partial_macros: recipe.partial_macros,
        partial_nutrients: recipe.partial_nutrients } }),
    ];
    expect((await request('recipes/' + recipe.id, 'DELETE')).status).toBe(200);
    expect((await request('recipes/' + recipe.id)).status).toBe(404);
    const input = {
      source_date: sourceDay, source_meal: meal, date: destination, meal_type: 'dinner',
      confirmation: randomUUID(), entry_ids: entries.map(({ id }) => id),
    };
    const repeat = async (body: typeof input) => RepeatMealResultSchema.parse(await (await request('diary/repeat', 'POST', body)).json()).entries;
    const [first, retry] = await Promise.all([repeat(input), repeat(input)]);
    expect(retry).toEqual(first);
    expect(first).toHaveLength(3);
    first.forEach((entry, index) => {
      const { id: _id, date: _date, meal_type: _meal, food_id: _food, created_at: _created, ...snapshot } = entries[index]!;
      expect(entry).toMatchObject({ date: destination, meal_type: 'dinner', ...snapshot });
    });
    const separate = await repeat({ ...input, confirmation: randomUUID() });
    expect(separate[0]?.id).not.toBe(first[0]?.id);
    expect(separate).toHaveLength(3);
    const filtered = await repeat({ ...input, date: '2026-11-03', confirmation: randomUUID(), entry_ids: [entries[0]!.id] });
    expect(filtered).toMatchObject([{ date: '2026-11-03', food_name_snapshot: 'Beans' }]);
    expect((await request('diary/repeat', 'POST', {
      ...input, date: '2026-11-02', confirmation: randomUUID(), entry_ids: [entries[0]!.id, randomUUID()],
    })).status).toBe(404);
    expect((await request('diary/' + entries[0]!.id, 'DELETE')).status).toBe(200);
    expect(await repeat(input)).toEqual(first);
    const day = () => request('diary?date=' + destination).then((response) => response.json()).then(DiaryResponseSchema.parse);
    const history = () => request('diary/history?start=2026-11-01&end=2026-11-30')
      .then((response) => response.json()).then(DiaryHistorySchema.parse);
    const assertTotalsAgree = async () => {
      const daily = await day();
      const monthly = await history();
      expect(monthly.days[destination]).toMatchObject({ totals: daily.totals, completeness: daily.completeness });
      expect(monthly.days['2026-11-02']).toBeUndefined();
      expect(monthly.days[sourceDay]).toBeUndefined();
      return daily;
    };
    const before = await assertTotalsAgree();
    expect(before.meals.dinner).toHaveLength(6);
    expect(before).toMatchObject({ totals: { fiber: 20, sugar: 0 },
      completeness: { kcal: 'partial', fiber: 'partial', sugar: 'partial', fat: 'partial', sodium_mg: 'missing' } });
    expect((await request('diary/' + first[0]!.id, 'PATCH', { grams: 100 })).status).toBe(200);
    expect((await assertTotalsAgree()).totals.kcal).toBe(before.totals.kcal - 40);
    expect((await request('diary/' + first[2]!.id, 'DELETE')).status).toBe(200);
    expect((await assertTotalsAgree()).totals.kcal).toBe(before.totals.kcal - 120);
    expect((await request('diary/' + first[2]!.id + '/restore', 'POST')).status).toBe(200);
    expect((await assertTotalsAgree()).totals.kcal).toBe(before.totals.kcal - 40);
  });

  it('distinguishes known zero from an empty date and incorporates synced snapshots in both diary and history', async () => {
    const date = '2026-04-30';
    const history = async () => DiaryHistorySchema.parse(await (await request(
      'diary/history?start=2026-04-27&end=2026-05-03', 'GET', undefined, other,
    )).json());
    expect((await history()).days[date]).toBeUndefined();
    const position = {
      date, meal_type: 'lunch', source_id: 'offline:water:0', grams: 150,
      snapshot: { name: 'Water', unit: 'ml', amounts: { kcal: 0, protein: 0, carbs: 0, fat: 0, sodium_mg: 0 } },
    };
    expect((await request('diary', 'POST', position, other)).status).toBe(201);
    expect((await request('diary', 'POST', position, other)).status).toBe(200);
    const entry = (await history()).days[date];
    expect(entry).toMatchObject({ count: 1, totals: { kcal: 0, sodium_mg: 0 },
      completeness: { kcal: 'complete', sodium_mg: 'complete', fiber: 'missing' } });
    expect((await history()).days['2026-05-01']).toBeUndefined();
    const day = DiaryResponseSchema.parse(await (await request('diary?date=' + date, 'GET', undefined, other)).json());
    expect(entry).toMatchObject({ totals: day.totals, completeness: day.completeness });
    expect(day.meals.lunch).toHaveLength(1);
  });

  it('prioritizes brand and product terms across fields without losing later matches', async () => {
    const [first, second] = await database.db.insert(foods).values([
      { name: 'Brownie Chocolate', brand: 'Bombbar', source: 'off', kcal: 322, protein: 20, fat: 10, carbs: 38 },
      { name: 'Brownie Hazelnut', brand: 'Bombbar', source: 'off', kcal: 315, protein: 21, fat: 12, carbs: 30 },
      { name: 'Paleo treats brownie bomb', source: 'usda', kcal: 300, protein: 6, fat: 15, carbs: 35 },
    ]).returning();
    const find = async (q: string, cursor?: string) => FoodListSchema.parse(await (await request(
      'foods/search?' + new URLSearchParams({ q, limit: '1', ...(cursor && { cursor }) }), 'GET', undefined, null,
    )).json());
    const page = await find('bombbar brownie');
    expect(page.foods[0]).toMatchObject({ id: first!.id, unknown_macros: [] });
    expect(page.next_cursor).toBeTruthy();
    const next = await find('bombbar brownie', page.next_cursor!);
    expect(next.foods[0]).toMatchObject({ id: second!.id, unknown_macros: [] });
    expect(next.next_cursor).toBeNull();
  });

  it('ranks an exact phrase above unrelated products that match individual query tokens', async () => {
    await database.db.insert(foods).values([
      { source: 'off', source_key: 'off:test-cola-phrase', name: 'Пробный бренд Кола без сахара', quality: 4, serving_unit: 'ml' },
      { source: 'off', source_key: 'off:test-cola-token', name: 'Шоколад без сахара', quality: 20, serving_unit: 'g' },
    ]);
    const response = await request('foods/search?' + new URLSearchParams({ q: 'кола без сахара', limit: '1' }),
      'GET', undefined, null);
    expect(FoodListSchema.parse(await response.json()).foods[0]?.name).toBe('Пробный бренд Кола без сахара');
  });

  it('paginates exact, folded and fuzzy matches without exposing another account\'s barcode card', async () => {
    const barcode = '4006381333931';
    const products = [
      { name: 'Ёлочный йогурт', name_ru: 'Ёлочный йогурт', name_en: 'Fir yoghurt', brand: 'Северный', barcode,
        aliases: 'лесной десерт' },
      { name: 'Ёлочный йогурт с ягодами', brand: 'Северный', barcode: null },
      { name: 'Ёлочный йогурт клубничный', brand: 'Северный', barcode: null },
    ];
    const [main] = await database.db.insert(foods).values(products.map((product) => ({
      ...product, source: 'usda' as const, verified: true, kcal: 70, protein: 3, fat: 4, carbs: 6,
    }))).returning();
    const [otherSource] = await database.db.insert(foods)
      .values({ ...products[0]!, source: 'off', kcal: 90, protein: 2, fat: 3, carbs: 8 }).returning();
    const privateResponse = await request('foods', 'POST', { name: 'Личная версия йогурта', barcode, kcal: 25, protein: 1, fat: 0, carbs: 4 });
    expect(privateResponse.status).toBe(201);
    const privateCard = FoodDetailSchema.parse(await privateResponse.json());
    expect(privateCard.id).not.toBe(main!.id);
    expect((await request('foods/' + privateCard.id, 'GET', undefined, other)).status).toBe(404);
    expect((await request('foods/' + privateCard.id, 'GET', undefined, null)).status).toBe(404);
    expect((await request('foods/' + privateCard.id)).status).toBe(200);
    async function find(q: string, account: string | null = null, limit = 20, cursor?: string, mine?: string) {
      const params = new URLSearchParams({ q, limit: String(limit), ...(cursor && { cursor }), ...(mine && { mine }) });
      return FoodListSchema.parse(await (await request('foods/search?' + params, 'GET', undefined, account)).json());
    }
    expect((await find(barcode, other)).foods.map(({ id }) => id)).toEqual([main!.id]);
    expect((await find(barcode, user, 20, undefined, '1')).foods.map(({ id }) => id)).toEqual([privateCard.id]);
    expect(await (await request('foods/barcode/' + barcode)).json()).toMatchObject({ food: { id: main!.id, kcal: 70 } });
    expect((await find('елочный йогурт')).foods[0]?.id).toBe(main!.id);
    expect((await find('Fir yoghurt')).foods[0]?.id).toBe(main!.id);
    expect((await find('лесной десерт')).foods[0]?.id).toBe(main!.id);
    expect((await find('елочный йогрт')).foods.some(({ id }) => id === main!.id)).toBe(true);
    expect((await find('ёл')).foods.map(({ id }) => id)).toEqual(expect.arrayContaining([main!.id]));
    expect((await find('Се')).foods.map(({ id }) => id)).toEqual(expect.arrayContaining([main!.id]));

    const [literal] = await database.db.insert(foods).values([
      { name: '6% тест префикса', source: 'usda', kcal: 70 },
      { name: '60 тест префикса', source: 'usda', kcal: 70 },
    ]).returning();
    expect((await find('6%')).foods.map(({ id }) => id)).toEqual([literal!.id]);

    const allPublic = (await find('', null, 50)).foods.map(({ id }) => id);
    expect(allPublic).toContain(main!.id);
    expect(allPublic).not.toContain(otherSource!.id);
    expect(allPublic).not.toContain(privateCard.id);
    expect((await find('', user, 50)).foods.map(({ id }) => id)).toContain(privateCard.id);
    expect((await find('', user, 50, undefined, '1')).foods.map(({ id }) => id)).toContain(privateCard.id);
    expect((await find('', other, 50, undefined, '1')).foods.map(({ id }) => id)).not.toContain(privateCard.id);
    const firstPublic = await find('', null, 2);
    expect(firstPublic.next_cursor).toBeTruthy();
    const laterPublic = await find('', null, 50, firstPublic.next_cursor!);
    expect([...firstPublic.foods, ...laterPublic.foods].map(({ id }) => id)).toEqual(allPublic);

    const expected = (await find('Северный')).foods.map(({ id }) => id);
    expect(expected).toHaveLength(3);
    expect(await find('СЕВЕРНЫЙ')).toMatchObject({
      foods: expected.map((id) => ({ id, brand: 'Северный' })),
    });
    const first = await find('Северный', null, 1);
    expect(first.next_cursor).toBeTruthy();
    const next = await find('Северный', null, 1, first.next_cursor!);
    const last = await find('Северный', null, 1, next.next_cursor!);
    expect([...first.foods, ...next.foods, ...last.foods].map(({ id }) => id)).toEqual(expected);
    expect(last.next_cursor).toBeNull();
    expect((await request('foods/search?q=unrelated&cursor=' + first.next_cursor, 'GET', undefined, null)).status).toBe(400);

    // Historical records remain readable even when the linked old shared card is now private.
    const before = await request('diary', 'POST', { date, meal_type: 'lunch', food_id: privateCard.id, grams: 100 }, user);
    expect(before.status).toBe(201);
    const entry = DiaryEntrySchema.parse(await before.json());
    const ownHistory = DiaryResponseSchema.parse(await (await request('diary?date=' + date)).json());
    expect(ownHistory.meals.lunch.find(({ id }) => id === entry.id)).toMatchObject({ kcal: 25 });
    const [stored] = await database.db.select().from(diaryEntries).where(eq(diaryEntries.id, entry.id));
    const oldSharedId = randomUUID();
    await database.db.insert(diaryEntries).values({ ...stored!, id: oldSharedId, user_id: other });
    const otherHistory = DiaryResponseSchema.parse(await (await request('diary?date=' + date, 'GET', undefined, other)).json());
    expect(otherHistory.meals.lunch.find(({ id }) => id === oldSharedId)).toMatchObject({
      food_id: privateCard.id, kcal: 25, food_name_snapshot: privateCard.name,
    });
    const exported = await (await request('foods/sources/off', 'GET', undefined, null)).text();
    const lines = exported.trim().split('\n').map((line) => JSON.parse(line));
    expect(lines[0]).toMatchObject({ source: 'Open Food Facts and contributors' });
    expect(lines.slice(1).length).toBeGreaterThan(0);
    expect(lines.slice(1).every((food) => food.source === 'off')).toBe(true);
    expect(exported).not.toContain(privateCard.id);
  });
});

