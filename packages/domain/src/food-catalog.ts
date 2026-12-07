import {
  foodMacroKeys, type FoodAmounts, type MicronutrientKey, type NutrientKey, type NutrientOrigin,
  type NutritionIssue, type NutritionObservation, type NutritionRecord, type NutritionReference, type ServingConversion,
} from '@mvp/schemas';

import { normalizeBarcode } from './barcode';
import { convertNutrient, convertNutritionQuantity, documentedDensity, nutrientUnit, nutritionAmounts, nutritionHttps, nutritionProfile,
  referenceFor, sourceObservation, type NutritionUnit, type NutrientValues } from './nutrition-normalization';

export function scaleFood(amounts: FoodAmounts, grams: number): FoodAmounts {
  const scale = (value: number) => Math.round(value * grams * 10_000) / 1_000_000;
  const optional = (value: number | null) => value === null ? null : scale(value);
  return {
    kcal: scale(amounts.kcal), protein: scale(amounts.protein), fat: scale(amounts.fat), carbs: scale(amounts.carbs),
    fiber: optional(amounts.fiber), sugar: optional(amounts.sugar), saturated_fat: optional(amounts.saturated_fat),
    sodium_mg: optional(amounts.sodium_mg),
    micronutrients: Object.fromEntries(Object.entries(amounts.micronutrients).map(([key, value]) => [key, scale(value)])),
  };
}

export function servingQuantity(quantity: number, option?: { grams: number; conversion?: ServingConversion | null }) {
  return option ? quantity * option.grams / (option.conversion?.count ?? 1) : quantity;
}

export function servingAmounts(amounts: FoodAmounts, quantity: number, unit: NutritionUnit): FoodAmounts {
  return scaleFood(amounts, unit === 'portion' ? quantity * 100 : quantity);
}

const offMicronutrients: [MicronutrientKey, string][] = [
  ['vit_a_mcg', 'vitamin-a'], ['vit_c_mg', 'vitamin-c'], ['vit_d_mcg', 'vitamin-d'], ['vit_e_mg', 'vitamin-e'],
  ['vit_k_mcg', 'vitamin-k'], ['vit_b1_mg', 'vitamin-b1'], ['vit_b2_mg', 'vitamin-b2'], ['vit_b3_mg', 'vitamin-pp'],
  ['vit_b6_mg', 'vitamin-b6'], ['vit_b9_mcg', 'vitamin-b9'], ['vit_b12_mcg', 'vitamin-b12'], ['calcium_mg', 'calcium'],
  ['iron_mg', 'iron'], ['magnesium_mg', 'magnesium'], ['potassium_mg', 'potassium'], ['iodine_mcg', 'iodine'],
  ['zinc_mg', 'zinc'], ['omega3_g', 'omega-3-fat'], ['selenium_mcg', 'selenium'],
];
const offNutrients: [NutrientKey, string, string, number?][] = [
  ['kcal', 'energy-kcal', 'kcal'], ['kcal', 'energy-kj', 'kj'], ['kcal', 'energy', 'kj'],
  ['protein', 'proteins', 'g'], ['fat', 'fat', 'g'], ['carbs', 'carbohydrates-total', 'g'], ['carbs', 'carbohydrates', 'g'], ['fiber', 'fiber', 'g'],
  ['sugar', 'sugars', 'g'], ['saturated_fat', 'saturated-fat', 'g'], ['sodium_mg', 'sodium', 'g'],
  ['sodium_mg', 'salt', 'g', 1 / 2.5], ...offMicronutrients.map(([key, name]): [NutrientKey, string, string] => [key, name, 'g']),
];
const dobryLabelUrl = 'https://zpp.rospotrebnadzor.ru/Core/Content/SvodFile?cid=524013&fid=0';
const nutellaLabelUrl = 'https://images.openfoodfacts.org/images/products/301/762/042/2003/185.jpg';

