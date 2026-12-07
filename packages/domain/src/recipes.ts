import { type FoodAmounts, foodMacroKeys, type OptionalFoodNutrient, optionalFoodNutrientKeys, type RecipeDetail, type RecipeIngredient } from '@mvp/schemas';
import { scaleFood } from './food-catalog';

type Macro = typeof foodMacroKeys[number];
type RecipeFood = Omit<FoodAmounts, Macro> & Record<Macro, number | null> & {
  serving_unit: RecipeIngredient['unit']; density?: number;
};
type Dish = Pick<RecipeDetail, 'nutrition' | 'servings' | 'finished_weight'>;

export function recipeNutrition(ingredients: RecipeIngredient[], products: ReadonlyMap<string, RecipeFood>) {
  const nutrition: FoodAmounts = {
    kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: null, sugar: null, saturated_fat: null, sodium_mg: null, micronutrients: {},
  };
  const known = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
  const knownOptional: Partial<Record<OptionalFoodNutrient, number>> = {};
  const resolved = ingredients.map((item): RecipeDetail['ingredients'][number] => {
    const food = item.food_id ? products.get(item.food_id) : undefined;
    if (!food) return { ...item, status: 'unresolved' };
    let quantity = item.quantity;
    if (item.unit !== food.serving_unit) {
      const density = item.density ?? food.density;
      if (!density || item.unit === 'portion' || food.serving_unit === 'portion') {
        return { ...item, status: 'conversion_missing' };
      }
      quantity = item.unit === 'ml' ? quantity * density : quantity / density;
    }
    const factor = quantity / (food.serving_unit === 'portion' ? 1 : 100);
    for (const key of foodMacroKeys) {
      const value = food[key];
      if (value !== null) {
        nutrition[key] += value * factor;
        known[key]++;
      }
    }
    for (const key of ['fiber', 'sugar', 'saturated_fat', 'sodium_mg'] as const) {
      const value = food[key];
      if (value !== null) {
        nutrition[key] = (nutrition[key] ?? 0) + value * factor;
        knownOptional[key] = (knownOptional[key] ?? 0) + 1;
      }
    }
    for (const key of Object.keys(food.micronutrients) as (keyof FoodAmounts['micronutrients'])[]) {
      nutrition.micronutrients[key] = (nutrition.micronutrients[key] ?? 0) + food.micronutrients[key]! * factor;
      knownOptional[key] = (knownOptional[key] ?? 0) + 1;
    }
    return { ...item, status: 'matched' };
  });
  return {
    ingredients: resolved, nutrition,
    unknown_macros: foodMacroKeys.filter((key) => known[key] === 0),
    partial_macros: foodMacroKeys.filter((key) => known[key] > 0 && known[key] < ingredients.length),
    partial_nutrients: optionalFoodNutrientKeys.filter((key) => {
      const count = knownOptional[key] ?? 0;
      return count > 0 && count < ingredients.length;
    }),
  };
}

export function recipePortion(recipe: Dish, quantity: number, unit: 'portion' | 'g') {
  const basis = unit === 'g' ? recipe.finished_weight : recipe.servings;
  return basis && Number.isFinite(quantity) && quantity > 0
    ? scaleFood(recipe.nutrition, quantity / basis * 100)
    : null;
}
