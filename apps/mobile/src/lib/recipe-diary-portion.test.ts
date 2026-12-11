import { expect, it } from 'vitest';

import { recipeDiaryPortion } from './recipe-diary-portion';

const recipe = {
  servings: 6, finished_weight: null,
  nutrition: { kcal: 800, protein: 48, fat: 20, carbs: 112, fiber: null, sugar: 0,
    saturated_fat: null, sodium_mg: 600, micronutrients: { iron_mg: 8 } },
};

it('logs a quarter of the dish as 1.5 servings without requiring a finished weight', () => {
  const expected = { grams: 1.5, unit: 'portion', amounts: {
    kcal: 200, protein: 12, fat: 5, carbs: 28, fiber: null, sugar: 0,
    saturated_fat: null, sodium_mg: 150, micronutrients: { iron_mg: 2 },
  } };
  expect(recipeDiaryPortion(recipe, '0.25', 'fraction')).toEqual(expected);
  expect(recipeDiaryPortion(recipe, '0,25', 'fraction')).toEqual(expected);
  expect(recipeDiaryPortion({ ...recipe, finished_weight: 900 }, '0.25', 'fraction')).toEqual(expected);
  expect(recipeDiaryPortion(recipe, '1', 'fraction')).toEqual({ grams: 6, unit: 'portion', amounts: recipe.nutrition });
});

it.each(['', 'abc', '1/4', '0', '-0.25', '1.01'])('rejects invalid fraction %j', (text) => {
  expect(recipeDiaryPortion(recipe, text, 'fraction')).toBeNull();
});

it('keeps logging by servings and requires known finished weight for grams', () => {
  expect(recipeDiaryPortion(recipe, '1.5', 'portion')).toEqual(recipeDiaryPortion(recipe, '0.25', 'fraction'));
  expect(recipeDiaryPortion(recipe, '100', 'g')).toBeNull();
  expect(recipeDiaryPortion({ ...recipe, finished_weight: 400 }, '100', 'g')).toMatchObject({
    grams: 100, unit: 'g', amounts: { kcal: 200 },
  });
});
