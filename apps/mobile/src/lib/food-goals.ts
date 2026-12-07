import { NutritionGoalsSchema, type FoodGoals } from '@mvp/schemas';
import type { QueryClient } from '@tanstack/react-query';

import { nutritionAccount, useAuthStore } from './auth-store';
import { foodApi } from './food-api';
import type { NutritionProfile, NutritionTargets } from './nutrition-targets';
import { settingsStorage } from './storage';

const guestOwnerKey = 'food.goals.guest-owner';
export const foodGoalsKey = (account: string | null) => ['food-goals', account] as const;

type Setup = { heightCm: number; weightKg: number; profile: NutritionProfile };
const setupKey = (account: string) => 'food.goals.setup.' + account;

export function readAccountSetup(account: string): Setup | null {
  try {
    return JSON.parse(settingsStorage.get(setupKey(account)) ?? 'null') as Setup | null;
  } catch {
    return null;
  }
}

export function saveAccountSetup(account: string, setup: Setup) {
  settingsStorage.set(setupKey(account), JSON.stringify(setup));
}

export const hasUnclaimedGuestGoals = () => settingsStorage.get(guestOwnerKey) === null;

export function resetGuestGoalClaim() {
  settingsStorage.remove(guestOwnerKey);
}

export function asTargets(goals: FoodGoals | null | undefined): NutritionTargets {
  return goals ? { kcal: goals.kcal_target, protein: goals.protein_g, fat: goals.fat_g, carbs: goals.carbs_g } : {};
}

export function withTargets(targets: NutritionTargets, base?: FoodGoals | null) {
  return NutritionGoalsSchema.safeParse({
    ...base, kcal_target: targets.kcal, protein_g: targets.protein ?? 0,
    fat_g: targets.fat ?? 0, carbs_g: targets.carbs ?? 0,
  });
}

export function claimGuestGoals(account: string, local: NutritionTargets): FoodGoals | null {
  const key = 'food.goals.candidate.' + account;
  const previous = settingsStorage.get(key);
  const claimed = settingsStorage.get(guestOwnerKey);
  if (claimed && previous !== null) return NutritionGoalsSchema.nullable().parse(JSON.parse(previous));
  if (claimed && claimed !== account) return null;
  const result = withTargets(local);
  if (!result.success) return null;
  settingsStorage.set(guestOwnerKey, account);
  settingsStorage.set(key, JSON.stringify(result.data));
  return result.data;
}

export function dismissGuestGoals(account: string) {
  settingsStorage.set('food.goals.candidate.' + account, 'null');
}

export async function initializeGoals(
  server: FoodGoals | null, local: FoodGoals | null,
  createIfMissing: (goals: FoodGoals) => Promise<FoodGoals>,
) {
  return server ?? (local ? await createIfMissing(local) : null);
}

export async function saveAccountGoals(client: QueryClient, account: string, goals: FoodGoals) {
  const key = foodGoalsKey(account);
  await client.cancelQueries({ queryKey: key });
  const saved = await foodApi.saveGoals(goals, account);
  dismissGuestGoals(account);
  await client.cancelQueries({ queryKey: key });
  if (nutritionAccount(useAuthStore.getState().session) === account) {
    client.setQueryData(key, { goals: saved, candidate: null });
    void client.invalidateQueries({ queryKey: ['food-diary', account] });
  }
}
