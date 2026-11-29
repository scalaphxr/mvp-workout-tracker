import { beforeEach, describe, expect, it, vi } from 'vitest';

import { addFoodEntry, foodSummary, readFoodEntries } from './food-log';
import { foodProducts, macroKeys, matchFood, nutrientsFor, parseFoodQuery, searchFood, summarizeNutrition, validGrams } from './nutrition';

const storage = vi.hoisted(() => new Map<string, string>());
vi.mock('./storage', () => ({
  settingsStorage: { get: (key: string) => storage.get(key) ?? null, set: (key: string, value: string) => storage.set(key, value) },
}));

describe('food search and nutrition', () => {
  it('loads unique source IDs and complete macros for products and dishes', () => {
    expect(new Set(foodProducts.map((food) => food.id)).size).toBe(foodProducts.length);
    expect(foodProducts.length).toBeGreaterThan(50);
    for (const food of foodProducts) {
      expect(validGrams(food.defaultGrams)).toBe(true);
      expect(Object.values(food.per100g).every((value) => Number.isFinite(value) && value >= 0)).toBe(true);
      for (const key of macroKeys) expect(food.per100g[key]).toBeDefined();
    }
  });

  it('reads metric weights, decimal commas and distinguishes fat percentages', () => {
    expect(parseFoodQuery('гречка 150 г')).toEqual({ query: 'гречка', grams: 150 });
    expect(parseFoodQuery('гречка 150 гр')).toEqual({ query: 'гречка', grams: 150 });
    expect(parseFoodQuery('0,25 кг риса')).toEqual({ query: 'риса', grams: 250 });
    expect(parseFoodQuery('творог 2% 150 г')).toEqual({ query: 'творог 2%', grams: 150 });
    expect(parseFoodQuery('oatmeal 200g')).toEqual({ query: 'oatmeal', grams: 200 });
    expect(validGrams(parseFoodQuery('rice 7 kg').grams)).toBe(false);
    expect(validGrams(0)).toBe(false);
  });

  it('prioritizes exact aliases in both languages and keeps raw and cooked variants separate', () => {
    expect(searchFood('гречки')[0]?.id).toBe(170686);
    expect(searchFood('oatmeal')[0]?.id).toBe(173905);
    expect(searchFood('рис сухой')[0]?.id).toBe(169756);
    expect(searchFood('омлет')[0]?.id).toBe(2707200);
    expect(matchFood('вымышленный продукт 7')).toBeUndefined();
    expect(matchFood('куриное филе')?.id).toBe(171477);
  });

  it('scales macros and micronutrients by portion and distinguishes absent values from zero', () => {
    const food = matchFood('rice') ?? matchFood('рис')!;
    const twoPortions = nutrientsFor(food, 200);
    expect(twoPortions.kcal).toBe((food.per100g.kcal ?? 0) * 2);
    expect(twoPortions.potassium).toBe((food.per100g.potassium ?? 0) * 2);
    const total = summarizeNutrition([twoPortions, { kcal: 15, vitaminC: 0 }, {}]);
    expect(total.amounts.kcal).toBe((twoPortions.kcal ?? 0) + 15);
    expect(total.coverage.kcal).toBe(2);
    expect(total.amounts.vitaminC).toBe(twoPortions.vitaminC ?? 0);
    expect(total.amounts.vitaminD).toBe(twoPortions.vitaminD);
    expect(summarizeNutrition([{}, { vitaminC: 0 }]).amounts).toEqual({ vitaminC: 0 });
  });
});

describe('daily food log', () => {
  beforeEach(() => storage.clear());

  it('preserves old calorie-only entries, saves a full meal and avoids counting calories twice', () => {
    const date = '2026-11-23';
    storage.set(`food.entries.${date}`, JSON.stringify([{ id: 'old', text: 'Рис', kcal: 100 }]));
    addFoodEntry(date, {
      id: 'meal', text: 'Гречка и яйцо', kcal: 200,
      items: [
        { text: 'Гречка', grams: 150, nutrients: { kcal: 120, protein: 4, iron: 3 } },
        { text: 'Яйцо', grams: 50, nutrients: { kcal: 80, protein: 7 } },
      ],
    });
    const entries = readFoodEntries(date);
    expect(entries.map((entry) => entry.id)).toEqual(['meal', 'old']);
    expect(foodSummary(entries)).toEqual({
      amounts: { kcal: 300, protein: 11, iron: 3 },
      coverage: { kcal: 3, protein: 2, iron: 1 },
      count: 3,
    });
    expect(readFoodEntries('2026-11-24')).toEqual([]);
  });
});
