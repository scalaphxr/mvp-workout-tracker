import { expect, it } from 'vitest';

import { estimateNutritionEnergy } from './nutrition-estimation-policy';

const adult = {
  ageYears: 30, heightCm: 175, weightKg: 70, sexCoefficient: 5, pregnant: false, breastfeeding: false,
  activity: 'light', goal: 'maintenance', bodyFat: null,
} as const;

type Input = Parameters<typeof estimateNutritionEnergy>[0];

it('uses Mifflin–St Jeor with no body fat data or a visual range, and Cunningham only for measured body fat', () => {
  const mifflin = { kind: 'estimate', method: 'mifflin_st_jeor', kcal: 2638 };
  expect(estimateNutritionEnergy(adult)).toEqual(mifflin);
  const visual = { source: 'visual', percent: 20 } as const;
  expect(estimateNutritionEnergy({ ...adult, bodyFat: visual })).toEqual(mifflin);
  expect(estimateNutritionEnergy({ ...adult, sexCoefficient: null, bodyFat: { source: 'measured', percent: 20 } }))
    .toEqual({ kind: 'estimate', method: 'cunningham', kcal: 2771 });
});

it('leaves maintenance unchanged and adjusts the maintenance estimate by about ten percent for deficit or gain', () => {
  expect(estimateNutritionEnergy({ ...adult, goal: 'deficit' })).toMatchObject({ kind: 'estimate', kcal: 2374 });
  expect(estimateNutritionEnergy({ ...adult, goal: 'gain' })).toMatchObject({ kind: 'estimate', kcal: 2902 });
});

it.each<[Partial<Input>, string]>([
  [{ ageYears: 17 }, 'underage'],
  [{ pregnant: true }, 'pregnant'],
  [{ breastfeeding: true }, 'breastfeeding'],
  [{ pregnant: null }, 'unknown_reproductive_status'],
  [{ activity: null }, 'missing_activity'],
  [{ weightKg: 50, goal: 'deficit' }, 'underweight_deficit'],
  [{ ageYears: null }, 'invalid_profile'],
  [{ sexCoefficient: null }, 'invalid_profile'],
  [{ weightKg: Infinity }, 'invalid_profile'],
  [{ bodyFat: { source: 'measured', percent: NaN } }, 'invalid_profile'],
  [{ bodyFat: { source: 'measured', percent: 9 }, goal: 'deficit' }, 'outside_protection_limits'],
  [{ weightKg: 40, heightCm: 145, ageYears: 80, sexCoefficient: -161, activity: 'sedentary' }, 'outside_protection_limits'],
])('returns no kcal for %j (%s)', (overrides, reason) => {
  expect(estimateNutritionEnergy({ ...adult, ...overrides })).toEqual({ kind: 'no_target', reason });
});
