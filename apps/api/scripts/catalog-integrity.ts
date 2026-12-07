import { createDb, executeRows, sql } from '@mvp/db';

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to a local or staging database');
const handle = await createDb(process.env.DATABASE_URL);
try {
  const [fingerprints] = await executeRows(handle.db, sql`
    select count(*) as products, count(distinct id) as product_ids,
      md5(string_agg(id::text || ':' || coalesce(source_key,''), ',' order by id)) as product_identity,
      (select count(*) from diary_entries) as diary_entries,
      (select md5(coalesce(string_agg(to_jsonb(d)::text, ',' order by d.id),'')) from diary_entries d) as diary_snapshot,
      (select count(*) from food_merges) as aliases
    from foods`);
  const examples = await executeRows(handle.db, sql`
    select a.gtin_key as gtin, a.source_key as first_source, b.source_key as second_source,
      a.name as first_name, b.name as second_name, a.package_quantity as first_package, b.package_quantity as second_package,
      a.serving_unit as first_basis, b.serving_unit as second_basis, reasons.values as reasons
    from foods a join foods b on a.gtin_key = b.gtin_key and a.id < b.id
    cross join lateral (select array_remove(array[
        case when a.serving_unit <> b.serving_unit then 'nutrition_basis' end,
        case when a.serving_unit = b.serving_unit and (abs(a.kcal-b.kcal)>20 or abs(a.protein-b.protein)>2
          or abs(a.fat-b.fat)>2 or abs(a.carbs-b.carbs)>2) then 'nutrition_values' end,
        case when abs(a.package_quantity-b.package_quantity)>greatest(1, greatest(a.package_quantity,b.package_quantity)*0.03)
          then 'package_size' end,
        case when not exists (select 1 from unnest(array[a.name,a.name_ru,a.name_en]) as x(name)
          cross join unnest(array[b.name,b.name_ru,b.name_en]) as y(name)
          where trim(regexp_replace(translate(lower(x.name collate "und-x-icu"), 'ё', 'е'), '[^[:alnum:]]+', ' ', 'g')) =
            trim(regexp_replace(translate(lower(y.name collate "und-x-icu"), 'ё', 'е'), '[^[:alnum:]]+', ' ', 'g'))) then 'product_identity' end,
        case when a.brand is not null and b.brand is not null and
          not (regexp_split_to_array(lower(a.brand collate "und-x-icu"), '\\s*,\\s*') &&
            regexp_split_to_array(lower(b.brand collate "und-x-icu"), '\\s*,\\s*')) then 'brand' end,
        case when a.catalog_attributes->>'market' <> b.catalog_attributes->>'market' then 'market' end
      ],null) as values) reasons
    where a.source <> 'user' and b.source <> 'user'
      and not exists (select 1 from food_merges m where m.alias_id in (a.id,b.id))
      and cardinality(reasons.values) > 0
    order by a.gtin_key, a.id, b.id`);
  console.log(JSON.stringify({ fingerprints, unresolved: examples.length, examples }, null, 2));
} finally {
  await handle.close();
}
