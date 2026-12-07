import { foodMacroKeys, micronutrientKeys, nutrientKeys, type FoodAmounts, type NutritionIssue,
  type NutritionObservation, type NutritionProfile, type NutritionRecord, type NutritionReference,
  type NutrientKey, type NutrientOrigin } from '@mvp/schemas';

export type NutrientValues = NutritionProfile['values'];
export type NutritionUnit = NonNullable<NutritionProfile['normalized']>['unit'];
const panels = ['fiber', 'sugar', 'saturated_fat', 'sodium_mg'] as const;
const gramsPerUnit: Record<string, number> = { g: 1, mg: 1e-3, ug: 1e-6 };

export function nutrientUnit(key: NutrientKey) {
  return key === 'kcal' ? 'kcal' : key.endsWith('_mcg') ? 'ug' : key.endsWith('_mg') ? 'mg' : 'g';
}

export function convertNutrient(value: number, unit: string | null, target: string, form?: 'retinol' | 'vitamin-d') {
  if (!Number.isFinite(value) || value < 0 || !unit) return null;
  const from = unit.trim().toLowerCase().replace(/[µμ]/g, 'u').replace(/^mcg(?: rae)?$/, 'ug').replace(/^ug rae$/, 'ug');
  if (from === target) return value;
  if (from === 'kj' && target === 'kcal') return value / 4.184;
  if (from === 'iu' && target === 'ug') return form === 'retinol' ? value * 0.3 : form === 'vitamin-d' ? value * 0.025 : null;
  const source = Object.hasOwn(gramsPerUnit, from) ? gramsPerUnit[from] : undefined;
  const destination = Object.hasOwn(gramsPerUnit, target) ? gramsPerUnit[target] : undefined;
  return source && destination ? value * (source / destination) : null;
}

export function sourceObservation(field: string, value: unknown, unit: string | null, reference: NutritionReference,
  nutrient?: NutrientKey, modifier?: string): NutritionObservation[] {
  if (!(typeof value === 'number' && Number.isFinite(value)) && !(typeof value === 'string' && value.trim())) return [];
  return [{ field, value: value as number | string, unit, reference, nutrient, modifier: modifier || undefined }];
}

export function referenceFor(unit: NutritionUnit, amount = unit === 'portion' ? 1 : 100): NutritionReference {
  return { basis: unit === 'g' ? 'mass' : unit === 'ml' ? 'volume' : 'serving', amount,
    unit: unit === 'portion' ? 'serving' : unit };
}

export function validateNutrients(source: NutrientValues, unit: NutritionUnit | null, existing: NutritionIssue[] = []) {
  const values = { ...source };
  const issues = [...existing];
  const flag = (code: NutritionIssue['code'], severity: NutritionIssue['severity'], nutrients: NutrientKey[]) => {
    if (issues.some((issue) => issue.code === code && issue.severity === severity &&
      issue.nutrients.length === nutrients.length && nutrients.every((key) => issue.nutrients.includes(key)))) return;
    issues.push({ code, severity, nutrients });
  };
  for (const key of nutrientKeys) {
    const value = values[key];
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) flag('negative', 'excluded', [key]);
  }
  if (unit === null && Object.keys(values).length) flag('basis_unavailable', 'excluded', [...nutrientKeys]);
  const [maxKcal, maxMass, allowance] = unit === 'g' ? [900, 105, 0.5] : unit === 'ml' ? [1350, 150, 0.5] : [10000, 2000, 1];
  const { kcal, protein, fat, carbs, sugar, saturated_fat, sodium_mg, fiber } = values;
  const macroMass = (protein ?? 0) + (fat ?? 0) + (carbs ?? 0);
  if (macroMass > maxMass) flag('mass_total', 'excluded', [...foodMacroKeys]);
  if ((kcal ?? 0) > maxKcal) flag('energy_limit', 'excluded', ['kcal']);
  if (sodium_mg !== undefined && (unit !== 'portion' && sodium_mg > 100_000)) flag('sodium_limit', 'excluded', ['sodium_mg']);
  if (saturated_fat !== undefined && fat !== undefined && saturated_fat > fat) {
    flag('saturated_fat_above_fat', saturated_fat > fat + allowance ? 'excluded' : 'review', ['saturated_fat']);
  }
  if (sugar !== undefined && carbs !== undefined && sugar > carbs) {
    flag('sugars_above_carbs', sugar > carbs + allowance ? 'excluded' : 'review', ['sugar']);
  }
  const lowerEnergy = (protein ?? 0) * 4 + (fat ?? 0) * 9;
  if (kcal === 0 && (lowerEnergy >= 20 || Math.max(0, (carbs ?? 0) - (fiber ?? 0)) >= 15)) {
    flag('zero_energy', 'excluded', ['kcal']);
  } else if (kcal !== undefined && kcal > 0 && protein !== undefined && fat !== undefined && carbs !== undefined) {
    const estimate = lowerEnergy + carbs * 4;
    if (Math.abs(kcal - estimate) > Math.max(50, Math.max(kcal, estimate) * 0.3)) {
      flag('energy_mismatch', 'review', ['kcal', 'protein', 'fat', 'carbs']);
    }
  }
  for (const issue of issues) if (issue.severity === 'excluded') {
    for (const key of issue.nutrients) delete values[key];
  }
  if (foodMacroKeys.every((key) => values[key] === undefined)) flag('missing_core', 'review', [...foodMacroKeys]);
  return { values, issues };
}

