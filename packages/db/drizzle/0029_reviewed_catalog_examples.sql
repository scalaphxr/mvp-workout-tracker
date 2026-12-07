UPDATE foods SET barcode_raw = provider_id WHERE source = 'off' AND barcode_raw IS NULL
  AND catalog_gtin_key(provider_id) = gtin_key;
--> statement-breakpoint
WITH reviewed AS (
  SELECT a.id AS alias_id, c.id AS canonical_id, c.gtin_key FROM foods a JOIN foods c ON c.gtin_key = a.gtin_key
  WHERE a.source_key = 'off:0008077102214' AND c.source_key = 'usda:2011329'
    AND c.package_quantity = 260 AND c.serving_unit = 'g' AND a.kcal IS NULL
)
INSERT INTO food_merges (alias_id, canonical_id, gtin_key, evidence_url, reason)
SELECT alias_id, canonical_id, gtin_key, 'https://fdc.nal.usda.gov/food-details/2011329/nutrients',
  'USDA identifies a 260 g retail package and a 26 g portion. The historical OFF entry repeated the portion as the package and had invalid energy.'
FROM reviewed ON CONFLICT (alias_id) DO NOTHING;
--> statement-breakpoint
UPDATE foods f SET verified = true, aliases = left(concat_ws(' ', nullif(f.aliases, ''), a.name, a.name_ru, a.aliases), 1000)
FROM food_merges m JOIN foods a ON a.id = m.alias_id
WHERE f.id = m.canonical_id AND f.source_key = 'usda:2011329';
--> statement-breakpoint
WITH reviewed AS (
  UPDATE foods SET name = 'Сметана 10%', name_ru = 'Сметана 10%', brand = 'Простоквашино', verified = true,
    package_quantity = 300,
    catalog_attributes = '{"original_name":"Сметана 10%","category":"Сметана","flavor":null,"fat_percent":10,
      "preparation":"unknown","market":"RU","package_count":null,
      "evidence_url":"https://kachestvorb.ru/catalog/molochnaya_produktsiya_v_tom_chisle_maslo_slivochnoe/smetana/smetana_s_m_d_zh_10_0_tm_prostokvashino/"}'::jsonb
  WHERE source_key = 'off:4600605029282' AND kcal = 117 AND fat = 10 AND serving_unit = 'g'
  RETURNING id
)
INSERT INTO food_servings (food_id, label, grams, conversion)
SELECT id, '30 г', 30, '{"kind":"base","source_url":null,"estimated":false}'::jsonb FROM reviewed
ON CONFLICT (food_id, label) DO UPDATE SET conversion = excluded.conversion;
--> statement-breakpoint
WITH pieces(source_key, label, grams, url) AS (
  VALUES ('usda:171287', '1 крупное яйцо без скорлупы', 50, 'https://fdc.nal.usda.gov/food-details/171287/nutrients'),
  ('usda:173424', '1 крупное варёное яйцо без скорлупы', 50, 'https://fdc.nal.usda.gov/food-details/173424/nutrients'),
  ('usda:173944', '1 средний банан без кожуры', 118, 'https://fdc.nal.usda.gov/food-details/173944/nutrients')
)
INSERT INTO food_servings (food_id, label, grams, conversion)
SELECT f.id, p.label, p.grams, jsonb_build_object('kind', 'piece', 'source_url', p.url, 'estimated', true, 'count', 1)
FROM pieces p JOIN foods f USING (source_key) WHERE f.serving_unit = 'g'
ON CONFLICT (food_id, label) DO UPDATE SET conversion = excluded.conversion;
--> statement-breakpoint
UPDATE foods SET aliases = left(concat_ws(' ', 'гречка гречневая крупа buckwheat', nullif(aliases, '')), 1000)
WHERE source_key in ('usda:170685','usda:170686') AND aliases NOT LIKE '%гречневая крупа%';
--> statement-breakpoint
UPDATE foods SET aliases = left(concat_ws(' ', 'латяо латтяо латьяо ла тяо latiao', nullif(aliases, '')), 1000)
WHERE source <> 'user' AND aliases NOT LIKE '%латтяо%'
  AND lower(concat_ws(' ',name,name_ru,name_en,aliases)) ~ '(латяо|латтяо|латьяо|ла тяо|\mlatiao\M|辣[条條])';
