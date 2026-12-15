import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { parseArgs } from 'node:util';

import { createDb, eq, executeRows, foodImportRuns, foodMarketEvidence, foodServings, foods, sql, type Db } from '@mvp/db';
import { catalogText, foodNetContent, gtinKey, hasCatalogName, isNonFoodTitle, mapOpenFoodFacts,
  normalizeBarcode, nutritionHttps } from '@mvp/domain';
import { z } from 'zod';

import { cisCatalogScopeKey } from '../src/food-catalog-visibility';
import { readCisFoodRows } from './cis-food-source';

const countries = ['AM', 'AZ', 'BY', 'GE', 'KG', 'KZ', 'MD', 'RU', 'TJ', 'TM', 'UA', 'UZ'] as const;
const evidenceSources = {
  off_country_tag: 'off_country',
  open_prices_observation: 'open_prices',
  retailer_product_page: 'retailer_product_page',
} as const;
const archiveRow = z.object({
  gtin14: z.string().regex(/^\d{14}$/), barcode: z.string(), name: z.string(), brand: z.string(),
  packaging_quantity: z.string(), serving_size: z.string(), basis: z.string(), nutrition_status: z.string(),
  category_tags: z.string(), ingredients: z.string(), allergens: z.string(), source_updated: z.string(),
  nutrients_json: z.record(z.string(), z.unknown()), identity_url: z.string(), nutrition_url: z.string(),
  market_evidence: z.array(z.tuple([z.enum(countries), z.enum(Object.keys(evidenceSources) as
    [keyof typeof evidenceSources, ...Array<keyof typeof evidenceSources>])])),
});
type ArchiveRow = z.infer<typeof archiveRow>;
type FoodInsert = typeof foods.$inferInsert;
type EvidenceInsert = typeof foodMarketEvidence.$inferInsert;
type NameRow = { id: string; name: string; name_ru: string | null; name_en: string | null; aliases: string; brand: string | null };
const batchSize = 400;

const entities: Record<string, string> = { amp: '&', apos: "'", quot: '"', laquo: '«', raquo: '»', nbsp: ' ', ndash: '–', mdash: '—' };
const commonWords = /(?<=\s)(?:С|Со|И|В|Во|Из|Без|Для|На|По|К|З|Та|й)(?=\s)/gu;
const folded = (s: string) => s.toLowerCase().replaceAll('ё', 'е');

function cleanTitle(value: string, brand: string | null) {
  const decoded = value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (original, entity: string) => {
    const key = entity.toLowerCase();
    if (!key.startsWith('#')) return entities[key] ?? original;
    const code = key.startsWith('#x') ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1));
    return code >= 32 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : original;
  });
  let title = catalogText(decoded.replace(/[\u0000-\u001f\u007f\u200b\u2060\ufeff]/g, ' '), 200)
    .replace(/(\d)\s+%/gu, '$1%')
    .replace(/(\d)[\u00a0 ]*(мл|кг|гр\.?|г|л|ml|kg|g|l)(?![\p{L}\p{N}])/giu, '$1 $2')
    .replace(/\s+([,;])/gu, '$1').replace(/([,;])(?=\p{L})/gu, '$1 ')
    .replace(commonWords, (word) => word.toLowerCase());
  if (/^[\p{Script=Cyrillic}\p{N}\p{P}\p{Z}%]+$/u.test(title) &&
      /^\p{Lu}{3,}(?:\s+\p{Lu}{3,})+/u.test(title) && !/\p{Ll}/u.test(title)) {
    const exactBrand = brand && folded(title).includes(folded(brand)) ? catalogText(brand, 150) : null;
    if (!exactBrand) title = title.toLowerCase();
  }
  title = title.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
  return title || value;
}

