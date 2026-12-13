import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

import { eq, foodImportRuns, foodMarketEvidence, foodServings, foods, inArray, or, sql, type Db } from '@mvp/db';
import { catalogSodiumMg, flatNutrients, gtinKey, hasCatalogName, isNonFoodTitle, nutritionAmounts, validateNutrients } from '@mvp/domain';
import { foodMacroKeys, nutrientKeys, type NutritionProfile } from '@mvp/schemas';

import type { FoodImport, ImportFood, ImportRow } from './food-sources';

type Row = typeof foods.$inferSelect;
const macroOrder = foodMacroKeys;
const optionalAmounts = ['fiber', 'sugar', 'saturated_fat', 'sodium_mg'] as const;
const properties = ['source_key', 'provider_id', 'provider_revision', 'quality', 'import_digest', 'verified',
  'barcode', 'barcode_raw', 'name', 'name_ru', 'name_en', 'aliases', 'brand', 'serving_unit', 'package_quantity', 'catalog_attributes', ...macroOrder,
  'fiber', 'sugar', 'saturated_fat', 'sodium_mg', 'micronutrients', 'nutrition_record'] as const;
const setUpdate = Object.fromEntries(properties.map((key) => [key, sql.raw('excluded.' + key)]));
const digest = ({ food, servings }: FoodImport) => createHash('sha256').update(JSON.stringify({ food, servings })).digest('hex');

export function blankReport() {
  return { scanned: 0, accepted: 0, added: 0, updated: 0, skipped: 0, rejected: 0, conflicting: 0, marketEvidence: 0,
    examples: [] as { reason: string; barcode: string | null; incoming: string; existing?: string; selected?: string }[] };
}
type Report = ReturnType<typeof blankReport>;

const codeKey = (food: ImportFood | Row) => food.barcode ? gtinKey(food.barcode) : null;
const byKey = (food: ImportFood | Row) => food.source + ':' + codeKey(food);
function precedence(a: ImportFood | Row, b: ImportFood | Row) {
  return Number(!!a.verified) - Number(!!b.verified) || a.quality - b.quality ||
    a.provider_revision - b.provider_revision;
}

function factsDiffer(a: ImportFood | Row, b: ImportFood | Row) {
  return a.serving_unit !== b.serving_unit || macroOrder.some((key) => {
    const first = a[key];
    const second = b[key];
    return first != null && second != null && Math.abs(first - second) > Math.max(0.1, Math.max(first, second) * 0.05);
  });
}

function recoverNutrition(prior: Row, incoming: ImportFood): ImportFood | null {
  if (prior.source_key !== incoming.source_key || prior.provider_revision > incoming.provider_revision ||
    !macroOrder.some((key) => prior[key] == null && incoming[key] != null)) return null;
  const known = [...macroOrder, ...optionalAmounts].some((key) => prior[key] != null) ||
    Object.keys(prior.micronutrients).length > 0;
  if (known && factsDiffer(prior, incoming)) return null;
  const combined = { ...incoming, quality: Math.max(prior.quality, incoming.quality),
    verified: prior.verified || !!incoming.verified,
    micronutrients: { ...incoming.micronutrients, ...prior.micronutrients } };
  for (const key of [...macroOrder, ...optionalAmounts]) combined[key] = prior[key] ?? incoming[key];
  combined.sodium_mg = catalogSodiumMg(combined.sodium_mg, combined.serving_unit ?? 'g');
  const macroLimit = combined.serving_unit === 'ml' ? 150 : combined.serving_unit === 'portion' ? 2000 : 105;
  return (combined.protein ?? 0) + (combined.fat ?? 0) + (combined.carbs ?? 0) <= macroLimit ? combined : null;
}

function safeProjection(food: ImportFood): ImportFood {
  const record = food.nutrition_record;
  const panel = record?.profiles.as_sold;
  const input = flatNutrients(food);
  const { values, issues } = validateNutrients(input, panel?.normalized === null ? null : food.serving_unit ?? 'g', panel?.issues);
  const keysRemoved = foodMacroKeys.filter((key) => input[key] !== undefined && values[key] === undefined).length;
  const safe = { ...food, ...nutritionAmounts(values), quality: food.quality - keysRemoved };
  if (!record || !panel) return safe;
  const origins = Object.fromEntries(nutrientKeys.map((key) => [key, values[key] !== undefined && values[key] === panel.values[key]
    ? panel.origins[key] : 'unknown'])) as NutritionProfile['origins'];
  return { ...safe, nutrition_record: { ...record, profiles: { ...record.profiles,
    as_sold: { ...panel, values, origins, issues, state: issues.length ? 'review' : panel.state } } } };
}

