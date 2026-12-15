-- E4: Open Food Facts and contributors (https://world.openfoodfacts.org/terms-of-use; ODbL/DbCL).
-- Transcribed from packaging photos dated 2026-11-21, checked 2026-12-13. Photo links only.
-- RU sale observations: packages/content/catalog/open-prices-controls-ru-kz-2026-12-02.json (same date).
-- Separate vitamin table on the bread is not imported: its basis is not explicit in the photo.
WITH batch(code, title, brand, net, kcal, protein, fat, carbs, category, preparation, fat_percent, photo_dir,
    front, panel, barcode_photo) AS (
  VALUES
    ('4630038940809', 'Хлеб «Рябинушка» из пшеничной муки с витаминно-минеральной смесью, нарезанный, 330 г',
      'Тагилхлеб', 330, 260, 8.0, 2.0, 53.0, 'Хлеб', 'cooked', NULL::numeric, '463/003/894/0809', 1, 2, 4),
    ('4602481108686', 'Макаронные изделия «Спираль» из пшеничной муки, группа А, высший сорт, 400 г',
      'O''Green', 400, 350, 12.0, 1.5, 71.0, 'Макаронные изделия', 'raw', NULL, '460/248/110/8686', 1, 2, 4),
    ('4602433000075', 'Кефир Ирбитский 2,5%, 500 г',
      'Ирбитский молочный завод', 500, 51, 3.0, 2.5, 4.0, 'Кефир', 'unknown', 2.5, '460/243/300/0075', 2, 4, 6)
), urls AS (
  SELECT b.*, catalog_gtin_key(code) AS gtin, 'off:' || code AS source_key,
    'https://world.openfoodfacts.org/product/' || code AS page,
    'https://images.openfoodfacts.org/images/products/' || photo_dir || '/' AS image_root,
    '{"basis":"mass","amount":100,"unit":"g"}'::jsonb AS ref
  FROM batch b WHERE catalog_gtin_key(code) IS NOT NULL
), evidence AS (
  SELECT u.*, jsonb_build_object('original_name', title, 'category', category, 'flavor', NULL,
    'fat_percent', fat_percent, 'preparation', preparation, 'package_count', NULL,
    'evidence_url', page, 'market','RU', 'net_content', jsonb_build_object('amount',net,'unit','g')) AS attrs,
    jsonb_build_object('source_id', code, 'source_url', page, 'source_date', '2026-11-21', 'density', NULL,
      'label', jsonb_build_object('ingredients',NULL,'contains',NULL,'may_contain',NULL,'photos',
        jsonb_build_array(image_root || front || '.jpg', image_root || panel || '.jpg', image_root || barcode_photo || '.jpg')),
      'profiles', jsonb_build_object('as_sold', jsonb_build_object('reference',ref,
        'normalized','{"amount":100,"unit":"g"}'::jsonb,'physical_conversion','available',
        'state','ready','issues','[]'::jsonb,
        'values',jsonb_build_object('kcal',kcal,'protein',protein,'fat',fat,'carbs',carbs),
        'observations',(SELECT jsonb_agg(jsonb_build_object('field','Упаковка','nutrient',n.key,
          'value',n.value,'unit',CASE WHEN n.key = 'kcal' THEN 'kcal' ELSE 'g' END,'reference',ref,
          'source_url',image_root || panel || '.jpg') ORDER BY n.key)
          FROM (VALUES ('kcal',kcal),('protein',protein),('fat',fat),('carbs',carbs)) n(key,value)),
        'origins',(SELECT jsonb_object_agg(key, CASE WHEN key IN ('kcal','protein','fat','carbs') THEN 'declared' ELSE 'unknown' END)
          FROM unnest(ARRAY['kcal','protein','fat','carbs','fiber','sugar','saturated_fat','sodium_mg','vit_a_mcg',
            'vit_c_mg','vit_d_mcg','vit_e_mg','vit_k_mcg','vit_b1_mg','vit_b2_mg','vit_b3_mg','vit_b6_mg',
            'vit_b9_mcg','vit_b12_mcg','calcium_mg','iron_mg','magnesium_mg','potassium_mg','zinc_mg',
            'omega3_g','selenium_mcg','iodine_mcg']) AS key)))) AS record
  FROM urls u
), repairable AS (
  -- Fill only missing/unconfirmed data on an unambiguous OFF card; don't change units, overwrite
  -- conflicting facts, unhide records, replace a richer panel, or disturb other providers.
  SELECT f.id, f.nutrition_record AS previous, e.* FROM evidence e JOIN foods f ON f.gtin_key = e.gtin
  WHERE f.source = 'off' AND f.source_key = 'off:' || f.barcode AND NOT f.verified AND f.owner_id IS NULL
    AND NOT f.catalog_hidden AND (f.brand IS NULL OR f.brand = e.brand)
    AND coalesce(f.catalog_attributes->>'market','RU') = 'RU'
    AND f.nutrition_record->>'density' IS NULL
    AND f.serving_unit = 'g' AND (f.package_quantity IS NULL OR f.package_quantity = e.net)
    AND (f.catalog_attributes->'net_content' IS NULL OR f.catalog_attributes->'net_content' = e.attrs->'net_content')
    AND (f.kcal IS NULL OR f.kcal = e.kcal) AND (f.protein IS NULL OR f.protein = e.protein)
    AND (f.fat IS NULL OR f.fat = e.fat) AND (f.carbs IS NULL OR f.carbs = e.carbs)
    AND f.fiber IS NULL AND f.sugar IS NULL AND f.saturated_fat IS NULL AND f.sodium_mg IS NULL
    AND f.micronutrients = '{}'::jsonb AND NOT coalesce((f.nutrition_record->'profiles') ? 'as_prepared', false)
    AND coalesce(f.nutrition_record #> '{profiles,as_sold,values}', '{}'::jsonb) <@
      (e.record #> '{profiles,as_sold,values}')
    AND (f.nutrition_record #>> '{profiles,as_sold,reference,basis}' IS NULL
      OR (f.nutrition_record #> '{profiles,as_sold,reference}') @> e.ref
      OR f.nutrition_record #> '{profiles,as_sold,values}' = '{}'::jsonb
        AND f.nutrition_record #>> '{profiles,as_sold,reference,basis}' = 'unknown')
    AND NOT EXISTS (SELECT 1 FROM food_merges m WHERE f.id IN (m.alias_id, m.canonical_id))
    AND NOT EXISTS (SELECT 1 FROM foods other WHERE other.gtin_key = e.gtin AND other.source <> 'user' AND other.id <> f.id)
), repaired AS (
  UPDATE foods f SET name = e.title, name_ru = e.title, brand = e.brand, verified = true,
    package_quantity = e.net, kcal = e.kcal, protein = e.protein, fat = e.fat, carbs = e.carbs,
    catalog_attributes = coalesce(f.catalog_attributes, '{}'::jsonb) || e.attrs,
    nutrition_record = jsonb_set(e.record, '{label}', (e.record->'label') || coalesce(e.previous->'label','{}'::jsonb) ||
      jsonb_build_object('photos',(SELECT jsonb_agg(DISTINCT photo) FROM jsonb_array_elements(
        (e.record #> '{label,photos}') || coalesce(e.previous #> '{label,photos}', '[]'::jsonb)) AS p(photo)))),
    updated_at = now()
  -- The existing foods_nutrition_history trigger archives the previous panel.
  FROM repairable e WHERE f.id = e.id RETURNING f.id, e.gtin, e.page
), inserted AS (
  INSERT INTO foods (source_key,source,provider_id,barcode,barcode_raw,name,name_ru,brand,serving_unit,
    package_quantity,kcal,protein,fat,carbs,verified,quality,catalog_attributes,nutrition_record)
  SELECT source_key,'off',code,code,code,title,title,brand,'g',net,kcal,protein,fat,carbs,true,14,attrs,record
  FROM evidence e WHERE NOT EXISTS (SELECT 1 FROM foods f WHERE f.gtin_key = e.gtin AND f.source <> 'user')
  ON CONFLICT DO NOTHING RETURNING id,gtin_key AS gtin
), changed AS (
  SELECT i.id,i.gtin,e.page FROM inserted i JOIN evidence e USING (gtin)
  UNION ALL SELECT id,gtin,page FROM repaired
), market AS (
  INSERT INTO food_market_evidence (barcode,country,source,snapshot)
  SELECT gtin,'RU','open_prices','open-prices-controls-ru-kz-2026-12-02' FROM changed
  ON CONFLICT DO NOTHING
)
INSERT INTO food_servings (food_id,label,grams,is_default,conversion)
SELECT id,'100 г',100,true,jsonb_build_object('kind','base','source_url',page,'estimated',false)
FROM changed c WHERE NOT EXISTS (SELECT 1 FROM food_servings s WHERE s.food_id = c.id AND (s.is_default OR s.label = '100 г'))
ON CONFLICT DO NOTHING;