function createFood(row: ArchiveRow, barcode: string) {
  const title = cleanTitle(row.name, row.brand);
  const candidate = {
    product_name: title, brands: row.brand, quantity: row.packaging_quantity, serving_size: row.serving_size,
    categories_tags: row.category_tags.split(','), ingredients_text: row.ingredients, allergens: row.allergens,
    last_modified_t: (Date.parse(row.source_updated) || 0) / 1000, nutriments: row.nutrients_json,
  };
  const weight = foodNetContent(candidate, 'g');
  const volume = foodNetContent(candidate, 'ml');
  const unit = row.basis === '100_g' ? '100g'
    : row.basis === '100_g_or_ml' && (weight?.unit === 'g') !== (volume?.unit === 'ml')
      ? weight?.unit === 'g' ? '100g' : '100ml' : '100_g_or_ml';
  const mapped = mapOpenFoodFacts({
    ...candidate, nutrition_data_per: unit,
    data_quality_errors_tags: row.nutrition_status === 'needs_review' ? ['cis-source-review'] : [],
  }, row.barcode, true);
  const food = mapped?.food;
  const link = nutritionHttps(row.identity_url);
  const nutrition = food?.nutrition_record;
  const product: FoodInsert = {
    ...food, source: 'off', source_key: `off:${barcode}`, provider_id: row.barcode, barcode, barcode_raw: row.barcode,
    name: title, brand: catalogText(row.brand, 150) || null, verified: false,
    aliases: [...new Set([food?.aliases, row.name !== title && catalogText(row.name, 200)].filter(Boolean))].join(' ').slice(0, 1000),
    catalog_attributes: {
      category: null, flavor: null,
      preparation: 'unknown', fat_percent: null, package_count: null,
      ...food?.catalog_attributes, original_name: catalogText(row.name, 200), evidence_url: link,
    },
    ...(nutrition && { nutrition_record: { ...nutrition, source_url: nutritionHttps(row.nutrition_url) ?? link } }),
  };
  return { product, serving: mapped?.serving };
}

async function normalizeNames(tx: Db) {
  let cursor: string | undefined;
  let changed = 0;
  while (true) {
    const rows: NameRow[] = await executeRows<NameRow>(tx, sql`
      select id, name, name_ru, name_en, aliases, brand from foods where source not in ('user', 'recipe')
      ${cursor ? sql`and id > ${cursor}::uuid` : sql``} order by id limit 1500
    `);
    if (!rows.length) return changed;
    cursor = rows.at(-1)!.id;
    const updates = rows.flatMap((row) => {
      const name = cleanTitle(row.name, row.brand);
      const name_ru = row.name_ru && cleanTitle(row.name_ru, row.brand);
      const name_en = row.name_en && cleanTitle(row.name_en, row.brand);
      if (name === row.name && name_ru === row.name_ru && name_en === row.name_en) return [];
      const aliases = [...new Set([row.aliases, name !== row.name && catalogText(row.name, 200),
        name_ru !== row.name_ru && catalogText(row.name_ru, 200), name_en !== row.name_en && catalogText(row.name_en, 200)]
        .filter(Boolean))].join(' ').slice(0, 1000);
      return [{ id: row.id, name, name_ru, name_en, aliases }];
    });
    if (!updates.length) continue;
    await tx.execute(sql`
      update foods f set name = n.name, name_ru = n.name_ru, name_en = n.name_en, aliases = n.aliases, updated_at = now()
      from jsonb_to_recordset(${JSON.stringify(updates)}::jsonb) n(id uuid, name text, name_ru text, name_en text, aliases text)
      where f.id = n.id
    `);
    changed += updates.length;
  }
}

const { values } = parseArgs({ options: {
  archive: { type: 'string' }, apply: { type: 'boolean' }, 'restore-visibility': { type: 'boolean' },
} });
if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL explicitly');
if (!values.archive && !values['restore-visibility']) throw new Error('Pass --archive or --restore-visibility');
if (values['restore-visibility'] && (values.archive || !values.apply)) throw new Error('Use --restore-visibility with --apply and no archive');