function sanitizeImport(food: ImportFood): ImportFood {
  // Catalog copies can come from older snapshots and bypass the original provider mapper.
  const servingUnit = food.serving_unit ?? 'g';
  let sodium = food.sodium_mg;
  if (food.source_key === 'usda:1914089' && food.barcode === '0857898004265' && servingUnit === 'g' && sodium === 324000) {
    sodium = 324;
  } else if (food.source_key === 'off:0021130081486' && food.provider_revision === 1740272627 &&
    servingUnit === 'g' && sodium === 0.207) {
    sodium = 441 / 213 * 100;
  }
  const safe = { ...food, sodium_mg: catalogSodiumMg(sodium, servingUnit) };
  if (food.source_key === 'off:0008077102214' && food.provider_revision === 1767271241 &&
    servingUnit === 'g' && food.kcal === 261.52) {
    return { ...safe, kcal: null, quality: Math.min(food.quality, 3),
      package_quantity: food.package_quantity === 26 ? null : food.package_quantity };
  }
  return safe;
}

export async function writeFoodBatch(db: Db, batch: FoodImport[], report: Report, options: {
  dryRun?: boolean; runId?: string; finished?: boolean; cursor?: number;
} = {}) {
  await db.transaction(async (tx) => {
    if (!options.dryRun) await tx.execute(sql`select pg_advisory_xact_lock(739281)`);
    if (options.runId && !options.dryRun) {
      const [checkpoint] = await tx.select().from(foodImportRuns).where(eq(foodImportRuns.id, options.runId));
      if (checkpoint?.finished || (checkpoint?.consumed ?? 0) !== options.cursor) {
        throw new Error('Another process advanced this import. Resume the same command.');
      }
    }
    const keys = batch.map(({ food }) => food.source_key);
    const barcodes = batch.flatMap(({ food }) => codeKey(food) ? [codeKey(food)!] : []);
    const existing = batch.length ? await tx.select().from(foods).where(sql`${foods.source} <> 'user' and
      ${or(inArray(foods.source_key, keys), inArray(foods.gtin_key, barcodes))}`) : [];
    const ids = new Map(existing.map((row) => [row.source_key, row]));
    const codes = new Map(existing.filter((row) => codeKey(row)).map((row) => [byKey(row), row]));
    const seenKeys = new Set<string>();
    const seenRows = new Set<string>();
    const seenCodes = new Map<string, ImportFood>();
    const seenGlobal = new Map<string, (ImportFood | Row)[]>();
    const observations = new Map(batch.flatMap(({ food, markets }) => food.source === 'off' && food.barcode
      ? (markets ?? []).map(({ country, snapshot }) => {
        const barcode = food.barcode!;
        return [JSON.stringify([barcode, country, snapshot]), { barcode, country, snapshot, source: 'off_country' as const }] as const;
      }) : []));
    for (const row of existing) {
      const key = codeKey(row);
      if (key) (seenGlobal.get(key) ?? seenGlobal.set(key, []).get(key)!).push(row);
    }

    function conflict(reason: string, food: ImportFood, prior?: ImportFood | Row, selected?: ImportFood | Row) {
      report.conflicting++;
      if (report.examples.length < 20) report.examples.push({
        reason, barcode: food.barcode ?? null, incoming: food.source_key,
        existing: prior?.source_key ?? undefined, selected: selected?.source_key ?? undefined,
      });
    }

    const changes: { food: ImportFood & { id: string }; servings: FoodImport['servings']; changedBasis: boolean }[] = [];
    const metadata: { id: string; aliases: string | null; packageQuantity: number | null }[] = [];
    for (const input of [...batch].sort((a, b) => precedence(b.food, a.food) || a.food.source_key.localeCompare(b.food.source_key))) {
      const { food: candidate, servings } = input;
      let food = safeProjection(sanitizeImport(candidate));
      const key = codeKey(food);
      const duplicates = key ? seenCodes.get(byKey(food)) : undefined;
      if (seenKeys.has(food.source_key) || duplicates) {
        if (duplicates && factsDiffer(food, duplicates)) conflict('provider_gtin', food, duplicates, duplicates);
        report.skipped++;
        continue;
      }
      seenKeys.add(food.source_key);
      if (key) seenCodes.set(byKey(food), food);

      const byId = ids.get(food.source_key);
      const byCode = key ? codes.get(byKey(food)) : undefined;
      if (byId && byCode && byId.id !== byCode.id) {
        conflict('provider_identity', food, byCode, byCode);
        report.skipped++;
        continue;
      }
      const prior = byId ?? byCode;
      if (prior && seenRows.has(prior.id)) {
        conflict('provider_identity', food, prior);
        report.skipped++;
        continue;
      }
      if (prior) seenRows.add(prior.id);
      if (prior?.nutrition_record && !food.nutrition_record && prior.source_key === food.source_key &&
        prior.provider_revision === food.provider_revision && prior.serving_unit === food.serving_unit) {
        food = safeProjection({ ...food, nutrition_record: prior.nutrition_record });
      }
      const recovered = prior ? recoverNutrition(prior, food) : null;
      if (recovered) food = safeProjection(recovered);
      if (prior && prior.serving_unit === food.serving_unit && food.package_quantity == null && prior.package_quantity != null &&
        !food.catalog_attributes?.net_content) {
        food = { ...food, package_quantity: prior.package_quantity };
      }
      if (prior && prior.source_key === food.source_key) {
        // JSONB reorders keys and drops undefined. Keep the input order for the digest
        // when verified attributes are equivalent, but never overwrite different evidence.
        const preserveEvidence = prior.catalog_attributes?.evidence_url && prior.verified &&
          (!food.catalog_attributes || !isDeepStrictEqual(prior.catalog_attributes, JSON.parse(JSON.stringify(food.catalog_attributes))));
        food = { ...food, barcode_raw: food.barcode_raw ?? prior.barcode_raw,
          catalog_attributes: preserveEvidence ? prior.catalog_attributes : food.catalog_attributes ?? prior.catalog_attributes };
        if (prior.name_ru && !food.name_ru) {
          const aliases = food.aliases && !` ${prior.aliases} `.includes(` ${food.aliases} `)
            ? [prior.aliases, food.aliases].filter(Boolean).join(' ').slice(0, 1000) : prior.aliases;
          food = { ...food, name: prior.name, name_ru: prior.name_ru, aliases };
        }
      }
      const import_digest = digest({ ...input, food });
      const lostVerifiedFacts = prior?.verified && optionalAmounts
        .some((key) => prior[key] != null && food[key] == null) ||
        prior?.verified && Object.keys(prior.micronutrients).some((key) => !Object.hasOwn(food.micronutrients ?? {}, key));
      const currentEvidence = prior && prior.source_key === food.source_key && prior.provider_revision <= food.provider_revision &&
        !!food.nutrition_record && (!prior.nutrition_record ||
          food.nutrition_record.profiles.as_sold.issues.some((issue) => issue.severity === 'excluded'));
      const excludedPrior = currentEvidence && food.nutrition_record?.profiles.as_sold.issues.some((issue) =>
        issue.severity === 'excluded' && issue.nutrients.some((key) => flatNutrients(prior)[key] !== undefined));
      const retain = prior && !recovered && !excludedPrior && (precedence(food, prior) < 0 ||
        macroOrder.filter((key) => prior[key] != null).length > macroOrder.filter((key) => food[key] != null).length ||
        (food.source_key === prior.source_key && food.provider_revision <= prior.provider_revision &&
          prior.serving_unit !== 'portion' && food.serving_unit === 'portion') ||
        (food.source_key !== prior.source_key && precedence(food, prior) === 0 && food.source_key > (prior.source_key ?? '')) ||
        (prior.serving_unit === food.serving_unit && (lostVerifiedFacts ||
          macroOrder.some((key) => prior[key] != null && food[key] == null))));
      const choice = retain ? prior : food;
      if (prior && factsDiffer(food, prior)) conflict('provider_facts', food, prior, choice);
      for (const other of (key && seenGlobal.get(key)) || []) {
        if (other.source !== food.source && factsDiffer(choice, other)) {
          conflict('cross_source_facts', food, other, precedence(choice, other) > 0 ||
            (precedence(choice, other) === 0 && choice.source === 'usda') ? choice : other);
        }
        if (other.source !== food.source && choice.serving_unit === other.serving_unit && choice.package_quantity != null &&
          other.package_quantity != null && Math.abs(choice.package_quantity - other.package_quantity) > Math.max(1, other.package_quantity * 0.03)) {
          conflict('cross_source_package', food, other);
        }
        if (input.markets && other.source !== food.source) {
          if (food.brand && other.brand && food.brand.toLowerCase() !== other.brand.toLowerCase()) {
            conflict('cross_source_brand', food, other);
          }
          if (food.name.toLowerCase() !== other.name.toLowerCase()) conflict('cross_source_label', food, other);
        }
      }
      if (key) {
        const bucket = seenGlobal.get(key) ?? [];
        seenGlobal.set(key, [...bucket.filter((item) => item.source !== food.source), choice]);
      }
      if (retain) {
        const aliases = input.markets && prior.source_key === food.source_key && food.aliases &&
          !prior.aliases.includes(food.aliases)
          ? [prior.aliases, food.aliases].filter(Boolean).join(' ').slice(0, 1000) : prior.aliases;
        const packageQuantity = prior.serving_unit === food.serving_unit && prior.package_quantity == null
          ? food.package_quantity ?? null : null;
        if (aliases !== prior.aliases || packageQuantity !== null) {
          report.updated++;
          metadata.push({ id: prior.id, aliases: aliases !== prior.aliases ? aliases : null, packageQuantity });
          continue;
        }
      }
      if (retain || prior?.import_digest === import_digest) {
        report.skipped++;
        continue;
      }
      if (prior) report.updated++;
      else report.added++;
      changes.push({ food: { ...food, id: prior?.id ?? randomUUID(), import_digest }, servings,
        changedBasis: !!prior && prior.serving_unit !== food.serving_unit });
    }

    if (options.dryRun) {
      report.marketEvidence = (report.marketEvidence ?? 0) + observations.size;
      return;
    }
    if (metadata.length) {
      await tx.execute(sql`
        update foods set aliases = coalesce(incoming.aliases, foods.aliases),
          package_quantity = coalesce(incoming.package_quantity, foods.package_quantity)
        from (values ${sql.join(metadata.map(({ id, aliases, packageQuantity }) =>
          sql`(${id}::uuid, ${aliases}::text, ${packageQuantity}::numeric)`), sql`,`)}) as incoming(id, aliases, package_quantity)
        where foods.id = incoming.id
      `);
    }
    if (changes.length) {
      await tx.insert(foods).values(changes.map(({ food }) => food)).onConflictDoUpdate({
        target: foods.id, set: { ...setUpdate, updated_at: sql`now()` },
      });
      const newBasis = changes.filter(({ changedBasis }) => changedBasis).map(({ food }) => food.id);
      if (newBasis.length) await tx.delete(foodServings).where(inArray(foodServings.food_id, newBasis));
      await tx.update(foodServings).set({ is_default: false })
        .where(inArray(foodServings.food_id, changes.map(({ food }) => food.id)));
      const portions = changes.flatMap(({ food, servings }) => {
        const unit = food.serving_unit;
        const label = unit === 'ml' ? '100 мл' : unit === 'g' ? '100 г'
          : food.nutrition_record?.profiles.as_sold.reference.basis === 'package' ? '1 упаковка' : '1 порция';
        const rows = new Map<string, FoodImport['servings'][number] & { is_default: boolean }>(
          [[label, { label, grams: unit === 'portion' ? 1 : 100, is_default: true }]]);
        for (const item of servings) {
          if (!rows.has(item.label)) rows.set(item.label, { ...item, is_default: false });
        }
        return [...rows.values()].map((item) => ({ ...item, food_id: food.id }));
      });
      for (let offset = 0; offset < portions.length; offset += 1000) {
        await tx.insert(foodServings).values(portions.slice(offset, offset + 1000)).onConflictDoUpdate({
          target: [foodServings.food_id, foodServings.label],
          set: { grams: sql`excluded.grams`, is_default: sql`excluded.is_default`,
            conversion: sql`coalesce(excluded.conversion, food_servings.conversion)` },
        });
      }
    }
    if (observations.size) {
      const rows = await tx.insert(foodMarketEvidence).values([...observations.values()]).onConflictDoNothing()
        .returning({ barcode: foodMarketEvidence.barcode });
      report.marketEvidence = (report.marketEvidence ?? 0) + rows.length;
    }
    if (options.runId) {
      const checkpoint = { consumed: report.scanned, report, finished: !!options.finished };
      await tx.insert(foodImportRuns).values({ id: options.runId, ...checkpoint }).onConflictDoUpdate({
        target: foodImportRuns.id, set: checkpoint,
      });
    }
  });
}

