import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createDb, executeRows, foodMarketEvidence, sql } from '@mvp/db';
import { gtinKey, normalizeBarcode, restrictedRetailCode } from '@mvp/domain';
import { z } from 'zod';

const { values } = parseArgs({ options: { input: { type: 'string' }, apply: { type: 'boolean' } } });
if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to a local or staging database');
const raw = await readFile(values.input ?? new URL('../../../packages/content/catalog/open-prices-controls-ru-kz-2026-12-02.json', import.meta.url));
const Observation = z.object({ product_code: z.string(), date: z.iso.date(), location_id: z.number().int().positive() });
const data = z.object({ RU: z.array(Observation), KZ: z.array(Observation) }).parse(JSON.parse(raw.toString('utf8')));
const snapshot = 'open-prices:' + createHash('sha256').update(raw).digest('hex').slice(0, 20);
const handle = await createDb(process.env.DATABASE_URL);
try {
  const report = await handle.db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(739281)`);
    const observed = new Map<string, { key: string; country: string }>();
    let invalid = 0;
    let rejectedRestricted = 0;
    for (const [country, rows] of Object.entries(data)) for (const { product_code } of rows) {
      const code = normalizeBarcode(product_code);
      const key = code && gtinKey(code);
      if (!key) { invalid++; continue; }
      if (restrictedRetailCode(code)) { rejectedRestricted++; continue; }
      observed.set(`${country}:${key}`, { key, country });
    }
    const matched = await executeRows<{ barcode: string; country: string }>(tx, sql`
      select distinct on (o.key, o.country) f.barcode, o.country
      from jsonb_to_recordset(${JSON.stringify([...observed.values()])}::jsonb) as o(key text, country text)
      join foods f on f.gtin_key = o.key and f.source <> 'user'
      order by o.key,o.country,f.verified desc,f.quality desc,f.id`);
    const [existing] = await executeRows<{ n: number }>(tx, sql`
      select count(*) as n from food_market_evidence where source = 'open_prices' and snapshot = ${snapshot}`);
    const additions = values.apply && matched.length ? await tx.insert(foodMarketEvidence)
      .values(matched.map((row) => ({ ...row, source: 'open_prices' as const, snapshot }))).onConflictDoNothing().returning() : [];
    return { snapshot, observed: observed.size, invalid, rejectedRestricted, matched: matched.length,
      unmatched: observed.size - matched.length, previous: Number(existing?.n ?? 0), added: additions.length,
      mode: values.apply ? 'write' : 'dry-run' };
  });
  console.log(JSON.stringify(report));
} finally {
  await handle.close();
}
