import { parseNumber } from '@mvp/domain';
import { foodMacroKeys, type FoodAmounts, type RecipeInputSchema } from '@mvp/schemas';
import type { z } from 'zod';

type Macro = typeof foodMacroKeys[number];
export type ManualNutritionFields = Record<Macro, string>;
type Ingredients = z.input<typeof RecipeInputSchema>['ingredients'];

const decimal = new Intl.NumberFormat('en', { useGrouping: false, maximumSignificantDigits: 17 });

export function manualNutritionFields(saved?: FoodAmounts | null): ManualNutritionFields {
  const field = (key: Macro) => saved ? decimal.format(saved[key]) : '';
  return { kcal: field('kcal'), protein: field('protein'), fat: field('fat'), carbs: field('carbs') };
}

export function recipeEditorNutrition(source: { mode: 'ingredients'; ingredients: Ingredients } |
  { mode: 'manual'; fields: ManualNutritionFields; saved?: FoodAmounts | null }) {
  if (source.mode === 'ingredients') return { ingredients: source.ingredients, manual_nutrition: null };
  const { fields, saved } = source;
  // Invalid and blank inputs remain null; RecipeInputSchema rejects them rather than assuming zero.
  return { ingredients: [], manual_nutrition: { ...saved,
    kcal: parseNumber(fields.kcal), protein: parseNumber(fields.protein), fat: parseNumber(fields.fat), carbs: parseNumber(fields.carbs),
  } };
}
