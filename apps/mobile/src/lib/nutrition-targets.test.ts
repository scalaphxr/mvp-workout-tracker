import { describe, expect, it } from 'vitest';

import { estimateNutritionTargets, type NutritionGoal } from './nutrition-targets';

const profile = { weightKg: 80, heightCm: 180, bodyFatPercent: 20, activity: 'light' } as const;

describe('nutrition targets', () => {
  it('estimates progressively higher calories for deficit, maintenance, and gain', () => {
    const goals: NutritionGoal[] = ['deficit', 'maintenance', 'gain'];
    const targets = goals.map((goal) => estimateNutritionTargets({ ...profile, goal }));
    expect(targets.map((target) => target?.kcal)).toEqual([2748, 3053, 3358]);
    for (const target of targets) {
      expect(target).not.toBeNull();
      const { kcal, protein, fat, carbs } = target!;
      expect(Math.abs(kcal - (protein * 4 + fat * 9 + carbs * 4))).toBeLessThanOrEqual(2);
      expect(protein).toBeGreaterThan(0);
      expect(fat).toBeGreaterThan(0);
      expect(carbs).toBeGreaterThan(0);
    }
  });

  it('responds to lean body mass and activity', () => {
    const base = estimateNutritionTargets({ ...profile, goal: 'maintenance' })!;
    expect(estimateNutritionTargets({ ...profile, bodyFatPercent: 30, goal: 'maintenance' })!.kcal)
      .toBeLessThan(base.kcal);
    expect(estimateNutritionTargets({ ...profile, activity: 'high', goal: 'maintenance' })!.kcal)
      .toBeGreaterThan(base.kcal);
  });

  it('rejects invalid measurements and a deficit at low body mass or body fat', () => {
    expect(estimateNutritionTargets({ ...profile, bodyFatPercent: 0, goal: 'maintenance' })).toBeNull();
    expect(estimateNutritionTargets({ ...profile, weightKg: NaN, goal: 'maintenance' })).toBeNull();
    expect(estimateNutritionTargets({ ...profile, weightKg: 55, goal: 'deficit' })).toBeNull();
    expect(estimateNutritionTargets({ ...profile, bodyFatPercent: 8, goal: 'deficit' })).toBeNull();
    expect(estimateNutritionTargets({ ...profile, weightKg: 55, heightCm: 165, goal: 'deficit' })).not.toBeNull();
  });
});
