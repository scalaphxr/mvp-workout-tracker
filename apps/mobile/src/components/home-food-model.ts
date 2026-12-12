const macros = ['protein', 'fat', 'carbs'] as const;
type Key = 'kcal' | typeof macros[number];

type Summary = { count: number; amounts: Partial<Record<Key, number>>; coverage: Partial<Record<Key, number>> };

export function homeFoodModel(summary: Summary, targets: Partial<Record<Key, number>>, isToday: boolean) {
  function nutrient(key: Key) {
    const value = summary.amounts[key];
    const goal = targets[key];
    const amount = value !== undefined && Number.isFinite(value) && value >= 0 ? value : undefined;
    const target = goal !== undefined && Number.isFinite(goal) && goal > 0 ? goal : undefined;
    const partial = amount !== undefined && summary.count > 0 && (summary.coverage[key] ?? 0) < summary.count;
    const ratio = amount !== undefined && target !== undefined ? Math.min(1, amount / target) : undefined;
    return { amount, target, ratio, partial };
  }
  const calories = nutrient('kcal');
  const { amount, target, partial } = calories;
  const balance = !isToday || amount === undefined || target === undefined ? undefined
    : amount > target ? { kind: 'over' as const, amount: amount - target, partial }
      : partial ? undefined : { kind: 'remaining' as const, amount: target - amount, partial: false };
  return { calories, balance, macros: macros.map((key) => ({ key, ...nutrient(key) })) };
}
