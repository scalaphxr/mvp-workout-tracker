import { and, eq, executeRows, foods, or, sql, type Db } from '@mvp/db';
import { catalogText, convertNutritionQuantity, flatNutrients, foodDisplayName, gtinKey, nonFoodTitlePattern, normalizeBarcode, restrictedRetailCode,
  nutritionAmounts, nutritionProfile, referenceFor } from '@mvp/domain';
import { type Food, FoodSchema, foodsMacroMissing, FoodSearchQuerySchema, type NutritionRecord } from '@mvp/schemas';
import { z } from 'zod';

import { ApiError } from './errors';

type FoodRow = typeof foods.$inferSelect;
export const foodMacros = (row: Pick<FoodRow, 'kcal' | 'protein' | 'fat' | 'carbs'>) => ({
  kcal: row.kcal ?? 0, protein: row.protein ?? 0, fat: row.fat ?? 0, carbs: row.carbs ?? 0,
});
export function foodNutrition(row: FoodRow): NutritionRecord {
  if (row.nutrition_record) return row.nutrition_record;
  const ambiguousSodium = row.source_key === 'off:0021130081486' && row.provider_revision === 1740272627;
  const as_sold = nutritionProfile(referenceFor(row.serving_unit), row.serving_unit, flatNutrients(row), [],
    row.source === 'user' ? 'declared' : 'unknown', ambiguousSodium ? [
      { code: 'source_correction', severity: 'excluded', nutrients: ['sodium_mg'] },
    ] : [], row.source !== 'user');
  const source_id = row.provider_id;
  const source_url = source_id && /^\d+$/.test(source_id) ? row.source === 'usda' ? `https://fdc.nal.usda.gov/food-details/${source_id}/nutrients`
    : row.source === 'off' ? `https://world.openfoodfacts.org/product/${source_id}` : null : null;
  return { source_id, source_url, source_date: row.provider_revision > 0 && row.provider_revision < 253402300800
    ? new Date(row.provider_revision * 1000).toISOString() : null, profiles: { as_sold }, density: null,
    label: { ingredients: null, contains: null, may_contain: null, photos: [] } };
}

export function foodDto(row: FoodRow): Food {
  const displayName = (name: string) => row.source !== 'user' && row.barcode && !(row.verified && row.catalog_attributes?.fat_percent != null)
    ? foodDisplayName(name, row.brand) : name;
  const nutrition = foodNutrition(row);
  const panel = nutrition.profiles.as_sold;
  const amounts = nutritionAmounts(panel.values);
  const net = row.catalog_attributes?.net_content;
  const packageQuantity = net ? convertNutritionQuantity(net.amount, net.unit, row.serving_unit, nutrition.density) : row.package_quantity;
  return FoodSchema.parse({
    ...row, ...amounts, ...foodMacros(amounts), name: displayName(row.name), unknown_macros: foodsMacroMissing(amounts),
    package_quantity: packageQuantity != null && packageQuantity <= 10_000 ? packageQuantity : null,
    nutrition_state: panel.state, attributes: row.catalog_attributes,
    source_id: row.provider_id,
    names: { ru: row.name_ru && displayName(row.name_ru), en: row.name_en && displayName(row.name_en) },
  });
}
export const visibleFood = (owner: string | null) => or(
  sql`${foods.source} <> 'user'`, owner ? eq(foods.owner_id, owner) : undefined,
);

const coreCount = (alias: 'f' | 'winner') => sql.raw(`num_nonnulls(${alias}.kcal, ${alias}.protein, ${alias}.fat, ${alias}.carbs)`);
export const knownNonFood = (alias: 'f' | 'winner') => sql`(${sql.raw(`${alias}.source`)} <> 'user' and
  ((${coreCount(alias)} = 0 and ${foldSql(sql.raw(`${alias}.name`))} ~ ${nonFoodTitlePattern})
    or ${foldSql(sql.raw(`${alias}.name`))} ~ 'пластиковое яйцо'))`;

export const searchableFood = (alias: 'f' | 'winner') => {
  const name = sql.raw(`${alias}.name`);
  return sql`(${sql.raw(`${alias}.source`)} = 'user' or (
    not ${sql.raw(`${alias}.catalog_hidden`)} and ${name} !~ '^[[:space:][:digit:]]+$' and not ${knownNonFood(alias)}
    and not exists (select 1 from food_merges m where m.alias_id = ${sql.raw(`${alias}.id`)})
  ))`;
};

