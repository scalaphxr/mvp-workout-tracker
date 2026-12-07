import { createDb, executeRows, sql } from '@mvp/db';
import { nonFoodTitlePattern } from '@mvp/domain';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('Set DATABASE_URL to the catalog database or a snapshot');

const database = await createDb(url);
try {
  const [results] = await executeRows(database.db, sql`
    with cards as (
      select f.*, (kcal is not null and protein is not null and fat is not null and carbs is not null) as full_macros,
        lower(concat_ws(' ', name, brand, name_ru, name_en, aliases)) as search_text
      from foods f
    ), pairs as (
      select a.serving_unit = b.serving_unit as same_basis,
        abs(a.kcal-b.kcal)>20 or abs(a.protein-b.protein)>2 or abs(a.fat-b.fat)>2 or abs(a.carbs-b.carbs)>2 as different
      from cards a join foods b on a.barcode = b.barcode and a.id < b.id
      where a.full_macros and b.kcal is not null and b.protein is not null and b.fat is not null and b.carbs is not null
    )
    select json_build_object(
      'rows', count(*), 'complete', count(*) filter (where full_macros),
      'complete_with_package', count(*) filter (where full_macros and package_quantity > 0),
      'repeated_barcodes', (select count(*) from (select barcode from foods where barcode is not null group by barcode having count(*) > 1) d),
      'same_basis_conflicting_pairs', (select count(*) from pairs where same_basis and different),
      'different_basis_pairs', (select count(*) from pairs where not same_basis),
      'extreme_sodium_per_100_g', count(*) filter (where serving_unit = 'g' and sodium_mg > 100000),
      'barcode_name', count(*) filter (where trim(name) = barcode),
      'barcode_only_display_name', count(*) filter (where source <> 'user' and name ~ '^[[:space:][:digit:]]+$'),
      'nonfood_names_without_macros', count(*) filter (where source <> 'user' and name ~* ${nonFoodTitlePattern}
        and num_nonnulls(kcal, protein, fat, carbs) = 0),
      'portion_basis', count(*) filter (where serving_unit = 'portion')
    ) as metrics,
    (select json_agg(t) from (select term, count(id) as matches, count(id) filter (where full_macros) as complete
      from (values ('латяо'), ('айран'), ('манты')) q(term)
      left join cards on search_text like '%' || term || '%' group by term order by term) t) as terms,
    (select json_agg(e) from (select id, source, source_key, provider_id, provider_revision, barcode,
      name, serving_unit, package_quantity, kcal, sodium_mg from foods
      where barcode in ('0008077102214', '0857898004265', '0021130081486') order by barcode, source) e) as examples,
    (select json_agg(p) from (select barcode, source_key, provider_revision, name from foods
      where serving_unit = 'portion' order by source_key) p)
      as portion_cards,
    (select json_agg(s) from (select source, serving_unit, count(*) from foods where sodium_mg > 100000
      group by source, serving_unit order by source, serving_unit) s) as extreme_sodium_sources
    from cards`);
  console.log(JSON.stringify(results, null, 2));
} finally {
  await database.close();
}
