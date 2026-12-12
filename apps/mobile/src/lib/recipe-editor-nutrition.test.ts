import { RecipeInputSchema } from '@mvp/schemas';
import { expect, it } from 'vitest';

import { manualNutritionFields, recipeEditorNutrition } from './recipe-editor-nutrition';

const recipe = { name: 'Test dish', servings: 2.5, finished_weight: null, instructions: null };
const fields = { kcal: '120.5', protein: '0', fat: '2,5', carbs: '20' };

it('submits whole-dish totals unchanged and requires no gram weight', () => {
  const source = recipeEditorNutrition({ mode: 'manual', fields });
  expect(RecipeInputSchema.parse({ ...recipe, ...source })).toMatchObject({
    servings: 2.5, finished_weight: null, ingredients: [],
    manual_nutrition: { kcal: 120.5, protein: 0, fat: 2.5, carbs: 20 },
  });
});

it.each(['', ' ', '-0.5', '12g', '1e3', '9'.repeat(310)])('rejects invalid macro input %j instead of assuming zero', (protein) => {
  const source = recipeEditorNutrition({ mode: 'manual', fields: { ...fields, protein } });
  expect(RecipeInputSchema.safeParse({ ...recipe, ...source }).success).toBe(false);
});

it('round-trips an existing manual recipe and explicitly clears manual nutrition when switching to ingredients', () => {
  const saved = RecipeInputSchema.parse({ ...recipe, manual_nutrition: {
    kcal: 120.5, protein: 0, fat: 0.0000001, carbs: 20, micronutrients: { iron_mg: 2 },
  } }).manual_nutrition!;
  const measured = { ...recipe, finished_weight: 450 };
  const manual = recipeEditorNutrition({ mode: 'manual', fields: manualNutritionFields(saved), saved });
  expect(RecipeInputSchema.parse({ ...measured, ...manual })).toEqual({ ...measured, ingredients: [], manual_nutrition: saved });
  const ingredients = [{ food_id: null, text: 'Rice', quantity: 250, unit: 'g' as const, density: null }];
  const calculated = recipeEditorNutrition({ mode: 'ingredients', ingredients });
  expect(RecipeInputSchema.parse({ ...measured, ...calculated })).toEqual({ ...measured, ingredients, manual_nutrition: null });
});
