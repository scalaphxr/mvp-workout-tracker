-- The regional GTIN filter applies to retail products, not to the localized SR Legacy
-- reference ingredients from food-diary-usda.json. Exclude the branded LIFEWAY entry.
-- Do not infer sale in Russia or use an ingredient to fill a branded product's panel.
CREATE FUNCTION catalog_reference_ingredient(f foods) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(f.source = 'usda' AND f.barcode IS NULL AND f.gtin_key IS NULL
    AND f.brand IS NULL AND f.owner_id IS NULL AND f.package_quantity IS NULL
    AND f.source_key = 'usda:' || f.provider_id AND f.provider_id = ANY(ARRAY[
      '167755','167762','168153','168193','168250','168389','168409','168411','168424','168426',
      '168448','168462','168469','168483','168580','168871','168917','168928','169097','169145',
      '169205','169242','169251','169276','169414','169415','169640','169704','169705','169756',
      '169757','169910','169926','169949','169967','169975','170000','170150','170162','170184',
      '170187','170273','170285','170287','170379','170393','170440','170457','170465','170554',
      '170567','170581','170685','170686','170886','170894','171025','171287','171304','171413',
      '171477','171496','171688','171705','171711','171719','171794','171890','171956','171970',
      '172179','172182','172205','172217','172421','172467','172475','172688','173044','173414',
      '173420','173424','173430','173468','173709','173735','173757','173905','173944','173946',
      '175120','175139','175168','175178'])
    AND f.name_ru ~ '[А-Яа-яЁё]' AND f.serving_unit = 'g'
    AND num_nonnulls(f.kcal,f.protein,f.fat,f.carbs) = 4
    AND f.nutrition_record->>'source_url' = 'https://fdc.nal.usda.gov/food-details/' || f.provider_id || '/nutrients'
    AND f.nutrition_record #> '{profiles,as_sold,normalized}' = '{"amount":100,"unit":"g"}'::jsonb
    AND f.nutrition_record #> '{profiles,as_sold,values}' @> jsonb_build_object(
      'kcal',f.kcal,'protein',f.protein,'fat',f.fat,'carbs',f.carbs), false)
$$;
--> statement-breakpoint
UPDATE foods f SET catalog_hidden = false
WHERE f.catalog_hidden AND f.source = 'usda' AND f.barcode IS NULL AND catalog_reference_ingredient(f)
  AND EXISTS (SELECT 1 FROM food_import_runs WHERE id = 'catalog-visibility:cis' AND finished);
