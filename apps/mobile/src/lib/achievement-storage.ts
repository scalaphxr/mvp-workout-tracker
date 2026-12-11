import { newlyEarnedAchievements, type AchievementCounters, type AchievementId } from '@mvp/domain';

import { settingsStorage } from './storage';

function storageKey(accountId: string | null): string {
  return accountId === null ? 'achievements.v1.guest' : `achievements.v1.account.${accountId}`;
}

function isAchievementId(value: unknown): value is AchievementId {
  return value === 'first-workout' || value === 'ten-workouts' || value === 'food-streak-7';
}

/** Pass null explicitly for guest mode. Guest awards are never transferred to an account. */
export function readEarnedAchievements(accountId: string | null): AchievementId[] {
  const raw = settingsStorage.get(storageKey(accountId));
  if (raw === null) return [];
  try {
    const stored: unknown = JSON.parse(raw);
    return Array.isArray(stored) ? [...new Set(stored.filter(isAchievementId))] : [];
  } catch {
    return [];
  }
}

/** Counters must come from the same scope as accountId. Returns only awards added by this call. */
export function persistNewAchievements(
  accountId: string | null,
  counters: AchievementCounters,
): AchievementId[] {
  const earned = readEarnedAchievements(accountId);
  const newlyEarned = newlyEarnedAchievements(counters, earned);
  if (newlyEarned.length > 0) {
    settingsStorage.set(storageKey(accountId), JSON.stringify([...earned, ...newlyEarned]));
  }
  return newlyEarned;
}