export async function importFoodRows(db: Db, input: AsyncIterable<ImportRow>, options: {
  dryRun?: boolean; runId?: string; limit?: number; batchSize?: number;
} = {}) {
  const { dryRun, runId, limit = Infinity, batchSize = 250 } = options;
  const [checkpoint] = runId && !dryRun ? await db.select().from(foodImportRuns).where(eq(foodImportRuns.id, runId)) : [];
  const report: Report = checkpoint ? checkpoint.report as Report : blankReport();
  if (checkpoint?.finished) return report;
  const consumed = checkpoint?.consumed ?? 0;
  let cursor = consumed;
  let index = 0;
  const batch: FoodImport[] = [];
  for await (const row of input) {
    if (++index <= consumed) continue;
    if (report.accepted >= limit) break;
    report.scanned++;
    if (row === 'skipped') report.skipped++;
    else if (row === 'rejected' || !hasCatalogName(row.food.name) ||
      (macroOrder.every((key) => row.food[key] == null) && isNonFoodTitle(row.food.name))) report.rejected++;
    else { report.accepted++; batch.push(row); }
    if (report.scanned % batchSize === 0) {
      await writeFoodBatch(db, batch.splice(0), report, { dryRun, runId, cursor });
      cursor = report.scanned;
    }
  }
  await writeFoodBatch(db, batch, report, { dryRun, runId, cursor, finished: true });
  return report;
}
