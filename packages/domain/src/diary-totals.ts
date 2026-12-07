import { type DiaryEntry, type FoodAmounts, type FoodCompleteness, foodMacroKeys, optionalFoodNutrientKeys } from '@mvp/schemas';

export function summarizeDiary(entries: readonly DiaryEntry[]) {
  const totals: FoodAmounts = {
    kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: null, sugar: null, saturated_fat: null, sodium_mg: null,
    micronutrients: {},
  };
  const completeness: FoodCompleteness = {};
  const status = (known: number, complete: number) =>
    known === 0 ? 'missing' : complete === entries.length ? 'complete' : 'partial';
  for (const key of foodMacroKeys) {
    const known = entries.filter((entry) => !entry.unknown_macros.includes(key));
    totals[key] = known.reduce((sum, entry) => sum + entry[key], 0);
    if (entries.length) completeness[key] = status(known.length, known.filter((entry) => !entry.partial_macros.includes(key)).length);
  }
  for (const key of optionalFoodNutrientKeys) {
    const isTopLevel = key === 'fiber' || key === 'sugar' || key === 'saturated_fat' || key === 'sodium_mg';
    const known = entries.flatMap((entry) => {
      const value = isTopLevel ? entry[key] : entry.micronutrients_snapshot[key];
      return value == null ? [] : [{ value, complete: !entry.partial_nutrients.includes(key) }];
    });
    const value = known.length ? known.reduce((sum, item) => sum + item.value, 0) : null;
    if (isTopLevel) totals[key] = value;
    else if (value !== null) totals.micronutrients[key] = value;
    if (entries.length) completeness[key] = status(known.length, known.filter((item) => item.complete).length);
  }
  return { count: entries.length, totals, completeness };
}