export type CatalogAmounts = Omit<FoodAmounts, typeof foodMacroKeys[number]> &
  Record<typeof foodMacroKeys[number], number | null>;

export function usableFoodFacts(facts: CatalogAmounts, unit: 'g' | 'ml' | 'portion') {
  const [energy, macros] = unit === 'g' ? [900, 105] : unit === 'ml' ? [1350, 150] : [10000, 2000];
  return foodMacroKeys.some((key) => facts[key] !== null) && (facts.kcal ?? 0) <= energy &&
    (facts.protein ?? 0) + (facts.fat ?? 0) + (facts.carbs ?? 0) <= macros;
}

export function catalogText(value: unknown, limit: number) {
  return typeof value === 'string' ? value.normalize('NFKC').replaceAll('\0', '').replace(/\s+/gu, ' ').trim().slice(0, limit) : '';
}

export function foodDisplayName(rawName: string, rawBrand: string | null) {
  const name = catalogText(rawName, 200);
  const brand = catalogText(rawBrand, 150);
  const fold = (text: string) => text.toLowerCase().replaceAll('ё', 'е').replace(/[^\p{L}\p{N}]/gu, '');
  const brandKey = fold(brand);
  if (!brandKey || brand.length > 35 || /[,;/]|^(?:ооо|ао|пао|ип)\s|\b(?:llc|ltd|inc|corp)\b/iu.test(brand) ||
    name.split(' ').length > 3 || fold(name).includes(brandKey)) return name;
  return catalogText(`${brand} ${name}`, 200);
}

export function foodCatalogName(name: string, genericName: unknown) {
  const title = catalogText(name, 200);
  const description = catalogText(genericName, 200);
  const fold = (text: string) => text.toLowerCase().replaceAll('ё', 'е');
  // Only extend short titles when the source description begins with the entire title.
  return title.length >= 3 && title.split(' ').length <= 3 && description.split(' ').length <= 8 &&
    fold(description).startsWith(fold(title) + ' ') ? description : title;
}

export function foodMeasure(unit: unknown): 'g' | 'ml' | null {
  const value = catalogText(unit, 20).toLowerCase();
  if (['g', 'gr', 'gram', 'grams', 'г', 'гр'].includes(value)) return 'g';
  if (['ml', 'milliliter', 'milliliters', 'мл'].includes(value)) return 'ml';
  return null;
}

export function numericNutrient(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || value.trim() === '')) return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

export function catalogSodiumMg(value: number | null | undefined, unit: 'g' | 'ml' | 'portion') {
  if (value == null || !Number.isFinite(value) || value < 0) return null;
  return unit !== 'portion' && value > 100_000 ? null : value;
}

export function hasCatalogName(name: string) {
  return /\p{L}/u.test(name);
}

export const nonFoodTitlePattern = 'toothpaste|shampoo|dishwashing liquid|laundry detergent|cat litter|dog food|cat food|' +
  'зубная паста|шампунь|корм для (кошек|собак)|стиральный порошок|мыло туалетное';
const nonFoodTitle = new RegExp(nonFoodTitlePattern, 'iu');

export function isNonFoodTitle(name: string) {
  return nonFoodTitle.test(name);
}

export function foodSearchAliases(text: string) {
  return [
    /\b(?:la[ -]?tiao|da[ -]?mian[ -]?jin)\b|辣[条條]|лат{1,2}яо|латьяо|ла тяо/iu.test(text) ? 'латяо латтяо латьяо ла тяо latiao' : '',
    /гречк|гречнев|\bbuckwheat\b/iu.test(text) ? 'гречка гречневая крупа buckwheat' : '',
    /\bayran\b/iu.test(text) ? 'айран' : '',
    /\bmant[yi]\b/iu.test(text) ? 'манты' : '',
  ].filter(Boolean).join(' ');
}

