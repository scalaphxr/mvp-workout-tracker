import { z } from 'zod';

export const micronutrientKeys = [
  'vit_a_mcg', 'vit_c_mg', 'vit_d_mcg', 'vit_e_mg', 'vit_k_mcg', 'vit_b1_mg', 'vit_b2_mg', 'vit_b3_mg',
  'vit_b6_mg', 'vit_b9_mcg', 'vit_b12_mcg', 'calcium_mg', 'iron_mg', 'magnesium_mg', 'potassium_mg',
  'zinc_mg', 'omega3_g', 'selenium_mcg', 'iodine_mcg',
] as const;
export type MicronutrientKey = typeof micronutrientKeys[number];
export const dailyNutrientKeys = [...micronutrientKeys, 'fiber', 'sodium_mg'] as const;
export type DailyNutrientKey = typeof dailyNutrientKeys[number];
export const MicroSchema = z.partialRecord(z.enum(micronutrientKeys), z.number().nonnegative());
export type Micronutrients = z.infer<typeof MicroSchema>;
export const DailyNutrientsSchema = z.partialRecord(z.enum(dailyNutrientKeys), z.number().positive());
export const MealSchema = z.enum(['breakfast', 'lunch', 'dinner', 'snack']);
export type Meal = z.infer<typeof MealSchema>;
export const FoodSourceSchema = z.enum(['usda', 'off', 'user', 'recipe', 'label']);
export const ServingUnitSchema = z.enum(['g', 'ml']);
export const DiaryUnitSchema = z.enum(['g', 'ml', 'portion']);
export const foodMacroKeys = ['kcal', 'protein', 'fat', 'carbs'] as const;
export const optionalFoodNutrientKeys = ['fiber', 'sugar', 'saturated_fat', 'sodium_mg', ...micronutrientKeys] as const;
export type OptionalFoodNutrient = typeof optionalFoodNutrientKeys[number];
export const PartialFoodNutrientsSchema = z.array(z.enum(optionalFoodNutrientKeys)).max(optionalFoodNutrientKeys.length).default([]);
export const FoodCompletenessSchema = z.partialRecord(
  z.enum([...foodMacroKeys, ...optionalFoodNutrientKeys]), z.enum(['complete', 'partial', 'missing']),
);
export type FoodCompleteness = z.infer<typeof FoodCompletenessSchema>;
export const foodsMacroMissing = (row: Record<typeof foodMacroKeys[number], number | null>) =>
  foodMacroKeys.filter((key) => row[key] === null);
const unknownMacrosSchema = z.array(z.enum(foodMacroKeys)).max(4);
export const gramsSchema = z.number().positive().max(10_000);
export const dateSchema = z.iso.date();

export const FoodAmountsSchema = z.object({
  kcal: z.number().nonnegative(),
  protein: z.number().nonnegative(),
  fat: z.number().nonnegative(),
  carbs: z.number().nonnegative(),
  fiber: z.number().nonnegative().nullable().default(null),
  sugar: z.number().nonnegative().nullable().default(null),
  saturated_fat: z.number().nonnegative().nullable().default(null),
  sodium_mg: z.number().nonnegative().nullable().default(null),
  micronutrients: MicroSchema.default({}),
});
export type FoodAmounts = z.infer<typeof FoodAmountsSchema>;

export const nutrientKeys = [...foodMacroKeys, ...optionalFoodNutrientKeys] as const;
export type NutrientKey = typeof nutrientKeys[number];
export const NutritionProfileNameSchema = z.enum(['as_sold', 'as_prepared']);
export const NutritionReferenceSchema = z.object({
  basis: z.enum(['mass', 'volume', 'serving', 'package', 'unknown']),
  amount: z.number().positive().nullable(),
  unit: z.enum(['g', 'ml', 'serving', 'package']).nullable(),
  label: z.string().nullable().optional(),
});
export type NutritionReference = z.infer<typeof NutritionReferenceSchema>;
export const NutrientOriginSchema = z.enum(['declared', 'reference_based', 'estimated', 'unknown']);
export type NutrientOrigin = z.infer<typeof NutrientOriginSchema>;
export const NutritionObservationSchema = z.object({
  field: z.string(), nutrient: z.enum(nutrientKeys).optional(), value: z.union([z.number(), z.string()]),
  unit: z.string().nullable(), reference: NutritionReferenceSchema, modifier: z.string().optional(),
  source_url: z.url({ protocol: /^https$/ }).optional(),
});
export type NutritionObservation = z.infer<typeof NutritionObservationSchema>;
export const NutritionIssueSchema = z.object({
  code: z.enum(['negative', 'unsupported_unit_or_form', 'basis_unavailable', 'bounded_value', 'missing_core', 'mass_total', 'energy_limit',
    'zero_energy', 'energy_mismatch', 'saturated_fat_above_fat', 'sugars_above_carbs', 'sodium_limit', 'source_warning', 'source_correction']),
  severity: z.enum(['review', 'excluded']), nutrients: z.array(z.enum(nutrientKeys)),
});
export type NutritionIssue = z.infer<typeof NutritionIssueSchema>;
export const NutritionProfileSchema = z.object({
  reference: NutritionReferenceSchema,
  normalized: z.object({ amount: z.union([z.literal(1), z.literal(100)]), unit: DiaryUnitSchema }).nullable(),
  physical_conversion: z.enum(['available', 'unavailable']),
  values: z.partialRecord(z.enum(nutrientKeys), z.number().nonnegative()),
  origins: z.record(z.enum(nutrientKeys), NutrientOriginSchema),
  observations: z.array(NutritionObservationSchema), issues: z.array(NutritionIssueSchema),
  state: z.enum(['ready', 'review', 'legacy']),
});
export type NutritionProfile = z.infer<typeof NutritionProfileSchema>;
export const NutritionRecordSchema = z.object({
  source_id: z.string().nullable(), source_url: z.url({ protocol: /^https$/ }).nullable(), source_date: z.string().nullable(),
  profiles: z.object({ as_sold: NutritionProfileSchema, as_prepared: NutritionProfileSchema.optional() }),
  density: z.object({ grams_per_ml: z.number().positive(), source_url: z.url({ protocol: /^https$/ }) }).nullable(),
  label: z.object({ ingredients: z.string().nullable(), contains: z.array(z.string()).nullable(),
    may_contain: z.array(z.string()).nullable(), photos: z.array(z.url({ protocol: /^https$/ })) }),
});
export type NutritionRecord = z.infer<typeof NutritionRecordSchema>;

