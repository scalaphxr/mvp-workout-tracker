import { expect, it } from 'vitest';

import { estimateRestingEnergy } from './resting-energy';

const adult = { ageYears: 30, heightCm: 175, weightKg: 70, sexCoefficient: 5 } as const;

it('matches hand-calculated kcal/day reference values for both coefficients without rounding', () => {
  expect(estimateRestingEnergy(adult)).toBe(1648.75);
  expect(estimateRestingEnergy({ ageYears: 40, heightCm: 165, weightKg: 60, sexCoefficient: -161 })).toBe(1270.25);
});

it('accepts age 18 but rejects an age below 18', () => {
  expect(estimateRestingEnergy({ ...adult, ageYears: 18 })).toBe(1708.75);
  expect(estimateRestingEnergy({ ...adult, ageYears: 17.99 })).toBeNull();
});

it.each([NaN, Infinity, -Infinity])('rejects nonfinite age, height, or weight (%s)', (value) => {
  expect(estimateRestingEnergy({ ...adult, ageYears: value })).toBeNull();
  expect(estimateRestingEnergy({ ...adult, heightCm: value })).toBeNull();
  expect(estimateRestingEnergy({ ...adult, weightKg: value })).toBeNull();
});

it('rejects nonpositive measurements, unsupported coefficients and unusable results', () => {
  expect(estimateRestingEnergy({ ...adult, heightCm: 0 })).toBeNull();
  expect(estimateRestingEnergy({ ...adult, weightKg: -1 })).toBeNull();
  expect(estimateRestingEnergy({ ...adult, sexCoefficient: 0 as 5 })).toBeNull();
  expect(estimateRestingEnergy({ ...adult, weightKg: Number.MAX_VALUE })).toBeNull();
  expect(estimateRestingEnergy({ ...adult, ageYears: 100, heightCm: 1, weightKg: 1 })).toBeNull();
});
