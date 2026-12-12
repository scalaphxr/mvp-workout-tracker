import { summarizeDiary } from '@mvp/domain';
import { describe, expect, it } from 'vitest';

import { diaryPeriod, moveDiaryPeriod } from './diary-period';
import { diaryAmount, diaryEntryMacroTotals, diaryGoalShare, diaryMacroProgress, diaryMacroTotals, foodCopy } from './food-copy';
import { DiaryResponseSchema } from '@mvp/schemas';
import { calendarDayIndex, dateFromCalendarDay, parseWeekDate } from './week';
import { toLocalDate } from './format';

describe('diary history dates and values', () => {
  it('uses Monday through Sunday across a year boundary', () => {
    const week = diaryPeriod('2026-01-01', 'week');
    expect(week).toMatchObject({ start: '2025-12-29', end: '2026-01-04' });
    expect(moveDiaryPeriod('2026-01-01', 'week', 1)).toBe('2026-01-08');
    const selected = week.dates[1]!;
    expect(toLocalDate(dateFromCalendarDay(calendarDayIndex(parseWeekDate(selected)!)))).toBe('2025-12-30');
  });

  it('includes both neighboring days for the nutrition date strip', () => {
    const strip = diaryPeriod('2026-01-01', 'week', true);
    expect(strip).toMatchObject({ start: '2025-12-28', end: '2026-01-05' });
    expect(strip.dates).toHaveLength(9);
  });

  it('includes leap day and navigates to the next actual month', () => {
    expect(diaryPeriod('2024-02-29', 'month')).toMatchObject({ start: '2024-02-01', end: '2024-02-29' });
    expect(diaryPeriod('2026-02-28', 'month').dates).toHaveLength(28);
    expect(moveDiaryPeriod('2024-01-31', 'month', 1)).toBe('2024-02-01');
    expect(moveDiaryPeriod('2024-01-31', 'month', -1)).toBe('2023-12-01');
  });

  it.each(['en', 'ru'])('distinguishes known zero, partial, missing and unloaded text in %s', (locale) => {
    const labels = foodCopy(locale);
    expect(diaryAmount(0, 'complete', locale, labels, labels.grams)).toBe('0 ' + labels.grams);
    expect(diaryAmount(7, 'partial', locale, labels, labels.grams)).toContain(labels.partialValue);
    expect(diaryAmount(0, 'missing', locale, labels, labels.grams)).toBe(labels.noValue);
    expect(new Set([labels.noValue, labels.notLoaded, labels.empty])).toHaveLength(3);
  });

  it('passes known zero and partial coverage through to the shared home and diary progress display', () => {
    const data = DiaryResponseSchema.parse({
      meals: { breakfast: [], lunch: [{
        id: '00000000-0000-4000-8000-000000000001', date: '2026-03-08', meal_type: 'lunch', food_id: null,
        food_name_snapshot: 'Test recipe', grams: 100, kcal: 120.5, fat: 0, carbs: 10, protein: 0,
        unknown_macros: ['protein'], partial_macros: ['kcal'],
        micronutrients_snapshot: {}, created_at: '2026-03-08T10:00:00Z',
      }], dinner: [], snack: [] },
      totals: { kcal: 120.5, fat: 0, carbs: 10, protein: 0 },
      completeness: { kcal: 'partial', fat: 'complete', carbs: 'complete', protein: 'missing' },
      goals: null, training_day: false,
    });
    expect(diaryMacroTotals(summarizeDiary(data.meals.lunch))).toEqual(diaryMacroProgress(data));
    expect(diaryEntryMacroTotals(data.meals.lunch[0]!)).toEqual(diaryMacroProgress(data));
    expect(diaryGoalShare(diaryMacroProgress(data), 2200, 'ru')).toBe('≥5,4%');
    expect(diaryGoalShare(diaryMacroProgress(data), null, 'ru')).toBeNull();
    expect(diaryMacroProgress(data)).toEqual({
      count: 1, amounts: { kcal: 120.5, fat: 0, carbs: 10 },
      coverage: { kcal: 0, fat: 1, carbs: 1, protein: 0 },
    });
  });
});