type Query = z.output<typeof FoodSearchQuerySchema>;
type Cursor = z.output<typeof cursorSchema>;
type Match = Omit<Cursor, 'term' | 'scope'> & { food: FoodRow };
const cursorSchema = z.object({
  term: z.string(), scope: z.string(),
  tier: z.number().int(), points: z.number().int(), preference: z.number().int(),
  label: z.string(), id: z.uuid(),
});

function decodeCursor(cursor: string, term: string, scope: string) {
  try {
    const data = cursorSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
    if (data.term === term && data.scope === scope) return data;
  } catch { /* Invalid or unrelated cursor. */ }
  throw new ApiError(400, 'validation_error', 'Invalid product search cursor');
}

const fold = (text: string) => catalogText(text, 100).toLowerCase().replaceAll('ё', 'е')
  .replace(/[^\p{L}\p{N}%]+/gu, ' ').replace(/(\d)\s+%/g, '$1%').trim();
const foldSql = (expr: ReturnType<typeof sql>) => sql`replace(lower((${expr}) collate "und-x-icu"), 'ё', 'е')`;
const prefixPattern = (term: string) => term.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
const containsPattern = (term: string) => '%' + prefixPattern(term);
const preference = sql`case when f.source = 'user' then 1 else 0 end * 10000 -
    (case when f.verified then 1000 else 0 end) - f.quality`;
export const foodOrder = (alias: 'f' | 'winner') => sql`${sql.raw(`${alias}.verified`)} desc, ${coreCount(alias)} desc, ${
  sql.raw(`coalesce((${['kcal', 'protein', 'fat', 'carbs'].map((key) =>
    `${alias}.nutrition_record #>> '{profiles,as_sold,origins,${key}}' = 'declared'`).join(' and ')}), false) desc, ` +
    `${alias}.quality desc, ${alias}.provider_revision desc, case when ${alias}.source = 'usda' then 0 else 1 end, ${alias}.id`)
}`;

export async function resolveBarcode(db: Db, barcode: string, account: string | null, mine = false) {
  const rows = await executeRows<{ food: FoodRow }>(db, sql`select to_jsonb(f) as food from foods f
    where f.gtin_key = ${gtinKey(barcode)} and ${mine ? sql`f.source = 'user' and f.owner_id = ${account}`
      : sql`(f.source <> 'user' or f.owner_id = ${account})`} and ${searchableFood('f')}
    order by (f.source = 'user'), ${foodOrder('f')}`);
  const cards = rows.map(({ food }) => food);
  const publicCards = cards.filter(({ source }) => source !== 'user');
  const selected = publicCards[0] ?? cards[0];
  const reasons = new Set<string>();
  if (!mine && (publicCards.length || !selected) && restrictedRetailCode(barcode)) reasons.add('restricted_circulation');
  if (selected) for (const candidate of publicCards.slice(1)) {
    if (candidate.serving_unit !== selected.serving_unit) reasons.add('nutrition_basis');
    if (candidate.package_quantity != null && selected.package_quantity != null &&
      Math.abs(candidate.package_quantity - selected.package_quantity) > Math.max(1, selected.package_quantity * 0.03)) reasons.add('package_size');
    const first = foodNutrition(selected).profiles.as_sold.values;
    const second = foodNutrition(candidate).profiles.as_sold.values;
    if (candidate.serving_unit === selected.serving_unit && (['kcal', 'protein', 'fat', 'carbs'] as const).some((key) => {
      const a = first[key], b = second[key];
      return a !== undefined && b !== undefined && Math.abs(a - b) > (key === 'kcal' ? 20 : 2);
    })) reasons.add('nutrition_values');
    const folded = (name: string) => fold(name).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const names = [selected.name, selected.name_ru, selected.name_en].filter((value): value is string => !!value).map(folded);
    const otherNames = [candidate.name, candidate.name_ru, candidate.name_en].filter((value): value is string => !!value).map(folded);
    if (!names.some((name) => otherNames.includes(name))) reasons.add('product_identity');
    if (candidate.brand && selected.brand) {
      const brands = selected.brand.split(',').map(folded);
      if (!candidate.brand.split(',').map(folded).some((brand) => brands.includes(brand))) reasons.add('brand');
    }
    if (candidate.catalog_attributes?.market && selected.catalog_attributes?.market &&
      candidate.catalog_attributes.market !== selected.catalog_attributes.market) reasons.add('market');
  }
  return { selected: reasons.size ? undefined : selected, reasons: [...reasons], privateCards: cards.filter(({ source }) => source === 'user') };
}

