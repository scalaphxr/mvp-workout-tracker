import type { foods } from '@mvp/db';
import { flatNutrients, gtinKey, nutrientUnit, nutritionAmounts, nutritionProfile, referenceFor } from '@mvp/domain';
import { foodMacroKeys, nutrientKeys, type NutrientKey, type NutritionObservation } from '@mvp/schemas';

// Closed manifest of existing audited label transcriptions, not a feed or a URL trust policy.
// Evidence and weights were recorded in migrations 0022/0025. No undeclared micros are inferred.
const labels = {
  'off:4650075427750': { barcode: '4650075427750', unit: 'ml', pack: 1000,
    url: 'https://zpp.rospotrebnadzor.ru/Core/Content/SvodFile?cid=524013&fid=0',
    printed: { kcal: 42, protein: 0, fat: 0, carbs: 10.6, sugar: 10.6 } },
  'off:3017620422003': { barcode: '3017620422003', unit: 'g', pack: 400,
    url: 'https://images.openfoodfacts.org/images/products/301/762/042/2003/185.jpg',
    printed: { kcal: 539, protein: 6.3, fat: 30.9, carbs: 57.5, sugar: 56.3, saturated_fat: 10.6 } },
} as const;
export const reviewedLabelSourceKeys = Object.keys(labels);

type Food = Pick<typeof foods.$inferSelect, 'id' | 'source' | 'source_key' | 'barcode' | 'gtin_key' | 'package_quantity' |
  'catalog_attributes' | 'serving_unit' | 'nutrition_record' | 'catalog_hidden' | 'kcal' | 'protein' | 'fat' | 'carbs' |
  'sodium_mg' | 'sugar' | 'fiber' | 'saturated_fat' | 'micronutrients'>;

export function planReviewedLabel(row: Food) {
  const label = Object.hasOwn(labels, row.source_key ?? '') ? labels[row.source_key as keyof typeof labels] : undefined;
  if (!label || row.source !== 'off' || row.gtin_key !== gtinKey(label.barcode) || gtinKey(row.barcode ?? '') !== row.gtin_key) {
    return { reason: 'identity_mismatch' } as const;
  }
  const before = row.nutrition_record;
  if (!before?.label.photos.includes(label.url)) return { reason: 'missing_reviewed_label_link' } as const;
  const panel = before.profiles.as_sold;
  const reference = referenceFor(label.unit);
  const net = row.catalog_attributes?.net_content;
  if (row.package_quantity !== label.pack || (net && (net.amount !== label.pack || net.unit !== label.unit))) {
    return { reason: 'package_mismatch' } as const;
  }
  if (row.serving_unit !== label.unit || panel.normalized?.unit !== label.unit || panel.normalized.amount !== 100 ||
    panel.reference.basis !== reference.basis || panel.reference.unit !== reference.unit || panel.reference.amount !== 100) {
    return { reason: 'basis_mismatch' } as const;
  }

  const existing = panel.values;
  const flat = flatNutrients(row);
  if (nutrientKeys.some(key => flat[key] !== existing[key])) return { reason: 'flat_panel_conflict' } as const;
  const printed = Object.entries(label.printed) as [NutrientKey, number][];
  if (existing.kcal !== label.printed.kcal || existing.carbs !== label.printed.carbs ||
    printed.some(([key, value]) => existing[key] !== undefined && existing[key] !== value)) return { reason: 'label_value_conflict' } as const;
  // The spread also keeps any unrelated nutrient or observation already on the card.
  const values = { ...existing };
  const origins = { ...panel.origins };
  const additions: NutritionObservation[] = [];
  for (const [key, value] of printed) {
    if (existing[key] !== undefined || panel.issues.some(issue => issue.nutrients.includes(key))) continue;
    values[key] = value;
    origins[key] = 'declared';
    additions.push({ field: 'label.reviewed_backfill', nutrient: key, value, unit: nutrientUnit(key), reference, source_url: label.url });
  }
  if (!additions.length) return { reason: printed.some(([key]) => existing[key] === undefined)
    ? 'missing_fields_flagged' : 'already_populated' } as const;
  const issues = panel.issues.filter(issue => issue.code !== 'missing_core');
  const next = nutritionProfile(panel.reference, label.unit, values, [...panel.observations, ...additions], origins, issues);
  // Do not write a partial patch when validation changes an old value or rejects a new one.
  if (nutrientKeys.some(key => values[key] !== next.values[key])) return { reason: 'validation_conflict' } as const;
  const record = { ...before, profiles: { ...before.profiles, as_sold: next } };
  return { update: { id: row.id, serving_unit: label.unit, ...nutritionAmounts(next.values), before, record,
    added: additions.map(item => item.nutrient!), hidden: row.catalog_hidden,
    becameComplete: foodMacroKeys.some(key => existing[key] === undefined) && foodMacroKeys.every(key => next.values[key] !== undefined) } };
}