const packageUnits: Record<string, readonly ['g' | 'ml', number]> = {
  g: ['g', 1], gr: ['g', 1], г: ['g', 1], гр: ['g', 1], kg: ['g', 1000], кг: ['g', 1000],
  ml: ['ml', 1], мл: ['ml', 1], cl: ['ml', 10], dl: ['ml', 100], l: ['ml', 1000], л: ['ml', 1000],
  oz: ['g', 28.349523125], lb: ['g', 453.59237], 'fl oz': ['ml', 29.5735295625],
};
const packageLabel = /^(?:(\d+)\s*[xх×*]\s*)?(\d+(?:[.,]\d+)?)\s*(kg|кг|gr|гр|g|г|ml|мл|cl|dl|l|л|fl oz|oz|lb)(?:\s*\.)?\s*℮?$/iu;
const packageNameSuffix = /(?:^|[\s,(])((?:\d+\s*[xх×*]\s*)?\d+(?:[.,]\d+)?\s*(?:kg|кг|gr|гр|g|г|ml|мл|cl|dl|l|л)\.?\s*℮?)\)?$/iu;

function packageSize(value: string) {
  const match = packageLabel.exec(value);
  if (!match) return null;
  const [, count, amount, unit] = match;
  const [basis, multiplier] = packageUnits[unit!.toLowerCase()]!;
  const quantity = Number(count ?? 1) * Number(amount!.replace(',', '.')) * multiplier;
  return quantity > 0 && quantity <= 10_000 ? { basis, quantity: Math.round(quantity * 100) / 100 } : null;
}

function declaredPackageSize(value: string) {
  const [first, second, ...extra] = value.replace(/\)$/, '').split(/\s*(?:\/|\()\s*/u);
  const size = packageSize(first!);
  if (!second) return size;
  const equivalent = packageSize(second);
  return !extra.length && size && equivalent && size.basis === equivalent.basis &&
    Math.abs(size.quantity - equivalent.quantity) <= 0.03 * equivalent.quantity ? equivalent : null;
}

export function foodPackageQuantity(
  product: Record<string, unknown>, unit: 'g' | 'ml' | 'portion',
): number | null {
  if (unit === 'portion') return null;
  const label = declaredPackageSize(catalogText(product.quantity, 100));
  if (label?.basis === unit) return label.quantity;
  const unitKey = catalogText(product.product_quantity_unit, 20).toLowerCase();
  const knownUnit = Object.hasOwn(packageUnits, unitKey) ? packageUnits[unitKey] : undefined;
  const knownQuantity = numericNutrient(product.product_quantity);
  if (knownUnit && knownQuantity !== null) {
    const quantity = knownQuantity * knownUnit[1];
    return knownUnit[0] === unit && quantity > 0 && quantity <= 10_000 ? quantity : null;
  }
  if (label) return null;
  const name = catalogText(product.product_name, 200);
  const named = packageNameSuffix.exec(name);
  const prefix = named && name.slice(0, named.index).trimEnd();
  if (!named || !prefix || /(?:\bper|\bportion|\bserving|(?:^|\s)на|порция)\s*$/iu.test(prefix)) return null;
  const namedSize = packageSize(named[1]!);
  return namedSize?.basis === unit ? namedSize.quantity : null;
}

export function foodNetContent(product: Record<string, unknown>, unit: 'g' | 'ml' | 'portion') {
  const first: 'g' | 'ml' = unit === 'ml' ? 'ml' : 'g';
  const second: 'g' | 'ml' = first === 'g' ? 'ml' : 'g';
  const amount = foodPackageQuantity(product, first);
  if (amount != null) return { amount, unit: first } as const;
  const otherAmount = foodPackageQuantity(product, second);
  return otherAmount == null ? undefined : { amount: otherAmount, unit: second } as const;
}

