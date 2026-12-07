import { readFile, writeFile } from 'node:fs/promises';
import { cpus, platform, release, totalmem } from 'node:os';
import { performance } from 'node:perf_hooks';
import { parseArgs } from 'node:util';

import { createDb, executeRows, sql } from '@mvp/db';
import { normalizeBarcode } from '@mvp/domain';
import { FoodListSchema } from '@mvp/schemas';

import { createApp } from '../src/app';
import { foodOrder, foodSearchQuery, searchThreshold } from '../src/food-search';

type Sample = { barcode: string; name: string; brand: string | null };
type Controls = Record<string, { product_code: string; product_name?: string | null }[]>;
const { values } = parseArgs({ options: {
  samples: { type: 'string', default: '100' }, controls: { type: 'string' }, cyrillic: { type: 'boolean' },
  'sample-input': { type: 'string' }, 'sample-output': { type: 'string' },
} });
const total = Number(values.samples);
if (!Number.isSafeInteger(total) || total < 1 || total > 1000) throw new Error('Use --samples=1..1000');
const url = process.env.DATABASE_URL;
if (!url?.startsWith('postgres://') && !url?.startsWith('postgresql://')) {
  throw new Error('Point DATABASE_URL at a test PostgreSQL');
}
const database = await createDb(url);
try {
  const { db } = database;
  const app = createApp({ db, now: () => new Date(), jwtSecret: 'local-food-benchmark', adminToken: undefined,
    mailer: { async sendLoginCode() {} } });
  const stats = await executeRows<Record<string, unknown>>(db, sql`
    with ranked as (
      select f.*, row_number() over (partition by coalesce(f.barcode,f.id::text) order by ${foodOrder('f')}) as winner
      from foods f where f.source <> 'user'
    )
    select count(*) as distinct_products, count(barcode) as distinct_gtin,
      count(*) filter (where kcal is not null and protein is not null and fat is not null and carbs is not null) as full_macros,
      count(kcal) as kcal_known, count(protein) as protein_known, count(fat) as fat_known, count(carbs) as carbs_known,
      (select count(*) from foods where source <> 'user') as stored_cards,
      (select count(*) from food_servings) as servings, pg_database_size(current_database()) as database_bytes,
      pg_total_relation_size('foods') + pg_total_relation_size('food_servings') as catalog_bytes
    from ranked where winner = 1`);
  const [server] = await executeRows<Record<string, unknown>>(db, sql`select version() as postgres, datctype as lc_ctype,
    current_setting('server_encoding') as encoding from pg_database where datname = current_database()`);
  console.log(JSON.stringify({ environment: { ...server, node: process.version, os: platform() + ' ' + release(),
    cpu: cpus()[0]?.model, logicalCpus: cpus().length, ramBytes: totalmem() }, stats: stats[0] }));
  const sample = values['sample-input'] ? JSON.parse(await readFile(values['sample-input'], 'utf8')) as Sample[]
    : await executeRows<Sample>(db, sql`select name, barcode, brand from foods
    where source <> 'user' and barcode is not null and length(name) between 8 and 100
      and name ~ '[a-zA-Zа-яА-ЯёЁ]{5}'
      ${values.cyrillic ? sql`and name ~ '[а-яА-ЯёЁ]{5}'` : sql``}
    order by md5('mvp-food-bench-v1:' || coalesce(source_key,id::text)) limit ${total}`);
  if (values['sample-output']) await writeFile(values['sample-output'], JSON.stringify(sample));
  const typo = (name: string) => name.replace(/[a-zа-яё]{5,}/iu, (word) =>
    word[2] === word[3] ? word.slice(0, 2) + word.slice(3) : word.slice(0, 2) + word[3] + word[2] + word.slice(4));
  const search = async (q: string) => {
    const response = await app.request('/api/foods/search?' + new URLSearchParams({ q }));
    if (!response.ok) throw new Error(`Search failed: ${response.status} for ${q}`);
    return FoodListSchema.parse(await response.json()).foods;
  };
  for (const [mode, query] of Object.entries({
    gtin: (row: Sample) => row.barcode, name: (row: Sample) => row.name, typo: (row: Sample) => typo(row.name),
    ...(values.cyrillic && { brand: (row: Sample) => row.brand ?? '' }),
  })) {
    const timings: { q: string; ms: number }[] = [];
    let found = 0;
    const measured = sample.filter((row) => query(row).trim());
    for (const row of measured.slice(0, 5)) await search(query(row));
    for (const row of measured) {
      const start = performance.now();
      const foundRows = await search(query(row));
      timings.push({ q: query(row), ms: performance.now() - start });
      if (foundRows.some(({ barcode }) => barcode === row.barcode)) found++;
    }
    timings.sort((a, b) => a.ms - b.ms);
    console.log(JSON.stringify({ mode, requests: timings.length, correctGtinInTop20: found,
      p95_ms: Number(timings[Math.ceil(timings.length * 0.95) - 1]?.ms.toFixed(3)),
      slowest: timings.slice(-3).reverse().map(({ q, ms }) => ({ q, ms: Number(ms.toFixed(3)) })) }));
    if (measured[0]) {
      const q = query(measured[0]);
      const { statement, term } = foodSearchQuery({ q, limit: 20 }, null);
      const plan = await db.transaction(async (tx) => {
        await tx.execute(sql`select set_config('pg_trgm.word_similarity_threshold', ${String(searchThreshold(term))}, true)`);
        return executeRows<{ 'QUERY PLAN': string }>(tx, sql`explain (analyze, buffers) ${statement}`);
      });
      console.log(`EXPLAIN ${mode} ${q}\n` + plan.map((row) => row['QUERY PLAN']).join('\n'));
    }
  }
  if (values.controls) {
    const controls = JSON.parse(await readFile(values.controls, 'utf8')) as Controls;
    for (const [region, entries] of Object.entries(controls)) {
      let found = 0;
      let invalid = 0;
      const misses = [];
      for (const row of entries) {
        const code = normalizeBarcode(row.product_code);
        if (!code) { invalid++; continue; }
        if ((await search(code)).some(({ barcode }) => barcode === code)) found++;
        else if (misses.length < 5) misses.push(row);
      }
      console.log(JSON.stringify({ region, tested: entries.length - invalid, found, invalid, misses }));
    }
  }
} finally {
  await database.close();
}
