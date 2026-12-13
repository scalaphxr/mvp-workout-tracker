// Full source rehearsal only. Never read DATABASE_URL or publish English-only records.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createDb, executeRows, sql } from '@mvp/db';
import { importFoodRows } from './food-import';
import { mapUsda, type FoodImport } from './food-sources';
import { localizeFndds } from './fndds-localization';

// Independent check against FNDDS units, including RAE rather than IU for vitamin A.
const fields = [
  [1008, 'kcal', 'kcal'], [1003, 'protein', 'g'], [1004, 'fat', 'g'], [1005, 'carbs', 'g'],
  [1087, 'calcium_mg', 'mg'], [1089, 'iron_mg', 'mg'], [1090, 'magnesium_mg', 'mg'],
  [1092, 'potassium_mg', 'mg'], [1093, 'sodium_mg', 'mg'], [1095, 'zinc_mg', 'mg'],
  [1106, 'vit_a_mcg', 'µg'], [1162, 'vit_c_mg', 'mg'], [1114, 'vit_d_mcg', 'µg'], [1178, 'vit_b12_mcg', 'µg'],
] as const;
type SurveyRow = { fdcId: number; description: string; foodNutrients: {
  nutrient: { id: number; unitName: string }; amount: number;
}[] };

const input = process.argv[2];
if (!input) throw new Error('Expected surveyDownload.json (FNDDS 2024-10-31)');
const bytes = await readFile(input);
const sha256 = createHash('sha256').update(bytes).digest('hex');
assert.equal(sha256, '2e7eb9fda92adf1d4d784dba5eaa3a7fd4418cd86ccff383c7c9294d79e9b808', 'Unexpected FNDDS snapshot');
const { SurveyFoods: source } = JSON.parse(bytes.toString('utf8')) as { SurveyFoods: SurveyRow[] };
assert.equal(source.length, 5432);
assert.equal(new Set(source.map(row => row.fdcId)).size, source.length);
const rejected: Record<string, unknown[]> = {};
const batch: FoodImport[] = [];
for (const row of source) {
  const translation = localizeFndds(row.fdcId, row.description);
  const item = mapUsda(translation ? { ...row, mvpName: translation.name } : row, false);
  if (item && translation) item.food.aliases = [item.food.aliases, ...translation.aliases].filter(Boolean).join(' ');
  if (!item) { (rejected.unmapped ??= []).push(row.fdcId); continue; }
  const { kcal, protein, fat, carbs, nutrition_record } = item.food;
  const issue = nutrition_record?.profiles.as_sold.issues.find(i => i.severity === 'excluded');
  if (issue) (rejected[issue.code] ??= []).push(row.fdcId);
  else if (!nutrition_record || ![kcal, protein, fat, carbs].every(v => v != null && Number.isFinite(Number(v)) && Number(v) >= 0)) {
    (rejected.incomplete ??= []).push(row.fdcId);
  } else batch.push(item);
}
assert.deepEqual(rejected, {
  unmapped: [2705383], sugars_above_carbs: [2705393, 2705740, 2710154, 2710155, 2710213],
  energy_limit: [2710166], zero_energy: [2710264, 2710266],
}, 'Review any change in rejected records for this pinned release');
async function* rows() { yield* batch; }
const handle = await createDb('pglite://memory');
try {
  await handle.migrate();
  // Migrations seed OFF and other examples even in a fresh PGlite instance.
  // Clear only the fixture rows of this disposable in-memory database.
  await handle.db.execute(sql`delete from foods`);
  assert.deepEqual(await executeRows(handle.db, sql`select id from foods limit 1`), []);
  const rollback = new Error('planned rollback');
  await assert.rejects(handle.db.transaction(async tx => {
    const dry = await importFoodRows(tx, rows(), { dryRun: true });
    const write = await importFoodRows(tx, rows());
    assert.deepEqual(write, dry);
    assert.equal(write.added, batch.length);
    const repeat = await importFoodRows(tx, rows());
    assert.equal(repeat.skipped, batch.length);
    assert.equal(repeat.added + repeat.updated, 0);
    const [stats] = await executeRows<{ total: number; complete: number; micros: number }>(tx, sql`
      select count(*)::int as total, count(*) filter (where num_nonnulls(kcal,protein,fat,carbs)=4)::int as complete,
        count(*) filter (where sodium_mg is not null and jsonb_strip_nulls(micronutrients) ?& array[
          'calcium_mg','iron_mg','magnesium_mg','potassium_mg','zinc_mg','vit_a_mcg','vit_c_mg','vit_d_mcg','vit_b12_mcg'
        ])::int as micros from foods`);
    assert.equal(stats?.total, batch.length);
    assert.equal(stats?.complete, batch.length);
    assert.equal(stats?.micros, batch.length, 'Missing E3 values after import');
    const stored = await executeRows<{ provider_id: string; name_ru: string | null; name_en: string;
      aliases: string; facts: Record<string, number> }>(tx, sql`
      select provider_id, name_ru, name_en, aliases, micronutrients || jsonb_build_object(
        'kcal', kcal, 'protein', protein, 'fat', fat, 'carbs', carbs, 'sodium_mg', sodium_mg
      ) as facts from foods where source='usda' and serving_unit='g'`);
    const byId = new Map(stored.map(x => [Number(x.provider_id), x]));
    assert.equal(byId.size, batch.length);
    let localized = 0;
    for (const row of source) {
      if (Object.values(rejected).some(ids => ids.includes(row.fdcId))) continue;
      const saved = byId.get(row.fdcId);
      assert.ok(saved, `Missing FDC ${row.fdcId}`);
      const translation = localizeFndds(row.fdcId, row.description);
      if (translation) {
        assert.equal(saved.name_ru, translation.name);
        assert.equal(saved.name_en, row.description);
        for (const alias of translation.aliases) assert.ok(` ${saved.aliases} `.includes(` ${alias} `));
        localized++;
      }
      for (const [id, key, unit] of fields) {
        const entries = row.foodNutrients.filter(x => x.nutrient.id === id);
        assert.equal(entries.length, 1);
        assert.equal(entries[0]!.nutrient.unitName, unit);
        assert.equal(saved.facts[key], entries[0]!.amount, `FDC ${row.fdcId}: ${key}`);
      }
    }
    assert.ok(localized >= 27);
    console.log(JSON.stringify({ sha256, rejected, stats, localized, write, repeat }));
    throw rollback;
  }), (error: unknown) => error === rollback);
  assert.deepEqual(await executeRows(handle.db, sql`select id from foods limit 1`), []);
  console.log('FNDDS rollback verified');
} finally {
  await handle.close();
}
