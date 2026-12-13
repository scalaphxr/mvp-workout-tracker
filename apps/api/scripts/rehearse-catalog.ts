// Run only on a consistent, offline PGlite snapshot. The source is never opened as a database.
import assert from 'node:assert/strict';
import { constants, copyFile, cp, lstat, mkdtemp, open, readFile, realpath, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { createDb, executeRows, sql } from '@mvp/db';
import { importFoodRows } from './food-import';
import { mapUsda } from './food-sources';

const [, , source, survey, output] = process.argv;
if (!source || !survey || !output) throw new Error('Expected: <snapshot-dir> <surveyDownload.json> <new-index.jsonl>');
const snapshot = await realpath(source);
await stat(join(snapshot, 'PG_VERSION'));
const outside = (path: string) => {
  const rel = relative(snapshot, path);
  return rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel);
};
const root = await realpath(tmpdir());
assert.ok(outside(root) && outside(await realpath(dirname(output))), 'Keep temporary files outside the snapshot');
const data = JSON.parse(await readFile(survey, 'utf8')) as { SurveyFoods: Record<string, unknown>[] };
const sample = data.SurveyFoods.slice(1, 21).map(row => mapUsda(row, false));
assert.equal(sample.length, 20);
async function* rows() {
  for (const item of sample) {
    assert.ok(item);
    yield item;
  }
}
const work = await mkdtemp(join(root, 'catalog-rehearsal-'));
try {
  const copy = join(work, 'db');
  await cp(snapshot, copy, { recursive: true, filter: async path => {
    const entry = await lstat(path);
    assert.ok(entry.isDirectory() || entry.isFile());
    return true;
  } });
  const handle = await createDb(`pglite://${copy}`);
  try {
    const db = handle.db;
    const baseline = await executeRows(db, sql`select source, count(*) as total,
      count(*) filter (where not catalog_hidden) as visible,
      count(*) filter (where num_nonnulls(kcal, protein, fat, carbs) = 4) as complete
      from foods where owner_id is null group by source order by source`);
    const keys = sql.join(sample.map(item => sql`${item!.food.source_key}`), sql`, `);
    const state = () => executeRows(db, sql`select id, source_key, import_digest, updated_at from foods
      where source_key in (${keys}) order by id`);
    const before = await state();
    const rollback = new Error('planned rollback');
    const result = await db.transaction(async tx => {
      const dry = await importFoodRows(tx, rows(), { dryRun: true });
      const write = await importFoodRows(tx, rows());
      const repeat = await importFoodRows(tx, rows());
      assert.deepEqual(write, dry);
      assert.equal(write.accepted, sample.length);
      assert.equal(repeat.added + repeat.updated, 0);
      assert.equal(repeat.skipped, sample.length);
      console.log(JSON.stringify({ baseline, dry, write, repeat }));
      throw rollback;
    }).catch(error => {
      if (error !== rollback) throw error;
      return rollback;
    });
    assert.equal(result, rollback);
    assert.deepEqual(await state(), before);
    console.log('Rollback verified');
    const index = join(work, 'index.jsonl');
    const file = await open(index, 'wx', 0o600);
    try {
      let after: string | null = null;
      for (;;) {
        const page: { id: string }[] = await executeRows(db, sql`select id, source, provider_id, source_key,
          name, name_en, name_ru, aliases from foods where owner_id is null and source in ('usda','off','label')
          ${after ? sql`and id > ${after}::uuid` : sql``} order by id limit 5000`);
        if (!page.length) break;
        await file.writeFile(page.map(({ id, ...row }) => JSON.stringify(row) + '\n').join(''));
        after = page.at(-1)!.id;
      }
    } finally {
      await file.close();
    }
    await copyFile(index, output, constants.COPYFILE_EXCL);
  } finally {
    await handle.close();
  }
} finally {
  await rm(work, { recursive: true, force: true });
}
