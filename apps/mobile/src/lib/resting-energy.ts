type RestingEnergyInput = Readonly<{
  ageYears: number;
  heightCm: number;
  weightKg: number;
  sexCoefficient: 5 | -161;
}>;

/**
 * Mifflin–St Jeor resting energy estimate (kcal/day), not a daily intake target.
 * 10 × kg + 6.25 × cm − 5 × years + coefficient (+5 male, −161 female).
 * Mifflin et al., Am J Clin Nutr. 1990;51:241–247. doi:10.1093/ajcn/51.2.241
 */
export function estimateRestingEnergy({ ageYears, heightCm, weightKg, sexCoefficient }: RestingEnergyInput): number | null {
  if (!Number.isFinite(ageYears) || ageYears < 18 ||
    !Number.isFinite(heightCm) || heightCm <= 0 || !Number.isFinite(weightKg) || weightKg <= 0 ||
    (sexCoefficient !== 5 && sexCoefficient !== -161)) return null;

  const kcal = 10 * weightKg + 6.25 * heightCm - 5 * ageYears + sexCoefficient;
  return Number.isFinite(kcal) && kcal > 0 ? kcal : null;
}
