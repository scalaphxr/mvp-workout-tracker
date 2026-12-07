import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';

import type { foods } from '@mvp/db';
import { catalogText, convertNutrient, convertNutritionQuantity, documentedDensity, foodMeasure, foodNetContent, foodSearchAliases, hasCatalogName, mapOpenFoodFacts,
  normalizeBarcode, nutrientUnit, numericNutrient, nutritionAmounts, nutritionHttps, nutritionProfile, referenceFor, restrictedRetailCode,
  sourceObservation, type NutrientValues } from '@mvp/domain';
import { foodMacroKeys, type NutrientKey, type NutrientOrigin, type NutritionIssue, type NutritionObservation,
  type NutritionRecord, type NutritionReference, type ServingConversion } from '@mvp/schemas';
import streamJson from 'stream-json';
import pick from 'stream-json/filters/Pick.js';
import streamArray from 'stream-json/streamers/StreamArray.js';
import { marketTags, regionalNames } from './food-markets';

type Json = Record<string, unknown>;
export type ImportFood = typeof foods.$inferInsert & { source: 'usda' | 'off'; source_key: string; quality: number; provider_revision: number };
export type FoodImport = { food: ImportFood; servings: { label: string; grams: number; conversion?: ServingConversion | null }[];
  markets?: { country: string; snapshot: string }[] };
export type ImportRow = FoodImport | 'skipped' | 'rejected';

const object = (value: unknown): Json | null => value !== null && typeof value === 'object' && !Array.isArray(value)
  ? value as Json : null;
const text = (value: unknown) => catalogText(value, 200);

const fdcFields: [NutrientKey, ...number[]][] = [
  ['kcal', 1008, 2047, 2048, 1062], ['protein', 1003], ['fat', 1004], ['carbs', 1005], ['fiber', 1079],
  ['sugar', 2000, 1063], ['saturated_fat', 1258], ['sodium_mg', 1093], ['vit_a_mcg', 1106, 1104],
  ['vit_c_mg', 1162], ['vit_d_mcg', 1114, 1110], ['vit_e_mg', 1109], ['vit_k_mcg', 1185],
  ['vit_b1_mg', 1165], ['vit_b2_mg', 1166], ['vit_b3_mg', 1167], ['vit_b6_mg', 1175],
  ['vit_b9_mcg', 1177], ['vit_b12_mcg', 1178], ['calcium_mg', 1087], ['iron_mg', 1089], ['magnesium_mg', 1090],
  ['potassium_mg', 1092], ['zinc_mg', 1095], ['iodine_mcg', 1100], ['selenium_mcg', 1103],
];
const brandedFields: [NutrientKey, string][] = [
  ['kcal', 'calories'], ['protein', 'protein'], ['fat', 'fat'], ['carbs', 'carbohydrates'], ['fiber', 'fiber'],
  ['sugar', 'sugars'], ['saturated_fat', 'saturatedFat'], ['sodium_mg', 'sodium'], ['potassium_mg', 'potassium'],
  ['calcium_mg', 'calcium'], ['iron_mg', 'iron'],
];
const omega3Components = [1404, 1278, 1272, 1280]; // ALA, EPA, DHA and DPA, only when all four are present.