function offPanel(product: Record<string, unknown>, prepared: boolean, source: Record<string, unknown>) {
  const suffix = prepared ? '_prepared' : '';
  const read = (key: string) => product[prepared ? key.replace(/^(nutrition_data|serving)/, '$1_prepared') : key];
  const label = catalogText(read('serving_size'), 100);
  const labeledServing = declaredPackageSize(label) ?? declaredPackageSize(label.match(/\(([^()]*)\)$/u)?.[1] ?? '');
  const declaredQuantity = numericNutrient(read('serving_quantity')) || null;
  const declaredUnit = foodMeasure(read('serving_quantity_unit'));
  const consistent = !labeledServing || !declaredUnit || labeledServing.basis === declaredUnit;
  const measure = consistent ? declaredUnit ?? labeledServing?.basis : null;
  const portion = consistent && labeledServing && !declaredUnit ? labeledServing.quantity
    : consistent ? declaredQuantity ?? labeledServing?.quantity : null;
  const keys = Object.keys(source);
  const inferredPrepared = keys.some((key) => key.endsWith('_prepared_100ml')) ? '100ml'
    : keys.some((key) => key.endsWith('_prepared_100g')) ? '100g'
    : keys.some((key) => key.endsWith('_prepared_serving')) ? 'serving' : 'unknown';
  const declared = catalogText(read('nutrition_data_per'), 20).toLowerCase() || (prepared ? inferredPrepared : '');
  const mass = !prepared && foodPackageQuantity(product, 'g') != null;
  const perHundred: 'g' | 'ml' = declared === '100ml' ||
    (measure === 'ml' && labeledServing?.basis === 'ml' && !mass) ? 'ml' : 'g';
  const volume = !prepared ? foodPackageQuantity(product, 'ml') : null;
  const weight = !prepared ? foodPackageQuantity(product, 'g') : null;
  const net = weight && !volume ? { unit: 'g' as const, size: weight } : volume && !weight ? { unit: 'ml' as const, size: volume } : null;
  const servingReference: NutritionReference = { basis: 'serving', unit: measure && portion ? measure : 'serving',
    amount: measure && portion ? portion : 1, label };
  const packageReference: NutritionReference = { basis: 'package', unit: net ? net.unit : 'package', amount: net ? net.size : 1, label: catalogText(product.quantity, 100) };
  const reference: NutritionReference = declared === 'serving' ? servingReference : declared === 'package' ? packageReference
    : !declared || ['100g', '100ml'].includes(declared) ? referenceFor(perHundred) : { basis: 'unknown', unit: null, amount: null, label: declared };
  const unit: NutritionUnit | null = reference.unit === 'g' || reference.unit === 'ml' ? reference.unit
    : reference.unit ? 'portion' : null;
  const observations: NutritionObservation[] = [];
  const values: NutrientValues = {};
  const origins: Partial<Record<NutrientKey, NutrientOrigin>> = {};
  const issues: NutritionIssue[] = [];
  const baseReference = unit === null ? { basis: 'unknown', amount: 100, unit: null } as const : referenceFor(perHundred);
  for (const [key, name, standardUnit, multiplier = 1] of offNutrients) {
    const root = name + suffix;
    const rawUnit = catalogText(source[root + '_unit'], 25) || null;
    const rawValue = source[root + '_value'];
    const modifier = catalogText(source[root + '_modifier'], 10);
    const reported = sourceObservation(root + '_value', rawValue, rawUnit, reference, key, modifier);
    const hundredField = source[root + '_100ml'] != null && perHundred === 'ml' ? root + '_100ml' : root + '_100g';
    const per100 = sourceObservation(hundredField, source[hundredField], standardUnit, baseReference, key, modifier);
    const serving = sourceObservation(root + '_serving', source[root + '_serving'], standardUnit, servingReference, key, modifier);
    observations.push(...reported, ...per100, ...serving);
    if (values[key] !== undefined || unit === null) continue;
    // The exported _100g/_serving fields already use OFF standard units. The entered _unit applies only to _value.
    const candidate = declared === 'package' ? reported[0] : declared === 'serving'
      ? serving[0] ?? reported[0] ?? (unit !== 'portion' && unit === perHundred ? per100[0] : undefined)
      : per100[0] ?? reported[0];
    if (!candidate) continue;
    if (/<|>|≤|≥/.test(modifier)) {
      issues.push({ code: 'bounded_value', severity: 'review', nutrients: [key] });
      continue;
    }
    const raw = Number(candidate.value);
    const reason = raw < 0 ? 'negative' : 'unsupported_unit_or_form';
    const ambiguousVitamin = (key === 'vit_a_mcg' || key === 'vit_e_mg') && rawUnit?.toLowerCase() === 'iu';
    const converted = ambiguousVitamin ? null : convertNutrient(raw, candidate.unit, nutrientUnit(key),
      key === 'vit_d_mcg' ? 'vitamin-d' : undefined);
    if (converted === null) {
      issues.push({ code: reason, severity: 'review', nutrients: [key] });
      continue;
    }
    const factor = unit === 'portion' ? 1 : 100 / candidate.reference.amount!;
    values[key] = converted * factor * multiplier;
    const entered = reported[0];
    const declaredValue = entered && convertNutrient(Number(entered.value), entered.unit, nutrientUnit(key));
    const declaredFactor = unit === 'portion' ? 1 : 100 / reference.amount!;
    const matchesDeclaration = declaredValue != null && (candidate === entered ||
      Math.abs(declaredValue * declaredFactor - converted * factor) <= Math.max(0.000001, converted * factor * 0.02));
    origins[key] = /~|≈/.test(modifier) ? 'estimated' : name === 'salt' || !matchesDeclaration ? 'reference_based' : 'declared';
  }
  return { reference, unit, observations, values, origins, issues, declared, label, measure, portion };
}

