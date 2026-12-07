import { CreateDiaryEntrySchema, type FoodAmounts, type MicronutrientKey } from '@mvp/schemas';
import type { z } from 'zod';

import { claimFoodEntries, type FoodEntry } from './food-log';
import { macroKeys, type Nutrients } from './nutrition';
import { settingsStorage } from './storage';

type Position = z.input<typeof CreateDiaryEntrySchema>;
type SnapshotPosition = Extract<Position, { snapshot: unknown }>;

const legacyMicros = {
  calcium: 'calcium_mg', iron: 'iron_mg', magnesium: 'magnesium_mg', potassium: 'potassium_mg',
  zinc: 'zinc_mg', selenium: 'selenium_mcg', vitaminA: 'vit_a_mcg', vitaminC: 'vit_c_mg',
  vitaminD: 'vit_d_mcg', vitaminE: 'vit_e_mg', vitaminB6: 'vit_b6_mg',
  vitaminB12: 'vit_b12_mcg', folate: 'vit_b9_mcg',
} as const satisfies Partial<Record<keyof Nutrients, MicronutrientKey>>;

export function foodPositions(date: string, entry: FoodEntry): SnapshotPosition[] {
  const items = entry.items?.length ? entry.items : [{ text: entry.text, nutrients: { kcal: entry.kcal } }];
  return items.map(({ text, grams, unit, nutrients }, index) => {
    const amounts: FoodAmounts = {
      kcal: nutrients.kcal ?? 0, protein: nutrients.protein ?? 0, fat: nutrients.fat ?? 0,
      carbs: nutrients.carbs ?? 0, sodium_mg: nutrients.sodium ?? null,
      fiber: null, sugar: null, saturated_fat: null,
      micronutrients: Object.fromEntries(Object.entries(legacyMicros).flatMap(([old, key]) => {
        const value = nutrients[old as keyof typeof legacyMicros];
        return value === undefined ? [] : [[key, value]];
      })),
    };
    return {
      // The order of positions in a saved local entry is immutable.
      source_id: 'local:' + date + ':' + entry.id + ':' + index,
      date, meal_type: entry.meal ?? 'snack', grams: grams ?? 1,
      snapshot: { name: text, unit: unit ?? (grams === undefined ? 'portion' : 'g'), amounts,
        unknown_macros: macroKeys.filter((key) => nutrients[key] === undefined) },
    };
  });
}

export function withFoodTransferLock<T>(callback: () => T): Promise<T> {
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request('mvp-food-transfer', callback) : Promise.resolve().then(callback);
}

export async function transferFoodHistory(
  account: string,
  currentAccount: () => string | null,
  save: (position: Position) => Promise<unknown>,
  onProgress: () => void,
) {
  const entries = await withFoodTransferLock(() => currentAccount() === account ? claimFoodEntries(account) : []);
  for (const { date, entry } of entries) {
    for (const position of entry.positions ?? foodPositions(date, entry)) {
      if (currentAccount() !== account) return;
      const source = position.source_id;
      if (!source) throw new Error('Missing source ID for queued diary entry');
      const receipt = 'food.receipt.' + source;
      if (settingsStorage.get(receipt) === account) continue;
      await save(CreateDiaryEntrySchema.parse(position));
      settingsStorage.set(receipt, account);
      onProgress();
    }
  }
}