export function mapUsda(row: Json, branded: boolean): FoodImport | null {
  if (!Number.isSafeInteger(row.fdcId) || !Array.isArray(row.foodNutrients)) return null;
  const description = text(row.description);
  const name = text(row.mvpName) || description;
  const name_ru = /[а-яё]/iu.test(name) ? name : null;
  const name_en = /[a-z]/i.test(description) && !/[а-яё]/iu.test(description) ? description : null;
  const provider_id = String(row.fdcId);
  const rawCode = text(row.gtinUpc);
  const barcode = /^\d+$/.test(rawCode) ? normalizeBarcode(rawCode) : null;
  const measure = branded ? foodMeasure(row.servingSizeUnit) : 'g';
  if (!hasCatalogName(name) || (branded && !barcode)) return null;
  const serving_unit = measure ?? 'portion';
  const servingSize = branded ? numericNutrient(row.servingSize) || null : null;
  const servingReference: NutritionReference = { basis: 'serving', unit: servingSize && measure ? measure : 'serving',
    amount: servingSize && measure ? servingSize : 1, label: text(row.householdServingFullText) || null };
  const normalizedReference = measure ? referenceFor(measure) : { basis: 'unknown', amount: 100, unit: null } as const;
  const reference = measure ? normalizedReference : servingReference;
  const observations: NutritionObservation[] = [];
  const issues: NutritionIssue[] = [];
  const values: NutrientValues = {};
  const origins: Partial<Record<NutrientKey, NutrientOrigin>> = {};
  const entries = new Map<number, { value: unknown; unit: string | null }[]>();
  for (const entry of row.foodNutrients) {
    const data = object(entry);
    const nutrient = object(data?.nutrient);
    if (typeof nutrient?.id !== 'number') continue;
    const existing = entries.get(nutrient.id) ?? [];
    existing.push({ value: data?.amount, unit: text(nutrient.unitName) || null });
    entries.set(nutrient.id, existing);
  }
  const read = (key: NutrientKey, id: number, target = nutrientUnit(key)) => {
    let selected: number | null = null;
    for (const entry of entries.get(id) ?? []) {
      observations.push(...sourceObservation(`foodNutrients.${id}`, entry.value, entry.unit, normalizedReference, key));
      if (entry.value == null || entry.value === '') continue;
      const raw = Number(entry.value);
      const amount = numericNutrient(entry.value);
      const candidate = id === 1104 || amount === null ? null : convertNutrient(amount, entry.unit, target, id === 1110 ? 'vitamin-d' : undefined);
      if (candidate === null) issues.push({ code: raw < 0 ? 'negative' : 'unsupported_unit_or_form', severity: 'review', nutrients: [key] });
      else if (selected === null) selected = candidate;
      else if (selected !== candidate) issues.push({ code: 'source_warning', severity: 'excluded', nutrients: [key] });
    }
    return selected;
  };
  for (const [key, ...ids] of fdcFields) {
    const measured = ids.map((id) => read(key, id)).find((candidate) => candidate !== null);
    if (measure && measured != null) {
      values[key] = measured;
      origins[key] = key === 'kcal' && (entries.has(2047) || entries.has(2048)) && !entries.has(1008) ? 'estimated' : 'reference_based';
    }
  }
  const omega = omega3Components.map((id) => read('omega3_g', id));
  if (measure && omega.every((value) => value !== null)) {
    values.omega3_g = omega.reduce((sum, value) => sum + value, 0);
    origins.omega3_g = 'estimated';
  }
  const label = branded ? object(row.labelNutrients) : null;
  for (const [key, field] of brandedFields) {
    const value = object(label?.[field])?.value;
    const unit = nutrientUnit(key);
    observations.push(...sourceObservation(`labelNutrients.${field}`, value, unit, servingReference, key));
    if (value == null || value === '') continue;
    const declared = numericNutrient(value);
    if (declared === null) {
      issues.push({ code: Number(value) < 0 ? 'negative' : 'unsupported_unit_or_form', severity: 'review', nutrients: [key] });
      continue;
    }
    if (measure && !servingSize) continue;
    const converted = servingSize && measure ? declared * 100 / servingSize : declared;
    const normalized = values[key];
    // Keep the label when it is compatible with the source's 100-unit table, allowing label rounding.
    if (normalized !== undefined && Math.abs(converted - normalized) > Math.max(key === 'sodium_mg' ? 5 : 1, Math.max(converted, normalized) * 0.15)) {
      issues.push({ code: 'source_warning', severity: 'review', nutrients: [key] });
      continue;
    }
    values[key] = converted;
    origins[key] = 'declared';
  }
  // This supplier revision also reports 460000 mg per 142 g on the source panel.
  if (row.fdcId === 1914089 && barcode === '0857898004265' && serving_unit === 'g' &&
    (values.sodium_mg === 324000 || values.sodium_mg === 460000 * 100 / 142)) {
    values.sodium_mg = 324;
    origins.sodium_mg = 'estimated';
    issues.push({ code: 'source_correction', severity: 'review', nutrients: ['sodium_mg'] });
  }
  if (!observations.length) return null;
  const hasDeclaredServing = observations.some((observation) => observation.field.startsWith('labelNutrients.'));
  const profile = !measure && !hasDeclaredServing ? nutritionProfile(normalizedReference, null, values, observations, origins, issues)
    : nutritionProfile(reference, serving_unit, values, observations, origins, issues);
  const facts = nutritionAmounts(profile.values);

  const servings: FoodImport['servings'] = [];
  for (const value of Array.isArray(row.foodPortions) ? row.foodPortions : []) {
    const grams = numericNutrient(value.gramWeight);
    const unit = text(value.measureUnit?.name);
    const label = text(value.portionDescription) ||
      [value.amount, unit === 'undetermined' ? null : unit, text(value.modifier)].filter(Boolean).join(' ');
    if (grams && grams <= 10_000 && label) servings.push({ label: label.slice(0, 100), grams, conversion: {
      kind: /slice/i.test(label) ? 'slice' : /\b(piece|large|small|medium)\b/i.test(label) && !/cup/i.test(label) ? 'piece' : 'household',
      source_url: `https://fdc.nal.usda.gov/food-details/${provider_id}/nutrients`, estimated: true,
      count: numericNutrient(value.amount) || undefined,
    } });
  }
  if (measure && servingSize && servingSize <= 10_000) {
    const label = text(row.householdServingFullText) || `${servingSize} ${measure}`;
    const count = numericNutrient(label.match(/^(\d+(?:\.\d+)?)\s+(?:pieces?|slices?|pcs)\b/i)?.[1]) || undefined;
    servings.unshift({ label: label.slice(0, 100), grams: servingSize, conversion: {
      kind: /slice/i.test(label) ? 'slice' : /piece/i.test(label) ? 'piece' : 'declared',
      source_url: `https://fdc.nal.usda.gov/food-details/${provider_id}/nutrients`, estimated: false,
      count,
    } });
  }
  const mvpServing = numericNutrient(row.mvpServing);
  if (mvpServing && mvpServing !== 100) servings.unshift({ label: `${mvpServing} г`, grams: mvpServing });
  const provider_revision = Math.floor((Date.parse(text(row.modifiedDate) || text(row.publicationDate)) || 0) / 1000);
  const nutrition_record: NutritionRecord = { source_id: provider_id,
    source_url: `https://fdc.nal.usda.gov/food-details/${provider_id}/nutrients`,
    source_date: text(row.modifiedDate) || text(row.publicationDate) || null,
    profiles: { as_sold: profile }, density: documentedDensity(row.mvpDensity),
    label: { ingredients: catalogText(row.ingredients, 12_000) || null, contains: null, may_contain: null,
      photos: [nutritionHttps(row.labelImageUrl)].filter((url): url is string => url !== null) },
  };
  const net_content = branded ? foodNetContent({ quantity: row.packageWeight, product_name: description }, serving_unit) : undefined;
  const packageQuantity = net_content ? convertNutritionQuantity(net_content.amount, net_content.unit, serving_unit, nutrition_record.density) : null;
  return { food: { ...facts, name, name_ru, name_en, barcode, barcode_raw: barcode ? rawCode : null, serving_unit, provider_id, provider_revision,
    catalog_attributes: { original_name: description || null, category: text(row.brandedFoodCategory) || null, flavor: null,
      fat_percent: null, preparation: !branded && /\b(?:raw|uncooked)\b/i.test(description) ? 'raw'
        : !branded && /\b(?:cooked|boiled|fried|baked|roasted)\b/i.test(description) ? 'cooked' : 'unknown',
      package_count: null, evidence_url: nutrition_record.source_url, net_content },
    nutrition_record,
    package_quantity: packageQuantity != null && packageQuantity <= 10_000 ? packageQuantity : null,
    brand: catalogText(row.brandName || row.brandOwner, 150) || null, source_key: `usda:${provider_id}`, source: 'usda',
    verified: !branded, quality: foodMacroKeys.filter((key) => facts[key] !== null).length + (!branded || measure ? 10 : 0),
    aliases: [text(row.subbrandName), foodSearchAliases(name)].filter(Boolean).join(' '),
  }, servings };
}

