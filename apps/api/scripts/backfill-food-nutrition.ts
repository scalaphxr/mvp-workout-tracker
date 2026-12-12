import { parseArgs } from 'node:util';

import { createDb, executeRows, foods, sql, type Db } from '@mvp/db';
import { catalogText, flatNutrients, foodPackageQuantity, gtinKey, hasCatalogName, isNonFoodTitle, mapOpenFoodFacts,
  normalizeBarcode, nutrientUnit, nutritionAmounts, nutritionHttps, nutritionProfile, referenceFor, restrictedRetailCode } from '@mvp/domain';
import { foodMacroKeys, micronutrientKeys, nutrientKeys, type NutrientKey, type NutritionObservation,
  type NutritionRecord } from '@mvp/schemas';
import { z } from 'zod';

import { foodNutrition } from '../src/food-search';
import { readCisFoodRows } from './cis-food-source';
import { readUsda } from './food-sources';
import { planReviewedLabel, reviewedLabelSourceKeys } from './reviewed-label-backfill';

type Food = typeof foods.$inferSelect;
type NutrientSource = { type: 'cis' | 'usda' | 'catalog' | 'recipe'; record: NutritionRecord };
type Update = ReturnType<typeof updateFood>;

const nutrientArchiveRow = z.object({
  gtin14: z.string(), barcode: z.string(), name: z.string(), brand: z.string(), packaging_quantity: z.string(),
  serving_size: z.string(), basis: z.string(), nutrition_status: z.string(), nutrition_url: z.string(),
  identity_url: z.string(), source_updated: z.string(), category_tags: z.string(), nutrients_json: z.record(z.string(), z.unknown()),
});
type ArchiveRow = z.infer<typeof nutrientArchiveRow>;
const atwaterSource = 'https://fdc.nal.usda.gov/Foundation_Foods_Documentation/';
const comparisonKeys = [...foodMacroKeys, 'sugar', 'fiber', 'saturated_fat', 'sodium_mg'] as const;
const pageSize = 700;
const publicProduct = sql`source <> 'user'`;

function usableKey(barcode: string | null) {
  const code = barcode && normalizeBarcode(barcode);
  return code && !restrictedRetailCode(code) && !/^000\d{5}$/.test(code) ? gtinKey(code) : null;
}

function nameKey(title: string | null) {
  return catalogText(title, 200).replace(/&quot;|&laquo;|&raquo;|&nbsp;|&#34;/giu, ' ')
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:кг|мл|г|л|kg|ml|g|l)(?![\p{L}\p{N}])/giu, '')
    .toLowerCase().replaceAll('ё', 'е').replace(/[^\p{L}\p{N}]/gu, '');
}

function sameIdentity(row: Food, names: (string | null)[], brand: string | null) {
  const leftBrand = nameKey(row.brand);
  const rightBrand = nameKey(brand);
  if (leftBrand && rightBrand && leftBrand !== rightBrand) return false;
  const withoutBrand = (value: string | null, key: string) => {
    const name = nameKey(value);
    return key && name.startsWith(key) ? name.slice(key.length) : name;
  };
  const left = [row.name, row.name_ru, row.name_en, row.catalog_attributes?.original_name ?? null]
    .map((name) => withoutBrand(name, leftBrand || rightBrand));
  return names.some((name) => {
    const key = withoutBrand(name, rightBrand || leftBrand);
    return key.length >= 3 && left.includes(key);
  });
}

function hasConflict(base: NutritionRecord['profiles']['as_sold'], donor: NutritionRecord['profiles']['as_sold']) {
  return comparisonKeys.some((key) => {
    const left = base.values[key];
    const right = donor.values[key];
    const allowance = key === 'kcal' ? 8 : key === 'sodium_mg' ? 15 : 0.6;
    return left !== undefined && right !== undefined && Math.abs(left - right) > Math.max(allowance, Math.max(left, right) * 0.08);
  });
}

function blockedValues(record: NutritionRecord) {
  return new Set(record.profiles.as_sold.issues.filter(({ severity }) => severity === 'excluded').flatMap(({ nutrients }) => nutrients));
}

