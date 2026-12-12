import { expect, it } from 'vitest';

import {
  emptyNutritionQuestionnaire, type NutritionQuestionnaireDraft, previewNutritionQuestionnaire, readStepGoal,
} from './nutrition-questionnaire';

const adult = {
  ...emptyNutritionQuestionnaire,
  age: '30', heightCm: '175', weightKg: '70', sex: 'male', pregnant: 'no', breastfeeding: 'no',
  activity: 'light', goal: 'maintenance', usualSteps: '4000', workoutsPerWeek: '2',
} satisfies NutritionQuestionnaireDraft;

it('separates missing and malformed inputs and never defaults activity or health answers', () => {
  const blank = previewNutritionQuestionnaire(emptyNutritionQuestionnaire);
  expect(blank.issues).toEqual({
    age: 'required', heightCm: 'required', weightKg: 'required', sex: 'required',
    pregnant: 'required', breastfeeding: 'required', activity: 'required', goal: 'required',
  });
  expect(blank.energy).toEqual({ kind: 'needs_input' });
  const invalid = previewNutritionQuestionnaire({ ...adult, age: '27.5', heightCm: '251', weightKg: '70kg', usualSteps: '-1' });
  expect(invalid.issues).toEqual({ age: 'invalid', heightCm: 'invalid', weightKg: 'invalid', usualSteps: 'invalid' });
  expect(invalid.energy).toEqual({ kind: 'needs_input' });
});

it('accepts skipped body fat and preserves visual selection without treating it as measured', () => {
  const skipped = previewNutritionQuestionnaire(adult).energy;
  expect(skipped).toMatchObject({ kind: 'estimate', method: 'mifflin_st_jeor' });
  const visual = previewNutritionQuestionnaire({ ...adult, bodyFat: { source: 'visual', rangeId: 'example-20-to-25' } });
  expect(visual.issues).toEqual({});
  expect(visual.energy).toEqual(skipped);
  const measured = previewNutritionQuestionnaire({ ...adult, bodyFat: { source: 'measured', percent: '20,0' } });
  expect(measured.energy).toMatchObject({ kind: 'estimate', method: 'cunningham' });
});

it.each([
  [{ source: 'visual', rangeId: null }, 'required'],
  [{ source: 'measured', percent: '' }, 'required'],
  [{ source: 'measured', percent: '80' }, 'invalid'],
] as const)('does not silently skip an incomplete or invalid chosen method %j', (bodyFat, issue) => {
  const result = previewNutritionQuestionnaire({ ...adult, bodyFat });
  expect(result.issues).toEqual({ bodyFat: issue });
  expect(result.energy).toEqual({ kind: 'needs_input' });
});

it('keeps explicit unknown activity distinct from an unanswered field and does not infer a factor from steps', () => {
  expect(previewNutritionQuestionnaire({ ...adult, activity: null }).issues.activity).toBe('required');
  const result = previewNutritionQuestionnaire({ ...adult, activity: 'unknown', stepGoal: '6000' });
  expect(result.issues).toEqual({});
  expect(result.energy).toEqual({ kind: 'no_target', reason: 'missing_activity' });
  expect(result.stepGoal).toEqual({ kind: 'set', steps: 6000 });
});

it.each<[Partial<NutritionQuestionnaireDraft>, string]>([
  [{ age: '17' }, 'underage'],
  [{ pregnant: 'yes' }, 'pregnant'],
  [{ breastfeeding: 'yes' }, 'breastfeeding'],
  [{ breastfeeding: 'unknown' }, 'unknown_reproductive_status'],
  [{ weightKg: '50', goal: 'deficit' }, 'underweight_deficit'],
  [{ goal: 'deficit', bodyFat: { source: 'measured', percent: '9' } }, 'outside_protection_limits'],
])('preserves the policy decision for %j', (patch, reason) => {
  const result = previewNutritionQuestionnaire({ ...adult, ...patch });
  expect(result.issues).toEqual({});
  expect(result.energy).toEqual({ kind: 'no_target', reason });
});

it('sets, edits and disables the step goal without changing the energy preview', () => {
  const baseline = previewNutritionQuestionnaire(adult);
  expect(baseline.stepGoal).toEqual({ kind: 'off' });
  expect(baseline.energy).toMatchObject({ kind: 'estimate' });

  const set = { ...adult, stepGoal: '6000' };
  const edited = { ...set, stepGoal: '8000' };
  const disabled = { ...edited, stepGoal: '' };
  for (const [draft, expected] of [
    [set, { kind: 'set', steps: 6000 }],
    [edited, { kind: 'set', steps: 8000 }],
    [disabled, { kind: 'off' }],
    [{ ...edited, stepGoal: 'oops' }, { kind: 'invalid' }],
  ] as const) {
    const result = previewNutritionQuestionnaire(draft);
    expect(result.stepGoal).toEqual(expected);
    expect(draft.usualSteps).toBe('4000');
    expect(result.energy).toEqual(baseline.energy);
  }
});

it.each(['0', '-1', '1.5', '9007199254740992'])('rejects invalid daily step goals (%s)', (text) => {
  expect(readStepGoal(text)).toEqual({ kind: 'invalid' });
});