export const CatalogAttributesSchema = z.object({
  original_name: z.string().nullable(), category: z.string().nullable(), flavor: z.string().nullable(),
  fat_percent: z.number().min(0).max(100).nullable(), preparation: z.enum(['raw', 'cooked', 'unknown']),
  package_count: z.number().int().positive().nullable(), evidence_url: z.url({ protocol: /^https$/ }).nullable(),
  net_content: z.object({ amount: z.number().positive().max(10_000), unit: z.enum(['g', 'ml']) }).optional(),
  market: z.enum(['RU', 'KZ']).optional(),
});
export type CatalogAttributes = z.infer<typeof CatalogAttributesSchema>;
export const ServingConversionSchema = z.object({
  kind: z.enum(['base', 'declared', 'piece', 'slice', 'household', 'package']),
  source_url: z.url({ protocol: /^https$/ }).nullable(), estimated: z.boolean().nullable(),
  count: z.number().positive().optional(),
});
export type ServingConversion = z.infer<typeof ServingConversionSchema>;
const ServingSnapshotSchema = z.object({ option: z.string(), quantity: z.number().positive(), label: z.string(), conversion: ServingConversionSchema });

export const FoodBaseSchema = FoodAmountsSchema.extend({
  name: z.string().trim().min(1).max(200),
  brand: z.string().trim().max(150).nullable().default(null),
  barcode: z.string().trim().max(100).nullable().default(null),
  serving_unit: ServingUnitSchema.default('g'),
});

export const CreateFoodSchema = FoodBaseSchema.superRefine((value, ctx) => {
  if (value.kcal > 900) ctx.addIssue({ code: 'custom', path: ['kcal'], message: 'Maximum 900 kcal per 100' });
  if (value.protein + value.fat + value.carbs > 105) {
    ctx.addIssue({ code: 'custom', path: ['carbs'], message: 'Protein, fat and carbs must sum to at most 105 g' });
  }
});
export const FoodSchema = FoodBaseSchema.extend({
  id: z.uuid(),
  source: FoodSourceSchema,
  verified: z.boolean(),
  serving_unit: DiaryUnitSchema.default('g'),
  package_quantity: gramsSchema.nullish(),
  unknown_macros: unknownMacrosSchema.default([]),
  source_id: z.string().nullable().optional(),
  names: z.object({ ru: z.string().nullable(), en: z.string().nullable() }).optional(),
  nutrition_state: z.enum(['ready', 'review', 'legacy']).optional(),
  attributes: CatalogAttributesSchema.nullish(),
  gtin_key: z.string().regex(/^\d{14}$/).nullish(),
});
export type Food = z.infer<typeof FoodSchema>;
export const FoodServingSchema = z.object({ id: z.uuid(), label: z.string(), grams: gramsSchema, is_default: z.boolean(),
  conversion: ServingConversionSchema.nullish() });
