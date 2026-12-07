-- Custom SQL migration file, put your code below! --
-- Froneri catalogue: GTIN 4620021193756, 140 ml volume, 92 g net weight.
UPDATE "foods"
SET "name" = 'Мороженое молочное Maxiduo «Страчателла»',
    "name_ru" = 'Мороженое молочное Maxiduo «Страчателла»',
    "package_quantity" = CASE WHEN "serving_unit" = 'g' THEN 92
                              WHEN "serving_unit" = 'ml' THEN 140 END,
    "updated_at" = now()
WHERE "barcode" = '4620021193756' AND "source" = 'off';
