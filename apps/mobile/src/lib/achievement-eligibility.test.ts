import { newlyEarnedAchievements } from '@mvp/domain';
import { describe, expect, it } from 'vitest';

import { foodStreakForAward, scopedFoodAchievementCounters } from './achievement-eligibility';

it('credits the last seven days without requiring an entry in the open day', () => {
  expect(foodStreakForAward(10, (day) => day >= 3 && day < 10)).toBe(7);
  expect(foodStreakForAward(10, (day) => day >= 3 && day < 10 && day !== 7)).toBe(2);
});

describe('scopedFoodAchievementCounters', () => {
  it.each([null, 'alice'])('allows same-scope food awards (%s), never workout awards', (scope) => {
    const counters = scopedFoodAchievementCounters(scope, scope, 7);
    expect(counters).toEqual({ completedWorkouts: 0, consecutiveFoodLogDays: 7 });
    expect(newlyEarnedAchievements(counters!, [])).toEqual(['food-streak-7']);
  });

  it('rejects stale food counters after switching identities in either direction', () => {
    expect(scopedFoodAchievementCounters('alice', 'bob', 7)).toBeNull();
    expect(scopedFoodAchievementCounters('alice', null, 7)).toBeNull();
    expect(scopedFoodAchievementCounters(null, 'alice', 7)).toBeNull();
  });

  it('rejects unresolved identity and unloaded counters', () => {
    expect(scopedFoodAchievementCounters(null, undefined, 7)).toBeNull();
    expect(scopedFoodAchievementCounters('alice', 'alice', undefined)).toBeNull();
  });
});
