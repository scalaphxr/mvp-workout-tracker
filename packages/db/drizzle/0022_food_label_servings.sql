SELECT pg_advisory_xact_lock(739281);
--> statement-breakpoint
-- Rospotrebnadzor label: 4650075427750, 1 l and a 250 ml reference serving.
WITH repaired AS (
  UPDATE foods SET name_ru = COALESCE(name_ru, 'Добрый Кола'),
    protein = COALESCE(protein, 0), fat = COALESCE(fat, 0), package_quantity = COALESCE(package_quantity, 1000),
    import_digest = NULL, updated_at = now()
  WHERE source_key = 'off:4650075427750' AND serving_unit = 'ml' AND kcal = 42 AND carbs = 10.6
  RETURNING id
)
INSERT INTO food_servings (food_id, label, grams) SELECT id, '250 мл', 250 FROM repaired
ON CONFLICT (food_id, label) DO NOTHING;
--> statement-breakpoint
-- Open Food Facts photo 185: 3017620422003, 400 g and a 15 g reference serving.
WITH repaired AS (
  UPDATE foods SET package_quantity = COALESCE(package_quantity, 400), import_digest = NULL, updated_at = now()
  WHERE source_key = 'off:3017620422003' AND serving_unit = 'g' AND kcal = 539 AND protein = 6.3
    AND fat = 30.9 AND carbs = 57.5
  RETURNING id
)
INSERT INTO food_servings (food_id, label, grams) SELECT id, '15 г', 15 FROM repaired
ON CONFLICT (food_id, label) DO NOTHING;
