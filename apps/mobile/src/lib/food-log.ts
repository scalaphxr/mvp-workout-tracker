import { settingsStorage } from './storage';
import { type MealItem, summarizeNutrition } from './nutrition';

export interface FoodEntry {
  id: string;
  text: string;
  kcal?: number;
  items?: MealItem[];
}

export function readFoodEntries(date: string): FoodEntry[] {
  const stored = settingsStorage.get(`food.entries.${date}`);
  if (stored === null) return [];
  try {
    const entries: unknown = JSON.parse(stored);
    return Array.isArray(entries) ? entries as FoodEntry[] : [];
  } catch {
    return [];
  }
}

export function addFoodEntry(date: string, entry: FoodEntry): void {
  const entries = [entry, ...readFoodEntries(date)];
  settingsStorage.set(`food.entries.${date}`, JSON.stringify(entries));
}

export function foodSummary(entries: readonly FoodEntry[]) {
  return summarizeNutrition(entries.flatMap((entry) => entry.items
    ? entry.items.map(({ nutrients }) => nutrients)
    : [{ kcal: entry.kcal }],
  ));
}
