ALTER TABLE "diary_entries" ADD COLUMN "partial_nutrients" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
-- Earlier recipe snapshots contain amounts but do not record ingredient coverage.
UPDATE "diary_entries" AS entry
SET "partial_nutrients" = (
  SELECT coalesce(jsonb_agg(nutrient), '[]'::jsonb)
  FROM (
    SELECT key AS nutrient FROM jsonb_object_keys(entry."micronutrients_snapshot") AS keys(key)
    UNION ALL SELECT 'fiber' WHERE entry."fiber" IS NOT NULL
    UNION ALL SELECT 'sugar' WHERE entry."sugar" IS NOT NULL
    UNION ALL SELECT 'saturated_fat' WHERE entry."saturated_fat" IS NOT NULL
    UNION ALL SELECT 'sodium_mg' WHERE entry."sodium_mg" IS NOT NULL
  ) AS known
)
WHERE entry."source_id" LIKE 'recipe:%';
