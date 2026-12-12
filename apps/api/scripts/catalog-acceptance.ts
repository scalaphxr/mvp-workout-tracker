import { gtinKey } from '@mvp/domain';
import { z } from 'zod';

const label = z.string().trim().min(1);
const query = label.max(100);
const macros = ['kcal', 'protein', 'fat', 'carbs'] as const;
const amount = z.number().nonnegative();
const panel = z.object({ kcal: amount, protein: amount, fat: amount, carbs: amount });

const productIdentity = z.object({
  barcode: label.refine((value) => gtinKey(value) !== null, 'Expected a checksummed GTIN'),
  query, name: label, brand: label, retailer: label, evidence: label, auditedOn: z.iso.date(),
});
const productLabel = z.union([
  productIdentity.extend({ per100g: panel, per100ml: z.never().optional() }),
  productIdentity.extend({ per100ml: panel, per100g: z.never().optional() }),
]).refine((product) => Object.hasOwn(product, 'per100g') !== Object.hasOwn(product, 'per100ml'),
  'Provide exactly one of per100g or per100ml');

export const CatalogAcceptanceFixture = z.object({
  products: z.array(productLabel),
  dishes: z.array(z.object({ query, evidence: label, variants: z.array(label).min(1) })),
});

type Product = z.infer<typeof CatalogAcceptanceFixture>['products'][number];
const fold = (text: string) => text.normalize('NFKC').toLowerCase().replaceAll('ё', 'е').trim().replace(/\s+/gu, ' ');

export interface AcceptanceFood {
  id: string;
  barcode: string | null;
  name: string;
  names?: { ru: string | null };
  brand: string | null;
  serving_unit: string;
  unknown_macros: readonly string[];
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
}

export interface AcceptanceLookup {
  /** One visible result page, without retrying with alternate queries. */
  search(query: string): Promise<readonly AcceptanceFood[]>;
  barcode(code: string): Promise<AcceptanceFood | null>;
}

function assertUnique(keys: readonly string[], label: string) {
  if (new Set(keys).size !== keys.length) throw new Error(`Duplicate ${label} in audited fixtures`);
}

function matchesName(expected: string, food: AcceptanceFood) {
  return [food.name, food.names?.ru].some((value) => value != null && fold(value) === fold(expected));
}

function audit(product: Product, food: AcceptanceFood) {
  const issues: string[] = [];
  if (!matchesName(product.name, food)) issues.push(`name: expected ${product.name}; got ${food.names?.ru ?? food.name}`);
  if (food.brand === null || fold(food.brand) !== fold(product.brand)) {
    issues.push(`brand: expected ${product.brand}; got ${food.brand}`);
  }
  const expected = product.per100g ?? product.per100ml;
  const unit = product.per100g ? 'g' : 'ml';
  const sameBasis = food.serving_unit === unit;
  if (!sameBasis) issues.push(`basis: expected per 100 ${unit}; got unit ${food.serving_unit}`);
  for (const key of macros) {
    if (food.unknown_macros.includes(key) || !Number.isFinite(food[key])) issues.push(`${key}: unknown`);
    else if (sameBasis && Math.abs(food[key] - expected[key]) > 1e-6) {
      issues.push(`${key}: expected ${expected[key]}; got ${food[key]}`);
    }
  }
  return issues;
}

/** E4 evaluation of an external fixture. Lookup errors abort rather than masquerading as misses. */
export async function evaluateCatalogAcceptance(input: unknown, lookup: AcceptanceLookup) {
  const fixture = CatalogAcceptanceFixture.parse(input);
  assertUnique(fixture.products.map(({ barcode }) => gtinKey(barcode)!), 'product GTIN');
  assertUnique(fixture.dishes.map(({ query }) => fold(query)), 'dish query');
  for (const dish of fixture.dishes) assertUnique(dish.variants.map(fold), `variant for ${dish.query}`);

  const products = [];
  for (const product of fixture.products) {
    const key = gtinKey(product.barcode);
    const search = (await lookup.search(product.query)).filter((food) => gtinKey(food.barcode ?? '') === key);
    const byBarcode = await lookup.barcode(product.barcode);
    const correctBarcode = byBarcode !== null && gtinKey(byBarcode.barcode ?? '') === key;
    const both = correctBarcode && search.some(({ id }) => id === byBarcode.id);
    const labelIssues = search.flatMap((food) => audit(product, food).map((issue) => `search ${food.id}: ${issue}`));
    if (byBarcode) {
      if (!correctBarcode) labelIssues.push(`barcode lookup returned a different GTIN: ${byBarcode.barcode}`);
      labelIssues.push(...audit(product, byBarcode).map((issue) => `barcode ${byBarcode.id}: ${issue}`));
    }
    products.push({ ...product, searchIds: search.map(({ id }) => id), barcodeId: byBarcode?.id ?? null, both, labelIssues });
  }

  const dishes = [];
  for (const dish of fixture.dishes) {
    const foods = await lookup.search(dish.query);
    // Each expected variant needs its own result, not a single card with multiple labels.
    const variants = dish.variants.map((name) => ({ name, ids: foods.filter((food) => matchesName(name, food)).map(({ id }) => id) }));
    const assigned = new Map<string, number>();
    function assign(index: number, seen: Set<string>): boolean {
      for (const id of variants[index]!.ids) {
        if (seen.has(id)) continue;
        seen.add(id);
        const previous = assigned.get(id);
        if (previous !== undefined && !assign(previous, seen)) continue;
        assigned.set(id, index);
        return true;
      }
      return false;
    }
    const found = variants.map((_, index) => assign(index, new Set())).every(Boolean);
    dishes.push({ ...dish, variants, found });
  }

  const productHits = products.filter(({ both }) => both).length;
  const dishHits = dishes.filter(({ found }) => found).length;
  const labelFailures = products.filter(({ labelIssues }) => labelIssues.length > 0).length;
  const retailers = new Set(products.map(({ retailer }) => fold(retailer))).size;
  const diagnostic = products.length < 100 || dishes.length < 30 || retailers < 2;
  const productThresholdMet = products.length > 0 && productHits * 100 >= 95 * products.length;
  const dishThresholdMet = dishes.length > 0 && dishHits === dishes.length;
  return {
    status: diagnostic ? 'diagnostic' : productThresholdMet && dishThresholdMet && labelFailures === 0 ? 'pass' : 'fail',
    minimum: { products: 100, dishes: 30, retailers: 2 }, retailers,
    productLookup: { hits: productHits, total: products.length, requiredPercent: 95, thresholdMet: productThresholdMet },
    productLabels: { failed: labelFailures },
    dishSearch: { hits: dishHits, total: dishes.length, requiredPercent: 100, thresholdMet: dishThresholdMet },
    products, dishes,
  } as const;
}
