import { CreateDiaryEntrySchema } from '@mvp/schemas';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { addFoodEntry, readFoodEntries } from './food-log';
import { foodPositions, transferFoodHistory } from './food-transfer';

const storage = vi.hoisted(() => new Map<string, string>());
vi.mock('./storage', () => ({
  settingsStorage: {
    get: (key: string) => storage.get(key) ?? null,
    set: (key: string, value: string) => storage.set(key, value),
    keys: () => [...storage.keys()],
  },
}));

const oldDay = '2026-11-24';
const anotherDay = '2026-11-25';

beforeEach(() => storage.clear());

describe('guest food transfer', () => {
  it('converts legacy descriptions, manual macros and local catalog positions without food matching', () => {
    const entries = [
      { id: 'legacy', text: 'Rice', kcal: 100 },
      { id: 'manual', text: 'Manual', items: [{ text: 'My lunch', nutrients: { kcal: 230, protein: 5 } }] },
      { id: 'local', text: 'Local', meal: 'dinner' as const, items: [
        { text: 'Milk', foodId: 99, grams: 180, unit: 'ml' as const, nutrients: { kcal: 125.112345, selenium: 4, sodium: 8 } },
      ] },
      { id: 'description', text: 'Description only' },
    ];
    const positions = entries.flatMap((entry) => foodPositions(oldDay, entry));
    positions.forEach((position) => expect(CreateDiaryEntrySchema.safeParse(position).success).toBe(true));
    expect(positions).toMatchObject([
      { date: oldDay, meal_type: 'snack', grams: 1, snapshot: { name: 'Rice', unit: 'portion',
        amounts: { kcal: 100 }, unknown_macros: ['protein', 'fat', 'carbs'] } },
      { date: oldDay, grams: 1, snapshot: { name: 'My lunch', unit: 'portion',
        amounts: { kcal: 230, protein: 5 }, unknown_macros: ['fat', 'carbs'] } },
      { date: oldDay, meal_type: 'dinner', grams: 180, snapshot: { name: 'Milk', unit: 'ml',
        amounts: { kcal: 125.112345, sodium_mg: 8, micronutrients: { selenium_mcg: 4 } } } },
      { date: oldDay, snapshot: { name: 'Description only', unknown_macros: ['kcal', 'protein', 'fat', 'carbs'] } },
    ]);
    expect(positions.every((p) => !('food_id' in p))).toBe(true);
  });

  it('leaves no receipt after a lost response and retries the same source ID after restart', async () => {
    addFoodEntry(oldDay, { id: 'lost', text: 'Entry', kcal: 135 });
    const server = new Set<string>();
    const save = vi.fn(async ({ source_id }: { source_id?: string }) => {
      server.add(source_id!);
      if (save.mock.calls.length === 1) throw new Error('Response lost after commit');
    });
    await expect(transferFoodHistory('A', () => 'A', save, vi.fn())).rejects.toThrow('Response lost');
    expect(readFoodEntries(oldDay, 'A')).toHaveLength(1);
    vi.resetModules();
    const restarted = await import('./food-transfer');
    await restarted.transferFoodHistory('A', () => 'A', save, vi.fn());
    await restarted.transferFoodHistory('A', () => 'A', save, vi.fn());
    expect(save).toHaveBeenCalledTimes(2);
    expect([...server]).toEqual(['local:' + oldDay + ':lost:0']);
  });

  it('resumes remaining positions only and keeps all claimed days separate after an account switch', async () => {
    addFoodEntry(oldDay, { id: 'first', text: 'Same food', kcal: 100 });
    addFoodEntry(anotherDay, { id: 'second', text: 'Same food', kcal: 100 });
    let active = 'A';
    const save = vi.fn<(p: { source_id?: string }) => Promise<void>>()
      .mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Offline')).mockResolvedValue(undefined);
    const run = (owner: string) => transferFoodHistory(owner, () => active, save, vi.fn());
    await expect(run('A')).rejects.toThrow('Offline');
    expect(save).toHaveBeenCalledTimes(2);
    active = 'B';
    await run('B');
    expect(save).toHaveBeenCalledTimes(2);
    expect(readFoodEntries(oldDay, 'B')).toEqual([]);
    expect(readFoodEntries(oldDay)).toEqual([]);
    active = 'A';
    await run('A');
    expect(save.mock.calls.map(([p]) => p.source_id)).toEqual([
      'local:' + oldDay + ':first:0', 'local:' + anotherDay + ':second:0', 'local:' + anotherDay + ':second:0',
    ]);
  });

  it('stops sending old positions when sign-in changes while an acknowledgement is in flight', async () => {
    addFoodEntry(oldDay, { id: 'multi', text: 'Meal', items: [
      { text: 'First', grams: 20, nutrients: { kcal: 10 } },
      { text: 'Second', grams: 25, nutrients: { kcal: 20 } },
    ] });
    let active = 'A';
    const save = vi.fn(async () => { active = 'B'; });
    await transferFoodHistory('A', () => active, save, vi.fn());
    await transferFoodHistory('B', () => active, save, vi.fn());
    expect(save).toHaveBeenCalledTimes(1);
    active = 'A';
    const remaining = vi.fn(async () => {});
    await transferFoodHistory('A', () => active, remaining, vi.fn());
    expect(remaining).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ source_id: 'local:' + oldDay + ':multi:1' }));
  });
});
