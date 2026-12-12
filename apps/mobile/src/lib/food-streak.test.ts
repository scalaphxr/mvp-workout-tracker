import { describe, expect, it, vi } from 'vitest';

import { currentFoodStreak, loadFoodStreak } from './food-streak';
import { calendarDayIndex } from './week';

const today = calendarDayIndex(new Date(2026, 10, 2));
function hasRecords(...dates: string[]) {
  const recorded = new Set(dates);
  return (date: string) => recorded.has(date);
}

function historyFrom(dates: readonly string[]) {
  return vi.fn(async (start: string, end: string) => new Set(dates.filter((date) => date >= start && date <= end)));
}

describe('food logging streak', () => {
  it('counts calendar days, not meals, and stops at the first gap', () => {
    expect(currentFoodStreak(today, hasRecords('2026-11-02', '2026-11-02', '2026-11-01', '2026-10-30'))).toBe(2);
  });

  it('keeps yesterday’s streak until today ends and ignores older or future records after a gap', async () => {
    const dates = ['2026-11-03', '2026-11-01', '2026-10-31'];
    expect(currentFoodStreak(today, hasRecords(...dates))).toBe(2);
    expect(await loadFoodStreak(today, historyFrom(dates))).toBe(2);
    expect(currentFoodStreak(today, hasRecords('2026-11-03', '2026-10-31'))).toBe(0);
    expect(await loadFoodStreak(today, historyFrom([]))).toBe(0);
  });

  it('loads earlier history only when the streak reaches the page boundary', async () => {
    const dates = ['2026-11-01', ...Array.from({ length: 31 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`)];
    const loadDays = historyFrom(dates);
    expect(await loadFoodStreak(today, loadDays)).toBe(32);
    expect(loadDays.mock.calls).toEqual([
      ['2026-10-03', '2026-11-02'],
      ['2026-09-02', '2026-10-02'],
    ]);
  });
});
