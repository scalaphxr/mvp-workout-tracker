import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createDb, eq, executeRows, sql, users } from '@mvp/db';
import { gtinKey, normalizeBarcode } from '@mvp/domain';
import { BarcodeResultSchema, DiaryEntrySchema, FoodListSchema } from '@mvp/schemas';
import { SignJWT } from 'jose';
import { createApp } from '../src/app';
import { searchableFood } from '../src/food-search';
import { commonQueries } from './catalog-common-queries';

const database = process.env.DATABASE_URL;
if (!database) throw new Error('Set DATABASE_URL to a disposable staging database');
const handle = await createDb(database);
let temporaryOwner: string | undefined;
const fold = (value: string) => value.normalize('NFKC').toLowerCase().replaceAll('ё', 'е');
const tokens = (value: string) => new Set(fold(value).match(/[\p{L}\p{N}]{3,}/gu) ?? []);
const labelMatch = (reference: string, found: string) => {
  const expected = tokens(reference), actual = tokens(found);
  return expected.size > 0 && [...expected].filter((word) => actual.has(word)).length / expected.size >= 0.6;
};
const hash = (value: string) => createHash('sha256').update('mvp-ru-kz-barcodes-v1:' + value).digest('hex');
type Observation = { product_code: string; product_name: string; date: string; location_id: number };