function archiveSource(row: Food, input: ArchiveRow): NutrientSource | undefined {
  if (input.nutrition_status === 'needs_review' || !input.basis || !sameIdentity(row, [input.name], input.brand)) return;
  const product = {
    product_name: input.name, brands: input.brand, quantity: input.packaging_quantity, serving_size: input.serving_size,
    last_modified_t: (Date.parse(input.source_updated) || 0) / 1000,
    categories_tags: input.category_tags.split(','), nutriments: input.nutrients_json,
  };
  const mass = foodPackageQuantity(product, 'g');
  const volume = foodPackageQuantity(product, 'ml');
  const servingQuantity = input.serving_size.match(/\(([^()]*)\)$/u)?.[1] ?? input.serving_size;
  const servingMass = foodPackageQuantity({ quantity: servingQuantity }, 'g');
  const servingVolume = foodPackageQuantity({ quantity: servingQuantity }, 'ml');
  const base = foodNutrition(row).profiles.as_sold;
  const grams = Boolean(mass || servingMass);
  const milliliters = Boolean(volume || servingVolume);
  if (input.basis !== '100_g' && grams && milliliters) return;
  const sourceUnit = input.basis === '100_g' || grams ? 'g' : milliliters ? 'ml' : undefined;
  // The TSV's _100g field can denote either grams or millilitres. Only a documented
  // basis for this product can resolve it. A legacy default of "g" does not suffice.
  const knownUnit = base.normalized?.unit;
  const established = knownUnit !== 'portion' && !!knownUnit &&
    base.reference.unit === knownUnit && Object.keys(base.values).length > 0 ? knownUnit : undefined;
  const unit = sourceUnit ?? established;
  if (!unit || established && unit !== established) return;
  if (row.catalog_attributes?.net_content && sourceUnit && input.basis !== '100_g' &&
      row.catalog_attributes.net_content.unit !== sourceUnit) return;
  const mapped = mapOpenFoodFacts({ ...product, nutrition_data_per: unit === 'g' ? '100g' : '100ml' }, input.barcode, true);
  const sourceUrl = nutritionHttps(input.nutrition_url) ?? nutritionHttps(input.identity_url);
  if (!mapped || !sourceUrl) return;
  return { type: 'cis', record: { ...mapped.food.nutrition_record, source_url: sourceUrl } };
}

