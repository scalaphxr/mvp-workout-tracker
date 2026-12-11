import { BODY_WEIGHT_LIMITS } from '@mvp/schemas';

import { bodyFatLimits, estimateNutritionTargets, heightLimits, inRange,
  type NutritionActivity, type NutritionGoal } from './nutrition-targets';
import { estimateRestingEnergy } from './resting-energy';

type EstimationInput = Readonly<{
  ageYears: number | null;
  heightCm: number | null;
  weightKg: number | null;
  sexCoefficient: 5 | -161 | null;
  pregnant: boolean | null;
  breastfeeding: boolean | null;
  activity: NutritionActivity | null;
  goal: NutritionGoal;
  bodyFat: { source: 'measured'; percent: number } | { source: 'visual' } | null;
}>;

type NoEstimateReason = 'underage' | 'pregnant' | 'breastfeeding' | 'unknown_reproductive_status' |
  'missing_activity' | 'underweight_deficit' | 'invalid_profile' | 'outside_protection_limits';
type Estimate = { kind: 'estimate'; method: 'cunningham' | 'mifflin_st_jeor'; kcal: number } |
  { kind: 'no_target'; reason: NoEstimateReason };

// Match the existing Cunningham estimator's activity and goal factors for compatibility.
const activityFactor: Record<NutritionActivity, number> = { sedentary: 1.4, light: 1.6, moderate: 1.75, high: 1.9 };
const goalFactor: Record<NutritionGoal, number> = { deficit: 0.9, maintenance: 1, gain: 1.1 };
const noTarget = (reason: NoEstimateReason): Estimate => ({ kind: 'no_target', reason });

/** Draft energy-only policy. Requires clinical review before wiring into recommendations. */
export function estimateNutritionEnergy(input: EstimationInput): Estimate {
  const { ageYears, heightCm, weightKg, sexCoefficient, pregnant, breastfeeding, activity, goal, bodyFat } = input;
  if (ageYears !== null && Number.isFinite(ageYears) && ageYears < 18) return noTarget('underage');
  if (pregnant === true) return noTarget('pregnant');
  if (breastfeeding === true) return noTarget('breastfeeding');
  if (pregnant !== false || breastfeeding !== false) return noTarget('unknown_reproductive_status');
  if (activity === null) return noTarget('missing_activity');
  if (ageYears === null || !Number.isFinite(ageYears) || !inRange(heightCm, heightLimits) ||
    !inRange(weightKg, BODY_WEIGHT_LIMITS) || !Object.hasOwn(activityFactor, activity) ||
    !Object.hasOwn(goalFactor, goal)) return noTarget('invalid_profile');

  const bmi = weightKg / (heightCm / 100) ** 2;
  if (goal === 'deficit' && bmi < 18.5) return noTarget('underweight_deficit');

  if (bodyFat?.source === 'measured') {
    if (!inRange(bodyFat.percent, bodyFatLimits)) return noTarget('invalid_profile');
    const result = estimateNutritionTargets({ weightKg, heightCm, bodyFatPercent: bodyFat.percent, activity, goal });
    return result ? { kind: 'estimate', method: 'cunningham', kcal: result.kcal } : noTarget('outside_protection_limits');
  }

  if (sexCoefficient === null) return noTarget('invalid_profile');
  const resting = estimateRestingEnergy({ ageYears, heightCm, weightKg, sexCoefficient });
  if (resting === null) return noTarget('invalid_profile');
  const kcal = Math.round(resting * activityFactor[activity] * goalFactor[goal]);
  return kcal >= 1200 ? { kind: 'estimate', method: 'mifflin_st_jeor', kcal } : noTarget('outside_protection_limits');
}
