import { summarizeDiary } from '@mvp/domain';
import { DiaryEntrySchema, MealSchema, type DiaryResponse, type Locale, type Meal } from '@mvp/schemas';

import { foodProducts, macroKeys, nutrientsFor } from '../lib/nutrition';

export const foodDiaryPreviewDate = '2026-12-10';

const portions = {
  breakfast: [[2708383, 240, 'Овсяная каша на молоке', 'Oatmeal with milk'], [173944, 115, 'Банан', 'Banana'],
    [173424, 52, 'Варёное яйцо', 'Boiled egg']],
  lunch: [[171477, 165, 'Запечённая куриная грудка', 'Roasted chicken breast'], [170686, 180, 'Гречка', 'Buckwheat'],
    [168409, 130, 'Огурец', 'Cucumber']],
  dinner: [[175168, 155, 'Запечённый лосось', 'Baked salmon'], [170440, 190, 'Отварной картофель', 'Boiled potatoes'],
    [169967, 120, 'Брокколи', 'Broccoli']],
  snack: [[171304, 150, 'Греческий йогурт', 'Greek yogurt'], [171688, 170, 'Яблоко', 'Apple'],
    [170567, 25, 'Миндаль', 'Almonds']],
} as const satisfies Record<Meal, readonly (readonly [number, number, string, string])[]>;

export function foodDiaryPreview(locale: Locale): DiaryResponse {
  const products = new Map(foodProducts.map((food) => [food.id, food]));
  let id = 0;
  const meals = Object.fromEntries(MealSchema.options.map((meal) => [meal,
    portions[meal].map(([foodId, grams, ru, en]) => {
      const food = products.get(foodId);
      if (!food) throw new Error(`Missing preview food ${foodId}`);
      const nutrients = nutrientsFor(food, grams);
      return DiaryEntrySchema.parse({
        id: `00000000-0000-4000-8000-${String(++id).padStart(12, '0')}`,
        date: foodDiaryPreviewDate, meal_type: meal, food_id: null, grams,
        food_name_snapshot: locale === 'ru' ? ru : en,
        ...Object.fromEntries(macroKeys.map((key) => [key, nutrients[key]])),
        micronutrients_snapshot: {},
        created_at: `${foodDiaryPreviewDate}T${{ breakfast: '08:15', lunch: '13:10', dinner: '19:20', snack: '16:35' }[meal]}:00Z`,
      });
    }),
  ])) as DiaryResponse['meals'];
  const { totals, completeness } = summarizeDiary(Object.values(meals).flat());
  return { meals, totals, completeness, training_day: false, goals: {
    kcal_target: 2200, protein_g: 140, fat_g: 72, carbs_g: 248,
    training_day_kcal_delta: null, training_day_carbs_delta: null, micro_targets: {},
  } };
}
