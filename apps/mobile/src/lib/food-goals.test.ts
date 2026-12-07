import { dailyFoodGoals, type FoodGoals } from '@mvp/schemas';
import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { asTargets, claimGuestGoals, foodGoalsKey, initializeGoals, saveAccountGoals, withTargets } from './food-goals';

const stubs = vi.hoisted(() => ({ storage: new Map<string, string>(), saveGoals: vi.fn(), account: 'A' }));
vi.mock('./storage', () => ({
  settingsStorage: {
    get: (key: string) => stubs.storage.get(key) ?? null,
    set: (key: string, value: string) => stubs.storage.set(key, value),
  },
}));
vi.mock('./auth-store', () => ({
  nutritionAccount: () => stubs.account,
  useAuthStore: { getState: () => ({ session: {} }) },
}));
vi.mock('./food-api', () => ({ foodApi: { saveGoals: stubs.saveGoals } }));

const saved: FoodGoals = { kcal_target: 2100, protein_g: 160, fat_g: 60, carbs_g: 230,
  training_day_kcal_delta: 200, training_day_carbs_delta: 40, micro_targets: { iron_mg: 18 } };

beforeEach(() => {
  stubs.storage.clear();
  stubs.saveGoals.mockReset().mockImplementation(async (goals: FoodGoals) => goals);
  stubs.account = 'A';
});

describe('shared food goals', () => {
  it('initializes an empty account with its device targets and leaves existing server targets for explicit action', async () => {
    const local = claimGuestGoals('A', { kcal: 1890, protein: 130, fat: 60, carbs: 200 });
    expect(local).toMatchObject({ kcal_target: 1890, protein_g: 130 });
    const insert = vi.fn(async () => local!);
    expect(await initializeGoals(null, local, insert)).toEqual(local);
    expect(await initializeGoals(saved, local, insert)).toEqual(saved);
    expect(insert).toHaveBeenCalledExactlyOnceWith(local);
    expect(claimGuestGoals('B', { kcal: 1890 })).toBeNull();
    expect(claimGuestGoals('A', {})).toEqual(local);
  });

  it('publishes profile and diary edits to the same cache and calculates the training-day target from the latest base', async () => {
    const client = new QueryClient();
    const key = foodGoalsKey('A');
    const day = ['food-diary', 'A', '2026-11-25'];
    client.setQueryData(day, { goals: saved });
    client.setQueryData(key, { goals: saved, candidate: null });
    const profileEdit = withTargets({ kcal: 2450, protein: 150, fat: 70, carbs: 250 }, saved);
    expect(profileEdit.success).toBe(true);
    if (!profileEdit.success) throw profileEdit.error;
    await saveAccountGoals(client, 'A', profileEdit.data);
    const read = () => client.getQueryData<{ goals: FoodGoals }>(key)!.goals;
    expect(read()).toMatchObject({ kcal_target: 2450, training_day_kcal_delta: 200, micro_targets: { iron_mg: 18 } });
    expect(client.getQueryState(day)?.isInvalidated).toBe(true);
    expect(asTargets(dailyFoodGoals(read(), false)).kcal).toBe(2450);
    expect(asTargets(dailyFoodGoals(read(), true))).toMatchObject({ kcal: 2650, carbs: 290 });
    await saveAccountGoals(client, 'A', { ...read(), kcal_target: 2300, training_day_kcal_delta: 150 });
    expect(asTargets(dailyFoodGoals(read(), true)).kcal).toBe(2450);
    expect(asTargets(dailyFoodGoals(read(), false)).kcal).toBe(2300);
    expect(client.getQueryData(foodGoalsKey('B'))).toBeUndefined();
  });

  it('ignores a goal acknowledgement for a session that changed during the save', async () => {
    const client = new QueryClient();
    stubs.saveGoals.mockImplementationOnce(async () => {
      stubs.account = 'B';
      return saved;
    });
    await saveAccountGoals(client, 'A', saved);
    expect(client.getQueryData(foodGoalsKey('A'))).toBeUndefined();
    expect(client.getQueryData(foodGoalsKey('B'))).toBeUndefined();
  });
});
