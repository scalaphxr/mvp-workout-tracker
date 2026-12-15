import { executeRows, sql, type Db, type foods } from '@mvp/db';
import { foodMacroKeys } from '@mvp/schemas';

import { foodNutrition, searchableFood } from '../src/food-search';

// SPEC Е3: sodium is a separate column on legacy rows, not a micronutrients JSON key.
export const specMicroKeys = ['calcium_mg', 'iron_mg', 'magnesium_mg', 'potassium_mg', 'sodium_mg',
  'zinc_mg', 'vit_a_mcg', 'vit_c_mg', 'vit_d_mcg', 'vit_b12_mcg'] as const;

type Cohort = 'packaged' | 'other';
const cohort = sql`case when f.source <> 'recipe' and (f.gtin_key is not null or f.source = 'label'
  or f.catalog_attributes -> 'net_content' ->> 'amount' is not null or f.package_quantity > 0)
  then 'packaged' else 'other' end`;
export function macroTarget(rows: readonly { denominator: number; all_four_macros: number }[]) {
  const total = rows.reduce((sum, row) => sum + row.denominator, 0);
  const complete = rows.reduce((sum, row) => sum + row.all_four_macros, 0);
  return { total, complete, missing: total - complete, requiredPercent: 100, met: total > 0 && complete === total };
}

// Catalog inventory, not market-specific search recall. 'other' does not assert an item is unpackaged.
export async function catalogCardCoverage(db: Pick<Db, 'execute'>, scope: 'visible' | 'all-public' = 'visible') {
  const inInventory = scope === 'visible' ? sql`f.source <> 'user' and ${searchableFood('f')}` : sql`f.source <> 'user'`;
  const known = (key: string) => sql`jsonb_typeof(nutrients -> ${key}::text) = 'number'`;
  const allKnown = (keys: readonly string[]) => sql.join(keys.map(known), sql` and `);
  const counts = (keys: readonly string[]) => sql`json_build_object(${sql.join(keys.map((key) =>
    sql`${key}::text, count(id) filter (where ${known(key)})`), sql`, `)})`;
  const coverage = await executeRows<{ cohort: Cohort; denominator: number; all_four_macros: number; all_spec_micros: number;
    macros_known: Record<typeof foodMacroKeys[number], number>; spec_micros_known: Record<typeof specMicroKeys[number], number>;
    non_placeholder_name: number; separate_brand_present: number | null; separately_verified_brand: number | null;
    editorial_complete_name_and_brand: number | null }>(db, sql`
    with cards as (
      select f.id, ${cohort} as cohort,
        f.nutrition_record #> '{profiles,as_sold,values}' as nutrients,
        f.name ~ '[[:alpha:]]' and btrim(f.name) !~* '^(unknown( product)?|untitled|n/a|неизвестно|без названия|продукт)$'
          as non_placeholder_name,
        -- Generic verified flags and provider URLs also occur on reference/merge rows. Only count
        -- editorial label rows with a cited identity source; this is a conservative lower bound.
        f.source = 'label' and f.verified and f.catalog_attributes ->> 'evidence_url' like 'https://%'
          as editorial_identity,
        f.brand ~ '[[:alpha:]]' and btrim(f.brand) !~* '^(unknown|unbranded|generic|n/a|неизвестно|без бренда)$'
          and lower(btrim(f.brand)) <> lower(btrim(f.name)) as separate_brand
      from foods f where ${inInventory}
    )
    select cohorts.cohort, count(id)::integer as denominator,
      ${counts(foodMacroKeys)} as macros_known,
      (count(id) filter (where ${allKnown(foodMacroKeys)}))::integer as all_four_macros,
      ${counts(specMicroKeys)} as spec_micros_known,
      (count(id) filter (where ${allKnown(specMicroKeys)}))::integer as all_spec_micros,
      (count(id) filter (where non_placeholder_name))::integer as non_placeholder_name,
      case when cohorts.cohort = 'packaged' then (count(id) filter (where separate_brand))::integer end
        as separate_brand_present,
      case when cohorts.cohort = 'packaged' then (count(id) filter (where separate_brand and editorial_identity))::integer end
        as separately_verified_brand,
      case when cohorts.cohort = 'packaged' then (count(id) filter (
        where non_placeholder_name and separate_brand and editorial_identity))::integer end as editorial_complete_name_and_brand
    from (values ('packaged'), ('other')) cohorts(cohort) left join cards using (cohort)
    group by cohorts.cohort order by cohorts.cohort`);

  // Flat values may be excluded when the API builds the legacy panel. Reuse that logic,
  // keeping the structured-panel counts in SQL and reading legacy rows in bounded batches.
  const byCohort = new Map(coverage.map((row) => [row.cohort, row]));
  const batchSize = 2_000;
  let after: string | undefined;
  for (;;) {
    const legacy = await executeRows<{ cohort: Cohort; food: typeof foods.$inferSelect }>(db, sql`
      select ${cohort} as cohort, to_jsonb(f) as food from foods f
      where f.nutrition_record is null and ${inInventory} ${after ? sql`and f.id > ${after}::uuid` : sql``}
      order by f.id limit ${batchSize}`);
    for (const card of legacy) {
      const row = byCohort.get(card.cohort)!;
      const { values } = foodNutrition(card.food).profiles.as_sold;
      let knownMacros = 0;
      let knownMicros = 0;
      for (const key of foodMacroKeys) if (typeof values[key] === 'number') {
        row.macros_known[key]++;
        knownMacros++;
      }
      for (const key of specMicroKeys) if (typeof values[key] === 'number') {
        row.spec_micros_known[key]++;
        knownMicros++;
      }
      if (knownMacros === foodMacroKeys.length) row.all_four_macros++;
      if (knownMicros === specMicroKeys.length) row.all_spec_micros++;
    }
    if (legacy.length < batchSize) break;
    after = legacy.at(-1)!.food.id;
  }
  return coverage;
}
