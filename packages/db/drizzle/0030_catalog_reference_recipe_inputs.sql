UPDATE foods SET catalog_attributes = jsonb_build_object('original_name', COALESCE(name_en, name),
  'category', NULL, 'flavor', NULL, 'fat_percent', NULL, 'package_count', NULL,
  'evidence_url', 'https://fdc.nal.usda.gov/food-details/' || provider_id || '/nutrients',
  'preparation', CASE WHEN lower(name_en) ~ '\m(raw|uncooked)\M' THEN 'raw'
    WHEN lower(name_en) ~ '\m(cooked|boiled|fried|baked|roasted)\M' THEN 'cooked' ELSE 'unknown' END)
WHERE source = 'usda' AND barcode IS NULL AND name_en IS NOT NULL AND provider_id ~ '^[0-9]+$'
  AND catalog_attributes IS NULL;
--> statement-breakpoint
WITH composition(fdc, name, kcal, protein, fat, carbs) AS (
  VALUES (168936, 'Пшеничная мука', 364::numeric, 10.33::numeric, 0.98::numeric, 76.31::numeric),
    (171287, 'Яйцо сырое', 143, 12.6, 9.51, 0.72),
    (171794, 'Говяжий фарш готовый', 230, 28.4, 12, 0),
    (170000, 'Лук репчатый', 40, 1.1, 0.1, 9.34),
    (169732, 'Яичная лапша варёная', 138, 4.54, 2.07, 25.16)
), inputs(source_key, fdc, grams) AS (
  VALUES ('recipe:manti-beef:v1',168936,60::numeric), ('recipe:manti-beef:v1',171287,12.5),
  ('recipe:manti-beef:v1',171794,85), ('recipe:manti-beef:v1',170000,50),
  ('recipe:beshbarmak-beef:v1',171794,120), ('recipe:beshbarmak-beef:v1',170000,35), ('recipe:beshbarmak-beef:v1',169732,160)
), references_by_recipe AS (
  SELECT source_key, sum(i.grams * c.kcal / 100) AS kcal, sum(i.grams * c.protein / 100) AS protein,
    sum(i.grams * c.fat / 100) AS fat, sum(i.grams * c.carbs / 100) AS carbs,
    jsonb_agg(jsonb_build_object('field', c.name, 'value', i.grams, 'unit', 'g',
      'reference', '{"basis":"serving","amount":1,"unit":"serving"}'::jsonb,
      'source_url', 'https://fdc.nal.usda.gov/food-details/' || c.fdc || '/nutrients') ORDER BY c.fdc) AS observations
  FROM inputs i JOIN composition c USING (fdc) GROUP BY source_key
)
UPDATE foods f SET kcal = r.kcal, protein = r.protein, fat = r.fat, carbs = r.carbs,
  nutrition_record = jsonb_set(jsonb_set(f.nutrition_record, '{profiles,as_sold,values}',
    jsonb_build_object('kcal',r.kcal,'protein',r.protein,'fat',r.fat,'carbs',r.carbs)),
    '{profiles,as_sold,observations}',r.observations)
FROM references_by_recipe r WHERE f.source = 'recipe' AND f.source_key = r.source_key;
