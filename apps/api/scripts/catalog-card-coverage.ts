import { executeRows, sql, type Db } from '@mvp/db';
import { foodMacroKeys } from '@mvp/schemas';

import { searchableFood } from '../src/food-search';

// SPEC Е3: sodium is a separate column on legacy rows, not a micronutrients JSON key.
export const specMicroKeys = ['calcium_mg', 'iron_mg', 'magnesium_mg', 'potassium_mg', 'sodium_mg',
  'zinc_mg', 'vit_a_mcg', 'vit_c_mg', 'vit_d_mcg', 'vit_b12_mcg'] as const;

// Catalog inventory, not market-specific search recall. 'other' does not assert an item is unpackaged.
export async function catalogCardCoverage(db: Pick<Db, 'execute'>) {
  const known = (key: string) => sql`jsonb_typeof(nutrients -> ${key}::text) = 'number'`;
  const allKnown = (keys: readonly string[]) => sql.join(keys.map(known), sql` and `);
  const counts = (keys: readonly string[]) => sql`json_build_object(${sql.join(keys.map((key) =>
    sql`${key}::text, count(id) filter (where ${known(key)})`), sql`, `)})`;
  return executeRows<{ cohort: 'packaged' | 'other'; denominator: number; all_four_macros: number; all_spec_micros: number;
    macros_known: Record<typeof foodMacroKeys[number], number>; spec_micros_known: Record<typeof specMicroKeys[number], number>;
    non_placeholder_name: number; separate_brand_present: number | null; separately_verified_brand: number | null;
    editorial_complete_name_and_brand: number | null }>(db, sql`
    with cards as (
      select f.id, case when f.source <> 'recipe' and (f.gtin_key is not null or f.source = 'label'
            or f.catalog_attributes -> 'net_content' ->> 'amount' is not null or f.package_quantity > 0)
          then 'packaged' else 'other' end as cohort,
        case when f.nutrition_record is not null then f.nutrition_record #> '{profiles,as_sold,values}'
          else coalesce(f.micronutrients, '{}'::jsonb) || jsonb_build_object('kcal', f.kcal, 'protein', f.protein,
            'fat', f.fat, 'carbs', f.carbs, 'sodium_mg', f.sodium_mg) end as nutrients,
        f.name ~ '[[:alpha:]]' and btrim(f.name) !~* '^(unknown( product)?|untitled|n/a|неизвестно|без названия|продукт)$'
          as non_placeholder_name,
        -- Generic verified flags and provider URLs also occur on reference/merge rows. Only count
        -- editorial label rows with a cited identity source; this is a conservative lower bound.
        f.source = 'label' and f.verified and f.catalog_attributes ->> 'evidence_url' like 'https://%'
          as editorial_identity,
        f.brand ~ '[[:alpha:]]' and btrim(f.brand) !~* '^(unknown|unbranded|generic|n/a|неизвестно|без бренда)$'
          and lower(btrim(f.brand)) <> lower(btrim(f.name)) as separate_brand
      from foods f where f.source <> 'user' and ${searchableFood('f')}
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
}
