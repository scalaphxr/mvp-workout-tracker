import { createDb, foods, sql } from '@mvp/db';
import { expect, it } from 'vitest';

import { catalogCardCoverage, specMicroKeys } from './catalog-card-coverage';

it('counts catalog cards, documented zeroes and editorial identity without treating missing values as known', async () => {
  const { db, close, migrate } = await createDb('pglite://memory');
  try {
    await migrate();
    const [otherBefore, packagedBefore] = await catalogCardCoverage(db);
    const macros = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
    await db.insert(foods).values([
      { source: 'label', source_key: 'coverage:reviewed', name: 'Soda with lemon', brand: 'Example', verified: true,
        ...macros, sodium_mg: 0, micronutrients: { calcium_mg: 0 } },
      { source: 'off', barcode: '5901234123495', name: 'Unknown product', brand: 'Example', verified: true, ...macros },
      { source: 'recipe', name: 'Дрожжевые блины', ...macros, sodium_mg: 0 },
      { source: 'off', name: 'Hidden product', catalog_hidden: true, ...macros },
      { source: 'user', name: 'Private product', ...macros },
    ]);
    // Test fixtures only. A structured panel supersedes stale flat columns, even for zeroes.
    await db.execute(sql`update foods set catalog_attributes = '{"evidence_url":"https://example.test/label"}'::jsonb
      where source_key = 'coverage:reviewed' or barcode = '5901234123495'`);
    await db.execute(sql`update foods set nutrition_record = '{"profiles":{"as_sold":{"values":{"protein":0}}}}'::jsonb
      where barcode = '5901234123495'`);
    const [other, packaged] = await catalogCardCoverage(db);
    if (!other || !packaged || !otherBefore || !packagedBefore) throw new Error('Expected both coverage cohorts');
    expect(other.denominator - otherBefore.denominator).toBe(1);
    expect(other.separately_verified_brand).toBeNull();
    expect(packaged.denominator - packagedBefore.denominator).toBe(2);
    expect(packaged.all_four_macros - packagedBefore.all_four_macros).toBe(1);
    expect(packaged.macros_known.protein - packagedBefore.macros_known.protein).toBe(2);
    expect(packaged.non_placeholder_name - packagedBefore.non_placeholder_name).toBe(1);
    expect(packaged.separately_verified_brand! - packagedBefore.separately_verified_brand!).toBe(1);
    expect(packaged.editorial_complete_name_and_brand! - packagedBefore.editorial_complete_name_and_brand!).toBe(1);
    expect(packaged.all_spec_micros).toBe(packagedBefore.all_spec_micros);
    for (const key of specMicroKeys) {
      expect(packaged.spec_micros_known[key] - packagedBefore.spec_micros_known[key])
        .toBe(key === 'calcium_mg' || key === 'sodium_mg' ? 1 : 0);
    }
  } finally {
    await close();
  }
}, 20_000);
