SELECT pg_advisory_xact_lock(739281);
--> statement-breakpoint
-- These two OFF revisions include metric weights in the original serving label.
WITH measured(source_key, revision, grams) AS (
  VALUES ('off:0011014081923', 1477405890, 35::numeric), ('off:0034876512183', 1593378278, 5::numeric)
), repaired AS (
  UPDATE foods AS f
  SET serving_unit = 'g', kcal = f.kcal * 100 / m.grams, protein = f.protein * 100 / m.grams,
      fat = f.fat * 100 / m.grams, carbs = f.carbs * 100 / m.grams, fiber = f.fiber * 100 / m.grams,
      sugar = f.sugar * 100 / m.grams, saturated_fat = f.saturated_fat * 100 / m.grams,
      sodium_mg = f.sodium_mg * 100 / m.grams,
      micronutrients = COALESCE((SELECT jsonb_object_agg(n.key, n.value::numeric * 100 / m.grams)
        FROM jsonb_each_text(f.micronutrients) AS n), '{}'::jsonb),
      import_digest = NULL, updated_at = now()
  FROM measured m
  WHERE f.source_key = m.source_key AND f.provider_revision = m.revision AND f.serving_unit = 'portion'
    AND NOT EXISTS (SELECT 1 FROM recipes r, jsonb_array_elements(r.ingredients) AS item
      WHERE item->>'food_id' = f.id::text AND item->>'unit' = 'portion')
  RETURNING f.id
)
DELETE FROM food_servings s USING repaired r WHERE s.food_id = r.id;
--> statement-breakpoint
WITH measured(source_key, revision, label, grams) AS (
  VALUES ('off:0011014081923', 1477405890, '35g', 35), ('off:0034876512183', 1593378278, '1 tsp. (5g)', 5)
)
INSERT INTO food_servings (food_id, label, grams, is_default)
SELECT f.id, s.label, s.grams, s.is_default FROM foods f JOIN measured m
  ON f.source_key = m.source_key AND f.provider_revision = m.revision
  CROSS JOIN LATERAL (VALUES ('100 г', 100, true), (m.label, m.grams, false)) s(label, grams, is_default)
WHERE f.serving_unit = 'g' AND f.updated_at = now()
ON CONFLICT (food_id, label) DO NOTHING;
