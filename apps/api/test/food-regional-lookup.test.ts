import { createDb, eq, executeRows, foodImportRuns, foodMarketEvidence, foods, sql } from '@mvp/db';
import { BarcodeResultSchema, FoodListSchema } from '@mvp/schemas';
import { expect, it, vi } from 'vitest';

import { createApp } from '../src/app';
import { cisCatalogScopeKey } from '../src/food-catalog-visibility';

it('exempts only reviewed generic references from retail GTIN filtering', async () => {
  const database = await createDb('pglite://memory');
  try {
    await database.migrate();
    const sample = { source: 'usda', source_key: 'usda:173944', provider_id: '173944', name: 'Банан', name_ru: 'Банан',
      serving_unit: 'g', kcal: 89, protein: 1.09, fat: 0.33, carbs: 22.84, nutrition_record: {
        source_url: 'https://fdc.nal.usda.gov/food-details/173944/nutrients', profiles: { as_sold: {
          normalized: { amount: 100, unit: 'g' }, values: { kcal: 89, protein: 1.09, fat: 0.33, carbs: 22.84 },
        } },
      } };
    const eligible = async (patch: Record<string, unknown>) => {
      const [row] = await executeRows<{ allowed: boolean }>(database.db, sql`
        select catalog_reference_ingredient(jsonb_populate_record(null::foods, ${JSON.stringify({ ...sample, ...patch })}::jsonb)) as allowed`);
      return row?.allowed;
    };
    expect(await eligible({})).toBe(true);
    for (const patch of [{ barcode: '5901234123464' }, { brand: 'Brand' }, { source: 'user' }, { name_ru: null },
      { serving_unit: 'ml' }, { protein: null }, { kcal: 50 }, { source_key: 'usda:170904', provider_id: '170904' },
      { nutrition_record: null }]) expect(await eligible(patch)).toBe(false);
  } finally {
    await database.close();
  }
}, 20_000);

it('only adds complete Russian-market products to a regional catalog and makes them searchable', async () => {
  const database = await createDb('pglite://memory');
  const { db } = database;
  try {
    await database.migrate();
    await db.insert(foodImportRuns).values({ id: cisCatalogScopeKey, consumed: 0, report: {}, finished: true });
    const code = '5901234123464';
    const product = { code, product_name_ru: 'Тестовый лимонад', brands: 'Демо', countries_tags: ['en:russia'],
      last_modified_t: 1700000000, nutrition_data_per: '100ml', quantity: '500 ml',
      nutriments: { 'energy-kcal_100g': 40, proteins_100g: 0, fat_100g: 0, carbohydrates_100g: 10 } };
    const lookup = vi.fn(async () => Response.json({ status: 1, product }));
    const app = createApp({ db, jwtSecret: 'regional-catalog-test-secret', now: () => new Date(),
      mailer: { async sendLoginCode() {} }, foodLookupFetch: lookup });
    const scan = async () => BarcodeResultSchema.parse(await (await app.request('/api/foods/barcode/' + code)).json());
    const search = async () => FoodListSchema.parse(await (await app.request('/api/foods/search?q=лимонад')).json()).foods;
    vi.stubEnv('OFF_RU_LOOKUP', '0');
    expect(await scan()).toMatchObject({ found: false });
    expect(lookup).not.toHaveBeenCalled();
    vi.stubEnv('OFF_RU_LOOKUP', '1');
    for (const patch of [{ countries_tags: ['en:france'] }, { code: undefined }, { last_modified_t: undefined },
      { nutrition_data_per: undefined }, { nutriments: { ...product.nutriments, proteins_100g: undefined } }]) {
      lookup.mockResolvedValueOnce(Response.json({ status: 1, product: { ...product, ...patch } }));
      expect(await scan()).toMatchObject({ found: false });
    }
    expect(await db.select().from(foods).where(eq(foods.barcode, code))).toHaveLength(0);
    expect(await db.select().from(foodMarketEvidence).where(eq(foodMarketEvidence.barcode, '0' + code))).toHaveLength(0);
    expect(await search()).toHaveLength(0);
    const [first, second] = await Promise.all([scan(), scan()]);
    const expected = { name: product.product_name_ru, brand: 'Демо', kcal: 40, protein: 0, fat: 0, carbs: 10,
      serving_unit: 'ml', unknown_macros: [] };
    expect(first).toMatchObject({ found: true, source: 'off_live_cached', food: { ...expected,
      markets: [{ country: 'RU', source: 'off_country', snapshot: 'off-live:1700000000' }] } });
    expect(second).toMatchObject({ found: true, food: expected });
    expect(await scan()).toMatchObject({ found: true, source: 'local', food: expected });
    expect(lookup).toHaveBeenCalledTimes(6);
    expect(await search()).toMatchObject([expected]);
    expect(await db.select().from(foods).where(eq(foods.barcode, code))).toHaveLength(1);
    await db.update(foods).set({ catalog_hidden: true }).where(eq(foods.barcode, code));
    expect(await scan()).toMatchObject({ found: false });
    expect(lookup).toHaveBeenCalledTimes(6);
  } finally {
    vi.unstubAllEnvs();
    await database.close();
  }
}, 20_000);
