import { parseNumber } from '@mvp/domain';
import { BODY_WEIGHT_LIMITS } from '@mvp/schemas';

import { estimateNutritionEnergy } from './nutrition-estimation-policy';
import { bodyFatLimits, heightLimits, inRange, type NutritionActivity, type NutritionGoal } from './nutrition-targets';

type Answer = 'yes' | 'no' | 'unknown' | null;

export type NutritionQuestionnaireDraft = Readonly<{
  age: string;
  heightCm: string;
  weightKg: string;
  sex: 'female' | 'male' | null;
  pregnant: Answer;
  breastfeeding: Answer;
  activity: NutritionActivity | 'unknown' | null;
  usualSteps: string;
  workoutsPerWeek: string;
  goal: NutritionGoal | null;
  bodyFat: { source: 'skipped' } | { source: 'visual'; rangeId: string | null } | { source: 'measured'; percent: string };
  stepGoal: string;
}>;

export const emptyNutritionQuestionnaire: NutritionQuestionnaireDraft = {
  age: '', heightCm: '', weightKg: '', sex: null, pregnant: null, breastfeeding: null,
  activity: null, usualSteps: '', workoutsPerWeek: '', goal: null, bodyFat: { source: 'skipped' }, stepGoal: '',
};

type Issue = 'required' | 'invalid';
type StepGoal = { kind: 'off' } | { kind: 'invalid' } | { kind: 'set'; steps: number };
const isCount = (value: number | null, min: number): value is number =>
  value !== null && Number.isSafeInteger(value) && value >= min;
const asBoolean = (answer: Answer) => answer === 'yes' ? true : answer === 'no' ? false : null;

export function readStepGoal(text: string): StepGoal {
  if (!text.trim()) return { kind: 'off' };
  const steps = parseNumber(text);
  return isCount(steps, 1) ? { kind: 'set', steps } : { kind: 'invalid' };
}

/** Read-only, energy-only preview. Never produces live targets or writes profile data. */
export function previewNutritionQuestionnaire(draft: NutritionQuestionnaireDraft) {
  const { age, heightCm, weightKg, sex, pregnant, breastfeeding, activity, goal, bodyFat } = draft;
  const issues: Partial<Record<Exclude<keyof NutritionQuestionnaireDraft, 'stepGoal'>, Issue>> = {};
  function readNumber(field: keyof typeof issues, text: string, valid: (value: number | null) => boolean, optional = false) {
    const value = parseNumber(text);
    if (!text.trim()) {
      if (!optional) issues[field] = 'required';
    } else if (!valid(value)) issues[field] = 'invalid';
    return value;
  }
  const ageYears = readNumber('age', age, (value) => isCount(value, 1));
  const height = readNumber('heightCm', heightCm, (value) => inRange(value, heightLimits));
  const weight = readNumber('weightKg', weightKg, (value) => inRange(value, BODY_WEIGHT_LIMITS));
  if (sex === null) issues.sex = 'required';
  if (pregnant === null) issues.pregnant = 'required';
  if (breastfeeding === null) issues.breastfeeding = 'required';
  if (activity === null) issues.activity = 'required';
  if (goal === null) issues.goal = 'required';
  // These counts help the user self-assess; neither selects an activity factor.
  readNumber('usualSteps', draft.usualSteps, (value) => isCount(value, 0), true);
  readNumber('workoutsPerWeek', draft.workoutsPerWeek, (value) => isCount(value, 0), true);

  const percent = bodyFat.source === 'measured'
    ? readNumber('bodyFat', bodyFat.percent, (value) => inRange(value, bodyFatLimits)) : null;
  if (bodyFat.source === 'visual' && !bodyFat.rangeId?.trim()) issues.bodyFat = 'required';

  const energy = goal === null || Object.keys(issues).length > 0 ? { kind: 'needs_input' } as const
    : estimateNutritionEnergy({
      ageYears, heightCm: height, weightKg: weight, sexCoefficient: sex === 'male' ? 5 : -161,
      pregnant: asBoolean(pregnant), breastfeeding: asBoolean(breastfeeding),
      activity: activity === 'unknown' ? null : activity, goal,
      // A visual range identifies an illustration, never a measured percentage.
      bodyFat: percent !== null ? { source: 'measured', percent }
        : bodyFat.source === 'visual' ? { source: 'visual' } : null,
    });

  return { issues, energy, stepGoal: readStepGoal(draft.stepGoal) };
}