function updateFood(row: Food, candidates: NutrientSource[]) {
  const before = foodNutrition(row);
  const base = before.profiles.as_sold;
  const excluded = blockedValues(before);
  const existing = { ...base.values };
  const stored = flatNutrients(row);
  if (nutrientKeys.some((key) => stored[key] !== undefined && stored[key] !== existing[key])) return null;
  const values = { ...base.values };
  const origins = { ...base.origins };
  const observations: NutritionObservation[] = [];
  const methods: Partial<Record<NutrientKey, NutrientSource['type'] | 'estimated'>> = {};
  const seenDonorValues = new Map<NutrientKey, number>();
  const disputed = new Set<NutrientKey>();
  let unit = base.normalized?.unit;
  if (unit === 'portion' && row.source !== 'recipe') unit = undefined;
  if (!row.nutrition_record && !Object.keys(existing).length) unit = undefined;

  const qualified = candidates.filter(({ record }) => {
    const donor = record.profiles.as_sold;
    return record.source_url && !!donor.normalized && (donor.normalized.unit !== 'portion' || row.source === 'recipe') &&
      Object.keys(donor.values).length > 0 && !hasConflict(base, donor);
  });
  if (!unit && !Object.keys(existing).length) {
    const units = new Set(qualified.map(({ record }) => record.profiles.as_sold.normalized!.unit));
    const only = [...units][0];
    if (units.size === 1 && (only === 'g' || only === 'ml')) unit = only;
  }
  if (!unit) return null;

  const matchingBasis = qualified.filter(({ record }) => record.profiles.as_sold.normalized!.unit === unit);
  const sameBasis = matchingBasis.some(({ record }, index) => matchingBasis.slice(index + 1)
    .some((other) => hasConflict(record.profiles.as_sold, other.record.profiles.as_sold))) ? [] : matchingBasis;
  for (const { record } of sameBasis) {
    for (const key of nutrientKeys) {
      const value = record.profiles.as_sold.values[key];
      if (value === undefined) continue;
      const previous = seenDonorValues.get(key);
      if (previous !== undefined && Math.abs(value - previous) > Math.max(1e-8, Math.max(value, previous) * 0.1)) disputed.add(key);
      else seenDonorValues.set(key, value);
    }
  }

  for (const { type, record } of sameBasis) {
    const donor = record.profiles.as_sold;
    for (const key of nutrientKeys) {
      const value = donor.values[key];
      if (value === undefined || values[key] !== undefined || excluded.has(key) || disputed.has(key)) continue;
      if (donor.issues.some((issue) => issue.nutrients.includes(key) && issue.code === 'energy_mismatch')) continue;
      values[key] = value;
      origins[key] = donor.origins[key] === 'estimated' ? 'estimated' : 'reference_based';
      methods[key] = type;
      const reference = referenceFor(unit);
      const originalSource = donor.observations.find((entry) => entry.nutrient === key && entry.value === value &&
        entry.reference.unit === unit && entry.reference.amount === reference.amount && entry.source_url)?.source_url;
      observations.push({ field: `backfill.${type}`, value, nutrient: key, unit: nutrientUnit(key),
        reference, source_url: originalSource ?? record.source_url! });
    }
  }

  const { protein, fat, carbs, fiber } = values;
  const possibleNonstandardEnergy = /alcohol|polyols?|erythritol|xylitol|sorbitol|maltitol|isomalt|\b(?:beer|wine|whisky|whiskey|vodka|cider|liqueur|gin|rum)\b|эритрит|ксилит|сорбит|мальтит|алкогол|пиво|сидр|водка|лик[её]р|виски|вин[оа]\b/iu
    .test([row.name, before.label.ingredients, ...base.observations.map(({ field }) => field)].join(' '));
  if (values.kcal === undefined && !excluded.has('kcal') && !disputed.has('kcal') && !possibleNonstandardEnergy &&
      unit !== 'portion' && row.nutrition_record && !base.issues.some(({ code }) => code === 'source_warning') &&
      protein !== undefined && fat !== undefined && carbs !== undefined && (fiber ?? 0) <= 5 && protein + fat + carbs > 0) {
    values.kcal = Math.round((4 * protein + 9 * fat + 4 * carbs) * 10) / 10;
    origins.kcal = 'estimated';
    methods.kcal = 'estimated';
    observations.push({ field: 'computed.atwater_4_9_4', value: values.kcal, nutrient: 'kcal', unit: 'kcal',
      reference: referenceFor(unit), source_url: atwaterSource });
  }

  if (!observations.length) return null;
  const issues = base.issues.filter(({ code }) => code !== 'missing_core' && (code !== 'basis_unavailable' || unit === 'portion'));
  const reference = base.normalized?.unit === unit && row.nutrition_record ? base.reference : referenceFor(unit);
  const panel = nutritionProfile(reference, unit, values, base.observations, origins, issues);
  if (nutrientKeys.some((key) => existing[key] !== undefined && panel.values[key] !== existing[key])) return null;
  const added = nutrientKeys.filter((key) => existing[key] === undefined && panel.values[key] !== undefined);
  if (!added.length) return null;
  panel.observations = [...base.observations, ...observations.filter(({ nutrient }) => nutrient && added.includes(nutrient))];
  const record = { ...before, profiles: { ...before.profiles, as_sold: panel } };
  return { id: row.id, serving_unit: unit, ...nutritionAmounts(panel.values), before, record, added, methods,
    hidden: row.catalog_hidden, becameComplete: !foodMacroKeys.every((key) => existing[key] !== undefined) &&
      foodMacroKeys.every((key) => panel.values[key] !== undefined) };
}

function recipeSource(food: Food, references: ReadonlyMap<string, NutrientSource>): NutrientSource | undefined {
  const recipe = food.nutrition_record;
  const panel = recipe?.profiles.as_sold;
  if (!recipe || panel?.normalized?.unit !== 'portion' || !panel.observations.length) return;
  const ingredients = panel.observations.filter(({ field }) => !field.startsWith('backfill.')).map((observation) => {
    const id = /^https:\/\/fdc\.nal\.usda\.gov\/food-details\/(\d+)\/nutrients$/u.exec(observation.source_url ?? '')?.[1];
    const reference = id ? references.get(id)?.record.profiles.as_sold : undefined;
    return observation.unit === 'g' && typeof observation.value === 'number' && observation.value > 0 &&
      reference?.normalized?.unit === 'g' ? { grams: observation.value, nutrients: reference.values } : null;
  });
  if (!ingredients.length || ingredients.some((ingredient) => ingredient === null)) return;
  const values = Object.fromEntries(micronutrientKeys.flatMap((key) => ingredients.every((ingredient) => ingredient?.nutrients[key] !== undefined)
    ? [[key, ingredients.reduce((sum, ingredient) => sum + ingredient!.grams * ingredient!.nutrients[key]! / 100, 0)]] : []));
  const as_sold = nutritionProfile(referenceFor('portion'), 'portion', values, [], 'reference_based');
  return { type: 'recipe', record: { ...recipe, profiles: { as_sold } } };
}