export async function* readUsda(file: string, branded = false): AsyncGenerator<ImportRow> {
  const options = { filter: /^(FoundationFoods|SRLegacyFoods|BrandedFoods)$/ };
  const stream = streamArray.streamArray();
  const pumping = pipeline(createReadStream(file), streamJson.parser(), pick.pick(options), stream)
    .catch(() => { /* The output stream delivers the pipeline error to its iterator. */ });
  try {
    let seen = false;
    for await (const { value } of stream as AsyncIterable<{ value: unknown }>) {
      seen = true;
      const row = object(value);
      yield row ? mapUsda(row, branded) ?? 'rejected' : 'rejected';
    }
    if (!seen) throw new Error(`No USDA rows found in ${file}`);
  } finally {
    stream.destroy();
    await pumping;
  }
}

export async function* readOff(file: string, regions: readonly string[] = [], marketSnapshot?: string): AsyncGenerator<ImportRow> {
  const input = createReadStream(file);
  const gunzip = file.endsWith('.gz') ? createGunzip() : undefined;
  const source = gunzip ?? input;
  let fault: unknown;
  const pumping = gunzip ? pipeline(input, gunzip).catch((error: unknown) => { fault = error; }) : undefined;
  const lines = createInterface({ input: source, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      let product: Json | null;
      try { product = object(JSON.parse(line)); } catch { yield 'rejected'; continue; }
      if (!product) { yield 'rejected'; continue; }
      const countries = Array.isArray(product.countries_tags) ? product.countries_tags : [];
      if (product.obsolete === true || product.obsolete === 'on' ||
        (regions.length && !regions.some((region) => countries.includes(region)))) { yield 'skipped'; continue; }
      const observed = marketTags(countries);
      if (marketSnapshot && !observed.length) { yield 'skipped'; continue; }
      const mapped = mapOpenFoodFacts(product, String(product.code ?? ''), !!marketSnapshot);
      if (marketSnapshot && mapped && restrictedRetailCode(mapped.food.barcode)) {
        // OFF-generated codes and retailer-restricted circulation numbers are not globally unique.
        yield 'rejected'; continue;
      }
      const names = marketSnapshot && mapped ? regionalNames(product, mapped.food.aliases) : null;
      yield mapped ? {
        food: { ...mapped.food, source: 'off', source_key: `off:${mapped.food.barcode}`,
          ...(names && { name: names.name ?? mapped.food.name, aliases: names.aliases }) },
        servings: mapped.serving ? [mapped.serving] : [],
        ...(marketSnapshot && { markets: observed.map((country) => ({ country, snapshot: marketSnapshot })) }),
      } : 'rejected';
    }
    await pumping;
    if (fault) throw fault;
  } finally {
    input.destroy();
    source.destroy();
    lines.close();
    await pumping;
  }
}

