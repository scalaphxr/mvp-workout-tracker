import {
  and, asc, desc, diaryEntries, eq, executeRows, foodMarketEvidence, foodMerges, foods, foodServings, gt, inArray, isNull, nutritionGoals, sessions, sql, type Db,
} from '@mvp/db';
import { barcodeLookupKeys, convertNutritionQuantity, gtinKey, mapOpenFoodFacts, normalizeBarcode, nutritionAmounts, scaleFood,
  servingAmounts, servingQuantity, summarizeDiary } from '@mvp/domain';
import {
  CreateDiaryEntrySchema, CreateFoodSchema, dailyFoodGoals, dateSchema, DiaryEntrySchema, type DiaryEntry, type FoodAmounts,
  FoodAmountsSchema, FoodDetailSchema, foodsMacroMissing, FoodSearchQuerySchema, gramsSchema, MealSchema, NutritionGoalsSchema, PatchDiaryEntrySchema, RepeatMealSchema,
} from '@mvp/schemas';
import type { Context, Hono } from 'hono';
import { stream } from 'hono/streaming';
import { z } from 'zod';

import { type AuthDeps, verifyAccessToken } from './auth';
import { ApiError, parseBody, parseQuery } from './errors';
import { cisCatalogScopeKey } from './food-catalog-visibility';
import { foodDto, foodMacros, foodNutrition, knownNonFood, publicFoodSearch, resolveBarcode, searchFoods, visibleFood } from './food-search';

type Env = { Variables: { userId: string } };
type FoodRow = typeof foods.$inferSelect;
type EntryRow = typeof diaryEntries.$inferSelect;
type FoodDb = Pick<Db, 'select' | 'insert'>;
type FetchOptions = NonNullable<Parameters<typeof fetch>[1]>;
export type FoodLookupFetch = (url: string, options: FetchOptions) => Promise<Response>;

const Missing = (kind: string) => new ApiError(404, 'not_found', `${kind} not found`);
const baseServing = (id: string, unit: 'g' | 'ml' | 'portion', pack = false) => ({
  food_id: id, label: unit === 'ml' ? '100 мл' : unit === 'g' ? '100 г' : pack ? '1 упаковка' : '1 порция',
  grams: unit === 'portion' ? 1 : 100, is_default: true,
});

const dayQuery = z.object({
  date: dateSchema,
  training_planned: z.enum(['0', '1']).optional(),
  timezone: z.string().min(1).max(80).refine((zone) => {
    try { return Boolean(new Intl.DateTimeFormat('en', { timeZone: zone })); }
    catch { return false; }
  }).default('UTC'),
});

function idParam(value: string) {
  const id = z.uuid().safeParse(value);
  if (!id.success) throw new ApiError(400, 'validation_error', 'Invalid id');
  return id.data;
}

const entryDto = (row: EntryRow) => DiaryEntrySchema.parse({ ...row, created_at: row.created_at.toISOString() });

async function detail(db: FoodDb, row: FoodRow) {
  const servings = await db.select().from(foodServings).where(eq(foodServings.food_id, row.id))
    .orderBy(desc(foodServings.is_default), asc(foodServings.grams), asc(foodServings.id));
  const markets = row.barcode && row.source !== 'user' ? await db.select({
    country: foodMarketEvidence.country, source: foodMarketEvidence.source, snapshot: foodMarketEvidence.snapshot,
  }).from(foodMarketEvidence).where(inArray(foodMarketEvidence.barcode, barcodeLookupKeys(row.barcode)))
    .orderBy(asc(foodMarketEvidence.country), asc(foodMarketEvidence.snapshot)) : [];
  const nutrition = foodNutrition(row);
  const food = foodDto(row);
  const netContent = row.catalog_attributes?.net_content;
  const density = netContent && netContent.unit !== row.serving_unit ? nutrition.density : null;
  const servingOptions = food.package_quantity != null ? [...servings, { id: 'package', label: 'Упаковка',
    grams: food.package_quantity, is_default: false, conversion: { kind: 'package',
      source_url: density?.source_url ?? row.catalog_attributes?.evidence_url ?? nutrition.source_url,
      estimated: density ? true : row.verified ? false : null } }] : servings;
  return FoodDetailSchema.parse({ ...food, servings, serving_options: servingOptions, markets, nutrition });
}