async function writeBatch(tx: Db, updates: NonNullable<Update>[]) {
  if (!updates.length) return;
  const data = updates.map(({ added: _added, methods: _methods, hidden: _hidden, becameComplete: _complete, ...row }) => row);
  await tx.execute(sql`
    with planned as materialized (
      select * from jsonb_to_recordset(${JSON.stringify(data)}::jsonb) n(id uuid, serving_unit text,
        kcal numeric, protein numeric, fat numeric, carbs numeric, fiber numeric, sugar numeric, saturated_fat numeric,
        sodium_mg numeric, micronutrients jsonb, before jsonb, record jsonb)
    ), archived as (
      insert into food_nutrition_history(food_id, nutrition_record)
      select n.id, n.before from planned n join foods f on f.id=n.id where f.nutrition_record is null
    )
    update foods f set serving_unit = n.serving_unit,
      package_quantity = case when f.serving_unit = n.serving_unit then f.package_quantity else null end,
      kcal=n.kcal, protein=n.protein, fat=n.fat, carbs=n.carbs, fiber=n.fiber, sugar=n.sugar, saturated_fat=n.saturated_fat,
      sodium_mg=n.sodium_mg, micronutrients=n.micronutrients, nutrition_record=n.record, updated_at=now()
    from planned n where f.id=n.id
  `);
}

async function reviewedLabelRun(tx: Db, apply: boolean) {
  if (apply) await tx.execute(sql`select pg_advisory_xact_lock(739281)`);
  else await tx.execute(sql`set transaction read only`);
  const keys = sql.join(reviewedLabelSourceKeys.map(key => sql`${key}`), sql`, `);
  const rows = await executeRows<{ food: Food }>(tx, sql`
    select to_jsonb(f) as food from foods f where f.source = 'off' and f.source_key in (${keys})
    order by f.source_key ${apply ? sql`for update` : sql``}`);
  const updates: NonNullable<Update>[] = [];
  const skipped: { gtin: string | null; reason: string }[] = [];
  const changes = rows.flatMap(({ food }) => {
    const plan = planReviewedLabel(food);
    if (!plan.update) {
      skipped.push({ gtin: food.gtin_key, reason: plan.reason });
      return [];
    }
    const update = plan.update;
    updates.push({ ...update, methods: {} });
    return [{ gtin: food.gtin_key, hidden: update.hidden, unit: update.serving_unit, amount: 100,
      fields: Object.fromEntries(update.added.map(key => [key, { before: null, after: update.record.profiles.as_sold.values[key] }])),
      becameComplete: update.becameComplete }];
  });
  if (apply) await writeBatch(tx, updates);
  const found = new Set(rows.map(({ food }) => food.source_key));
  return { mode: apply ? 'apply-reviewed-labels' : 'preview-reviewed-labels', manifestSize: reviewedLabelSourceKeys.length,
    matchedSourceKeys: rows.length, missingSourceKeys: reviewedLabelSourceKeys.filter(key => !found.has(key)),
    changed: changes.length, changes, skipped };
}

// From apps/api, point DATABASE_URL at an exclusive disposable local copy. Preview with
// `pnpm exec tsx scripts/backfill-food-nutrition.ts --reviewed-labels`; add --apply, then preview again.
// This mode never invokes archive/catalog donors or the estimated-energy path.
const { values } = parseArgs({ options: {
  archive: { type: 'string' }, sr: { type: 'string' }, apply: { type: 'boolean' }, 'reviewed-labels': { type: 'boolean' },
} });
const url = process.env.DATABASE_URL;
if (!url) throw new Error('Set DATABASE_URL explicitly');
if (values['reviewed-labels']) {
  if (values.archive || values.sr) throw new Error('--reviewed-labels cannot be combined with archive/reference enrichment');
  if (values.apply && !url.startsWith('pglite://')) throw new Error('Reviewed-label apply requires an exclusive disposable local PGlite copy');
} else if (!values.archive || !values.sr) throw new Error('Pass --archive (CIS ZIP) and --sr (USDA SR Legacy JSON)');

