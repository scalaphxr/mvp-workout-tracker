import { BODY_WEIGHT_LIMITS } from '@mvp/schemas';

import type { Macro } from './nutrition';

export const nutritionGoalOptions = ['deficit', 'maintenance', 'gain'] as const;
export const nutritionActivityOptions = ['sedentary', 'light', 'moderate', 'high'] as const;
export const heightLimits = { min: 60, max: 250 } as const;
export const bodyFatLimits = { min: 3, max: 75 } as const;

export type NutritionGoal = typeof nutritionGoalOptions[number];
export type NutritionActivity = typeof nutritionActivityOptions[number];
export type NutritionTargets = Partial<Record<Macro, number>>;

export interface NutritionProfile {
  bodyFatPercent: number;
  activity: NutritionActivity;
  goal: NutritionGoal;
}

const activityMultiplier: Record<NutritionActivity, number> = {
  sedentary: 1.4, light: 1.6, moderate: 1.75, high: 1.9,
};
const goalMultiplier: Record<NutritionGoal, number> = {
  deficit: 0.9, maintenance: 1, gain: 1.1,
};

export const inRange = (value: number | null, range: Readonly<{ min: number; max: number }>): value is number =>
  value !== null && value >= range.min && value <= range.max;

/** Estimates daily targets for adults using Cunningham's resting expenditure equation. */
export function estimateNutritionTargets(
  { weightKg, heightCm, bodyFatPercent, activity, goal }: NutritionProfile & { weightKg: number; heightCm: number },
): Record<Macro, number> | null {
  if (!inRange(weightKg, BODY_WEIGHT_LIMITS) || !inRange(heightCm, heightLimits) ||
    !inRange(bodyFatPercent, bodyFatLimits)) return null;

  const bmi = weightKg / (heightCm / 100) ** 2;
  if (goal === 'deficit' && (bmi < 18.5 || bodyFatPercent < 10)) return null;

  const leanKg = weightKg * (1 - bodyFatPercent / 100);
  const resting = 500 + 22 * leanKg;
  const kcal = Math.round(resting * activityMultiplier[activity] * goalMultiplier[goal]);
  if (!Number.isFinite(kcal) || kcal < 1200) return null;

  const protein = Math.round(Math.min(weightKg * (goal === 'deficit' ? 1.8 : 1.6), kcal * 0.28 / 4));
  const fat = Math.round(kcal * 0.27 / 9);
  const carbs = Math.round((kcal - protein * 4 - fat * 9) / 4);
  return { kcal, protein, fat, carbs };
}
