import catalog from '@mvp/content/nutrition';
import { MAX_FOOD_GRAMS, type Locale } from '@mvp/schemas';

export const macroKeys = ['kcal', 'protein', 'fat', 'carbs'] as const;
export const microUnits = {
  calcium: 'mg', iron: 'mg', magnesium: 'mg', potassium: 'mg', sodium: 'mg', zinc: 'mg',
  selenium: 'mcg', vitaminA: 'mcg', vitaminC: 'mg', vitaminD: 'mcg', vitaminE: 'mg',
  vitaminB6: 'mg', vitaminB12: 'mcg', folate: 'mcg',
} as const;
export const microKeys = Object.keys(microUnits) as (keyof typeof microUnits)[];
export type Macro = typeof macroKeys[number];
export type Nutrient = Macro | keyof typeof microUnits;
export type Nutrients = Partial<Record<Nutrient, number>>;

export interface FoodProduct {
  id: number;
  name: Record<Locale, string>;
  aliases: string[];
  defaultGrams: number;
  per100g: Nutrients;
}

export interface MealItem {
  text: string;
  grams?: number;
  unit?: 'g' | 'ml' | 'portion';
  foodId?: number;
  estimated?: boolean;
  nutrients: Nutrients;
}

export const foodProducts: readonly FoodProduct[] = catalog;

function normalize(value: string) {
  return value.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const index = foodProducts.map((food) => ({
  food,
  names: [...Object.values(food.name), ...food.aliases].map(normalize),
}));

export function parseFoodQuery(value: string) {
  const amount = /(^|\s)(\d+(?:[.,]\d+)?)\s*(кг|килограмм(?:а|ов)?|kg|грамм(?:а|ов)?|гр?|grams?|g)(?=$|[\s,.])/iu;
  const match = amount.exec(value);
  if (!match) return { query: value.trim(), grams: null };
  const grams = Number(match[2]!.replace(',', '.')) * (/^(кг|кило|kg)/i.test(match[3]!) ? 1000 : 1);
  return { query: value.replace(amount, '$1').trim(), grams };
}

export function searchFood(query: string, limit = 12): FoodProduct[] {
  const term = normalize(query);
  if (!term) return foodProducts.slice(0, limit);
  const tokens = term.split(' ');
  return index.flatMap(({ food, names }) => {
    const score = Math.max(...names.map((name) => {
      if (name === term) return 100;
      if (name.startsWith(term)) return 70;
      if (name.includes(term)) return 55;
      const words = name.split(' ');
      return tokens.every((token) => words.some((word) => word.startsWith(token))) ? 35 : 0;
    }));
    return score > 0 ? [{ food, score }] : [];
  }).sort((a, b) => b.score - a.score).slice(0, limit).map(({ food }) => food);
}

/** Recognition can suggest an exact label. The user resolves all ambiguous alternatives. */
export function matchFood(query: string): FoodProduct | undefined {
  const term = normalize(query);
  const matches = index.filter(({ names }) => names.includes(term));
  return matches.length === 1 ? matches[0]?.food : undefined;
}

export function validGrams(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value > 0 && value <= MAX_FOOD_GRAMS;
}

export function nutrientsFor(food: FoodProduct, grams: number): Nutrients {
  return Object.fromEntries(Object.entries(food.per100g).map(([key, value]) => [key, value * grams / 100]));
}

export function summarizeNutrition(items: readonly Nutrients[]) {
  const amounts: Nutrients = {};
  const coverage: Partial<Record<Nutrient, number>> = {};
  for (const item of items) {
    for (const key of [...macroKeys, ...microKeys]) {
      const value = item[key];
      if (value === undefined) continue;
      amounts[key] = (amounts[key] ?? 0) + value;
      coverage[key] = (coverage[key] ?? 0) + 1;
    }
  }
  return { amounts, coverage, count: items.length };
}
