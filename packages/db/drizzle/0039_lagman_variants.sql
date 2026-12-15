-- Two original, unsalted recipe estimates per serving, not a measured yield or a package label.
-- USDA FoodData Central SR Legacy, published 2019-04-01, checked 2026-12-13.
-- Per 100 g: nutrient IDs 1008,1003,1004,1005,1087,1089,1090,1092,1093,1095,1106,1162,1114,1178.
WITH ingredients(fdc, title, grams, kcal, protein, fat, carbs, calcium_mg, iron_mg, magnesium_mg,
    potassium_mg, sodium_mg, zinc_mg, vit_a_mcg, vit_c_mg, vit_d_mcg, vit_b12_mcg) AS (
  VALUES
    (169732,'Яичная лапша, варёная',160,138,4.54,2.07,25.2,12,1.47,21,38,5,0.65,6,0,0.1,0.09),
    (170000,'Репчатый лук, сырой',30,40,1.1,0.1,9.34,23,0.21,10,146,4,0.17,0,7.4,0,0),
    (170108,'Красный сладкий перец, сырой',50,26,0.99,0.3,6.03,7,0.43,12,211,4,0.25,157,128,0,0),
    (170457,'Помидоры, сырые',80,18,0.88,0.2,3.89,10,0.27,11,237,5,0.17,42,13.7,0,0),
    (171025,'Подсолнечное масло',5,884,0,100,0,0,0,0,0,0,0,0,0,0,0),
    (171794,'Говяжий фарш, обжаренный',80,230,28.4,12,0,16,3.08,27,433,87,6.84,3,0,0,2.8),
    (172544,'Бараний фарш, готовый',80,283,24.8,19.6,0,22,1.79,24,339,81,4.67,0,0,0.1,2.61)
), variants(source_key, title, meat) AS (
  VALUES ('recipe:lagman-beef:v1','Лагман с говядиной',171794),
         ('recipe:lagman-lamb:v1','Лагман с бараниной',172544)
), portions AS (
  SELECT v.*, i.fdc, i.title AS ingredient, i.grams,
    to_jsonb(i) - ARRAY['fdc','title','grams'] AS nutrients,
    'https://fdc.nal.usda.gov/food-details/' || i.fdc || '/nutrients' AS url,
    '{"basis":"serving","amount":1,"unit":"serving"}'::jsonb AS ref
  FROM variants v JOIN ingredients i ON i.fdc NOT IN (171794,172544) OR i.fdc = v.meat
), totals AS (
  SELECT source_key, key, sum(grams * value::numeric / 100) AS amount
  FROM portions CROSS JOIN LATERAL jsonb_each_text(nutrients)
  GROUP BY source_key, key HAVING count(value) = count(*)
), panels AS (
  SELECT source_key, jsonb_object_agg(key, amount) AS nutrients FROM totals GROUP BY source_key
), recipes AS (
  SELECT source_key, title, ref,
    string_agg(ingredient || ' ' || grams || ' г', ', ' ORDER BY fdc) AS ingredients,
    jsonb_agg(jsonb_build_object('field',ingredient,'value',grams,'unit','g','reference',ref,'source_url',url)
      ORDER BY fdc) AS observations
  FROM portions GROUP BY source_key, title, ref
), inserted AS (
  INSERT INTO foods (source_key, source, name, name_ru, serving_unit, kcal, protein, fat, carbs,
    sodium_mg, micronutrients, verified, quality, nutrition_record)
  SELECT source_key, 'recipe', title, title, 'portion', (nutrients->>'kcal')::numeric,
    (nutrients->>'protein')::numeric, (nutrients->>'fat')::numeric, (nutrients->>'carbs')::numeric,
    (nutrients->>'sodium_mg')::numeric, nutrients - ARRAY['kcal','protein','fat','carbs','sodium_mg'], false, 5,
    jsonb_build_object('source_id', source_key, 'source_url','https://fdc.nal.usda.gov/',
      'source_date','2019-04-01','density',NULL,
      'label',jsonb_build_object('ingredients','Оценка на порцию без добавления соли: ' || ingredients ||
        '. Потери при приготовлении не учтены. Вес готовой порции неизвестен.',
        'contains','["en:wheat","en:eggs"]'::jsonb,'may_contain',NULL,'photos','[]'::jsonb),
      'profiles',jsonb_build_object('as_sold',jsonb_build_object('reference',ref,
        'normalized','{"amount":1,"unit":"portion"}'::jsonb,'physical_conversion','unavailable',
        'state','ready','issues','[]'::jsonb,'observations',observations,'values',nutrients,
        'origins',(SELECT jsonb_object_agg(key, CASE WHEN nutrients ? key THEN 'estimated' ELSE 'unknown' END)
          FROM unnest(ARRAY['kcal','protein','fat','carbs','fiber','sugar','saturated_fat','sodium_mg','vit_a_mcg',
            'vit_c_mg','vit_d_mcg','vit_e_mg','vit_k_mcg','vit_b1_mg','vit_b2_mg','vit_b3_mg','vit_b6_mg',
            'vit_b9_mcg','vit_b12_mcg','calcium_mg','iron_mg','magnesium_mg','potassium_mg','zinc_mg','omega3_g',
            'selenium_mcg','iodine_mcg']) AS key))))
  FROM recipes JOIN panels USING (source_key)
  ON CONFLICT (source_key) DO NOTHING RETURNING id
)
INSERT INTO food_servings (food_id,label,grams,is_default) SELECT id,'1 порция',1,true FROM inserted;
