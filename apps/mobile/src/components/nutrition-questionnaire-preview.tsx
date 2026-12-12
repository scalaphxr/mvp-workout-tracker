import { type ReactNode, useState } from 'react';

import {
  emptyNutritionQuestionnaire, type NutritionQuestionnaireDraft, previewNutritionQuestionnaire,
} from '@/lib/nutrition-questionnaire';
import { nutritionActivityOptions, nutritionGoalOptions } from '@/lib/nutrition-targets';

import { Chip } from './chip';
import { ThemedText } from './themed-text';
import { Group, Panel, TextField } from './ui';

type VisualRange = Readonly<{ id: string; label: string; illustration: ReactNode }>;
type Energy = ReturnType<typeof previewNutritionQuestionnaire>['energy'];
const answers = ['yes', 'no', 'unknown'] as const;
const answerLabels = { yes: 'Yes', no: 'No', unknown: 'Not sure' };
const activityOptions = [...nutritionActivityOptions, 'unknown'] as const;
const activityLabels = { sedentary: 'Sedentary', light: 'Light', moderate: 'Moderate', high: 'High', unknown: 'Not sure' };
const goalLabels = { deficit: 'Lose weight', maintenance: 'Maintain weight', gain: 'Gain weight' };

/** Internal preview only. Mount outside live routes; no save or apply action. */
export function NutritionQuestionnairePreview({ visualRanges = [] }: { visualRanges?: readonly VisualRange[] }) {
  const [draft, setDraft] = useState(emptyNutritionQuestionnaire);
  const { energy, issues, stepGoal } = previewNutritionQuestionnaire(draft);
  const change = <K extends keyof NutritionQuestionnaireDraft>(field: K, value: NutritionQuestionnaireDraft[K]) =>
    setDraft((current) => ({ ...current, [field]: value }));
  const numberFields = {
    age: 'Age (years)', heightCm: 'Height (cm)', weightKg: 'Weight (kg)',
    usualSteps: 'Usual steps per day (optional)', workoutsPerWeek: 'Usual workouts per week (optional)',
  };
  const numberField = (field: keyof typeof numberFields) => (
    <NumberField key={field} label={numberFields[field]} value={draft[field]}
      onChange={(value) => change(field, value)} invalid={issues[field] === 'invalid'}
      whole={field !== 'heightCm' && field !== 'weightKg'} />
  );
  const bodyFatSource = draft.bodyFat.source;

  return (
    <Group title="Nutrition questionnaire preview">
      <ThemedText themeColor="textSecondary">
        Internal draft pending specialist review. Nothing is saved or applied to your diary.
      </ThemedText>
      <Panel title="Profile">
        {numberField('age')}
        {numberField('heightCm')}
        {numberField('weightKg')}
        <Choices label="Sex for the calculation" value={draft.sex} options={['female', 'male']}
          labels={{ female: 'Female', male: 'Male' }} onChange={(value) => change('sex', value)} />
        <Choices label="Are you pregnant?" value={draft.pregnant} options={answers}
          labels={answerLabels} onChange={(value) => change('pregnant', value)} />
        <Choices label="Are you breastfeeding?" value={draft.breastfeeding} options={answers}
          labels={answerLabels} onChange={(value) => change('breastfeeding', value)} />
      </Panel>
      <Panel title="Usual activity">
        {numberField('usualSteps')}
        {numberField('workoutsPerWeek')}
        <ThemedText type="small">Use your usual steps and workouts to help choose your activity level.</ThemedText>
        <Choices label="Activity level" value={draft.activity} options={activityOptions}
          labels={activityLabels} onChange={(value) => change('activity', value)} />
      </Panel>
      <Panel title="Goal and body fat">
        <Choices label="Weight goal" value={draft.goal} options={nutritionGoalOptions}
          labels={goalLabels} onChange={(value) => change('goal', value)} />
        <Choices label="Body fat (optional)" value={bodyFatSource}
          options={visualRanges.length ? ['skipped', 'measured', 'visual'] : ['skipped', 'measured']}
          labels={{ skipped: 'Skip', measured: 'Measured', visual: 'Compare illustrations' }}
          onChange={(source) => {
            if (source !== bodyFatSource) change('bodyFat', source === 'measured' ? { source, percent: '' }
              : source === 'visual' ? { source, rangeId: null } : { source });
          }} />
        {draft.bodyFat.source === 'measured' && (
          <NumberField label="Measured body fat (%)" value={draft.bodyFat.percent} invalid={issues.bodyFat === 'invalid'}
            onChange={(percent) => change('bodyFat', { source: 'measured', percent })} />
        )}
        {draft.bodyFat.source === 'visual' && (
          <Group title="Choose an approximate range">
            {visualRanges.map(({ id, label, illustration }) => (
              <Group key={id}>
                {illustration}
                <Chip label={label} selected={draft.bodyFat.source === 'visual' && draft.bodyFat.rangeId === id}
                  onPress={() => change('bodyFat', { source: 'visual', rangeId: id })} onCard />
              </Group>
            ))}
          </Group>
        )}
      </Panel>
      <Panel title="Optional step goal">
        <NumberField label="Target steps per day" value={draft.stepGoal} whole invalid={stepGoal.kind === 'invalid'}
          onChange={(value) => change('stepGoal', value)} />
        <ThemedText type="small">Leave blank to turn it off. This goal does not change the energy preview.</ThemedText>
      </Panel>
      <Panel title="Energy preview">
        <ThemedText>{energyMessage(energy)}</ThemedText>
      </Panel>
    </Group>
  );
}

function energyMessage(energy: Energy) {
  if (energy.kind === 'needs_input') return 'Complete the required answers and correct any invalid values to see a preview.';
  if (energy.kind === 'estimate') {
    const method = energy.method === 'cunningham' ? 'Cunningham' : 'Mifflin–St Jeor';
    return `${energy.kcal} kcal/day (${method}). An estimate, not a recommendation.`;
  }
  if (energy.reason === 'missing_activity') return 'Choose your usual activity level when you know it. No estimate was made.';
  return 'No personalized estimate is available for these answers. You can still use the diary without one.';
}

function NumberField({ label, value, invalid, whole = false, onChange }: {
  label: string; value: string; invalid: boolean; whole?: boolean; onChange: (value: string) => void;
}) {
  return (
    <>
      <ThemedText type="small">{label}</ThemedText>
      <TextField label={label} value={value} inputMode={whole ? 'numeric' : 'decimal'} onChangeText={onChange} />
      {invalid && <ThemedText type="small" themeColor="danger">Check this value.</ThemedText>}
    </>
  );
}

function Choices<T extends string>({ label, value, options, labels, onChange }: {
  label: string; value: T | null; options: readonly T[]; labels: Record<T, string>; onChange: (value: T) => void;
}) {
  return (
    <>
      <ThemedText type="small">{label}</ThemedText>
      {options.map((option) => (
        <Chip key={option} label={labels[option]} selected={value === option} onPress={() => onChange(option)} onCard />
      ))}
    </>
  );
}