export const ServingOptionSchema = FoodServingSchema.extend({ id: z.union([z.uuid(), z.literal('package')]) });
export const FoodDetailSchema = FoodSchema.extend({ servings: z.array(FoodServingSchema),
  nutrition: NutritionRecordSchema.optional(),
  serving_options: z.array(ServingOptionSchema).optional(),
  canonical_id: z.uuid().optional(),
  markets: z.array(z.object({ country: z.string().length(2), source: z.enum(['off_country', 'open_prices', 'retailer_product_page']),
    snapshot: z.string() })).optional(),
});
export type FoodDetail = z.infer<typeof FoodDetailSchema>;
export const FoodListSchema = z.object({ foods: z.array(FoodSchema), next_cursor: z.string().nullable().optional() });
export const BarcodeResultSchema = z.discriminatedUnion('found', [
  z.object({ found: z.literal(false), barcode: z.string(), review_reasons: z.array(z.string()).optional() }),
  z.object({
    found: z.literal(true), barcode: z.string(), food: FoodDetailSchema,
    source: z.enum(['local', 'off_live_cached']),
  }),
]);
export type BarcodeResult = z.infer<typeof BarcodeResultSchema>;
export const FoodSearchQuerySchema = z.object({
  q: z.string().trim().max(100).default(''),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  mine: z.enum(['0', '1']).optional(),
  cursor: z.string().max(2048).optional(),
});

const diaryPosition = z.object({
  date: dateSchema, meal_type: MealSchema, grams: gramsSchema,
});
export const CreateDiaryEntrySchema = z.union([
  diaryPosition.extend({ food_id: z.uuid(), source_id: z.string().min(1).max(240).optional(),
    nutrition_profile: NutritionProfileNameSchema.optional(), quantity_unit: DiaryUnitSchema.optional(),
    serving_option: z.union([z.uuid(), z.literal('package')]).optional() }),
  diaryPosition.extend({
    source_id: z.string().min(1).max(240),
    snapshot: z.object({
      name: z.string().trim().min(1).max(1000),
      unit: DiaryUnitSchema,
      amounts: FoodAmountsSchema,
      unknown_macros: unknownMacrosSchema.default([]),
      partial_macros: unknownMacrosSchema.default([]),
      partial_nutrients: PartialFoodNutrientsSchema,
    }),
  }),
]);
export const PatchDiaryEntrySchema = z.object({
  meal_type: MealSchema.optional(), grams: gramsSchema.optional(),
}).refine((patch) => patch.grams !== undefined || patch.meal_type !== undefined);
export const DiaryEntrySchema = FoodAmountsSchema.omit({ micronutrients: true }).extend({
  id: z.uuid(),
  date: dateSchema,
  meal_type: MealSchema,
  food_id: z.uuid().nullable(),
  food_name_snapshot: z.string(),
  grams: gramsSchema,
  serving_unit: DiaryUnitSchema.default('g'),
  nutrition_profile: NutritionProfileNameSchema.nullish(),
  serving_snapshot: ServingSnapshotSchema.nullish(),
  unknown_macros: unknownMacrosSchema.default([]),
  partial_macros: unknownMacrosSchema.default([]),
  partial_nutrients: PartialFoodNutrientsSchema,
  per_100_snapshot: FoodAmountsSchema.optional(),
  micronutrients_snapshot: MicroSchema,
  created_at: z.iso.datetime(),
});
export type DiaryEntry = z.infer<typeof DiaryEntrySchema>;

export const RepeatMealSchema = z.object({
  source_date: dateSchema, source_meal: MealSchema, date: dateSchema, meal_type: MealSchema,
  confirmation: z.uuid(), entry_ids: z.array(z.uuid()).min(1).max(100)
    .refine((ids) => new Set(ids).size === ids.length),
});
export type RepeatMeal = z.infer<typeof RepeatMealSchema>;
export const RepeatMealResultSchema = z.object({ entries: z.array(DiaryEntrySchema) });

export const NutritionGoalsSchema = z.object({
  kcal_target: z.number().positive().max(10_000),
  protein_g: z.number().nonnegative().max(1_000),
  fat_g: z.number().nonnegative().max(1_000),
  carbs_g: z.number().nonnegative().max(2_000),
  training_day_kcal_delta: z.number().nonnegative().max(5_000).nullable().default(null),
  training_day_carbs_delta: z.number().nonnegative().max(1_000).nullable().default(null),
  micro_targets: DailyNutrientsSchema.default({}),
});
export type FoodGoals = z.infer<typeof NutritionGoalsSchema>;

export function dailyFoodGoals(base: FoodGoals | null, training: boolean): FoodGoals | null {
  if (!base || !training) return base;
  return {
    ...base,
    kcal_target: base.kcal_target + (base.training_day_kcal_delta ?? 0),
    carbs_g: base.carbs_g + (base.training_day_carbs_delta ?? 0),
  };
}

export const DiaryResponseSchema = z.object({
  meals: z.record(MealSchema, z.array(DiaryEntrySchema)),
  totals: FoodAmountsSchema,
  completeness: FoodCompletenessSchema.default({}),
  goals: NutritionGoalsSchema.extend({ kcal_target: z.number().positive(), carbs_g: z.number().nonnegative() }).nullable(),
  training_day: z.boolean(),
  completed_workout: z.boolean().optional(),
});
export type DiaryResponse = z.infer<typeof DiaryResponseSchema>;
export const DiaryHistorySchema = z.object({
  days: z.record(dateSchema, z.object({
    count: z.number().int().positive(), totals: FoodAmountsSchema, completeness: FoodCompletenessSchema,
  })),
  current_goals: NutritionGoalsSchema.nullable(),
});
