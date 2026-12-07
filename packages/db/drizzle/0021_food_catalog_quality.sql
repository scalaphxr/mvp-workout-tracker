-- Serialize the repair and imports of the same provider cards.
SELECT pg_advisory_xact_lock(739281);
--> statement-breakpoint
UPDATE foods
SET sodium_mg = 324, import_digest = NULL, updated_at = now()
WHERE source_key = 'usda:1914089' AND barcode = '0857898004265' AND serving_unit = 'g' AND sodium_mg = 324000;
--> statement-breakpoint
UPDATE foods
SET sodium_mg = NULL, import_digest = NULL, updated_at = now()
WHERE source IN ('usda', 'off') AND serving_unit <> 'portion' AND (sodium_mg > 100000 OR sodium_mg < 0);
--> statement-breakpoint
UPDATE foods
SET sodium_mg = 441::numeric * 100 / 213, import_digest = NULL, updated_at = now()
WHERE source_key = 'off:0021130081486' AND provider_revision = 1740272627
  AND serving_unit = 'g' AND sodium_mg = 0.207;
--> statement-breakpoint
UPDATE foods
SET kcal = NULL, package_quantity = CASE WHEN package_quantity = 26 THEN NULL ELSE package_quantity END,
    quality = LEAST(quality, 3), import_digest = NULL, updated_at = now()
WHERE source_key = 'off:0008077102214' AND provider_revision = 1767271241 AND serving_unit = 'g' AND kcal = 261.52;
--> statement-breakpoint
WITH aliases_to_add AS (
  SELECT id, concat_ws(' ',
    CASE WHEN label ~ '(\m(la[ -]?tiao|da[ -]?mian[ -]?jin)\M|辣[条條])' AND label !~ 'латяо' THEN 'латяо латьяо ла тяо' END,
    CASE WHEN label ~ '\mayran\M' AND label !~ 'айран' THEN 'айран' END,
    CASE WHEN label ~ '\mmant[yi]\M' AND label !~ 'манты' THEN 'манты' END
  ) AS additions
  FROM (SELECT id, lower(concat_ws(' ', name, name_ru, name_en, aliases)) AS label
    FROM foods WHERE source IN ('usda', 'off')) AS public_foods
)
UPDATE foods AS f
SET aliases = left(concat_ws(' ', a.additions, nullif(f.aliases, '')), 1000),
    import_digest = NULL, updated_at = now()
FROM aliases_to_add AS a WHERE a.id = f.id AND a.additions <> '';
