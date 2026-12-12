import { beforeEach, describe, expect, it, vi } from 'vitest';

import { addFoodEntry, foodSummary, readFoodEntries, recordedFoodDays } from './food-log';
import { foodProducts, homeCalorieHeadline, macroKeys, matchFood, nutrientsFor, nutritionProgressValue, parseFoodQuery, searchFood, summarizeNutrition, validGrams } from './nutrition';
import { nutritionProgressTargets } from './nutrition-targets';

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

  it('shows progress for the first meal without configured goals', () => {
    const summary = summarizeNutrition([{ kcal: 500, protein: 25, fat: 19.5, carbs: 55 }]);
    const { targets, usesReference } = nutritionProgressTargets({});
    expect(usesReference).toBe(true);
    expect(macroKeys.map((key) => nutritionProgressValue(summary, key, targets[key]).percent))
      .toEqual([25, 50, 25, 20]);
    expect(nutritionProgressValue(summary, 'kcal', targets.kcal).ratio).toBe(0.25);
    const goals = { kcal: 2500, protein: 125, fat: 0 };
    expect(nutritionProgressTargets(goals)).toEqual({ targets: goals, usesReference: false });
    expect(nutritionProgressValue(summary, 'protein', goals.protein).percent).toBe(20);
  });

  it('shows each product and the day as a share of the same calorie goal', () => {
    const product = summarizeNutrition([{ kcal: 18 }]);
    const day = summarizeNutrition([{ kcal: 18 }, { kcal: 1329 }]);
    expect(nutritionProgressValue(product, 'kcal', 2200, 1).percent).toBe(0.8);
    expect(nutritionProgressValue(day, 'kcal', 2200, 1).percent).toBe(61.2);
    expect(nutritionProgressValue(product, 'kcal', 0, 1).percent).toBeNull();
    expect(nutritionProgressValue(summarizeNutrition([{ kcal: 116 }, {}]), 'kcal', 2200, 1))
      .toMatchObject({ partial: true, percent: 5.2 });
  });

  it('shows remaining calories only today and only against a personal goal', () => {
    const summary = summarizeNutrition([{ kcal: 400 }]);
    expect(homeCalorieHeadline(summary, 2000, true)).toMatchObject({ kind: 'remaining', amount: 1600, ratio: 0.2 });
    expect(homeCalorieHeadline(summary, 2000, false)).toMatchObject({ kind: 'eaten', amount: 400 });
    expect(homeCalorieHeadline(summary, undefined, true)).toMatchObject({ kind: 'eaten', amount: 400, ratio: 0 });
    expect(homeCalorieHeadline(summarizeNutrition([]), 2000, true)).toMatchObject({ kind: 'remaining', amount: 2000 });
  });

  it('does not present a partial total as an accurate calorie balance', () => {
    const partial = summarizeNutrition([{ kcal: 1900 }, {}]);
    expect(homeCalorieHeadline(partial, 2000, true)).toMatchObject({ kind: 'eaten', amount: 1900, partial: true });
    expect(homeCalorieHeadline(partial, 1800, true)).toMatchObject({ kind: 'over', amount: 100, partial: true, ratio: 1 });
    expect(homeCalorieHeadline(summarizeNutrition([{}]), 2000, true)).toMatchObject({ kind: 'eaten', amount: undefined });
    expect(homeCalorieHeadline(summarizeNutrition([{ kcal: 2200 }]), 2000, true)).toMatchObject({ kind: 'over', amount: 200, partial: false });
  });

  it('distinguishes empty and unknown progress and caps the arc, not the percentage', () => {
    expect(nutritionProgressValue(summarizeNutrition([]), 'kcal', 2400)).toEqual({
      amount: 0, partial: false, ratio: 0, percent: 0,
    });
    const summary = summarizeNutrition([{ kcal: 2500, protein: 87.6 }, { kcal: 300 }]);
    expect(nutritionProgressValue(summary, 'kcal', 2400)).toEqual({
      amount: 2800, partial: false, ratio: 1, percent: 117,
    });
    expect(nutritionProgressValue(summary, 'protein', 100)).toMatchObject({ amount: 87.6, partial: true, percent: 87 });
    expect(nutritionProgressValue(summary, 'fat', 70)).toEqual({ amount: undefined, partial: false, ratio: 0, percent: null });
    expect(nutritionProgressValue(summary, 'kcal')).toMatchObject({ amount: 2800, ratio: 0, percent: null });
  });
});

describe('daily food log', () => {
  beforeEach(() => storage.clear());

  it('marks dates with guest food entries, including food without nutrition amounts', () => {
    addFoodEntry('2026-11-10', { id: 'guest', text: 'Snack' });
    addFoodEntry('2026-11-11', { id: 'other', text: 'Lunch', account: 'other-user' });
    addFoodEntry('2026-11-12', { id: 'claimed', text: 'Breakfast' });
    storage.set('food.claim.2026-11-12:claimed', 'other-user');
    expect(recordedFoodDays(['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12'])).toEqual(new Set(['2026-11-10']));
  });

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
