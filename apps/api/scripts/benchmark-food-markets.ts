import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createDb, executeRows, inArray, sql } from '@mvp/db';
import { barcodeLookupKeys, normalizeBarcode } from '@mvp/domain';
import { BarcodeResultSchema } from '@mvp/schemas';
import { createApp } from '../src/app';
import { foodOrder } from '../src/food-search';

type Observation = { product_code: string; product_name?: string | null; date?: string };
const { values } = parseArgs({ options: {
  controls: { type: 'string' }, 'online-max': { type: 'string', default: '0' }, snapshot: { type: 'string' },
} });
const diagnostic = ['4630038940809', '4870207314196', '4870200192159'];
const url = process.env.DATABASE_URL;
const limit = Number(values['online-max']);
if (!url?.startsWith('postgres://') && !url?.startsWith('postgresql://')) throw new Error('Use test PostgreSQL');
if (!Number.isSafeInteger(limit) || limit < 0 || (limit && !process.env.OFF_USER_AGENT)) {
  throw new Error('Online measurement requires OFF_USER_AGENT and a nonnegative integer cap');
}
const database = await createDb(url);
try {
  const { db } = database;
  const snapshot = values.snapshot;
  if (snapshot) {
    const stats = await executeRows(db, sql`
      with cards as (
        select distinct on (f.barcode) f.barcode, f.kcal, f.protein, f.fat, f.carbs
        from foods f where f.source <> 'user' and f.barcode is not null
        order by f.barcode, ${foodOrder('f')}
      ), markets as (
        select distinct e.barcode, e.country from food_market_evidence e where e.snapshot = ${snapshot}
      )
      select coalesce(country, 'ALL') as market, count(distinct cards.barcode) as gtins,
        count(distinct cards.barcode) filter (where kcal is not null and protein is not null and fat is not null and carbs is not null) as full
      from markets join cards using(barcode)
      group by grouping sets ((country), ()) order by market`);
    const overlap = await executeRows(db, sql`select n as market_count, count(*) as gtins
      from (select barcode, count(distinct country) as n from food_market_evidence
        where snapshot = ${snapshot} group by barcode) codes group by n order by n`);
    console.log(JSON.stringify({ snapshot, stats, overlap }));
  }
  const app = createApp({ db, now: () => new Date(), jwtSecret: 'local-market-benchmark', adminToken: undefined,
    mailer: { async sendLoginCode() {} } });
  if (values.controls) {
    const controls = JSON.parse(await readFile(values.controls, 'utf8')) as Record<string, Observation[]>;
    for (const [market, entries] of Object.entries(controls)) {
      let local = 0, full = 0, invalid = 0, online = 0, attempted = 0, upstreamErrors = 0;
      let sameReferenceLabel = 0, differentReferenceLabel = 0;
      const misses: Observation[] = [];
      const identitySamples = [];
      const fold = (text: string) => text.normalize('NFKC').toLowerCase().replaceAll('ё', 'е')
        .replace(/&(?:quot|apos|amp|nbsp);/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      for (const observation of entries) {
        const code = normalizeBarcode(observation.product_code);
        if (!code) { invalid++; continue; }
        // Local lookup mirrors the exact global barcode route without invoking the upstream on misses.
        const rows = await executeRows<{ name: string; brand: string | null; full: boolean }>(db, sql`
          select f.name,f.brand,(f.kcal is not null and f.protein is not null and f.fat is not null and f.carbs is not null) as full
          from foods f where ${inArray(sql`f.barcode`, barcodeLookupKeys(code))} and f.source <> 'user'
          order by (f.barcode <> ${code}), ${foodOrder('f')} limit 1`);
        const card = rows[0];
        if (card) {
          local++;
          if (card.full) full++;
          if (observation.product_name && /\p{L}/u.test(observation.product_name)) {
            if (fold(card.name) === fold(observation.product_name)) sameReferenceLabel++;
            else {
              differentReferenceLabel++;
              if (identitySamples.length < 20) identitySamples.push({ code, reference: observation.product_name, catalog: card.name, brand: card.brand });
            }
          }
          continue;
        }
        if (misses.length < 5) misses.push(observation);
        if (attempted >= limit) continue;
        attempted++;
        const response = await app.request('/api/foods/barcode/' + code);
        if (!response.ok) upstreamErrors++;
        else if (BarcodeResultSchema.parse(await response.json()).found) online++;
        // Stay below the provider's 15 product reads/minute.
        await new Promise((resolve) => setTimeout(resolve, 4500));
      }
      const dates = entries.flatMap(({ date }) => date ? [date] : []).sort();
      console.log(JSON.stringify({ market, size: entries.length - invalid, invalid, local, full, online, attempted,
        upstreamErrors, dates: [dates.at(0), dates.at(-1)], sameReferenceLabel, differentReferenceLabel,
        identitySamples, misses }));
    }
  }
  const examples = await executeRows(db, sql`select f.barcode,f.name,f.source,f.kcal,f.protein,f.fat,f.carbs
    from foods f where f.barcode in (${sql.join(diagnostic.map((code) => sql`${normalizeBarcode(code)}`), sql`,`)})
    order by f.barcode, ${foodOrder('f')}`);
  console.log(JSON.stringify({ diagnostic, examples }));
} finally {
  await database.close();
}