const db = await createDb(process.env.DATABASE_URL);
try {
  if (values.apply) await db.migrate();
  if (values['restore-visibility']) {
    const [restored] = await db.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(739281)`);
      await tx.delete(foodImportRuns).where(eq(foodImportRuns.id, cisCatalogScopeKey));
      return executeRows(tx, sql`
        with updated as (update foods set catalog_hidden = false where catalog_hidden returning id)
        select count(*)::int as restored from updated
      `);
    });
    console.log(JSON.stringify(restored));
  } else {
    const archive = values.archive!;
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(archive)) hash.update(chunk);
    const snapshot = 'cis-catalog:' + hash.digest('hex').slice(0, 24);
    const report = await db.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(739281)`);
      const existing = new Set((await executeRows<{ key: string }>(tx, sql`
        select distinct gtin_key as key from foods where gtin_key is not null and source <> 'user'
      `)).map(({ key }) => key));
      const results = { snapshot, read: 0, duplicates: 0, added: 0, archivedWithoutIdentity: 0, evidence: 0 };
      const unlistedKeys = new Set<string>();
      let products: ReturnType<typeof createFood>[] = [];
      let evidence: EvidenceInsert[] = [];
      const flush = async () => {
        if (values.apply) {
          if (products.length) {
            const inserted = await tx.insert(foods).values(products.map(({ product }) => product))
              .onConflictDoNothing().returning({ id: foods.id, barcode: foods.barcode });
            if (inserted.length !== products.length) throw new Error('Product insert conflicts with another catalog writer');
            const ids = new Map(inserted.map(({ id, barcode }) => [barcode, id]));
            const servings = products.flatMap(({ product, serving }) => {
              const food_id = ids.get(product.barcode!);
              return food_id && serving ? [{ ...serving, food_id, is_default: true }] : [];
            });
            if (servings.length) await tx.insert(foodServings).values(servings);
          }
          if (evidence.length) await tx.insert(foodMarketEvidence).values(evidence).onConflictDoNothing();
        }
        results.added += products.length;
        results.evidence += evidence.length;
        products = [];
        evidence = [];
      };
      for await (const input of readCisFoodRows(archive)) {
        const row = archiveRow.parse(input);
        ++results.read;
        const barcode = normalizeBarcode(row.barcode);
        if (!barcode || gtinKey(barcode) !== row.gtin14) throw new Error(`Invalid archive barcode ${row.barcode}`);
        for (const [country, source] of row.market_evidence) evidence.push({
          barcode: row.gtin14, country, source: evidenceSources[source], snapshot,
        });
        const isNonFood = isNonFoodTitle(row.name) || /пластиковое яйцо/iu.test(row.name) ||
          /(?:^|,)en:(?:non-food-products|pet-food|cat-food|dog-food)(?:,|$)/u.test(row.category_tags);
        if (isNonFood) unlistedKeys.add(row.gtin14);
        if (existing.has(row.gtin14)) {
          ++results.duplicates;
        } else {
          const item = createFood(row, barcode);
          if (!hasCatalogName(item.product.name) || isNonFood) {
            ++results.archivedWithoutIdentity;
          }
          products.push(item);
          existing.add(row.gtin14);
        }
        if (products.length >= batchSize || evidence.length >= batchSize) await flush();
      }
      await flush();
      if (!results.read) throw new Error('The CIS archive contained no products');
      if (!values.apply) return { ...results, mode: 'preview' };

      const normalized = await normalizeNames(tx);
      const [visibility] = await executeRows<{ visible: number; hidden: number; updated: number }>(tx, sql`
        with markets as materialized (
          select distinct catalog_gtin_key(barcode) as gtin from food_market_evidence
          where country in (${sql.join(countries.map((country) => sql`${country}`), sql`, `)})
        ), flags as materialized (
          select f.id, (m.gtin is null and not (f.source = 'usda' and f.barcode is null and catalog_reference_ingredient(f)))
            or excluded.key is not null or f.name collate "und-x-icu" !~ '[[:alpha:]]' as hidden
          from foods f left join markets m on m.gtin = f.gtin_key
          left join jsonb_array_elements_text(${JSON.stringify([...unlistedKeys])}::jsonb) excluded(key) on excluded.key = f.gtin_key
          where f.source not in ('user', 'recipe')
        ), updated as (
          update foods f set catalog_hidden = flags.hidden from flags where f.id = flags.id
          and f.catalog_hidden is distinct from flags.hidden returning 1
        )
        select count(*) filter (where not hidden)::int as visible, count(*) filter (where hidden)::int as hidden,
          (select count(*)::int from updated) as updated from flags
      `);
      const state = { consumed: results.read, report: { snapshot }, finished: true };
      await tx.insert(foodImportRuns).values({ id: cisCatalogScopeKey, ...state })
        .onConflictDoUpdate({ target: foodImportRuns.id, set: state });
      return { ...results, normalized, ...visibility, mode: 'apply' };
    });
    console.log(JSON.stringify(report, null, 2));
  }
} finally {
  await db.close();
}
