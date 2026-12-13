// Full source rehearsal only. Never read DATABASE_URL or publish English-only records.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createDb, executeRows, sql } from '@mvp/db';
import { importFoodRows } from './food-import';
import { mapUsda, type FoodImport } from './food-sources';

const input = process.argv[2];
if (!input) throw new Error('Expected surveyDownload.json (FNDDS 2024-10-31)');
const bytes = await readFile(input);
const sha256 = createHash('sha256').update(bytes).digest('hex');
assert.equal(sha256, '2e7eb9fda92adf1d4d784dba5eaa3a7fd4418cd86ccff383c7c9294d79e9b808', 'Unexpected FNDDS snapshot');
const { SurveyFoods: source } = JSON.parse(bytes.toString('utf8')) as { SurveyFoods: Record<string, unknown>[] };
assert.equal(source.length, 5432);
assert.equal(new Set(source.map(row => row.fdcId)).size, source.length);
const rejected: Record<string, unknown[]> = {};
const batch: FoodImport[] = [];
for (const row of source) {
  const item = mapUsda(row, false);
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
        ])::int as micros from foods where source='usda'`);
    assert.equal(stats?.total, batch.length);
    assert.equal(stats?.complete, batch.length);
    assert.equal(stats?.micros, batch.length, 'Missing E3 values after import');
    console.log(JSON.stringify({ sha256, rejected, stats, write, repeat }));
    throw rollback;
  }), (error: unknown) => error === rollback);
  assert.deepEqual(await executeRows(handle.db, sql`select id from foods where source='usda' limit 1`), []);
  console.log('FNDDS rollback verified');
} finally {
  await handle.close();
}
