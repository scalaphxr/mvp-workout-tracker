import { and, eq, foods, inArray, recipes, sql, type Db } from '@mvp/db';
import { recipeNutrition, usableFoodFacts } from '@mvp/domain';
import { foodMacroKeys, RecipeInputSchema, type RecipeIngredient } from '@mvp/schemas';
import { z } from 'zod';

const nutrient = z.number().nonnegative().nullish().transform((value) => value ?? null);
const sourceProduct = z.object({
  name: z.string().trim().min(1).max(200), kcal: nutrient, protein: nutrient, fat: nutrient, carbs: nutrient,
  fiber: nutrient, sugar: nutrient, saturated_fat: nutrient, sodium_mg: nutrient,
});
const sourceRecipe = z.object({
  external_id: z.string().regex(/^\d{8}$/), name: RecipeInputSchema.shape.name,
  ingredients: z.array(z.object({
    code: z.string().regex(/^\d{1,8}$/), text: z.string().trim().min(1).max(400),
    quantity: z.number().positive().max(10000), product: sourceProduct.nullable(),
  })).min(2).max(100),
});

export async function importRecipes(db: Db, lines: AsyncIterable<unknown>, dryRun = false) {
  const report = { added: 0, updated: 0, skipped: 0, rejected: 0, ingredients: 0, matched: 0, complete: 0 };
  for await (const line of lines) {
    const parsed = sourceRecipe.safeParse(line);
    if (!parsed.success) { report.rejected++; continue; }
    const { external_id, name, ingredients } = parsed.data;
    await db.transaction(async (tx) => {
      if (!dryRun) await tx.execute(sql`select pg_advisory_xact_lock(739282)`);
      const byCode = new Map(ingredients.flatMap(({ code, product }) => {
        const values = product && { ...product, micronutrients: {} };
        return values && usableFoodFacts(values, 'g') ? [[code, values] as const] : [];
      }));
      const references = (code: string) => 'usda:fndds-ingredient:' + code;
      const records = [...byCode].map(([code, value]) => ({
        ...value, source: 'usda' as const, source_key: references(code), name_en: value.name, verified: true,
        quality: foodMacroKeys.filter((key) => value[key] !== null).length + 10, serving_unit: 'g' as const,
      }));
      if (records.length && !dryRun) {
        await tx.insert(foods).values(records).onConflictDoUpdate({ target: foods.source_key, set: {
          name: sql`excluded.name`, name_en: sql`excluded.name_en`, kcal: sql`excluded.kcal`, fat: sql`excluded.fat`,
          protein: sql`excluded.protein`, carbs: sql`excluded.carbs`, fiber: sql`excluded.fiber`, sugar: sql`excluded.sugar`,
          saturated_fat: sql`excluded.saturated_fat`, sodium_mg: sql`excluded.sodium_mg`, quality: sql`excluded.quality`,
        }, setWhere: sql`(${foods.name}, ${foods.kcal}, ${foods.protein}, ${foods.fat}, ${foods.carbs}, ${foods.fiber},
          ${foods.sugar}, ${foods.saturated_fat}, ${foods.sodium_mg}) is distinct from
          (excluded.name, excluded.kcal, excluded.protein, excluded.fat, excluded.carbs, excluded.fiber,
           excluded.sugar, excluded.saturated_fat, excluded.sodium_mg)` });
      }
      const products = records.length ? await tx.select().from(foods).where(inArray(foods.source_key, records.map(({ source_key }) => source_key))) : [];
      const byKey = new Map(products.map((food) => [food.source_key, food.id]));
      // Preview uses source IDs as temporary lookup keys and never writes them.
      const list: RecipeIngredient[] = ingredients.map(({ code, text, quantity }) => ({
        text, quantity, unit: 'g', density: null, food_id: byKey.get(references(code)) ?? (dryRun && byCode.has(code) ? code : null),
      }));
      const foodMap = dryRun ? new Map([...byCode].map(([code, values]) => [
        byKey.get(references(code)) ?? code, { ...values, serving_unit: 'g' as const },
      ])) : new Map(products.map((food) => [food.id, food]));
      const result = recipeNutrition(list, foodMap);
      report.ingredients += list.length;
      report.matched += result.ingredients.filter(({ status }) => status === 'matched').length;
      if (!result.unknown_macros.length && !result.partial_macros.length) report.complete++;
      const [existing] = await tx.select().from(recipes).where(and(eq(recipes.source, 'usda_fndds'), eq(recipes.external_id, external_id)));
      const input = { name, ingredients: list, source: 'usda_fndds' as const, external_id, servings: 1, finished_weight: null };
      if (existing?.name === name && JSON.stringify(existing.ingredients.map(({ text, quantity, unit, density, food_id }) =>
        ({ text, quantity, unit, density, food_id }))) === JSON.stringify(list)) {
        report.skipped++;
      } else {
        if (existing) report.updated++;
        else report.added++;
        if (!dryRun) await tx.insert(recipes).values(input).onConflictDoUpdate({
          target: [recipes.source, recipes.external_id], set: { name, ingredients: list },
        });
      }
    });
  }
  return report;
}
