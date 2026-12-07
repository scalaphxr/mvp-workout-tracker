UPDATE foods f SET name = 'Питьевой йогурт «Живой» лесные ягоды 2%',
  name_ru = 'Питьевой йогурт «Живой» лесные ягоды 2%', brand = 'FoodMaster', verified = true,
  package_quantity = 900,
  aliases = left(concat_ws(' ', nullif(f.aliases, ''), f.name, 'FoodMaster ФудМастер Живой'),1000),
  catalog_attributes = '{"original_name":"FoodMaster Живой Питьевой йогурт со вкусом лесных ягод 2%",
    "category":"Питьевой йогурт","flavor":"Лесные ягоды","fat_percent":2,"preparation":"unknown",
    "package_count":null,"market":"KZ","evidence_url":"https://foodmaster.kz/ru/catalog/foodmaster-zhivoi-pitevoi-iogurt-so-vkusom-lesnykh-iagod-2-5"}'::jsonb,
  nutrition_record = CASE WHEN f.nutrition_record IS NOT NULL THEN jsonb_set(jsonb_set(f.nutrition_record,
    '{profiles,as_sold,origins}', f.nutrition_record #> '{profiles,as_sold,origins}' ||
      '{"kcal":"declared","protein":"declared","fat":"declared","carbs":"declared"}'::jsonb),
    '{profiles,as_sold,observations}', (f.nutrition_record #> '{profiles,as_sold,observations}') ||
      (SELECT jsonb_agg(jsonb_build_object('field','manufacturer','nutrient',n.key,'value',n.value,
        'unit',case when n.key = 'kcal' then 'kcal' else 'g' end,
        'reference','{"basis":"mass","amount":100,"unit":"g"}'::jsonb,
        'source_url','https://foodmaster.kz/ru/catalog/foodmaster-zhivoi-pitevoi-iogurt-so-vkusom-lesnykh-iagod-2-5'))
        FROM (VALUES ('kcal',f.kcal),('protein',f.protein),('fat',f.fat),('carbs',f.carbs)) n(key,value)))
    ELSE f.nutrition_record END
WHERE f.source_key = 'off:4870207314196' AND f.serving_unit = 'g' AND f.kcal = 77.2
  AND f.protein = 2.8 AND f.fat = 2 AND f.carbs = 12 AND NOT f.verified;
