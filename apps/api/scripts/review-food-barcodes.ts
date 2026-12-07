import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createDb, eq, foodMerges, foods, inArray, or, sql } from '@mvp/db';
import { normalizeBarcode, restrictedRetailCode } from '@mvp/domain';
import { z } from 'zod';

const Decision = z.object({ alias_id: z.uuid(), canonical_id: z.uuid(),
  evidence_url: z.url({ protocol: /^https$/ }), reason: z.string().trim().min(12) });
const { values } = parseArgs({ options: { decisions: { type: 'string' }, apply: { type: 'boolean' } } });
if (!process.env.DATABASE_URL || !values.decisions) throw new Error('Set DATABASE_URL and pass --decisions=<json>');
const decisions = z.array(Decision).parse(JSON.parse(await readFile(values.decisions, 'utf8')));
const handle = await createDb(process.env.DATABASE_URL);
let failures = 0;
try {
  for (const decision of decisions) {
    const outcome = await handle.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(739281)`);
      const { alias_id, canonical_id } = decision;
      const ids = [alias_id, canonical_id];
      const cards = await tx.select().from(foods).where(inArray(foods.id, ids));
      const alias = cards.find(({ id }) => id === alias_id);
      const target = cards.find(({ id }) => id === canonical_id);
      if (alias_id === canonical_id) return 'same_uuid';
      if (!alias || !target || alias.source === 'user' || target.source === 'user') return 'missing_public_record';
      const gtin_key = alias.gtin_key;
      const retail = gtin_key && normalizeBarcode(gtin_key);
      if (!gtin_key || gtin_key !== target.gtin_key || !retail || restrictedRetailCode(retail)) return 'invalid_or_different_gtin';
      const existing = await tx.select().from(foodMerges).where(or(inArray(foodMerges.alias_id, ids), eq(foodMerges.canonical_id, alias_id)));
      if (existing.some((row) => row.alias_id === alias_id && row.canonical_id === canonical_id)) return 'already_applied';
      if (existing.length) return 'conflicting_mapping';
      if (!values.apply) return 'would_merge';
      await tx.insert(foodMerges).values({ ...decision, gtin_key });
      await tx.update(foods).set({ verified: true, aliases: [target.aliases, alias.name, alias.name_ru, alias.name_en, alias.aliases]
        .filter(Boolean).join(' ').slice(0, 1000) }).where(eq(foods.id, canonical_id));
      return 'merged';
    });
    if (!['already_applied', 'would_merge', 'merged'].includes(outcome)) failures++;
    console.log(JSON.stringify({ ...decision, outcome }));
  }
} finally {
  await handle.close();
}
if (failures) process.exitCode = 1;