function displayEquivalentOnce() {
  return sql`(f.source = 'user' or f.gtin_key is null or f.id = (
      select winner.id from foods winner where winner.gtin_key = f.gtin_key and winner.source <> 'user'
      and ${searchableFood('winner')} and winner.serving_unit = f.serving_unit
      and ${foldSql(sql`winner.name`)} = ${foldSql(sql`f.name`)}
      and ${foldSql(sql`winner.brand`)} is not distinct from ${foldSql(sql`f.brand`)}
      and winner.package_quantity is not distinct from f.package_quantity
      and coalesce(abs(winner.kcal - f.kcal), 0) <= 20 and coalesce(abs(winner.protein - f.protein), 0) <= 2
      and coalesce(abs(winner.fat - f.fat), 0) <= 2 and coalesce(abs(winner.carbs - f.carbs), 0) <= 2
      order by ${foodOrder('winner')} limit 1
    ))`;
}

function browseFoods(label: ReturnType<typeof sql>, visibility: ReturnType<typeof sql>, cursor: Cursor | null, limit: number) {
  const after = cursor ? sql`and ((${preference}), ${label}, f.id) >
    (${cursor.preference}, ${cursor.label}, ${cursor.id}::uuid)` : sql``;
  return sql`select f.id, ${label} as label, 0 as tier, 0 as points, ${preference} as preference
    from foods f where ${visibility} ${after} and ${displayEquivalentOnce()}
    order by preference, label, f.id limit ${limit}`;
}

export function foodSearchQuery(query: Query, account: string | null, literalOnly = false) {
  const term = fold(query.q);
  const barcode = normalizeBarcode(query.q);
  const scope = (account ?? 'public') + ':' + (query.mine ?? '0');
  const cursor = query.cursor ? decodeCursor(query.cursor, term, scope) : null;
  const names = foldSql(sql`f.name || ' ' || coalesce(f.name_ru, '') || ' ' || coalesce(f.name_en, '') || ' ' || f.aliases`);
  const brand = foldSql(sql`coalesce(f.brand, '')`);
  const fuzzyNames = sql`catalog_search_trigrams(${names})`;
  const fuzzyBrand = sql`catalog_search_trigrams(${brand})`;
  const fuzzyTerm = sql`catalog_search_trigrams(${term})`;
  const label = foldSql(sql`f.name`);
  const pattern = prefixPattern(term);
  const ownerVisibility = query.mine === '1' ? sql`f.owner_id = ${account} and f.source = 'user'`
    : account ? sql`(f.source <> 'user' or f.owner_id = ${account})` : sql`f.source <> 'user'`;
  const visibility = sql`${ownerVisibility} and ${searchableFood('f')}`;
  const shortPrefix = !!term && !barcode && term.length < 3;
  const tokens = term.split(' ').filter((token) => token.length >= 3);
  const combined = tokens.length >= 2 && tokens.length <= 6 ? and(...tokens.map((token) =>
    sql`(${names} like ${containsPattern(token)} or ${brand} like ${containsPattern(token)})`)) : undefined;
  const phrase = or(sql`${names} like ${containsPattern(term)}`, sql`${brand} like ${containsPattern(term)}`)!;
  const literal = or(phrase, combined)!;
  const relevant = barcode ? sql`f.gtin_key = ${gtinKey(barcode)}` : !term ? sql`true` :
    shortPrefix ? sql`(left(${names}, 2) like ${pattern} or left(${brand}, 2) like ${pattern})` :
      literalOnly ? literal : sql`(${literal} or ${fuzzyNames} %> ${fuzzyTerm} or ${fuzzyBrand} %> ${fuzzyTerm})`;
  const fuzzy = !!term && !barcode && !shortPrefix;
  const tier = term && !barcode ? sql`case
    when ${term} in (${label}, ${foldSql(sql`coalesce(f.name_ru, '')`)}, ${foldSql(sql`coalesce(f.name_en, '')`)}, ${brand}) then 0
    when ${names} like ${pattern} or ${brand} like ${pattern} then 1
    when ${phrase} then 2
    ${fuzzy && !literalOnly ? sql`when ${literal} then 3 else 4` : sql`else 3`} end` : sql`0`;
  const points = fuzzy && !literalOnly
    ? sql`case when matched.tier = 4 then -round(10000 * greatest(
      word_similarity(${fuzzyTerm}, matched.fuzzy_names), word_similarity(${fuzzyTerm}, matched.fuzzy_brand)))::int else 0 end`
    : sql`0`;
  const after = cursor ? sql`and (ranked.tier, ranked.points, ranked.preference, ranked.label, ranked.id) >
    (${cursor.tier}, ${cursor.points}, ${cursor.preference}, ${cursor.label}, ${cursor.id}::uuid)` : sql``;
  const limit = query.limit + 1;
  const page = !term && (!cursor || (cursor.tier === 0 && cursor.points === 0))
    ? browseFoods(label, visibility, cursor, limit)
    : sql`with matched as (
    select f.id, ${label} as label, ${tier} as tier, ${preference} as preference,
      ${fuzzyNames} as fuzzy_names, ${fuzzyBrand} as fuzzy_brand
    from foods f where ${visibility} and ${relevant} and ${displayEquivalentOnce()}
  ), ranked as (
    select id, label, tier, ${points} as points, preference from matched
  )
    select id, label, tier, points, preference from ranked where true ${after}
    order by tier, points, preference, label, id limit ${limit}`;
  const statement = sql`with page as (${page})
  select page.*, to_jsonb(f) as food from page join foods f on f.id = page.id
  order by page.tier, page.points, page.preference, page.label, page.id`;
  return { statement, term, scope, textSearch: fuzzy, cursor };
}

