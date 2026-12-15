# E4 catalog acceptance: audited fixtures

Use this flow to check a catalog snapshot against an independently audited control list. The [E4 specification](../SPEC.md) calls for products from several Russian retail chains and popular dishes, with roughly 100 products and 30 dishes. Do not select controls from the database, search results, import manifests, or previous hit reports: that would leave missing products out of the denominator.

## Sample and audit before running

1. Collect controls from current packaging and store shelves or retailer listings. Cover multiple chains, common categories, brands and package sizes. Treat package sizes with different GTINs as separate products if sampled; do not count one GTIN twice because two stores carry it. Pick popular dishes and their genuinely distinct variants independently of the catalog, and freeze the list and queries before the first run. Keep misses in the fixture; fix the catalog and rerun the same list.
2. For each product, record the printed GTIN as a string (keep leading zeros), the name and brand as labelled, the chain, and a query a person would actually type. The query need not be the exact label; the expected `name` and `brand` are audited labels, not strings copied from a current result. Take kcal and grams of protein, fat, and carbohydrates on the printed **per-100 g** or **per-100 mL** basis from the current pack or manufacturer. Record the evidence and audit date. Do not substitute a per-serving panel, convert volume to mass, or turn unknown into zero. Report any sampled products that cannot be represented by this schema separately, rather than silently dropping them.
3. For each dish, choose one realistic base query and list every expected variant as a separate exact display label, for example labels distinguishing beef from lamb. Confirm labels, spellings and variant distinctions against documented recipes or composition sources you have permission to use. Check variant nutrition and units separately against those sources. The evaluator does not try alternate queries or infer that synonyms, transliterations, punctuation differences, or reordered words are equivalent. If alternate spellings matter, record which is the fixed query and test the others separately rather than retrying misses or inflating the denominator.
4. Use stable evidence references (public manufacturer pages or controlled artifact IDs), preserving the source, date and package/recipe version in an audit record. A reviewer should be able to trace every expected value and label. Keep only the relevant packaging panel or source excerpt: crop out people, receipts, addresses, loyalty cards and other personal data; remove image metadata and avoid private links, tokens, personal identifiers or account data in fixture fields. Treat the JSON report the same way: it echoes fixture entries. Do not share database credentials or private snapshots.

## Fixture JSON

The validator is `CatalogAcceptanceFixture` in [`apps/api/scripts/catalog-acceptance.ts`](../apps/api/scripts/catalog-acceptance.ts). The top-level object requires `products` and `dishes` arrays; there are no optional fields inside their entries:

| Entry | Required fields |
| --- | --- |
| `products[]` | `barcode`: checksummed GTIN string; `query`: string, at most 100 characters; `name`, `retailer`, `evidence`: strings; `brand`: string or explicit `null` for a verified unbranded product (not an unknown brand); `auditedOn`: ISO date (`YYYY-MM-DD`); exactly one of `per100g` or `per100ml`: object with numeric, finite, nonnegative `kcal`, `protein`, `fat`, `carbs`. |
| `dishes[]` | `query`: string, at most 100 characters; `evidence`: string; `variants`: nonempty array of expected name strings. There is no dish `auditedOn` field; track dates in the evidence record. |

Strings are trimmed and must be nonempty. Extra object keys are stripped by the validator. Evaluation rejects duplicate canonical GTINs, duplicate normalized dish queries, and duplicate normalized variant labels within a dish. Normalization for comparisons uses Unicode NFKC, lowercase, `ё` → `е`, trimming and whitespace collapse.

**Synthetic format example only.** The codes, values, names and evidence IDs below are test data, not an audit or evidence of any market result. This size can only produce `diagnostic` if evaluation completes.

```json
{
  "products": [
    {
      "barcode": "9000000000001",
      "query": "Синтетические хлопья",
      "name": "Синтетические хлопья 250 г",
      "brand": "Демо-марка",
      "retailer": "Демо-сеть",
      "evidence": "synthetic-label-001",
      "auditedOn": "2026-01-01",
      "per100g": { "kcal": 100, "protein": 10, "fat": 4, "carbs": 6 }
    },
    {
      "barcode": "9000000000018",
      "query": "Синтетический напиток",
      "name": "Синтетический напиток 250 мл",
      "brand": "Демо-марка",
      "retailer": "Демо-сеть",
      "evidence": "synthetic-label-002",
      "auditedOn": "2026-01-01",
      "per100ml": { "kcal": 42, "protein": 0, "fat": 0, "carbs": 10.5 }
    }
  ],
  "dishes": [
    {
      "query": "Синтетическое рагу",
      "evidence": "synthetic-recipes-001",
      "variants": ["Синтетическое рагу с фасолью", "Синтетическое рагу с грибами"]
    }
  ]
}
```

## Run and read the report

From the repository root, set `DATABASE_URL` in the environment to an existing, migrated catalog snapshot, then run:

```sh
pnpm --filter @mvp/api exec tsx scripts/catalog-acceptance-cli.ts /absolute/path/to/audited-fixture.json
```