--> statement-breakpoint
WITH editorial(source_key, source, name, title, brand, country, unit, quantity, kcal, protein, fat, carbs, category, url, ingredients) AS (
  VALUES
  ('label:vostok-moloko:ayran-1.5:300g', 'label', 'Турецкий айран 1,5%', 'Турецкий айран 1,5%', 'Восток-Молоко', 'KZ', 'g', 300::numeric,
    27::numeric, 1.4::numeric, 1.5::numeric, 2::numeric, 'Айран',
    'https://vostok-moloko.kz/produkcziya/kislomolochnyie-produktyi/tureczkij-ajran-1,5.html', NULL::text),
  ('label:zpk:ayran-1.5:500g', 'label', 'Айран 1,5%', 'Айран 1,5%', 'Бабушкина Бурёнка', 'RU', 'g', 500,
    25, 1.4, 1.5, 1.5, 'Айран', 'https://xn--g1ago.xn--p1ai/babushkina-burenka/ajran/ajran-1-5/ajran-500g.html',
    'Восстановленное молоко, поваренная соль, закваска.'),
  ('recipe:manti-beef:v1', 'recipe', 'Манты', 'Манты с говядиной · оценка рецепта', NULL, 'KZ', 'portion', NULL,
    364 * 0.6 + 143 * 0.125 + 230 * 0.85 + 40 * 0.5,
    10.33 * 0.6 + 12.56 * 0.125 + 28.45 * 0.85 + 1.1 * 0.5,
    0.98 * 0.6 + 9.51 * 0.125 + 12.04 * 0.85 + 0.1 * 0.5,
    76.31 * 0.6 + 0.72 * 0.125 + 9.34 * 0.5, 'Готовые блюда', 'https://fdc.nal.usda.gov/',
    'Расчёт на порцию по рецепту. Мука 60 г, яйцо 12,5 г, готовый говяжий фарш 85 г, лук 50 г, вода. Выход по массе неизвестен.'),
  ('recipe:beshbarmak-beef:v1', 'recipe', 'Бешбармак', 'Бешбармак с говядиной · оценка рецепта', NULL, 'KZ', 'portion', NULL,
    230 * 1.2 + 138 * 1.6 + 40 * 0.35,
    28.45 * 1.2 + 4.54 * 1.6 + 1.1 * 0.35,
    12.04 * 1.2 + 2.07 * 1.6 + 0.1 * 0.35,
    25.16 * 1.6 + 9.34 * 0.35, 'Готовые блюда', 'https://fdc.nal.usda.gov/',
    'Расчёт на порцию без бульона. Готовая говядина 120 г, варёная яичная лапша 160 г и лук 35 г.')
), inserted AS (
  INSERT INTO foods (source_key, source, name, name_ru, brand, serving_unit, package_quantity,
      kcal, protein, fat, carbs, verified, quality, catalog_attributes, nutrition_record)
  SELECT e.source_key,e.source,e.name,e.title,e.brand,e.unit,e.quantity,e.kcal,e.protein,e.fat,e.carbs,e.source = 'label',
    CASE WHEN e.source = 'label' THEN 14 ELSE 5 END,
    jsonb_build_object('original_name', e.name, 'category', e.category, 'flavor', NULL,
      'fat_percent', CASE WHEN e.source = 'label' THEN 1.5 END, 'preparation', CASE WHEN e.source = 'recipe' THEN 'cooked' ELSE 'unknown' END,
      'package_count', NULL, 'evidence_url', e.url, 'market', e.country),
    jsonb_build_object('source_id', e.source_key, 'source_url', e.url, 'source_date', NULL, 'density', NULL,
      'label', jsonb_build_object('ingredients', e.ingredients, 'contains', CASE WHEN e.source = 'label' THEN '["en:milk"]'::jsonb
        ELSE '["en:wheat","en:eggs"]'::jsonb END, 'may_contain', NULL, 'photos', '[]'::jsonb),
      'profiles', jsonb_build_object('as_sold', jsonb_build_object('state', 'ready', 'issues', '[]'::jsonb,
        'reference', CASE WHEN e.unit = 'g' THEN '{"basis":"mass","amount":100,"unit":"g"}'::jsonb
          ELSE '{"basis":"serving","amount":1,"unit":"serving"}'::jsonb END,
        'normalized', jsonb_build_object('amount', CASE WHEN e.unit = 'g' THEN 100 ELSE 1 END,'unit',e.unit),
        'physical_conversion', CASE WHEN e.unit = 'g' THEN 'available' ELSE 'unavailable' END,
        'values', jsonb_build_object('kcal',e.kcal,'protein',e.protein,'fat',e.fat,'carbs',e.carbs),
        'observations', CASE WHEN e.source = 'recipe' THEN '[]'::jsonb ELSE (
          SELECT jsonb_agg(jsonb_build_object('field','label','nutrient',n.key,'value',n.value,
            'unit',CASE WHEN n.key = 'kcal' THEN 'kcal' ELSE 'g' END,'reference','{"basis":"mass","amount":100,"unit":"g"}'::jsonb))
          FROM (VALUES ('kcal',e.kcal),('protein',e.protein),('fat',e.fat),('carbs',e.carbs)) n(key,value)) END,
        'origins', (SELECT jsonb_object_agg(key, CASE WHEN key IN ('kcal','protein','fat','carbs') THEN
          CASE WHEN e.source = 'label' THEN 'declared' ELSE 'estimated' END ELSE 'unknown' END)
          FROM unnest(ARRAY['kcal','protein','fat','carbs','fiber','sugar','saturated_fat','sodium_mg','vit_a_mcg','vit_c_mg',
            'vit_d_mcg','vit_e_mg','vit_k_mcg','vit_b1_mg','vit_b2_mg','vit_b3_mg','vit_b6_mg','vit_b9_mcg','vit_b12_mcg',
            'calcium_mg','iron_mg','magnesium_mg','potassium_mg','zinc_mg','omega3_g','selenium_mcg','iodine_mcg']) AS key))))
  FROM editorial e ON CONFLICT (source_key) DO NOTHING RETURNING id, serving_unit
)
INSERT INTO food_servings (food_id, label, grams, is_default)
SELECT id, CASE WHEN serving_unit = 'g' THEN '100 г' ELSE '1 порция' END,
  CASE WHEN serving_unit = 'g' THEN 100 ELSE 1 END, true FROM inserted
ON CONFLICT (food_id, label) DO NOTHING;