export const searchThreshold = (term: string) => term.length >= 20 ? 0.48 : term.length >= 14 ? 0.43 : 0.30;

export function publicFoodSearch(db: Db) {
  const cache = new Map<string, { expiresAt: number; result: ReturnType<typeof searchFoods> }>();
  return {
    clear: () => cache.clear(),
    search(query: Query) {
      const key = JSON.stringify([fold(query.q), normalizeBarcode(query.q), query.limit, query.cursor ?? '']);
      const now = performance.now();
      const cached = cache.get(key);
      if (cached && cached.expiresAt > now) return cached.result;
      if (cache.size >= 256 && !cached) cache.delete(cache.keys().next().value!);
      const result = searchFoods(db, query, null).catch((error: unknown) => {
        if (cache.get(key)?.result === result) cache.delete(key);
        throw error;
      });
      cache.set(key, { expiresAt: now + 20_000, result });
      return result;
    },
  };
}

export async function searchFoods(db: Db, query: Query, account: string | null) {
  const barcode = normalizeBarcode(query.q);
  if (barcode) {
    const result = await resolveBarcode(db, barcode, account, query.mine === '1');
    const cards = query.mine === '1' ? result.privateCards : result.selected ? [result.selected] : [];
    return { foods: cards.slice(0, query.limit).map(foodDto), next_cursor: null };
  }
  const { statement, term, scope, textSearch, cursor } = foodSearchQuery(query, account);
  let result: Match[];
  if (!textSearch) {
    result = await executeRows<Match>(db, statement);
  } else {
    // Keep an exact brand or product search free from unrelated fuzzy matches.
    // A fuzzy cursor continues within the same result set used for typo recovery.
    result = !cursor || cursor.tier < 4
      ? await executeRows<Match>(db, foodSearchQuery(query, account, true).statement)
      : [];
    if (!result.length && (!cursor || cursor.tier === 4)) {
      result = await db.transaction(async (tx) => {
        await tx.execute(sql`select set_config('pg_trgm.word_similarity_threshold', ${String(searchThreshold(term))}, true)`);
        return executeRows<Match>(tx, statement);
      });
    }
  }
  const rows = result.slice(0, query.limit);
  const last = rows.at(-1);
  const next_cursor = result.length > query.limit && last
    ? Buffer.from(JSON.stringify({ term, scope, tier: last.tier, points: last.points, preference: last.preference,
      label: last.label, id: last.id })).toString('base64url') : null;
  return { foods: rows.map(({ food }) => foodDto(food)), next_cursor };
}