The CLI does not create, migrate, or seed the snapshot. It uses the real API handlers in-process as a guest. Each product gets one search page (`limit=20`) and one barcode lookup; each dish gets one search page. Live external food lookup is stubbed to return 404, so preexisting cached records can be evaluated but no live fallback can rescue a miss. Keep the fixture version, snapshot identifier and code revision with the JSON report.

- **Sample minimums:** 100 products, 30 dish queries, and 2 distinct normalized retailer labels. Below any minimum the report is `diagnostic`, even if all lookups succeed. Two retailer labels are the CLI floor, not proof of representative sampling across several chains.
- **Products:** At least **95%** must be found both ways. A hit requires the expected canonical GTIN and the very same catalog record ID on the search page and in the barcode response. The report audits same-GTIN search hits and any returned barcode card, even on a partial hit. **Zero** products may have label issues: expected displayed Russian name (`names.ru` with `name` as fallback), brand including verified absence, exact basis (`g` for `per100g`, `ml` for `per100ml`), and all four known macro values (absolute tolerance `1e-6`). A wrong barcode or basis fails even if the numeric values match. If the detail response includes a nutrition panel, its normalized as-sold basis and macros must also match.
- **Dishes:** **100%** of queries must return all declared variants on that page, with a different result ID for each expected label. For generic dishes, require a card without brand or barcode: a packaged namesake belongs in product controls. Only the displayed Russian name counts, with the same fallback as for products. Two IDs showing the same title cannot satisfy two different variants.
- `pass` requires all of the above; a full-size run below a threshold or with a label failure returns `fail`. `fail` and `diagnostic` exit with code 1. Invalid fixtures, HTTP errors or response validation errors abort instead of counting as misses.

## Inventory coverage and reviewed labels

Use a current, exclusive disposable copy of the catalog, especially for PGlite. From the repository root:

```sh
pnpm --filter @mvp/api exec tsx scripts/audit-food-database.ts
pnpm --filter @mvp/api exec tsx scripts/backfill-food-nutrition.ts --reviewed-labels
```

The 100% macro target is separate from the independent search threshold. `macro_target.visible` and `macro_target.all_public_including_hidden` each report `total`, `complete`, `missing` and `met`. The latter includes hidden and alias rows, never private user data. Both scopes must be nonempty with exactly zero incomplete cards. CLI search `pass` alone does not establish this.

The first command reports the denominator for public inventory that passes the search row filter, each of the four macros, each of the ten E3 micronutrients, and label identity indicators. A numeric zero counts as data; a missing field does not. For legacy cards without a structured panel, the audit uses the API's nutrition exclusions. `metrics.complete` instead checks the raw columns of all public rows, including hidden ones; do not use it as the E4 denominator. A non-placeholder title or a populated brand field does not in itself verify that the text matches the package. Generic dishes need no brand. Record the snapshot and the scope: these totals do not measure market-level availability.

A diagnostic run on a **Dec 6, 2026 local backup**, not the current release catalog: 38,707 visible packaged-product rows, 10,117 with all four macros, 389 with all ten E3 micronutrients, and 23,387 with a distinct brand field. These are stored-value counts, not independent package verification.

On a **Dec 13, 2026 local development copy**, the corrected audit found 13,449 of 38,707 visible packaged rows with all four macros, 400 with all ten E3 micronutrients, and 23,387 with a separate brand. The old count included one extra complete macro panel excluded by the API. Applying migration `0039` on this copy increased the other cohort from two to four rows, without changing packaged counts. These are not release or market measurements.

The second command is preview-only. For a reviewed correction, the exact GTIN, package quantity, cited label and panel basis must all match; printed values must not conflict. Explicit `--apply` is allowed only on a disposable local PGlite copy. Rerun the preview and verify nutrition history and the shown fields after applying. The current reviewed manifest covers two packages; both were already populated in the copy. A controlled test restored masked values and produced no updates on the next preview. It did not increase market coverage.

## What still needs acceptance testing

An offline evaluator pass is not device or market acceptance. The script cannot verify evidence, dates, source permissions, retailer coverage, packaging freshness, or whether the fixture was actually independent. It does not audit dish nutrition, missing micronutrients versus known zero, displayed units/labels, other spellings, ranking beyond the first page, or unrelated results that do not match the sampled GTINs. Review those separately against E4, including that variant cards are distinct dishes with the right nutrition and that missing micronutrients are never displayed as zero.

Run dynamic checks against the intended deployment separately, with the same frozen controls and documented conditions. Verify live fallback/caching behavior where applicable and do not count live-only hits as snapshot hits. On physical iOS and Android release builds, verify name search and the displayed cards, manual barcode entry and camera scanning (E5), and appropriate handling of unknown codes. For the SPEC speed check, use a stable connection, at least 50 measurements, and check that search shows results within 2 seconds in at least 95% of requests and shows a waiting state on delays. In-process CLI results do not measure those conditions.
