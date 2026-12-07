import { parseArgs } from 'node:util';

import { createDb, executeRows, sql, type Db } from '@mvp/db';

import { importFoodRows } from './food-import';
import type { FoodImport } from './food-sources';

const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean' } } });
const sourceUrl = process.env.FOOD_CATALOG_SOURCE_URL;
const targetUrl = process.env.DATABASE_URL;
if (!sourceUrl || !targetUrl || sourceUrl === targetUrl || !/^postgres(?:ql)?:\/\//.test(targetUrl)) {
  throw new Error('Set FOOD_CATALOG_SOURCE_URL and a distinct PostgreSQL DATABASE_URL');
}

async function* publicCatalog(db: Db): AsyncGenerator<FoodImport> {
  let after: string | null = null;
  for (;;) {
    const page: (FoodImport & { id: string })[] = await executeRows(db, sql`
      with page as (
        select f.* from foods f where f.source in ('off', 'usda') and f.source_key is not null
          ${after ? sql`and f.id > ${after}::uuid` : sql``}
        order by f.id limit 1000
      )
      select f.id,
        to_jsonb(f) - array['id', 'owner_id', 'created_at', 'updated_at', 'import_digest'] as food,
        coalesce((select jsonb_agg(jsonb_build_object('label', fs.label, 'grams', fs.grams)
          order by fs.is_default desc, fs.id) from food_servings fs where fs.food_id = f.id), '[]'::jsonb) as servings,
        coalesce((select jsonb_agg(jsonb_build_object('country', e.country, 'snapshot', e.snapshot)
          order by e.country) from food_market_evidence e where e.barcode = f.barcode
          and e.source = 'off_country' and f.source = 'off'), '[]'::jsonb) as markets
      from page f order by f.id`);
    if (!page.length) return;
    for (const { food, servings, markets } of page) yield { food, servings, markets };
    after = page.at(-1)!.id;
  }
}

const source = await createDb(sourceUrl);
try {
  const target = await createDb(targetUrl);
  try {
    if (!values['dry-run']) await target.migrate();
    const report = await importFoodRows(target.db, publicCatalog(source.db), { dryRun: values['dry-run'] });
    if (!values['dry-run']) await target.db.execute(sql`analyze foods`);
    console.log(JSON.stringify(report));
  } finally {
    await target.close();
  }
} finally {
  await source.close();
}
