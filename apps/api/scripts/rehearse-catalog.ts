// Run only on a consistent, offline PGlite snapshot. The source is never opened as a database.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { constants, copyFile, cp, lstat, mkdtemp, open, readdir, readFile, realpath, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createDb, executeRows, sql, type Db } from '@mvp/db';
import { gtinKey } from '@mvp/domain';
import { importFoodRows } from './food-import';
import { mapUsda, type FoodImport } from './food-sources';

async function checkOffline(root: string) {
  try { await lstat(join(root, 'postmaster.pid')); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  throw new Error(`Refusing snapshot with postmaster.pid: ${root}`);
}
async function treeHash(root: string) {
  const tree = createHash('sha256');
  async function visit(dir: string): Promise<void> {
    for (const name of (await readdir(dir)).sort()) {
      const path = join(dir, name);
      const entry = await lstat(path);
      assert.ok(entry.isDirectory() || entry.isFile());
      tree.update(JSON.stringify([relative(root, path), entry.isDirectory()]));
      if (entry.isDirectory()) await visit(path);
      else {
        const file = createHash('sha256');
        for await (const chunk of createReadStream(path)) file.update(chunk);
        tree.update(file.digest());
      }
    }
  }
  await visit(root);
  return tree.digest('hex');
}
export async function copyOffline(snapshot: string, copy: string, copier = cp) {
  await checkOffline(snapshot);
  const before = await treeHash(snapshot);
  await checkOffline(snapshot);
  await copier(snapshot, copy, { recursive: true, filter: async path => {
    const entry = await lstat(path);
    assert.ok(entry.isDirectory() || entry.isFile());
    return true;
  } });
  await checkOffline(snapshot);
  await checkOffline(copy);
  assert.equal(await treeHash(copy), before, 'Copy SHA256 mismatch');
  assert.equal(await treeHash(snapshot), before, 'Source SHA256 mismatch');
  await checkOffline(snapshot);
  await checkOffline(copy);
}
export async function rehearseRollback(db: Db, sample: FoodImport[]) {
  assert.ok(sample.length);
  async function* rows() { yield* sample; }
  const keys = sql.join(sample.map(({ food }) => sql`${food.source_key}`), sql`, `);
  const codes = sample.map(({ food }) => food.barcode && gtinKey(food.barcode)).filter(Boolean);
  const state = () => executeRows(db, sql`select row_to_json(f)::text as food,
    (select json_agg(s order by s.id)::text from food_servings s where s.food_id = f.id) as servings,
    (select json_agg(h order by h.id)::text from food_nutrition_history h where h.food_id = f.id) as history
    from foods f where f.source_key in (${keys})
    ${codes.length ? sql`or f.gtin_key in (${sql.join(codes.map(code => sql`${code}`), sql`, `)})` : sql``}
    order by f.id`);
  const before = await state();
  const rollback = new Error('planned rollback');
  type Report = Awaited<ReturnType<typeof importFoodRows>>;
  let reports!: { dry: Report; write: Report; repeat: Report };
  await assert.rejects(db.transaction(async tx => {
    const dry = await importFoodRows(tx, rows(), { dryRun: true });
    const write = await importFoodRows(tx, rows());
    const repeat = await importFoodRows(tx, rows());
    assert.deepEqual(write, dry);
    assert.equal(write.accepted, sample.length);
    assert.equal(repeat.added + repeat.updated, 0);
    assert.equal(repeat.skipped, sample.length);
    reports = { dry, write, repeat };
    throw rollback;
  }), (error: unknown) => error === rollback);
  assert.deepEqual(await state(), before);
  return reports;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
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
const sample = data.SurveyFoods.slice(1, 21).map(row => {
  const item = mapUsda(row, false);
  assert.ok(item);
  return item;
});
assert.equal(sample.length, 20);
const work = await mkdtemp(join(root, 'catalog-rehearsal-'));
try {
  const copy = join(work, 'db');
  await copyOffline(snapshot, copy);
  const handle = await createDb(`pglite://${copy}`);
  try {
    const db = handle.db;
    const baseline = await executeRows(db, sql`select source, count(*) as total,
      count(*) filter (where not catalog_hidden) as visible,
      count(*) filter (where num_nonnulls(kcal, protein, fat, carbs) = 4) as complete
      from foods where owner_id is null group by source order by source`);
    const reports = await rehearseRollback(db, sample);
    console.log(JSON.stringify({ baseline, ...reports }));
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
}
