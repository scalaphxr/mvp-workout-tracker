import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { createDb, executeRows, sql } from '@mvp/db';

import { importFoodRows } from './food-import';
import { readOff, readUsda } from './food-sources';

const { values } = parseArgs({
  options: {
    source: { type: 'string', default: 'all' }, limit: { type: 'string' },
    foundation: { type: 'string' }, sr: { type: 'string' }, branded: { type: 'string' }, off: { type: 'string' },
    seed: { type: 'boolean' }, benchmark: { type: 'boolean' }, 'dry-run': { type: 'boolean' },
    resume: { type: 'boolean' }, 'migrate-only': { type: 'boolean' }, regions: { type: 'string' },
    'market-snapshot': { type: 'string' },
    'existing-only': { type: 'boolean' },
  },
});
if (!['usda', 'off', 'all'].includes(values.source)) throw new Error('Use --source=usda|off|all');
if (values['market-snapshot'] && (!values.off || !/^(?:[0-9a-f]{40}|off-tsv:[0-9a-f]{32}-\d+)$/.test(values['market-snapshot']))) {
  throw new Error('Market import requires an explicit --off export and a pinned Parquet revision or off-tsv:ETag');
}
const limit = values.limit === undefined ? Infinity : Number(values.limit);
if (values.limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1)) throw new Error('Use a positive --limit=N');
const regions = values.regions?.split(',').map((region) => region.trim()).filter(Boolean) ?? [];
const seed = values.seed || !values.foundation && !values.sr && !values.branded && !values.off;
const seedFile = (name: string) => fileURLToPath(new URL('../../../packages/content/catalog/' + name, import.meta.url));
const fdc = seed ? [seedFile('food-diary-usda.json')] : [values.foundation, values.sr, values.branded].filter((path) => path !== undefined);
const offFile = seed ? seedFile('food-diary-off.jsonl') : values.off;
const inputs = [
  ...(values.source === 'off' ? [] : fdc.map((path) => ({
    path, kind: path === values.branded ? 'branded' : 'usda', rows: () => readUsda(path, path === values.branded),
  }))),
  ...(values.source === 'usda' || !offFile ? [] : [{ path: offFile, kind: 'off',
    rows: () => readOff(offFile, regions, values['market-snapshot']) }]),
];
if (!inputs.length && !values['migrate-only']) throw new Error('Provide --foundation, --sr, --branded or --off');
if (values['dry-run'] && values['migrate-only']) throw new Error('A dry run does not apply schema changes');

const database = await createDb(process.env.DATABASE_URL || 'pglite://.data/pglite');
try {
  if (!values['dry-run']) await database.migrate();
  const existing = values['existing-only'] ? new Set((await executeRows<{ source_key: string }>(database.db, sql`
    select source_key from foods where source in ('usda','off') and source_key is not null
  `)).map(({ source_key }) => source_key)) : null;
  let remaining = limit;
  for (const { path, kind, rows } of values['migrate-only'] ? [] : inputs) {
    if (remaining <= 0) break;
    let runId: string | undefined;
    if (values.resume && !values['dry-run']) {
      const hash = createHash('sha256').update(JSON.stringify([5, kind, regions, remaining, !!values['existing-only'], values['market-snapshot']]));
      for await (const chunk of createReadStream(path)) hash.update(chunk);
      runId = hash.digest('hex');
    }
    async function* selected() {
      for await (const row of rows()) yield existing && typeof row !== 'string' && !existing.has(row.food.source_key) ? 'skipped' as const : row;
    }
    const report = await importFoodRows(database.db, selected(), { dryRun: values['dry-run'], limit: remaining, runId });
    console.log(JSON.stringify({ kind, path, mode: values['dry-run'] ? 'preview' : 'write', ...report }, null, 2));
    remaining -= report.accepted;
  }
  if (values.benchmark) {
    if (!values['dry-run']) await database.db.execute(sql`ANALYZE foods`);
    const counts = await executeRows(database.db, sql`
      select source, count(*) as cards, count(barcode) as codes,
        count(*) filter (where kcal is not null and protein is not null and fat is not null and carbs is not null) as full_macros
      from foods group by source order by source`);
    console.table(counts);
    const servings = await executeRows(database.db, sql`select count(*) as servings from food_servings`);
    console.table(servings);
  }
} finally {
  await database.close();
}
