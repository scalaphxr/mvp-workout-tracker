import { expect, it } from 'vitest';

import { foodCatalogName, foodDisplayName, foodPackageQuantity, mapOpenFoodFacts } from './food-catalog';

it('adds a known brand to short catalogue names without duplicating it or inserting a company name', () => {
  expect(foodDisplayName('Кола без сахара', 'Добрый')).toBe('Добрый Кола без сахара');
  expect(foodDisplayName('Сок Добрый', 'добрый')).toBe('Сок Добрый');
  expect(foodDisplayName('Сок', 'ООО Мултон Партнерс')).toBe('Сок');
  expect(foodCatalogName('Сок', 'Сок яблочный осветлённый')).toBe('Сок яблочный осветлённый');
  expect(foodCatalogName('Кола 0', 'Яблочный сок')).toBe('Кола 0');
});

it('keeps normalized OFF nutrient units and corrects the specific legacy salad import', () => {
  const salad = { product_name: 'Citrus Kale Salad With Chicken', nutrition_data_per: 'serving',
    serving_size: '213g', nutriments: { 'energy-kcal_serving': 96.27, sodium_serving: 0.000441, sodium_100g: 0.000207 } };
  expect(mapOpenFoodFacts(salad, '0021130081486')).toMatchObject({
    food: { serving_unit: 'g', kcal: expect.closeTo(45.19718, 5), sodium_mg: null,
      nutrition_record: { profiles: { as_sold: { state: 'review', issues: expect.arrayContaining([
        { code: 'source_correction', severity: 'excluded', nutrients: ['sodium_mg'] },
      ]) } } } },
    serving: { grams: 213 },
  });
  expect(mapOpenFoodFacts(salad, '3017620422003')?.food.sodium_mg).toBeCloseTo(0.20704, 5);
  const salt = { product_name: 'Salt', nutriments: { 'energy-kcal_100g': 0, sodium_100g: 39.3 } };
  expect(mapOpenFoodFacts(salt, '3017620422003')?.food.sodium_mg).toBe(39_300);
  expect(mapOpenFoodFacts({ ...salt, nutriments: { ...salt.nutriments, sodium_100g: 101 } }, '3017620422003')?.food.sodium_mg).toBeNull();
});

it('retains the declared net volume when the label uses mass for nutrition', () => {
  const raw = { product_name: 'Sample syrup', quantity: '250 ml', nutrition_data_per: '100g',
    nutriments: { 'energy-kcal_100g': 200, carbohydrates_100g: 50 } };
  const expected = { serving_unit: 'g', catalog_attributes: { net_content: { unit: 'ml', amount: 250 } } };
  expect(mapOpenFoodFacts(raw, '5449000000996')?.food).toMatchObject({ ...expected, package_quantity: null });
  expect(mapOpenFoodFacts({ ...raw, mvpDensity: { grams_per_ml: 1.2, source_url: 'https://example.com/label' } },
    '5449000000996')?.food).toMatchObject({ ...expected, package_quantity: 300 });
});

it('preserves physical units from labeled servings and keeps count-only portions independent', () => {
  const drink = { product_name: 'Drink', nutrition_data_per: '100g', quantity: '330 ml',
    serving_size: '1 can (330 ml)', nutriments: { 'energy-kcal_100g': 44 } };
  expect(mapOpenFoodFacts(drink, '5449000000996')).toMatchObject({
    food: { serving_unit: 'ml', package_quantity: 330 }, serving: { grams: 330 },
  });
  expect(mapOpenFoodFacts({ ...drink, nutrition_data_per: 'serving', serving_size: '1 can',
    nutriments: { 'energy-kcal_serving': 145 } }, '5449000000996')).toMatchObject({
    food: { serving_unit: 'portion', kcal: 145, package_quantity: null }, serving: null,
  });
  expect(mapOpenFoodFacts({ ...drink, product_name: '5449000000996' }, '5449000000996')).toBeNull();
  expect(mapOpenFoodFacts({ ...drink, categories_tags: ['en:pet-food'] }, '5449000000996')).toBeNull();
  expect(mapOpenFoodFacts({ product_name_ru: 'Шампунь с клубникой' }, '5449000000996', true)).toBeNull();
});

it('withholds rejected OFF energy and the inner pack size from the audited Meiji revision', () => {
  const product = { product_name: 'Hello Panda Biscuits With Strawberry Cream', quantity: '26 g', last_modified_t: 1767271241,
    serving_size: '26g', nutrition_data_per: '100g', data_quality_errors_tags: [
      'en:energy-value-in-kcal-does-not-match-value-computed-from-other-nutrients'],
    nutriments: { 'energy-kcal_100g': 261.52, 'energy-kj_100g': 1094, fat_100g: 26.92 } };
  expect(mapOpenFoodFacts(product, '0008077102214')).toMatchObject({
    food: { kcal: null, fat: 26.92, package_quantity: null }, serving: { grams: 26 },
  });
});

it('keeps entered units, bounds, and package basis independently of normalized quantities', () => {
  const raw = { product_name: 'Snack', nutrition_data_per: 'package', quantity: '50 g',
    nutriments: { 'energy-kj_value': 418.4, 'energy-kj_unit': 'kJ', proteins_value: 2, proteins_unit: 'g',
      sodium_value: 100, sodium_unit: 'mg', sugars_value: 1, sugars_unit: 'g', sugars_modifier: '<',
      'vitamin-a_value': 500, 'vitamin-a_unit': 'IU' } };
  const profile = mapOpenFoodFacts(raw, '3017620422003')!.food.nutrition_record.profiles.as_sold;
  expect(profile).toMatchObject({ reference: { basis: 'package', amount: 50, unit: 'g' }, normalized: { amount: 100, unit: 'g' },
    values: { kcal: expect.closeTo(200), protein: 4, sodium_mg: 200 }, origins: { sugar: 'unknown', vit_a_mcg: 'unknown' },
    observations: expect.arrayContaining([expect.objectContaining({ field: 'sugars_value', modifier: '<', value: 1 })]) });
  const noWeight = mapOpenFoodFacts({ ...raw, quantity: '1 bag' }, '3017620422003')!.food.nutrition_record.profiles.as_sold;
  expect(noWeight).toMatchObject({ physical_conversion: 'unavailable', reference: { basis: 'package', unit: 'package', amount: 1 },
    normalized: { unit: 'portion', amount: 1 }, values: { sodium_mg: 100 } });
});

it('reads the whole package in the nutrition unit from supplier fields or an explicit title suffix', () => {
  expect(foodPackageQuantity({ quantity: '1 л' }, 'ml')).toBe(1000);
  expect(foodPackageQuantity({ quantity: '6 × 33 cl' }, 'ml')).toBe(1980);
  expect(foodPackageQuantity({ quantity: '12 fl oz/355 mL' }, 'ml')).toBe(355);
  expect(foodPackageQuantity({ product_name: 'Напиток без сахара (1,5 л)' }, 'ml')).toBe(1500);
  expect(foodPackageQuantity({ product_quantity: '250', product_quantity_unit: 'g' }, 'g')).toBe(250);
  expect(foodPackageQuantity({ quantity: '10 × 26 g', product_quantity: 26, product_quantity_unit: 'g' }, 'g')).toBe(260);
  expect(foodPackageQuantity({ quantity: '140 мл' }, 'g')).toBeNull();
  expect(foodPackageQuantity({ product_name: 'Энергетическая ценность на 100 г' }, 'g')).toBeNull();
  expect(foodPackageQuantity({ serving_size: '100 г' }, 'g')).toBeNull();
});
