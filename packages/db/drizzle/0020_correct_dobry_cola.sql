-- Custom SQL migration file, put your code below! --
-- Pack sizes and GTINs published in the Добрый promotion assortment.
UPDATE "foods" AS "food"
SET "name" = 'Добрый Кола без сахара',
    "name_ru" = 'Добрый Кола без сахара',
    "aliases" = concat_ws(' ', nullif("food"."aliases", ''), "food"."name"),
    "brand" = 'Добрый',
    "package_quantity" = "pack"."ml",
    "updated_at" = now()
FROM (VALUES ('4650075429723', 500), ('4650075429747', 1000), ('4650075429761', 1500)) AS "pack"("barcode", "ml")
WHERE "food"."barcode" = "pack"."barcode" AND "food"."source" = 'off'
  AND "food"."serving_unit" = 'ml'
  AND ("food"."name" <> 'Добрый Кола без сахара' OR "food"."package_quantity" IS DISTINCT FROM "pack"."ml");
