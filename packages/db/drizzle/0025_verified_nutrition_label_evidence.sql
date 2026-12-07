WITH labels(source_key, unit, energy, protein, fat, carbs, document, ingredients, allergens, observations) AS (
  VALUES
    ('off:4650075427750', 'ml', 42::numeric, 0::numeric, 0::numeric, 10.6::numeric,
      'https://zpp.rospotrebnadzor.ru/Core/Content/SvodFile?cid=524013&fid=0', NULL::text, NULL::jsonb,
      '[{"field":"label.energy","nutrient":"kcal","value":42,"unit":"kcal","reference":{"basis":"volume","amount":100,"unit":"ml"}},
        {"field":"label.protein","nutrient":"protein","value":0,"unit":"g","reference":{"basis":"volume","amount":100,"unit":"ml"}},
        {"field":"label.fat","nutrient":"fat","value":0,"unit":"g","reference":{"basis":"volume","amount":100,"unit":"ml"}},
        {"field":"label.carbohydrates","nutrient":"carbs","value":10.6,"unit":"g","reference":{"basis":"volume","amount":100,"unit":"ml"}},
        {"field":"label.sugars","nutrient":"sugar","value":10.6,"unit":"g","reference":{"basis":"volume","amount":100,"unit":"ml"}},
        {"field":"label.energy_per_serving","nutrient":"kcal","value":105,"unit":"kcal","reference":{"basis":"serving","amount":250,"unit":"ml"}}]'::jsonb),
    ('off:3017620422003', 'g', 539, 6.3, 30.9, 57.5,
      'https://images.openfoodfacts.org/images/products/301/762/042/2003/185.jpg',
      'Sucre, huile de palme, noisettes 13 %, lait écrémé en poudre 8,7 %, cacao maigre 7,4 %, lécithines de soja, vanilline.',
      '["en:hazelnuts","en:milk","en:soybeans"]'::jsonb,
      '[{"field":"label.energy","nutrient":"kcal","value":539,"unit":"kcal","reference":{"basis":"mass","amount":100,"unit":"g"}},
        {"field":"label.protein","nutrient":"protein","value":6.3,"unit":"g","reference":{"basis":"mass","amount":100,"unit":"g"}},
        {"field":"label.fat","nutrient":"fat","value":30.9,"unit":"g","reference":{"basis":"mass","amount":100,"unit":"g"}},
        {"field":"label.carbohydrates","nutrient":"carbs","value":57.5,"unit":"g","reference":{"basis":"mass","amount":100,"unit":"g"}},
        {"field":"label.sugars","nutrient":"sugar","value":56.3,"unit":"g","reference":{"basis":"mass","amount":100,"unit":"g"}},
        {"field":"label.saturates","nutrient":"saturated_fat","value":10.6,"unit":"g","reference":{"basis":"mass","amount":100,"unit":"g"}},
        {"field":"label.salt","nutrient":"sodium_mg","value":0.107,"unit":"g","reference":{"basis":"mass","amount":100,"unit":"g"}},
        {"field":"label.energy_per_serving","nutrient":"kcal","value":80,"unit":"kcal","reference":{"basis":"serving","amount":15,"unit":"g"}}]'::jsonb)
)
UPDATE foods AS f
SET nutrition_record = jsonb_build_object(
  'source_id', f.provider_id,
  'source_url', l.document,
  'source_date', NULL,
  'density', NULL,
  'label', jsonb_build_object('ingredients', l.ingredients, 'contains', l.allergens, 'may_contain', NULL,
    'photos', jsonb_build_array(l.document)),
  'profiles', jsonb_build_object('as_sold', jsonb_build_object(
    'reference', jsonb_build_object('basis', CASE WHEN l.unit = 'g' THEN 'mass' ELSE 'volume' END, 'amount', 100, 'unit', l.unit),
    'normalized', jsonb_build_object('amount', 100, 'unit', l.unit), 'physical_conversion', 'available',
    'observations', l.observations, 'issues', '[]'::jsonb, 'state', 'ready',
    'values', jsonb_strip_nulls(jsonb_build_object('kcal', f.kcal, 'protein', f.protein, 'fat', f.fat, 'carbs', f.carbs,
      'fiber', f.fiber, 'sugar', f.sugar, 'saturated_fat', f.saturated_fat, 'sodium_mg', f.sodium_mg)) || f.micronutrients,
    'origins', (SELECT jsonb_object_agg(key, CASE
      WHEN key IN ('kcal', 'protein', 'fat', 'carbs') THEN 'declared'
      WHEN key = 'sugar' AND f.sugar = CASE WHEN l.unit = 'g' THEN 56.3 ELSE 10.6 END THEN 'declared'
      WHEN key = 'saturated_fat' AND l.unit = 'g' AND f.saturated_fat = 10.6 THEN 'declared'
      WHEN key = 'sodium_mg' AND l.unit = 'g' AND f.sodium_mg = 42.8 THEN 'reference_based'
      ELSE 'unknown' END) FROM unnest(ARRAY['kcal','protein','fat','carbs','fiber','sugar','saturated_fat','sodium_mg',
        'vit_a_mcg','vit_c_mg','vit_d_mcg','vit_e_mg','vit_k_mcg','vit_b1_mg','vit_b2_mg','vit_b3_mg','vit_b6_mg','vit_b9_mcg',
        'vit_b12_mcg','calcium_mg','iron_mg','magnesium_mg','potassium_mg','zinc_mg','omega3_g','selenium_mcg','iodine_mcg']) AS key)
  )))
FROM labels l
WHERE f.source_key = l.source_key AND f.serving_unit = l.unit AND f.kcal = l.energy AND f.protein = l.protein
  AND f.fat = l.fat AND f.carbs = l.carbs AND f.nutrition_record IS NULL;