try {
  const { db } = handle;
  const jwtSecret = 'local-catalog-quality-benchmark';
  const app = createApp({ db, jwtSecret, adminToken: undefined, now: () => new Date(),
    mailer: { async sendLoginCode() {} }, foodLookupFetch: async () => new Response(null, { status: 404 }) });
  if (commonQueries.length !== 100) throw new Error('Expected 100 common search queries');
  const queries = [];
  for (const [q, target] of commonQueries) {
    const response = await app.request('/api/foods/search?' + new URLSearchParams({ q, limit: '5' }));
    const found = FoodListSchema.parse(await response.json()).foods;
    const expected = new RegExp(target.replaceAll('\\\\', '\\'), 'iu');
    const fat = q.match(/(\d+(?:[.,]\d+)?)\s*%/)?.[1]?.replace(',', '.');
    const relevant = (item: typeof found[number]) => {
      const label = fold(`${item.name} ${item.names?.ru ?? ''} ${item.brand ?? ''}`);
      const percentages = [...label.matchAll(/(\d+(?:[.,]\d+)?)\s*%/g)].map((match) => match[1]?.replace(',', '.'));
      return expected.test(label) && (!fat || percentages.includes(fat) || item.attributes?.fat_percent === Number(fat));
    };
    queries.push({ q, first: found[0]?.name ?? null, top: !!found[0] && relevant(found[0]), top5: found.some(relevant) });
  }
  const observations = JSON.parse(await readFile(new URL('../../../packages/content/catalog/open-prices-controls-ru-kz-2026-12-02.json', import.meta.url),
    'utf8')) as Record<'RU' | 'KZ', Observation[]>;
  const used = new Set<string>();
  const barcodes = [];
  for (const country of ['RU', 'KZ'] as const) {
    const selected = observations[country].filter(({ product_name }) => !!product_name && /\p{L}/u.test(product_name))
      .sort((a, b) => hash(a.product_code).localeCompare(hash(b.product_code)));
    let tested = 0;
    for (const control of selected) {
      const code = normalizeBarcode(control.product_code);
      const key = code && gtinKey(code);
      if (!code || !key || used.has(key)) continue;
      used.add(key);
      const response = await app.request('/api/foods/barcode/' + code);
      const found = BarcodeResultSchema.parse(await response.json());
      const identity = found.found && labelMatch(control.product_name, `${found.food.name} ${found.food.names?.ru ?? ''} ${found.food.brand ?? ''}`);
      barcodes.push({ country, gtin: code, label: control.product_name, retail_date: control.date, location: control.location_id,
        retail_evidence_url: `https://prices.openfoodfacts.org/products/${control.product_code}`,
        found: found.found, match: found.found && gtinKey(found.food.barcode ?? '') === key, identity,
        reasons: found.found ? [] : found.review_reasons ?? [], name: found.found ? found.food.name : null });
      if (++tested === 50) break;
    }
    if (tested !== 50) throw new Error('Fewer than 50 valid codes for ' + country);
  }
  const owner = randomUUID();
  await db.insert(users).values({ id: owner });
  temporaryOwner = owner;
  const token = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(owner)
    .setExpirationTime('10m').sign(new TextEncoder().encode(jwtSecret));
  const labelCases = [
    { code: '4600605029282', option: undefined, quantity: 30, expected: 35.1, package: 300, label: 'Prostokvashino 10%' },
    { code: '4600605029282', option: 'package', quantity: 0.5, expected: 175.5, package: 300, label: 'Prostokvashino 10%' },
    { code: '4650075427750', option: undefined, quantity: 250, expected: 105, package: 1000, label: 'Dobry Cola 1 l' },
    { code: '3017620422003', option: undefined, quantity: 15, expected: 80.85, package: 400, label: 'Nutella 400 g' },
    { code: '0008077102214', option: undefined, quantity: 26, expected: 140, package: 260, label: 'Meiji Strawberry 260 g' },
    { code: '4870207314196', option: 'package', quantity: 0.5, expected: 347.4, package: 900, label: 'FoodMaster forest berries 900 g' },
  ];
  const servingEvidence: Record<string, string> = {
    '4600605029282': 'https://yarcheplus.ru/product/smetana-23388',
    '4650075427750': 'https://zpp.rospotrebnadzor.ru/Core/Content/SvodFile?cid=524013&fid=0',
    '3017620422003': 'https://images.openfoodfacts.org/images/products/301/762/042/2003/185.jpg',
    '0008077102214': 'https://fdc.nal.usda.gov/food-details/2011329/nutrients',
    '4870207314196': 'https://foodmaster.kz/ru/catalog/foodmaster-zhivoi-pitevoi-iogurt-so-vkusom-lesnykh-iagod-2-5',
  };
  const servings = [];
  for (const test of labelCases) {
    const evidence_url = servingEvidence[test.code];
    const scan = BarcodeResultSchema.parse(await (await app.request('/api/foods/barcode/' + test.code)).json());
    if (!scan.found) { servings.push({ ...test, evidence_url, passed: false, reasons: scan.review_reasons }); continue; }
    const save = await app.request('/api/diary', { method: 'POST', headers: { Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json' }, body: JSON.stringify({ date: '2026-12-05', meal_type: 'lunch', food_id: scan.food.id,
      grams: test.quantity, serving_option: test.option }) });
    const raw = await save.json();
    const entry = DiaryEntrySchema.safeParse(raw);
    const observed = entry.success ? entry.data.kcal : null;
    servings.push({ ...test, evidence_url, observed, passed: save.status === 201 && scan.food.package_quantity === test.package &&
      observed !== null && Math.abs(observed - test.expected) < 0.02 });
  }
  const [coverage] = await executeRows(db, sql`
    with published as (select f.* from foods f where f.source <> 'user' and ${searchableFood('f')}),
    nutrient_keys(key) as (select unnest(array['kcal','protein','fat','carbs','fiber','sugar','saturated_fat','sodium_mg',
      'calcium_mg','iron_mg','magnesium_mg','potassium_mg','zinc_mg','iodine_mcg','selenium_mcg','omega3_g','vit_a_mcg','vit_b1_mg',
      'vit_b2_mg','vit_b3_mg','vit_b6_mg','vit_b9_mcg','vit_b12_mcg','vit_c_mg','vit_d_mcg','vit_e_mg','vit_k_mcg']))
    select count(*) as published, count(*) filter (where gtin_key is not null) as barcoded, count(distinct gtin_key) as unique_keys,
      count(*) filter (where num_nonnulls(kcal,protein,fat,carbs) = 4) as full_core,
      count(*) filter (where num_nonnulls(kcal,protein,fat,carbs) = 4 and
        (package_quantity is not null or catalog_attributes ? 'net_content')) as full_core_with_package,
      count(*) filter (where package_quantity is not null or catalog_attributes ? 'net_content') as packages,
      count(package_quantity) as package_convertible,
      count(*) filter (where name ~ '[А-Яа-яЁё]' or name_ru ~ '[А-Яа-яЁё]') as russian,
      count(*) filter (where nutrition_record is not null) as provenance,
      (select count(*) from foods) as total, (select count(*) from food_merges) as merged,
      (select count(*) from foods where serving_unit = 'g' and sodium_mg > 100000) as extreme_sodium,
      count(*) filter (where nutrition_record #>> '{profiles,as_sold,state}' = 'review') as review_profiles,
      count(*) filter (where nutrition_record #> '{profiles,as_prepared}' is not null) as prepared_profiles,
      (select count(distinct food_id) from food_servings s join published p on p.id=s.food_id where not s.is_default) as measured_servings,
      (select jsonb_object_agg(country,n) from (select e.country,count(distinct p.gtin_key) n from food_market_evidence e
        join published p on catalog_gtin_key(e.barcode) = p.gtin_key where e.country in ('RU','KZ') group by e.country) m) as regions,
      (select jsonb_object_agg(key,n) from (select nk.key,count(*) filter (where v.data ? nk.key) n
        from nutrient_keys nk cross join published p cross join lateral (select jsonb_strip_nulls(jsonb_build_object('kcal',p.kcal,
          'protein',p.protein,'fat',p.fat,'carbs',p.carbs,'fiber',p.fiber,'sugar',p.sugar,'saturated_fat',p.saturated_fat,
          'sodium_mg',p.sodium_mg)) || p.micronutrients as data) v group by nk.key) nutrients) as nutrients
    from published`);
  console.log(JSON.stringify({ coverage, summary: { totalQueries: queries.length, top: queries.filter((x) => x.top).length,
    top5: queries.filter((x) => x.top5).length, totalBarcodes: barcodes.length, found: barcodes.filter((x) => x.found).length,
    keyMatch: barcodes.filter((x) => x.match).length, identityByRetailText: barcodes.filter((x) => x.identity).length,
    inReview: barcodes.filter((x) => x.reasons.length).length, servings: servings.filter((x) => x.passed).length },
  queries, barcodes, servings }, null, 2));
} finally {
  if (temporaryOwner) await handle.db.delete(users).where(eq(users.id, temporaryOwner));
  await handle.close();
}
