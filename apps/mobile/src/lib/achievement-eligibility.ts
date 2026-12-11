import type { AchievementCounters } from '@mvp/domain';

/** A badge only needs the most recent seven eligible dates; today is still open. */
export function foodStreakForAward(today: number, hasEntry: (day: number) => boolean): number {
  const end = hasEntry(today) ? today : today - 1;
  let length = 0;
  while (length < 7 && hasEntry(end - length)) length++;
  return length;
}

/** An unresolved signed-in identity is undefined, never the guest scope (null). */
export function scopedFoodAchievementCounters(
  streakScope: string | null,
  activeScope: string | null | undefined,
  streak: number | undefined,
): AchievementCounters | null {
  if (streakScope !== activeScope || streak === undefined) return null;

  // SQLite's sync owner labels the whole database, not individual workout authors.
  return { completedWorkouts: 0, consecutiveFoodLogDays: streak };
}
