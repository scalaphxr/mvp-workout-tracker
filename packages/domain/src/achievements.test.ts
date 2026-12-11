import { describe, expect, it } from 'vitest';

import { newlyEarnedAchievements } from './achievements';

describe('newlyEarnedAchievements', () => {
  it('unlocks the first workout at exactly one completion', () => {
    expect(newlyEarnedAchievements({ completedWorkouts: 0, consecutiveFoodLogDays: 0 }, []))
      .toEqual([]);
    expect(newlyEarnedAchievements({ completedWorkouts: 1, consecutiveFoodLogDays: 0 }, []))
      .toEqual(['first-workout']);
  });

  it('unlocks the ten-workout award at ten completions without requiring the first award', () => {
    expect(newlyEarnedAchievements({ completedWorkouts: 9, consecutiveFoodLogDays: 0 }, []))
      .toEqual(['first-workout']);
    expect(newlyEarnedAchievements({ completedWorkouts: 10, consecutiveFoodLogDays: 0 }, []))
      .toEqual(['first-workout', 'ten-workouts']);
  });

  it('unlocks the food award at seven consecutive days without any workouts', () => {
    expect(newlyEarnedAchievements({ completedWorkouts: 0, consecutiveFoodLogDays: 6 }, []))
      .toEqual([]);
    expect(newlyEarnedAchievements({ completedWorkouts: 0, consecutiveFoodLogDays: 7 }, []))
      .toEqual(['food-streak-7']);
  });

  it('unlocks missed awards above their thresholds and skips already earned IDs', () => {
    const counters = { completedWorkouts: 11, consecutiveFoodLogDays: 8 };
    const earned = ['first-workout', 'food-streak-7'] as const;
    const unlocked = newlyEarnedAchievements(counters, earned);
    expect(unlocked).toEqual(['ten-workouts']);
    expect(newlyEarnedAchievements(counters, [...earned, ...unlocked])).toEqual([]);
    expect(newlyEarnedAchievements(counters, [])).toEqual([
      'first-workout', 'ten-workouts', 'food-streak-7',
    ]);
  });

  it('does not re-award a food streak after it drops and recovers', () => {
    const earned = newlyEarnedAchievements({ completedWorkouts: 0, consecutiveFoodLogDays: 7 }, []);
    expect(newlyEarnedAchievements({ completedWorkouts: 0, consecutiveFoodLogDays: 0 }, earned))
      .toEqual([]);
    expect(newlyEarnedAchievements({ completedWorkouts: 0, consecutiveFoodLogDays: 7 }, earned))
      .toEqual([]);
  });
});
