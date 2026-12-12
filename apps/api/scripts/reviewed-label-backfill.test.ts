import { gtinKey, nutritionAmounts, nutritionProfile, referenceFor } from '@mvp/domain';
import { expect, it } from 'vitest';

import { planReviewedLabel } from './reviewed-label-backfill';

const barcode = '4650075427750';
const url = 'https://zpp.rospotrebnadzor.ru/Core/Content/SvodFile?cid=524013&fid=0';
const reference = referenceFor('ml');

function cola() {
  // Existing CIS archive anchor values; deliberately omit the fields under test.
  const panel = nutritionProfile(reference, 'ml', { kcal: 42, carbs: 10.6 }, [], 'reference_based');
  return { id: 'test', source: 'off' as const, source_key: `off:${barcode}`, barcode, gtin_key: gtinKey(barcode),
    package_quantity: 1000, catalog_attributes: null, serving_unit: 'ml' as const, catalog_hidden: false,
    ...nutritionAmounts(panel.values), nutrition_record: { source_id: barcode, source_url: null, source_date: null,
      profiles: { as_sold: panel }, density: null, label: { ingredients: null, contains: null, may_contain: null, photos: [url] } } };
}

it('fills only printed absences, including declared zeroes, and is idempotent', () => {
  const row = cola();
  const { update } = planReviewedLabel(row);
  expect(update).toMatchObject({ added: ['protein', 'fat', 'sugar'], becameComplete: true, kcal: 42, carbs: 10.6,
    protein: 0, fat: 0, sugar: 10.6, sodium_mg: null, micronutrients: {} });
  if (!update) throw new Error('Expected applied label');
  expect(update.record.profiles.as_sold.observations).toContainEqual({ field: 'label.reviewed_backfill', nutrient: 'protein',
    value: 0, unit: 'g', reference, source_url: url });
  expect(update.record.profiles.as_sold.origins.protein).toBe('declared');
  expect(update.record.profiles.as_sold.origins.vit_d_mcg).toBe('unknown');
  expect(planReviewedLabel({ ...row, ...update, nutrition_record: update.record })).toEqual({ reason: 'already_populated' });
});

it('blocks mismatched identity, package, evidence, basis and conflicting known values', () => {
  const row = cola();
  expect(planReviewedLabel({ ...row, barcode: '3017620422003' })).toEqual({ reason: 'identity_mismatch' });
  expect(planReviewedLabel({ ...row, package_quantity: 500 })).toEqual({ reason: 'package_mismatch' });
  expect(planReviewedLabel({ ...row, serving_unit: 'g' })).toEqual({ reason: 'basis_mismatch' });
  row.nutrition_record.profiles.as_sold.reference = { basis: 'serving', unit: 'ml', amount: 250 };
  expect(planReviewedLabel(row)).toEqual({ reason: 'basis_mismatch' });
  row.nutrition_record.profiles.as_sold.reference = reference;
  row.nutrition_record.label.photos = ['https://example.test/label'];
  expect(planReviewedLabel(row)).toEqual({ reason: 'missing_reviewed_label_link' });
  row.nutrition_record.label.photos = [url];
  row.protein = 1;
  expect(planReviewedLabel(row)).toEqual({ reason: 'flat_panel_conflict' });
  row.nutrition_record.profiles.as_sold.values.protein = 1;
  expect(planReviewedLabel(row)).toEqual({ reason: 'label_value_conflict' });
});

it('does not silently fill a nutrient flagged by the stored panel', () => {
  const row = cola();
  row.nutrition_record.profiles.as_sold.issues.push({ code: 'source_correction', severity: 'excluded', nutrients: ['sugar'] });
  expect(planReviewedLabel(row).update).toMatchObject({ added: ['protein', 'fat'], sugar: null });
});
