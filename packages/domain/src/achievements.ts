export type AchievementId = 'first-workout' | 'ten-workouts' | 'food-streak-7';

export interface AchievementCounters {
  completedWorkouts: number;
  consecutiveFoodLogDays: number;
}

/** Returns only new unlocks. Callers keep previously earned IDs even if counters drop. */
export function newlyEarnedAchievements(
  { completedWorkouts, consecutiveFoodLogDays }: AchievementCounters,
  earnedIds: readonly AchievementId[],
): AchievementId[] {
  const unlocked: AchievementId[] = [];
  if (completedWorkouts >= 1 && !earnedIds.includes('first-workout')) {
    unlocked.push('first-workout');
  }
  if (completedWorkouts >= 10 && !earnedIds.includes('ten-workouts')) {
    unlocked.push('ten-workouts');
  }
  if (consecutiveFoodLogDays >= 7 && !earnedIds.includes('food-streak-7')) {
    unlocked.push('food-streak-7');
  }
  return unlocked;
}
