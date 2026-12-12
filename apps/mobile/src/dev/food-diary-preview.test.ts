import { DiaryResponseSchema, MealSchema } from '@mvp/schemas';
import { describe, expect, it } from 'vitest';

import { foodDiaryPreview, foodDiaryPreviewDate } from './food-diary-preview';

describe('Expo Go food diary preview', () => {
  it('fills all meals on the preview date and adds up their calories', () => {
    const data = DiaryResponseSchema.parse(foodDiaryPreview('ru'));
    for (const meal of MealSchema.options) {
      expect(data.meals[meal]).toHaveLength(3);
      expect(data.meals[meal].every((entry) => entry.date === foodDiaryPreviewDate && entry.meal_type === meal)).toBe(true);
    }
    const entries = Object.values(data.meals).flat();
    expect(data.totals.kcal).toBeCloseTo(entries.reduce((total, entry) => total + entry.kcal, 0));
    expect(data.totals.kcal).toBeGreaterThan(1500);
  });
});
