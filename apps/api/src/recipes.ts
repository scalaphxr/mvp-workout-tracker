import { and, asc, eq, foods, inArray, recipes, sql } from '@mvp/db';
import { nutritionAmounts, recipeNutrition } from '@mvp/domain';
import { RecipeDetailSchema, RecipeInputSchema, RecipeListSchema, type RecipeIngredient } from '@mvp/schemas';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { type AuthDeps, verifyAccessToken } from './auth';
import { ApiError, parseBody, parseQuery } from './errors';
import { foodNutrition, visibleFood } from './food-search';

type Env = { Variables: { userId: string } };
type Recipe = typeof recipes.$inferSelect;
const missing = () => new ApiError(404, 'not_found', 'Recipe not found');
const searchQuery = z.object({
  q: z.string().trim().max(100).default(''),
  scope: z.enum(['catalog', 'mine']).default('catalog'),
  page: z.coerce.number().int().min(0).max(10_000).default(0),
});

export function registerRecipes(app: Hono<Env>, deps: AuthDeps) {
  const { db } = deps;
  const owner = (c: Context<Env>) => {
    const [scheme, token] = (c.req.header('Authorization') ?? '').split(' ');
    return verifyAccessToken(deps, scheme === 'Bearer' && token ? token : '');
  };
  const id = (c: Context<Env>) => {
    const value = z.uuid().safeParse(c.req.param('id'));
    if (!value.success) throw missing();
    return value.data;
  };
  const products = async (ingredients: RecipeIngredient[], user: string | null) => {
    const ids = ingredients.flatMap(({ food_id }) => food_id ? [food_id] : []);
    const rows = ids.length ? await db.select().from(foods).where(and(inArray(foods.id, ids), visibleFood(user))) : [];
    return new Map(rows.flatMap((food) => {
      const nutrition = foodNutrition(food);
      const profile = nutrition.profiles.as_sold;
      return profile.normalized ? [[food.id, { ...nutritionAmounts(profile.values), serving_unit: profile.normalized.unit,
        density: nutrition.density?.grams_per_ml }] as const] : [];
    }));
  };
  const detail = async (row: Recipe) => RecipeDetailSchema.parse({
    ...row,
    ...(row.manual_nutrition === null
      ? recipeNutrition(row.ingredients, await products(row.ingredients, row.owner_id))
      : { nutrition: row.manual_nutrition, unknown_macros: [], partial_macros: [], partial_nutrients: [] }),
  });
  const input = async (c: Context<Env>, user: string) => {
    const recipe = await parseBody(c, RecipeInputSchema);
    const visible = await products(recipe.ingredients, user);
    if (recipe.ingredients.some(({ food_id }) => food_id && !visible.has(food_id))) {
      throw new ApiError(400, 'validation_error', 'An ingredient product is unavailable');
    }
    return recipe;
  };
  app.get('/api/recipes', async (c) => {
    const { scope, page, q } = parseQuery(c, searchQuery);
    const filter = scope === 'mine' ? eq(recipes.owner_id, await owner(c)) : eq(recipes.source, 'usda_fndds');
    const name = sql`replace(lower(${recipes.name}), 'ё', 'е')`;
    const query = q.toLowerCase().replaceAll('ё', 'е').replace(/[\\%_]/g, '\\$&');
    const rows = await db.select({
      id: recipes.id, name: recipes.name, servings: recipes.servings,
      finished_weight: recipes.finished_weight, source: recipes.source, external_id: recipes.external_id,
    }).from(recipes).where(and(filter, q ? sql`${name} like ${'%' + query + '%'}` : undefined))
      .orderBy(q ? sql`(${name} <> ${q.toLowerCase().replaceAll('ё', 'е')})` : asc(recipes.name), asc(recipes.name), asc(recipes.id))
      .offset(page * 20).limit(21);
    return c.json(RecipeListSchema.parse({ recipes: rows.slice(0, 20), more: rows.length > 20 }));
  });
  app.get('/api/recipes/:id', async (c) => {
    const [row] = await db.select().from(recipes).where(eq(recipes.id, id(c)));
    if (!row || (row.owner_id && (!c.req.header('Authorization') || row.owner_id !== await owner(c)))) throw missing();
    return c.json(await detail(row));
  });
  app.post('/api/recipes', async (c) => {
    const user = await owner(c);
    const [row] = await db.insert(recipes).values({ ...await input(c, user), owner_id: user, source: 'user' }).returning();
    return c.json(await detail(row!), 201);
  });
  app.put('/api/recipes/:id', async (c) => {
    const user = await owner(c);
    const criteria = and(eq(recipes.id, id(c)), eq(recipes.owner_id, user));
    const [existing] = await db.select({ id: recipes.id }).from(recipes).where(criteria);
    if (!existing) throw missing();
    const next = await input(c, user);
    // Legacy clients do not send manual_nutrition. Do not let them overwrite a manual recipe.
    const writable = next.manual_nutrition === undefined ? and(criteria, sql`${recipes.manual_nutrition} is null`) : criteria;
    const [row] = await db.update(recipes).set(next).where(writable).returning();
    if (!row) throw missing();
    return c.json(await detail(row));
  });
  app.delete('/api/recipes/:id', async (c) => {
    const [row] = await db.delete(recipes).where(and(eq(recipes.id, id(c)), eq(recipes.owner_id, await owner(c)))).returning();
    if (!row) throw missing();
    return c.json({ id: row.id });
  });
}