function entryValues(amounts: FoodAmounts, grams: number) {
  const scaled = FoodAmountsSchema.safeParse(servingAmounts(amounts, grams, 'g'));
  if (!scaled.success) throw new ApiError(400, 'validation_error', 'Nutrition amounts exceed the numeric range');
  const { micronutrients, ...values } = scaled.data;
  return { ...values, grams, micronutrients_snapshot: micronutrients };
}

export function registerFoodDiary(app: Hono<Env>, deps: AuthDeps & { foodLookupFetch?: FoodLookupFetch }) {
  const { db } = deps;
  const publicSearch = publicFoodSearch(db);
  const pending = new Map<string, Promise<Awaited<ReturnType<typeof detail>> | null>>();
  const fetchProduct = deps.foodLookupFetch ?? fetch;
  async function caller(c: Context<Env>, required = false): Promise<string | null> {
    const header = c.req.header('Authorization');
    if (!header && !required) return null;
    const [scheme, token] = (header ?? '').split(' ');
    return verifyAccessToken(deps, scheme === 'Bearer' && token ? token : '');
  }
  const owner = async (c: Context<Env>) => (await caller(c, true))!;

  async function readFood(id: string, user: string | null) {
    const [row] = await db.select().from(foods).where(and(eq(foods.id, id), visibleFood(user))).limit(1);
    if (!row) throw Missing('Food');
    return row;
  }
  app.get('/api/foods/search', async (c) => {
    const query = parseQuery(c, FoodSearchQuerySchema);
    const account = await caller(c, query.mine === '1');
    return c.json(await (account ? searchFoods(db, query, account) : publicSearch.search(query)));
  });

  app.get('/api/foods/recent', async (c) => {
    const user = await owner(c);
    const usage = db.select({ food_id: diaryEntries.food_id, latest: sql<Date>`max(${diaryEntries.created_at})`.as('latest') })
      .from(diaryEntries).where(and(eq(diaryEntries.user_id, user), isNull(diaryEntries.deleted_at)))
      .groupBy(diaryEntries.food_id).as('recent_foods');
    const rows = await db.select({ food: foods }).from(foods).innerJoin(usage, eq(usage.food_id, foods.id))
      .where(and(visibleFood(user), eq(foods.catalog_hidden, false))).orderBy(desc(usage.latest), asc(foods.id)).limit(15);
    return c.json({ foods: rows.map(({ food }) => foodDto(food)) });
  });

  app.get('/api/foods/sources/off', (c) => {
    c.header('Content-Type', 'application/x-ndjson; charset=UTF-8');
    c.header('Content-Disposition', 'attachment; filename="mvp-open-food-facts.jsonl"');
    return stream(c, (output) => db.transaction(async (tx) => {
      await output.write(JSON.stringify({
        source: 'Open Food Facts and contributors', license: 'https://opendatacommons.org/licenses/odbl/1-0/',
        contents_license: 'https://opendatacommons.org/licenses/dbcl/1-0/',
        original: 'https://world.openfoodfacts.org/data', description: 'MVP normalized Open Food Facts records',
      }) + '\n');
      let after: string | undefined;
      while (!output.aborted) {
        const rows: FoodRow[] = await tx.select().from(foods)
          .where(and(eq(foods.source, 'off'), after ? gt(foods.id, after) : undefined))
          .orderBy(asc(foods.id)).limit(500);
        if (!rows.length) break;
        const servings = await tx.select().from(foodServings).where(inArray(foodServings.food_id, rows.map(({ id }) => id)));
        const byFood = new Map<string, typeof servings>();
        for (const serving of servings) {
          const existing = byFood.get(serving.food_id) ?? [];
          existing.push(serving);
          byFood.set(serving.food_id, existing);
        }
        const barcodes = [...new Set(rows.flatMap(({ barcode }) => barcode ? barcodeLookupKeys(barcode) : []))];
        const evidence = barcodes.length ? await tx.select().from(foodMarketEvidence)
          .where(inArray(foodMarketEvidence.barcode, barcodes)) : [];
        const byBarcode = new Map<string, typeof evidence>();
        for (const item of evidence) {
          const key = gtinKey(item.barcode) ?? item.barcode;
          (byBarcode.get(key) ?? byBarcode.set(key, []).get(key)!).push(item);
        }
        await output.write(rows.map(({ owner_id: _, import_digest: _digest, ...food }) =>
          JSON.stringify({ ...food, servings: byFood.get(food.id) ?? [], markets: byBarcode.get(food.gtin_key ?? '') ?? [] })).join('\n') + '\n');
        after = rows.at(-1)?.id;
      }
    }, { isolationLevel: 'repeatable read', accessMode: 'read only' }));
  });

  async function cacheOff(barcode: string, regional: boolean) {
    const userAgent = process.env.OFF_USER_AGENT;
    if (!userAgent && !deps.foodLookupFetch) {
      throw new ApiError(503, 'food_lookup_upstream', 'Open Food Facts lookup is not configured');
    }
    const signal = AbortSignal.timeout(4000);
    let mapped: ReturnType<typeof mapOpenFoodFacts>;
    try {
      const response = await fetchProduct(`https://world.openfoodfacts.org/api/v2/product/${barcode}.json`, {
        signal: signal as FetchOptions['signal'],
        headers: { 'User-Agent': userAgent || 'MVP-WorkoutTracker/1.0 (integration test)' },
        redirect: 'error',
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error('Open Food Facts responded with an error');
      const data = await response.json() as { status?: number; product?: Record<string, unknown> };
      if (data.status === 0 && !data.product) return null;
      if (data.status !== 1 || !data.product) throw new Error('Invalid Open Food Facts response');
      const sourceCode = data.product.code;
      if (sourceCode !== undefined && (typeof sourceCode !== 'string' || normalizeBarcode(sourceCode) !== barcode)) {
        throw new Error('Open Food Facts returned a different product');
      }
      // A prefix, language or brand is not evidence that the product is sold in Russia.
      if (regional && (!sourceCode || !Array.isArray(data.product.countries_tags) ||
        !data.product.countries_tags.includes('en:russia'))) return null;
      mapped = mapOpenFoodFacts(data.product, typeof sourceCode === 'string' ? sourceCode : barcode, true);
      if (regional) {
        if (!mapped) return null;
        const panel = mapped.food.nutrition_record.profiles.as_sold;
        if (!mapped.food.nutrition_record.source_date || panel.state !== 'ready' ||
          panel.normalized?.amount !== 100 || data.product.nutrition_data_per !== `100${panel.normalized.unit}` ||
          foodsMacroMissing(mapped.food).length > 0) return null;
      }
      if (!mapped) throw new Error('Open Food Facts returned an incomplete product');
    } catch (error) {
      if (signal.aborted || error instanceof Error && error.name === 'TimeoutError') {
        throw new ApiError(504, 'food_lookup_timeout', 'Open Food Facts lookup timed out');
      }
      throw new ApiError(502, 'food_lookup_upstream', 'Open Food Facts lookup unavailable');
    }
    return db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(739281)`);
      if (regional) {
        // A concurrent import may have claimed or hidden this GTIN during the network request.
        const [existing] = await executeRows(tx, sql`select 1 from foods where source <> 'user'
          and gtin_key = ${gtinKey(barcode)} limit 1`);
        if (existing) return null;
      }
      const [inserted] = await tx.insert(foods).values({ ...mapped.food, source: 'off', source_key: 'off:' + barcode })
        .onConflictDoNothing().returning();
      if (regional) {
        if (!inserted) return null;
        await tx.insert(foodMarketEvidence).values({ barcode: gtinKey(barcode)!, country: 'RU', source: 'off_country',
          snapshot: `off-live:${mapped.food.provider_revision}` }).onConflictDoNothing();
      }
      const row = inserted ?? (await tx.select().from(foods)
        .where(and(eq(foods.source, 'off'), eq(foods.barcode, barcode))).limit(1))[0];
      if (!row) throw new Error('Could not read the cached food');
      // Older placeholders can occupy the provider GTIN even though lookup excludes them.
      const [repaired] = inserted ? [] : await tx.update(foods).set({ ...mapped.food, updated_at: sql`now()` })
        .where(and(eq(foods.id, row.id), sql`${foods.name} ~ '^[[:space:][:digit:]]+$'`)).returning();
      if (repaired) await tx.delete(foodServings).where(eq(foodServings.food_id, repaired.id));
      if (inserted || repaired) await tx.insert(foodServings).values([
        baseServing(row.id, row.serving_unit, mapped.food.nutrition_record.profiles.as_sold.reference.basis === 'package'),
        ...(mapped.serving ? [{ ...mapped.serving, food_id: row.id }] : []),
      ]).onConflictDoNothing();
      return detail(tx, repaired ?? row);
    });
  }

  app.get('/api/foods/barcode/:rawCode', async (c) => {
    const barcode = normalizeBarcode(c.req.param('rawCode'));
    if (!barcode) throw new ApiError(400, 'validation_error', 'Код не содержит штрих-код продукта');
    const resolved = await resolveBarcode(db, barcode, await caller(c));
    if (resolved.reasons.length) return c.json({ found: false, barcode, review_reasons: resolved.reasons });
    const row = resolved.selected;
    if (row) return c.json({ found: true, barcode, food: await detail(db, row), source: 'local' });
    const [scope] = await executeRows<{ regional: boolean; blocked: boolean }>(db, sql`
      select exists (select 1 from food_import_runs where id = ${cisCatalogScopeKey} and finished) as regional,
        exists (select 1 from foods f where f.gtin_key = ${gtinKey(barcode)}
          and (f.catalog_hidden or ${knownNonFood('f')})) as blocked
    `);
    if (!scope || scope.blocked || (scope.regional && (process.env.OFF_RU_LOOKUP !== '1' ||
      (!process.env.OFF_USER_AGENT && !deps.foodLookupFetch)))) return c.json({ found: false, barcode });
    const lookupKey = `${scope.regional ? 'ru' : 'global'}:${barcode}`;
    let request = pending.get(lookupKey);
    if (!request) {
      request = cacheOff(barcode, scope.regional).then((food) => {
        if (food) publicSearch.clear();
        return food;
      }).finally(() => pending.delete(lookupKey));
      pending.set(lookupKey, request);
    }
    const food = await request;
    return c.json(food ? { found: true, barcode, food, source: 'off_live_cached' } : { found: false, barcode });
  });

  app.get('/api/foods/:id', async (c) => {
    const row = await readFood(idParam(c.req.param('id')), await caller(c));
    const [merge] = await db.select().from(foodMerges).where(eq(foodMerges.alias_id, row.id));
    return c.json({ ...await detail(db, row), ...(merge && { canonical_id: merge.canonical_id }) });
  });

  app.post('/api/foods', async (c) => {
    const user = await owner(c);
    const input = await parseBody(c, CreateFoodSchema);
    const barcode = input.barcode ? normalizeBarcode(input.barcode) : null;
    if (input.barcode && !barcode) throw new ApiError(400, 'validation_error', 'Invalid product barcode');
    const result = await db.transaction(async (tx) => {
      const [created] = await tx.insert(foods).values({ ...input, barcode, barcode_raw: barcode ? input.barcode : null, owner_id: user, source: 'user' })
        .onConflictDoNothing().returning();
      const row = created ?? (barcode ? (await tx.select().from(foods)
        .where(and(eq(foods.source, 'user'), eq(foods.owner_id, user), eq(foods.barcode, barcode))).limit(1))[0] : undefined);
      if (!row) throw Missing('Food');
      if (created) await tx.insert(foodServings).values(baseServing(row.id, row.serving_unit));
      return { food: await detail(tx, row), created: !!created };
    });
    return c.json(result.food, result.created ? 201 : 200);
  });

  async function goals(user: string) {
    const [row] = await db.select().from(nutritionGoals).where(eq(nutritionGoals.user_id, user)).limit(1);
    return row ? NutritionGoalsSchema.parse(row) : null;
  }
  app.get('/api/nutrition-goals', async (c) => c.json(await goals(await owner(c))));
  app.put('/api/nutrition-goals', async (c) => {
    const user = await owner(c);
    const input = await parseBody(c, NutritionGoalsSchema);
    const insert = db.insert(nutritionGoals).values({ ...input, user_id: user });
    const [saved] = await (c.req.query('if_missing') === '1'
      ? insert.onConflictDoNothing({ target: nutritionGoals.user_id })
      : insert.onConflictDoUpdate({ target: nutritionGoals.user_id, set: input })).returning();
    return c.json(NutritionGoalsSchema.parse(saved ?? await goals(user)));
  });

  app.get('/api/diary', async (c) => {
    const user = await owner(c);
    const { date, timezone, training_planned } = parseQuery(c, dayQuery);
    const [rows, baseGoals, workout] = await Promise.all([
      db.select().from(diaryEntries).where(and(eq(diaryEntries.user_id, user), eq(diaryEntries.date, date),
        isNull(diaryEntries.deleted_at))).orderBy(asc(diaryEntries.created_at), asc(diaryEntries.id)),
      goals(user),
      db.select({ id: sessions.id }).from(sessions).where(and(eq(sessions.ownerId, user),
        eq(sessions.status, 'finished'), isNull(sessions.deletedAt),
        sql`${sessions.startedAt} >= (${date}::date::timestamp at time zone ${timezone})
          and ${sessions.startedAt} < ((${date}::date + 1)::timestamp at time zone ${timezone})`)).limit(1),
    ]);
    const training_day = training_planned === '1' || workout.length > 0;
    const entries = rows.map(entryDto);
    const meals = Object.fromEntries(MealSchema.options.map((meal) => [meal, entries.filter(({ meal_type }) => meal_type === meal)]));
    const { totals, completeness } = summarizeDiary(entries);
    return c.json({ meals, totals, completeness, goals: dailyFoodGoals(baseGoals, training_day), training_day,
      completed_workout: workout.length > 0 });
  });

  app.get('/api/diary/history', async (c) => {
    const user = await owner(c);
    const { start, end } = parseQuery(c, z.object({ start: dateSchema, end: dateSchema }).refine(({ start, end }) =>
      start <= end && Date.parse(end) - Date.parse(start) <= 30 * 86_400_000));
    const [rows, current_goals] = await Promise.all([
      db.select().from(diaryEntries).where(and(eq(diaryEntries.user_id, user), isNull(diaryEntries.deleted_at),
        sql`${diaryEntries.date} between ${start} and ${end}`)),
      goals(user),
    ]);
    const days = new Map<string, DiaryEntry[]>();
    for (const row of rows) {
      const entries = days.get(row.date);
      if (entries) entries.push(entryDto(row));
      else days.set(row.date, [entryDto(row)]);
    }
    return c.json({ current_goals, days: Object.fromEntries(
      [...days].map(([date, entries]) => [date, summarizeDiary(entries)]),
    ) });
  });

  app.post('/api/diary/repeat', async (c) => {
    const user = await owner(c);
    const input = await parseBody(c, RepeatMealSchema);
    const keys = input.entry_ids.map((id) => `repeat:${input.confirmation}:${id}`);
    const entries = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${user}), hashtext(${input.confirmation}))`);
      const previous = await tx.select().from(diaryEntries).where(and(eq(diaryEntries.user_id, user),
        sql`${diaryEntries.source_id} like ${'repeat:' + input.confirmation + ':%'}`));
      if (previous.length) {
        const byKey = new Map(previous.map((entry) => [entry.source_id, entry]));
        if (previous.length !== keys.length || keys.some((key) => {
          const entry = byKey.get(key);
          return entry?.date !== input.date || entry.meal_type !== input.meal_type;
        })) throw new ApiError(400, 'validation_error', 'Repeat confirmation already used');
        return keys.map((key) => byKey.get(key)!);
      }
      const source = await tx.select().from(diaryEntries).where(and(eq(diaryEntries.user_id, user),
        eq(diaryEntries.date, input.source_date), eq(diaryEntries.meal_type, input.source_meal),
        isNull(diaryEntries.deleted_at), inArray(diaryEntries.id, input.entry_ids)));
      const byId = new Map(source.map((entry) => [entry.id, entry]));
      if (source.length !== input.entry_ids.length) throw Missing('Selected meal entries');
      return tx.insert(diaryEntries).values(input.entry_ids.map((id, index) => {
        const { id: _id, created_at: _created, deleted_at: _deleted, ...snapshot } = byId.get(id)!;
        return { ...snapshot, food_id: null, date: input.date, meal_type: input.meal_type, source_id: keys[index]! };
      })).returning();
    });
    return c.json({ entries: entries.map(entryDto) });
  });

  app.post('/api/diary', async (c) => {
    const user = await owner(c);
    const input = await parseBody(c, CreateDiaryEntrySchema);
    const { date, meal_type, grams, source_id } = input;
    const source = source_id && and(eq(diaryEntries.user_id, user), eq(diaryEntries.source_id, source_id));
    if (source) {
      const [previous] = await db.select().from(diaryEntries).where(source).limit(1);
      if (previous) return c.json(entryDto(previous));
    }

    let position: Pick<EntryRow, 'food_id' | 'food_name_snapshot' | 'serving_unit' | 'nutrition_profile' | 'serving_snapshot' | 'per_100_snapshot' | 'unknown_macros' | 'partial_macros' | 'partial_nutrients'>;
    let amounts: ReturnType<typeof entryValues>;
    if ('snapshot' in input) {
      const { name, unit, unknown_macros, partial_macros, partial_nutrients, amounts: original } = input.snapshot;
      const { micronutrients, ...values } = original;
      const toBase = (value: number) => value / grams * 100;
      const optional = (value: number | null) => value === null ? null : toBase(value);
      const base = FoodAmountsSchema.safeParse({
        kcal: toBase(original.kcal), protein: toBase(original.protein), fat: toBase(original.fat),
        carbs: toBase(original.carbs), fiber: optional(original.fiber), sugar: optional(original.sugar),
        saturated_fat: optional(original.saturated_fat), sodium_mg: optional(original.sodium_mg),
        micronutrients: Object.fromEntries(Object.entries(micronutrients).map(([key, value]) => [key, toBase(value)])),
      });
      if (!base.success) throw new ApiError(400, 'validation_error', 'Nutrition amounts exceed the numeric range');
      position = { food_id: null, food_name_snapshot: name, serving_unit: unit, nutrition_profile: null, serving_snapshot: null,
        per_100_snapshot: base.data, unknown_macros, partial_macros, partial_nutrients };
      amounts = { ...values, grams, micronutrients_snapshot: micronutrients };
    } else {
      const row = await readFood(input.food_id, user);
      const nutrition = foodNutrition(row);
      const selected = input.nutrition_profile ?? 'as_sold';
      const profile = nutrition.profiles[selected];
      if (!profile?.normalized) throw new ApiError(400, 'validation_error', 'Nutrition basis is unavailable');
      const unit = profile.normalized.unit;
      const option = input.serving_option && selected === 'as_sold' && !input.quantity_unit
        ? (await detail(db, row)).serving_options?.find(({ id }) => id === input.serving_option) : undefined;
      if (input.serving_option && !option) throw new ApiError(400, 'validation_error', 'Serving option is unavailable');
      const quantity = option ? servingQuantity(grams, option)
        : convertNutritionQuantity(grams, input.quantity_unit ?? unit, unit, selected === 'as_sold' ? nutrition.density : null);
      if (quantity === null || !gramsSchema.safeParse(quantity).success) {
        throw new ApiError(400, 'validation_error', 'Food quantity cannot be converted to the nutrition basis');
      }
      const validated = nutritionAmounts(profile.values);
      const basis = { ...validated, ...foodMacros(validated) };
      const per_100_snapshot = unit === 'portion' ? scaleFood(basis, 10000) : basis;
      position = { food_id: row.id, food_name_snapshot: foodDto(row).name, serving_unit: unit, nutrition_profile: selected,
        serving_snapshot: option ? { option: option.id, label: option.label, quantity: grams,
          conversion: option.conversion ?? { kind: 'household', source_url: null, estimated: null } } : null,
        per_100_snapshot, unknown_macros: foodsMacroMissing(validated), partial_macros: [], partial_nutrients: [] };
      amounts = entryValues(per_100_snapshot, quantity);
    }
    const [entry] = await db.insert(diaryEntries).values({ date, meal_type, source_id, user_id: user, ...position, ...amounts })
      .onConflictDoNothing({ target: [diaryEntries.user_id, diaryEntries.source_id] }).returning();
    if (entry) return c.json(entryDto(entry), 201);
    if (!source) throw new Error('Diary insert returned no row');
    const [previous] = await db.select().from(diaryEntries).where(source).limit(1);
    if (!previous) throw Missing('Diary entry');
    return c.json(entryDto(previous));
  });

  app.patch('/api/diary/:id', async (c) => {
    const id = idParam(c.req.param('id'));
    const user = await owner(c);
    const patch = await parseBody(c, PatchDiaryEntrySchema);
    const criteria = and(eq(diaryEntries.id, id), eq(diaryEntries.user_id, user), isNull(diaryEntries.deleted_at));
    const entry = await db.transaction(async (tx) => {
      const [row] = await tx.select().from(diaryEntries).where(criteria).for('update');
      if (!row) throw Missing('Diary entry');
      const [saved] = await tx.update(diaryEntries).set({
        meal_type: patch.meal_type ?? row.meal_type,
        ...(patch.grams !== undefined && patch.grams !== row.grams ? {
          ...entryValues(row.per_100_snapshot, patch.grams),
          serving_snapshot: row.serving_snapshot && { ...row.serving_snapshot,
            quantity: row.serving_snapshot.quantity * patch.grams / row.grams },
        } : {}),
      }).where(criteria).returning();
      return saved!;
    });
    return c.json(entryDto(entry));
  });

  app.delete('/api/diary/:id', async (c) => {
    const [entry] = await db.update(diaryEntries).set({ deleted_at: deps.now() }).where(and(
      eq(diaryEntries.id, idParam(c.req.param('id'))), eq(diaryEntries.user_id, await owner(c)),
      isNull(diaryEntries.deleted_at),
    )).returning();
    if (!entry) throw Missing('Diary entry');
    return c.json(entryDto(entry));
  });

  app.post('/api/diary/:id/restore', async (c) => {
    const [entry] = await db.update(diaryEntries).set({ deleted_at: null }).where(and(
      eq(diaryEntries.id, idParam(c.req.param('id'))), eq(diaryEntries.user_id, await owner(c)),
    )).returning();
    if (!entry) throw Missing('Diary entry');
    return c.json(entryDto(entry));
  });
}
