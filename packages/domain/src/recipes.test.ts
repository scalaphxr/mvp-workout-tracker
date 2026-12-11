import { type FoodAmounts, type RecipeIngredient } from '@mvp/schemas';
import { expect, it } from 'vitest';

import { recipeNutrition } from './recipes';

it('converts grams to a drink’s volume basis only when density is known', () => {
  const ingredient: RecipeIngredient = {
    text: 'Drink', food_id: '00000000-0000-4000-8000-000000000001', quantity: 150, unit: 'g', density: null,
  };
  const drink = {
    serving_unit: 'ml', kcal: 80, protein: 4, fat: 2, carbs: 10,
    fiber: null, sugar: null, saturated_fat: null, sodium_mg: null, micronutrients: {},
  } satisfies FoodAmounts & { serving_unit: 'ml' };
  const foodId = ingredient.food_id!;

  const missing = recipeNutrition([ingredient], new Map([[foodId, drink]]));
  expect(missing.ingredients[0]?.status).toBe('conversion_missing');
  expect(missing.unknown_macros).toEqual(['kcal', 'protein', 'fat', 'carbs']);

  const converted = recipeNutrition([ingredient], new Map([[foodId, { ...drink, density: 1.25 }]]));
  expect(converted.ingredients[0]?.status).toBe('matched');
  expect(converted.unknown_macros).toEqual([]);
  expect(converted.nutrition).toMatchObject({ kcal: 96, protein: 4.8, fat: 2.4, carbs: 12 });
});