function offLabel(product: Record<string, unknown>): NutritionRecord['label'] {
  const tags = (key: string, text: string) => {
    const structured = product[key];
    const raw = Array.isArray(structured) && structured.length ? structured : catalogText(product[text], 1500).split(',');
    const values = [...new Set(raw.map((value) => catalogText(value, 160)).filter(Boolean))];
    return values.length ? values : null;
  };
  const selected = product.selected_images as Record<string, { display?: Record<string, unknown> }> | null | undefined;
  const urls = [product.image_nutrition_url, product.image_ingredients_url, product.image_front_url, product.image_url,
    ...['nutrition', 'ingredients', 'front'].flatMap((key) => Object.values(selected?.[key]?.display ?? {}))]
    .map(nutritionHttps).filter((url): url is string => url !== null);
  return { ingredients: catalogText(product.ingredients_text_ru ?? product.ingredients_text ?? product.ingredients_text_en, 12_000) || null,
    contains: tags('allergens_tags', 'allergens'), may_contain: tags('traces_tags', 'traces'), photos: [...new Set(urls)].slice(0, 12) };
}

export function mapOpenFoodFacts(product: Record<string, unknown>, rawCode: string, allowUnknown = false) {
  const barcode = normalizeBarcode(rawCode);
  if (!barcode) return null;
  const input = product.nutriments;
  const facts = input && typeof input === 'object' && !Array.isArray(input) ? input : null;
  if (!facts && !allowUnknown) return null;

  const providerId = rawCode.trim();
  if (!/^\d+$/.test(providerId)) return null;
  const productName = (title: unknown, description: unknown) => {
    const candidate = catalogText(title, 200);
    return hasCatalogName(candidate) ? foodCatalogName(candidate, description) : null;
  };
  const name_ru = productName(product.product_name_ru, product.generic_name_ru);
  const name_en = productName(product.product_name_en, product.generic_name_en);
  const name = name_ru || name_en || productName(product.product_name, product.generic_name);
  if (!name || /пластиковое яйцо/iu.test(name) || product.obsolete === true || product.obsolete === 'on' ||
    (Array.isArray(product.categories_tags) && product.categories_tags.some((tag) =>
      ['en:non-food-products', 'en:pet-food', 'en:cat-food', 'en:dog-food'].includes(tag)))) return null;
  const raw = (facts ?? {}) as Record<string, unknown>;
  const sold = offPanel(product, false, raw);
  const { label, measure, portion, declared, values, origins, issues, observations, reference } = sold;
  const serving_unit = sold.unit ?? 'portion';
  const errors = Array.isArray(product.data_quality_errors_tags) ? product.data_quality_errors_tags : [];
  // OFF's USDA-derived 213 g record entered 0.441 g in the mg field.
  const signatureCafe = barcode === '0021130081486' && serving_unit === 'g' && declared === 'serving' &&
    portion === 213 && (numericNutrient(raw.sodium_serving) === 0.000441 || numericNutrient(raw.sodium_100g) === 0.000207);
  if (signatureCafe) {
    values.sodium_mg = 441 / 213 * 100;
    origins.sodium_mg = 'estimated';
    // The corresponding USDA release attaches 441 mg to 100 g, while OFF attaches it to 213 g.
    issues.push({ code: 'source_correction', severity: 'excluded', nutrients: ['sodium_mg'] });
  }
  if (errors.includes('en:energy-value-in-kcal-does-not-match-value-computed-from-other-nutrients')) {
    issues.push({ code: 'source_warning', severity: 'excluded', nutrients: ['kcal'] });
  } else if (errors.length) issues.push({ code: 'source_warning', severity: 'review', nutrients: [] });
  // Match the exact GTIN and the formula on the published packaging before filling missing fields.
  const dobryLabel = barcode === '4650075427750' && serving_unit === 'ml' && values.kcal === 42 && values.carbs === 10.6;
  const nutellaLabel = barcode === '3017620422003' && serving_unit === 'g' && values.kcal === 539 &&
    values.carbs === 57.5 && values.fat === 30.9 && values.protein === 6.3;
  if (dobryLabel) {
    for (const key of ['protein', 'fat'] as const) if (values[key] === undefined) {
      values[key] = 0;
      origins[key] = 'declared';
    }
  }
  const verifiedLabel = dobryLabel ? { url: dobryLabelUrl, kcal: 105, quantity: 250, unit: 'ml' as const }
    : nutellaLabel ? { url: nutellaLabelUrl, kcal: 80, quantity: 15, unit: 'g' as const } : null;
  if (verifiedLabel) {
    const printed = dobryLabel ? { kcal: 42, carbs: 10.6, protein: 0, fat: 0, sugar: 10.6 }
      : { kcal: 539, carbs: 57.5, protein: 6.3, fat: 30.9, sugar: 56.3, saturated_fat: 10.6 };
    for (const [field, value] of Object.entries(printed)) {
      const key = field as NutrientKey;
      observations.push({ field: 'label', nutrient: key, value, unit: nutrientUnit(key),
        reference: referenceFor(verifiedLabel.unit), source_url: verifiedLabel.url });
      if (values[key] === value) origins[key] = 'declared';
    }
    observations.push({ field: 'label.energy_per_serving', nutrient: 'kcal', value: verifiedLabel.kcal, unit: 'kcal',
      reference: { basis: 'serving', unit: verifiedLabel.unit, amount: verifiedLabel.quantity }, source_url: verifiedLabel.url });
  }
  const profile = nutritionProfile(reference, sold.unit, values, observations, origins, issues);
  const amounts = nutritionAmounts(profile.values);
  const complete = foodMacroKeys.filter((key) => amounts[key] !== null).length;
  if (complete === 0 && isNonFoodTitle(name)) return null;
  const prepared = offPanel(product, true, raw);
  if (complete === 0 && !allowUnknown && !profile.observations.length && !prepared.observations.length) return null;
  const measuredServing = portion && portion <= 10_000 && label && measure === serving_unit
    ? { label, grams: portion }
    : dobryLabel ? { label: '250 мл', grams: 250 } : nutellaLabel ? { label: '15 г', grams: 15 } : null;
  const sourceNames = [product.generic_name_ru, product.generic_name_en, product.generic_name, product.product_name,
    product.product_name_ru, product.product_name_en]
    .map((value) => catalogText(value, 200)).filter(Boolean);
  const aliases = [...new Set([...sourceNames.filter((value) => value !== name),
    foodSearchAliases(sourceNames.join(' '))].filter(Boolean))].join(' ').slice(0, 1000);
  const flawed = errors.length > 0;
  const revision = numericNutrient(product.last_modified_t);
  const labelData = offLabel(product);
  if (verifiedLabel) labelData.photos = [...new Set([verifiedLabel.url, ...labelData.photos])];
  if (nutellaLabel) labelData.contains ??= ['en:hazelnuts', 'en:milk', 'en:soybeans'];
  const nutrition_record: NutritionRecord = {
    source_id: providerId, source_url: `https://world.openfoodfacts.org/product/${providerId}`,
    source_date: revision !== null && revision > 0 && revision < 253402300800 ? new Date(revision * 1000).toISOString() : null,
    profiles: { as_sold: profile, ...(prepared.observations.length && { as_prepared:
      nutritionProfile(prepared.reference, prepared.unit, prepared.values, prepared.observations, prepared.origins, prepared.issues) }) },
    density: documentedDensity(product.mvpDensity), label: labelData,
  };
  const quantityText = catalogText(product.quantity, 100);
  const packagedCount = packageLabel.exec(quantityText)?.[1];
  const servingCount = measuredServing?.label.match(/^(\d+(?:[.,]\d+)?)\s+(?:pieces?|slices?|шт|кусоч)/iu)?.[1];
  const serving = measuredServing ? { ...measuredServing, conversion: {
    kind: /slice|ломти/iu.test(measuredServing.label) ? 'slice' : servingCount ? 'piece' : 'declared',
    source_url: verifiedLabel?.url ?? nutrition_record.source_url, estimated: false,
    count: servingCount ? Number(servingCount.replace(',', '.')) || undefined : undefined,
  } satisfies ServingConversion } : null;
  const net = foodNetContent(product, serving_unit) ?? (dobryLabel ? { amount: 1000, unit: 'ml' as const }
    : nutellaLabel ? { amount: 400, unit: 'g' as const } : undefined);
  // This OFF revision reports the inner serving weight instead of the net package.
  const net_content = barcode === '0008077102214' && net?.amount === 26 && (revision ?? 0) <= 1767271241 ? undefined : net;
  const packageQuantity = net_content ? convertNutritionQuantity(net_content.amount, net_content.unit, serving_unit, nutrition_record.density) : null;
  return { food: { ...amounts, barcode, barcode_raw: providerId, name, name_ru, name_en, aliases, serving_unit, nutrition_record,
    catalog_attributes: { original_name: catalogText(product.product_name, 200) || name,
      category: catalogText(product.categories ?? (Array.isArray(product.categories_tags) ? product.categories_tags.at(-1) : null), 200) || null,
      flavor: catalogText(product.flavor ?? product.flavour, 160) || null, fat_percent: null, preparation: 'unknown' as const,
      package_count: packagedCount ? Number(packagedCount) || null : null, evidence_url: nutrition_record.source_url,
      net_content },
    package_quantity: packageQuantity != null && packageQuantity <= 10_000 ? packageQuantity : null,
    brand: catalogText(product.brands, 150) || null, provider_id: providerId,
    provider_revision: Number.isSafeInteger(revision) ? revision! : 0,
    quality: complete + (flawed ? 0 : 10),
  }, serving };
}
