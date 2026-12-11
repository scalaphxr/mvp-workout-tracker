import { beforeEach, describe, expect, it, vi } from 'vitest';

import { persistNewAchievements, readEarnedAchievements } from './achievement-storage';

const { values, set } = vi.hoisted(() => {
  const values = new Map<string, string>();
  return { values, set: vi.fn((key: string, value: string) => { values.set(key, value); }) };
});

vi.mock('./storage', () => ({
  settingsStorage: { get: (key: string) => values.get(key) ?? null, set },
}));

const counters = (completedWorkouts: number, consecutiveFoodLogDays = 0) => ({
  completedWorkouts, consecutiveFoodLogDays,
});

beforeEach(() => {
  values.clear();
  set.mockClear();
});

describe('local earned achievements', () => {
  it('reloads earned IDs from storage after re-importing the helper', async () => {
    expect(persistNewAchievements('alice', counters(1))).toEqual(['first-workout']);
    vi.resetModules();
    const reloaded = await import('./achievement-storage');
    expect(reloaded.readEarnedAchievements('alice')).toEqual(['first-workout']);
    expect(reloaded.persistNewAchievements('alice', counters(10))).toEqual(['ten-workouts']);
    expect(reloaded.readEarnedAchievements('alice')).toEqual(['first-workout', 'ten-workouts']);
  });

  it('does not write or re-award when there is nothing new', () => {
    expect(persistNewAchievements('alice', counters(0))).toEqual([]);
    expect(set).not.toHaveBeenCalled();
    expect(persistNewAchievements('alice', counters(10, 7))).toEqual([
      'first-workout', 'ten-workouts', 'food-streak-7',
    ]);
    expect(persistNewAchievements('alice', counters(10, 7))).toEqual([]);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it('keeps an earned food award when the streak drops and recovers', () => {
    expect(persistNewAchievements('alice', counters(0, 7))).toEqual(['food-streak-7']);
    expect(persistNewAchievements('alice', counters(0))).toEqual([]);
    expect(readEarnedAchievements('alice')).toEqual(['food-streak-7']);
    expect(persistNewAchievements('alice', counters(0, 7))).toEqual([]);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it('separates guest awards from all accounts, even an account ID of guest', () => {
    persistNewAchievements(null, counters(0, 7));
    expect(readEarnedAchievements('guest')).toEqual([]);
    persistNewAchievements('guest', counters(10));
    expect(readEarnedAchievements('alice')).toEqual([]);
    persistNewAchievements('alice', counters(1));
    expect(readEarnedAchievements(null)).toEqual(['food-streak-7']);
    expect(readEarnedAchievements('guest')).toEqual(['first-workout', 'ten-workouts']);
    expect(readEarnedAchievements('alice')).toEqual(['first-workout']);
  });
});
