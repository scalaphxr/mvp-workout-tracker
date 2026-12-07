import { z } from 'zod';
import { DiaryUnitSchema, FoodAmountsSchema, foodMacroKeys, gramsSchema, PartialFoodNutrientsSchema } from './foods';

export const RecipeIngredientSchema = z.object({
  text: z.string().trim().min(1).max(400),
  food_id: z.uuid().nullable(),
  quantity: gramsSchema,
  unit: DiaryUnitSchema,
  density: z.number().positive().max(20).nullable().default(null),
});
export const RecipeInputSchema = z.object({
  name: z.string().trim().min(1).max(200),
  servings: gramsSchema,
  finished_weight: gramsSchema.nullable(),
  instructions: z.string().trim().max(8000).nullable(),
  ingredients: z.array(RecipeIngredientSchema).min(1).max(100),
});
export const RecipeSummarySchema = RecipeInputSchema.pick({ name: true, servings: true, finished_weight: true }).extend({
  id: z.uuid(),
  source: z.enum(['user', 'usda_fndds']),
  external_id: z.string().nullable(),
});
export const RecipeListSchema = z.object({ recipes: z.array(RecipeSummarySchema), more: z.boolean() });
export const RecipeDetailSchema = RecipeSummarySchema.extend({
  instructions: RecipeInputSchema.shape.instructions,
  ingredients: z.array(RecipeIngredientSchema.extend({
    status: z.enum(['matched', 'unresolved', 'conversion_missing']),
  })),
  nutrition: FoodAmountsSchema,
  unknown_macros: z.array(z.enum(foodMacroKeys)),
  partial_macros: z.array(z.enum(foodMacroKeys)),
  partial_nutrients: PartialFoodNutrientsSchema,
});
export type RecipeIngredient = z.infer<typeof RecipeIngredientSchema>;
export type RecipeInput = z.infer<typeof RecipeInputSchema>;
export type RecipeDetail = z.infer<typeof RecipeDetailSchema>;
