import type { DailyNutrientKey, FoodAmounts } from '@mvp/schemas';

import { diaryAmount, type FoodCopy, nutrientName, nutrientUnit } from './food-copy';
import type { microUnits, summarizeNutrition } from './nutrition';

const nutrients = [
  ['calcium', 'calcium_mg'], ['iron', 'iron_mg'], ['magnesium', 'magnesium_mg'],
  ['potassium', 'potassium_mg'], ['sodium', 'sodium_mg'], ['zinc', 'zinc_mg'],
  ['vitaminA', 'vit_a_mcg'], ['vitaminC', 'vit_c_mg'], ['vitaminD', 'vit_d_mcg'], ['vitaminB12', 'vit_b12_mcg'],
] as const satisfies readonly (readonly [keyof typeof microUnits, DailyNutrientKey])[];

/** Catalog portions arrive scaled. Keep their known E3 values in the local item snapshot. */
export function offlinePortionMicros(amounts: Partial<Pick<FoodAmounts, 'sodium_mg' | 'micronutrients'>>) {
  const result: Partial<Record<typeof nutrients[number][0], number>> = {};
  for (const [local, key] of nutrients) {
    const value = key === 'sodium_mg' ? amounts.sodium_mg : amounts.micronutrients?.[key];
    if (value != null) result[local] = value;
  }
  return result;
}

export function offlineDiaryMicroRows(summary: ReturnType<typeof summarizeNutrition>, locale: string, labels: FoodCopy) {
  return nutrients.map(([local, key]) => {
    const amount = summary.amounts[local];
    const status = amount === undefined ? 'missing' : (summary.coverage[local] ?? 0) < summary.count ? 'partial' : 'complete';
    return { key, name: nutrientName(key, locale), value: diaryAmount(amount, status, locale, labels, nutrientUnit(key, labels), 2) };
  });
}