const archive = new Map<string, ArchiveRow>();
if (values.archive) for await (const input of readCisFoodRows(values.archive)) {
  const row = nutrientArchiveRow.parse(input);
  const key = usableKey(row.barcode);
  if (key && key === row.gtin14) archive.set(key, row);
}
const usda = new Map<string, NutrientSource>();
if (values.sr) for await (const input of readUsda(values.sr)) {
  if (typeof input === 'string') continue;
  const { provider_id, nutrition_record } = input.food;
  if (provider_id && nutrition_record) usda.set(provider_id, { type: 'usda', record: nutrition_record });
}

const handle = await createDb(url);
try {
  const report = await handle.db.transaction(async (tx) => {
    if (values['reviewed-labels']) return reviewedLabelRun(tx, !!values.apply);
    if (values.apply) await tx.execute(sql`select pg_advisory_xact_lock(739281)`);
    const pairs = await executeRows<{ food: Food }>(tx, sql`
      with candidates as (select gtin_key from foods where source not in ('user', 'recipe') and gtin_key is not null
        group by gtin_key having count(*) > 1)
      select to_jsonb(f) as food from foods f join candidates using(gtin_key)
      where f.source not in ('user', 'recipe')
        and (num_nonnulls(f.kcal,f.protein,f.fat,f.carbs) > 0 or f.micronutrients <> '{}'::jsonb)
    `);
    const donors = new Map<string, Food[]>();
    for (const { food } of pairs) if (food.gtin_key) {
      const group = donors.get(food.gtin_key) ?? [];
      group.push(food);
      donors.set(food.gtin_key, group);
    }

    const report = { mode: values.apply ? 'apply' : 'preview', scanned: 0, productsChanged: 0, visibleChanged: 0,
      newlyComplete: 0, visibleNewlyComplete: 0, microValues: 0, byMethod: {} as Record<string, number>,
      byNutrient: {} as Record<string, number> };
    let cursor: string | undefined;
    while (true) {
      const page: { food: Food }[] = await executeRows(tx, sql`
        select to_jsonb(f) as food from foods f where ${publicProduct}
          ${cursor ? sql`and f.id > ${cursor}::uuid` : sql``} order by f.id limit ${pageSize}
      `);
      if (!page.length) break;
      cursor = page.at(-1)!.food.id;
      report.scanned += page.length;
      const updates: NonNullable<Update>[] = [];
      for (const { food } of page) {
        if (!hasCatalogName(food.name) || isNonFoodTitle(food.name)) continue;
        const key = usableKey(food.barcode);
        const row = key ? archive.get(key) : undefined;
        const source = row && archiveSource(food, row);
        const reference = food.source === 'usda' && food.provider_id ? usda.get(food.provider_id) : undefined;
        const recipe = food.source === 'recipe' ? recipeSource(food, usda) : undefined;
        const candidates: NutrientSource[] = [];
        if (reference) candidates.push(reference);
        if (source) candidates.push(source);
        if (recipe) candidates.push(recipe);
        if (key) for (const candidate of donors.get(key) ?? []) {
          if (candidate.id === food.id || !sameIdentity(food, [candidate.name, candidate.name_ru, candidate.name_en,
            candidate.catalog_attributes?.original_name ?? null], candidate.brand)) continue;
          candidates.push({ type: 'catalog', record: foodNutrition(candidate) });
        }
        const update = updateFood(food, candidates);
        if (!update) continue;
        updates.push(update);
        report.productsChanged++;
        if (!update.hidden) report.visibleChanged++;
        if (update.becameComplete) {
          report.newlyComplete++;
          if (!update.hidden) report.visibleNewlyComplete++;
        }
        for (const key of update.added) {
          const method = update.methods[key]!;
          report.byMethod[method] = (report.byMethod[method] ?? 0) + 1;
          report.byNutrient[key] = (report.byNutrient[key] ?? 0) + 1;
          if ((micronutrientKeys as readonly NutrientKey[]).includes(key)) report.microValues++;
        }
      }
      if (values.apply) await writeBatch(tx, updates);
    }
    return report;
  });
  console.log(JSON.stringify(report, null, 2));
} finally {
  await handle.close();
}
