import { readFile } from 'node:fs/promises';

import { createDb } from '@mvp/db';
import { BarcodeResultSchema, FoodListSchema } from '@mvp/schemas';

import { createApp } from '../src/app';
import { evaluateCatalogAcceptance } from './catalog-acceptance';

const path = process.argv[2];
const database = process.env.DATABASE_URL;
if (!path || !database) throw new Error('Set DATABASE_URL for an existing catalog snapshot and pass an audited fixture JSON path');
const input: unknown = JSON.parse(await readFile(path, 'utf8'));
const handle = await createDb(database);
try {
  const app = createApp({
    db: handle.db, jwtSecret: 'local-catalog-acceptance-no-auth', now: () => new Date(),
    mailer: { async sendLoginCode() {} }, foodLookupFetch: async () => new Response(null, { status: 404 }),
  });
  async function get(url: string): Promise<unknown> {
    const response = await app.request(url);
    if (!response.ok) throw new Error(`Catalog lookup returned HTTP ${response.status}: ${url}`);
    return response.json();
  }
  const report = await evaluateCatalogAcceptance(input, {
    search: async (q) => FoodListSchema.parse(await get('/api/foods/search?' + new URLSearchParams({ q, limit: '20' }))).foods,
    barcode: async (code) => {
      const result = BarcodeResultSchema.parse(await get(`/api/foods/barcode/${encodeURIComponent(code)}`));
      return result.found ? result.food : null;
    },
  });
  console.log(JSON.stringify({ searchPageSize: 20, ...report }, null, 2));
  if (report.status !== 'pass') process.exitCode = 1;
} finally {
  await handle.close();
}