export function nutritionProfile(reference: NutritionReference, unit: NutritionUnit | null, values: NutrientValues,
  observations: NutritionObservation[], origin: NutrientOrigin | Partial<Record<NutrientKey, NutrientOrigin>>,
  extra: NutritionIssue[] = [], legacy = false): NutritionProfile {
  const issues = [...extra];
  if (unit === 'portion' || unit === null) issues.push({ code: 'basis_unavailable', severity: 'review', nutrients: [] });
  const validated = validateNutrients(values, unit, issues);
  const origins = Object.fromEntries(nutrientKeys.map((key) => [key, validated.values[key] === undefined ? 'unknown'
    : typeof origin === 'string' ? origin : origin[key] ?? 'unknown'])) as NutritionProfile['origins'];
  return { ...validated, origins, observations, reference, normalized: unit ? { unit, amount: unit === 'portion' ? 1 : 100 } : null,
    physical_conversion: unit === 'portion' || unit === null ? 'unavailable' : 'available',
    state: validated.issues.length ? 'review' : legacy ? 'legacy' : 'ready' };
}

type NullableAmounts = { [K in keyof FoodAmounts]: K extends 'micronutrients' ? FoodAmounts[K] : number | null };
export function flatNutrients(facts: Partial<NullableAmounts>): NutrientValues {
  const values: NutrientValues = { ...facts.micronutrients };
  for (const key of [...foodMacroKeys, ...panels]) if (facts[key] != null) values[key] = facts[key];
  return values;
}

export function nutritionAmounts(values: NutrientValues): NullableAmounts {
  return { kcal: values.kcal ?? null, protein: values.protein ?? null, fat: values.fat ?? null, carbs: values.carbs ?? null,
    fiber: values.fiber ?? null, sugar: values.sugar ?? null, saturated_fat: values.saturated_fat ?? null,
    sodium_mg: values.sodium_mg ?? null, micronutrients: Object.fromEntries(micronutrientKeys.flatMap((key) =>
      values[key] === undefined ? [] : [[key, values[key]]])) };
}

export function nutritionHttps(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : null; }
  catch { return null; }
}

export function documentedDensity(input: unknown): NutritionRecord['density'] {
  if (!input || typeof input !== 'object') return null;
  const { grams_per_ml, source_url } = input as Record<string, unknown>;
  const url = nutritionHttps(source_url);
  return typeof grams_per_ml === 'number' && Number.isFinite(grams_per_ml) && grams_per_ml > 0 && url
    ? { grams_per_ml, source_url: url } : null;
}

export function convertNutritionQuantity(quantity: number, from: NutritionUnit, to: NutritionUnit,
  density: NutritionRecord['density']): number | null {
  if (from === to) return quantity;
  if (from === 'portion' || to === 'portion' || !density) return null;
  return from === 'ml' ? quantity * density.grams_per_ml : quantity / density.grams_per_ml;
}
