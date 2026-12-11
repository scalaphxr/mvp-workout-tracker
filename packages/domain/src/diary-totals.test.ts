import { DiaryEntrySchema } from '@mvp/schemas';
import { expect, it } from 'vitest';

import { summarizeDiary } from './diary-totals';

const position = (values: Record<string, unknown> = {}) => DiaryEntrySchema.parse({
  id: '00000000-0000-4000-8000-000000000001', date: '2026-03-08', meal_type: 'lunch', food_id: null,
  food_name_snapshot: 'Test', grams: 100, kcal: 0, protein: 0, fat: 0, carbs: 0,
  micronutrients_snapshot: {}, created_at: '2026-03-08T10:00:00Z', ...values,
});

it('distinguishes no entries from known zero and computes coverage independently for each nutrient', () => {
  expect(summarizeDiary([])).toMatchObject({ count: 0, completeness: {} });
  const { totals, completeness } = summarizeDiary([
    position({ fiber: 0, sodium_mg: 1, micronutrients_snapshot: { iron_mg: 0 } }),
    position({ fiber: 3, sodium_mg: 0, micronutrients_snapshot: { iron_mg: 6 } }),
    position({ sodium_mg: 0, micronutrients_snapshot: { iron_mg: 0 } }),
  ]);
  expect(totals).toMatchObject({ kcal: 0, fiber: 3, sodium_mg: 1, sugar: null, micronutrients: { iron_mg: 6 } });
  expect(completeness).toMatchObject({ kcal: 'complete', fiber: 'partial', sodium_mg: 'complete',
    iron_mg: 'complete', sugar: 'missing', zinc_mg: 'missing' });
});

it('keeps a partial zero distinct from a complete zero and an unknown vitamin', () => {
  const { totals, completeness } = summarizeDiary([
    position({ sodium_mg: 0, micronutrients_snapshot: { vit_c_mg: 0 } }),
    position({ sodium_mg: 0 }),
  ]);
  expect(totals.sodium_mg).toBe(0);
  expect(totals.micronutrients).toEqual({ vit_c_mg: 0 });
  expect(completeness).toMatchObject({ sodium_mg: 'complete', vit_c_mg: 'partial', vit_d_mcg: 'missing' });
});

it('keeps recipe partial values and excludes unknown placeholders', () => {
  const summary = summarizeDiary([position({
    kcal: 120, protein: 99, fiber: 0, micronutrients_snapshot: { iron_mg: 1 },
    partial_macros: ['kcal'], unknown_macros: ['protein'], partial_nutrients: ['fiber', 'iron_mg'],
  })]);
  expect(summary.totals).toMatchObject({ kcal: 120, protein: 0, fiber: 0 });
  expect(summary.completeness).toMatchObject({ kcal: 'partial', protein: 'missing',
    fat: 'complete', fiber: 'partial', iron_mg: 'partial' });
});
