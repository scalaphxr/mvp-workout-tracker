import { CreateDiaryEntrySchema, dateSchema, type Meal } from '@mvp/schemas';
import type { z } from 'zod';

import { settingsStorage } from './storage';
import { type MealItem, summarizeNutrition } from './nutrition';

export interface FoodEntry {
  id: string;
  text: string;
  kcal?: number;
  items?: MealItem[];
  meal?: Meal;
  account?: string;
  positions?: DiaryPosition[];
}
export type DiaryPosition = z.input<typeof CreateDiaryEntrySchema>;

const dayPrefix = 'food.entries.';
const claimKey = (date: string, id: string) => `food.claim.${date}:${id}`;
const foodEntryAccount = (date: string, entry: FoodEntry) =>
  entry.account ?? settingsStorage.get(claimKey(date, entry.id));

function readAllFoodEntries(date: string): FoodEntry[] {
  const stored = settingsStorage.get(dayPrefix + date);
  if (stored === null) return [];
  try {
    const entries: unknown = JSON.parse(stored);
    return Array.isArray(entries) ? entries as FoodEntry[] : [];
  } catch {
    return [];
  }
}

export function readFoodEntries(date: string, account: string | null = null): FoodEntry[] {
  return readAllFoodEntries(date).filter((entry) => foodEntryAccount(date, entry) === account);
}

export function recordedFoodDays(dates: readonly string[]): Set<string> {
  return new Set(dates.filter((date) => readFoodEntries(date).length > 0));
}

export function claimFoodEntries(account: string) {
  return settingsStorage.keys().flatMap((key) => {
    if (!key.startsWith(dayPrefix)) return [];
    const date = key.slice(dayPrefix.length);
    if (!dateSchema.safeParse(date).success) return [];
    return readAllFoodEntries(date).flatMap((entry) => {
      const owner = foodEntryAccount(date, entry);
      if (owner && owner !== account) return [];
      if (!owner) settingsStorage.set(claimKey(date, entry.id), account);
      return [{ date, entry }];
    });
  });
}

export function addFoodEntry(date: string, entry: FoodEntry): void {
  const previous = readAllFoodEntries(date);
  if (previous.some(({ id }) => id === entry.id)) return;
  const entries = [entry, ...previous];
  settingsStorage.set(dayPrefix + date, JSON.stringify(entries));
}

export function queueDiaryPositions(account: string, date: string, meal: Meal, id: string, text: string,
  positions: DiaryPosition[], local?: Pick<FoodEntry, 'kcal' | 'items'>) {
  if (!positions.length || positions.some((position) => position.date !== date || position.meal_type !== meal || !position.source_id)) {
    throw new Error('Diary submission does not match the selected date and meal');
  }
  addFoodEntry(date, { account, id, meal, text, ...local, positions: positions.map((position) => CreateDiaryEntrySchema.parse(position)) });
}

export function foodSummary(entries: readonly FoodEntry[]) {
  return summarizeNutrition(entries.flatMap((entry) => entry.items
    ? entry.items.map(({ nutrients }) => nutrients)
    : [{ kcal: entry.kcal }],
  ));
}
