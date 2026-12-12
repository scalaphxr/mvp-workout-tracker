import { scaleFood } from '@mvp/domain';
import { expect, it } from 'vitest';

import { foodCopy } from './food-copy';
import { summarizeNutrition } from './nutrition';
import { offlineDiaryMicroRows, offlinePortionMicros } from './offline-diary-micros';

it('shows only the ten E3 nutrients in the same order as the account diary', () => {
  const rows = offlineDiaryMicroRows(summarizeNutrition([{ selenium: 4, vitaminE: 3 }]), 'en', foodCopy('en'));
  expect(rows.map(({ key }) => key)).toEqual([
    'calcium_mg', 'iron_mg', 'magnesium_mg', 'potassium_mg', 'sodium_mg', 'zinc_mg',
    'vit_a_mcg', 'vit_c_mg', 'vit_d_mcg', 'vit_b12_mcg',
  ]);
});

it.each([
  ['en', '0 mg', '2 mg · Partial data', '0 µg · Partial data', 'No value available'],
  ['ru', '0 мг', '2 мг · Неполные данные', '0 мкг · Неполные данные', 'Нет данных'],
])('preserves scaled values, known zero, partial zero and missing in %s', (locale, zero, partial, partialZero, missing) => {
  const first = scaleFood({
    kcal: 100, protein: 1, fat: 1, carbs: 20, fiber: null, sugar: null, saturated_fat: null, sodium_mg: 0,
    micronutrients: { calcium_mg: 4, vit_b12_mcg: 0, selenium_mcg: 4 },
  }, 50);
  const second = offlinePortionMicros({ sodium_mg: 0, micronutrients: {} });
  const rows = offlineDiaryMicroRows(summarizeNutrition([offlinePortionMicros(first), second]), locale, foodCopy(locale));
  const values = Object.fromEntries(rows.map(({ key, value }) => [key, value]));
  expect(values).toMatchObject({ sodium_mg: zero, calcium_mg: partial, vit_b12_mcg: partialZero, iron_mg: missing });
  expect(offlinePortionMicros({ sodium_mg: null, micronutrients: {} })).toEqual({});
  expect(offlinePortionMicros({})).toEqual({});
});
