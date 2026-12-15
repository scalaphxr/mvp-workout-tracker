import { describe, expect, it } from 'vitest';

import { type AcceptanceFood, CatalogAcceptanceFixture, evaluateCatalogAcceptance } from './catalog-acceptance';

const panel = { kcal: 100, protein: 10, fat: 4, carbs: 6 };
const barcode = (i: number) => {
  const digits = `900${String(i).padStart(9, '0')}`;
  const sum = [...digits].reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
  return digits + (10 - sum % 10) % 10;
};

function sample(productCount = 100, dishCount = 30, mixedBasis = false) {
  const products = Array.from({ length: productCount }, (_, i):
    ReturnType<typeof CatalogAcceptanceFixture.parse>['products'][number] => ({
    barcode: barcode(i), query: `Тестовый товар ${i}`, name: `Тестовый товар ${i}`,
    brand: 'Тестовый бренд', retailer: `Тестовая сеть ${i % 2}`, evidence: `mock-label-${i}`,
    auditedOn: '2026-01-01', ...(mixedBasis && i % 2 === 1 ? { per100ml: panel } : { per100g: panel }),
  }));
  const dishes = Array.from({ length: dishCount }, (_, i) => ({
    query: `Тестовое блюдо ${i}`, variants: [`Вариант А ${i}`, `Вариант Б ${i}`], evidence: `mock-dish-${i}`,
  }));
  const food = (id: string, name: string, code: string | null, brand: string | null): AcceptanceFood => ({
    id, name, barcode: code, brand, serving_unit: 'g', unknown_macros: [], ...panel,
  });
  const cards = products.map((p, i): AcceptanceFood => ({ ...food(String(i), p.name, p.barcode, p.brand),
    serving_unit: p.per100ml ? 'ml' : 'g' }));
  const searches = new Map<string, readonly AcceptanceFood[]>([
    ...products.map((p, i) => [p.query, [cards[i]!]] as const),
    ...dishes.map((d, i) => [d.query, d.variants.map((v, j) => food(`dish-${i}-${j}`, v, null, null))] as const),
  ]);
  const scans = new Map(cards.map((card) => [card.barcode!, card]));
  return { products, dishes, searches, scans, run: () => evaluateCatalogAcceptance({ products, dishes }, {
    search: async (q) => searches.get(q) ?? [], barcode: async (code) => scans.get(code) ?? null,
  }) };
}

describe('independent catalog acceptance', () => {
  it('passes at 95 of 100 products and 30 of 30 dishes, but not at 94 products', async () => {
    const fixture = sample();
    for (const product of fixture.products.slice(0, 5)) fixture.searches.delete(product.query);
    expect(await fixture.run()).toMatchObject({ status: 'pass', productLookup: { hits: 95 }, dishSearch: { hits: 30 } });
    fixture.searches.delete(fixture.products[5]!.query);
    expect(await fixture.run()).toMatchObject({ status: 'fail', productLookup: { hits: 94 } });
  });

  it('requires the same result ID, audits partial hits and rejects unknown macros', async () => {
    const fixture = sample();
    const product = fixture.products[0]!;
    fixture.scans.set(product.barcode, { ...fixture.scans.get(product.barcode)!, id: 'other', name: 'Wrong name', brand: 'Wrong',
      unknown_macros: ['fat'], kcal: 120 });
    expect(await fixture.run()).toMatchObject({ status: 'fail', productLookup: { hits: 99 }, productLabels: { failed: 1 } });
    const { products } = await fixture.run();
    expect(products[0]?.labelIssues).toEqual(expect.arrayContaining([
      expect.stringContaining('name:'), expect.stringContaining('brand:'),
      expect.stringContaining('fat: unknown'), expect.stringContaining('kcal: expected'),
    ]));
  });

  it('audits the displayed Russian product name, not a hidden matching fallback', async () => {
    const fixture = sample();
    const product = fixture.products[0]!;
    const card = fixture.scans.get(product.barcode)!;
    fixture.searches.set(product.query, [{ ...card, names: { ru: 'Другой товар' } }]);
    const report = await fixture.run();
    expect(report).toMatchObject({ status: 'fail', productLookup: { hits: 100 }, productLabels: { failed: 1 } });
    expect(report.products[0]?.labelIssues).toEqual(['search 0: name: expected Тестовый товар 0; got Другой товар']);
    fixture.searches.set(product.query, [{ ...card, name: 'Fallback name', names: { ru: product.name } }]);
    expect(await fixture.run()).toMatchObject({ status: 'pass' });
  });

  it('audits the barcode as-sold panel even when the flat fields match the package', async () => {
    const fixture = sample(100, 30, true);
    const product = fixture.products[1]!;
    const card = fixture.scans.get(product.barcode)!;
    const check = async (as_sold: NonNullable<AcceptanceFood['nutrition']>['profiles']['as_sold']) => {
      fixture.scans.set(product.barcode, { ...card, nutrition: { profiles: { as_sold } } });
      return fixture.run();
    };
    for (const [normalized, actual] of [[null, 'unavailable'], [{ amount: 1, unit: 'ml' }, 'per 1 ml'],
      [{ amount: 100, unit: 'g' }, 'per 100 g']] as const) {
      const report = await check({ normalized, values: panel });
      expect(report).toMatchObject({ status: 'fail', productLookup: { hits: 100 }, productLabels: { failed: 1 } });
      expect(report.products[1]?.labelIssues).toEqual([`barcode 1: as_sold basis: expected per 100 ml; got ${actual}`]);
    }
    const normalized = { amount: 100, unit: 'ml' } as const;
    const report = await check({ normalized, values: { kcal: 120, protein: 10, carbs: 6 } });
    expect(report).toMatchObject({ status: 'fail', productLabels: { failed: 1 } });
    expect(report.products[1]?.labelIssues).toEqual(['barcode 1: as_sold kcal: expected 100; got 120', 'barcode 1: as_sold fat: unknown']);
    expect(await check({ normalized, values: panel })).toMatchObject({ status: 'pass' });
  });

  it('applies unchanged acceptance thresholds to a full mixed-basis synthetic sample', async () => {
    const fixture = sample(100, 30, true);
    for (const product of fixture.products.slice(0, 5)) fixture.searches.delete(product.query);
    expect(await fixture.run()).toMatchObject({ status: 'pass', productLookup: { hits: 95 }, productLabels: { failed: 0 },
      dishSearch: { hits: 30 } });
    const mass = fixture.products[6]!;
    const volume = fixture.products[7]!;
    fixture.searches.set(mass.query, [{ ...fixture.scans.get(mass.barcode)!, serving_unit: 'ml' }]);
    fixture.scans.set(volume.barcode, { ...fixture.scans.get(volume.barcode)!, serving_unit: 'g' });
    const report = await fixture.run();
    expect(report).toMatchObject({ status: 'fail', productLookup: { hits: 95 }, productLabels: { failed: 2 } });
    expect(report.products[6]?.labelIssues).toEqual(['search 6: basis: expected per 100 g; got unit ml']);
    expect(report.products[7]?.labelIssues).toEqual(['barcode 7: basis: expected per 100 ml; got unit g']);
  });

  it('checks volume macros at the existing tolerance and rejects a portion with identical numbers', async () => {
    const fixture = sample(2, 1, true);
    const product = fixture.products[1]!;
    const card = fixture.scans.get(product.barcode)!;
    fixture.searches.set(product.query, [{ ...card, protein: panel.protein + 1e-7 }]);
    fixture.scans.set(product.barcode, { ...card, protein: panel.protein + 1e-5 });
    expect((await fixture.run()).products[1]?.labelIssues).toEqual(['barcode 1: protein: expected 10; got 10.00001']);
    fixture.scans.set(product.barcode, { ...card, serving_unit: 'portion' });
    expect((await fixture.run()).products[1]?.labelIssues).toEqual(['barcode 1: basis: expected per 100 ml; got unit portion']);
  });

  it('rejects missing, dual, invalid and unsupported label panels', () => {
    const { per100g: _mass, per100ml: _volume, ...identity } = sample(1, 0).products[0]!;
    for (const fields of [{}, { per100g: panel, per100ml: panel }, { per100g: panel, per100ml: null },
      { per100g: panel, per100ml: undefined },
      { per100ml: { ...panel, fat: -1 } }, { per100g: { ...panel, carbs: '6' } },
      { per100ml: { kcal: 100, protein: 10, fat: 4 } }, { perServing: panel }]) {
      expect(CatalogAcceptanceFixture.safeParse({ products: [{ ...identity, ...fields }], dishes: [] }).success).toBe(false);
    }
  });

  it('requires an explicit audited absence of brand and rejects an invented brand', async () => {
    const fixture = sample();
    const product = fixture.products[0]!;
    product.brand = null;
    const card = { ...fixture.scans.get(product.barcode)!, brand: null };
    fixture.searches.set(product.query, [card]);
    expect(await fixture.run()).toMatchObject({ status: 'fail', productLabels: { failed: 1 } });
    fixture.scans.set(product.barcode, card);
    expect(await fixture.run()).toMatchObject({ status: 'pass' });
    expect(CatalogAcceptanceFixture.safeParse({ products: [{ ...product, brand: undefined }], dishes: [] }).success).toBe(false);
  });

  it('does not count two different IDs with the same displayed Russian dish name as two variants', async () => {
    const fixture = sample();
    const dish = fixture.dishes[0]!;
    fixture.searches.set(dish.query, fixture.searches.get(dish.query)!.map((food) => ({
      ...food, names: { ru: dish.variants[0]! },
    })));
    expect(await fixture.run()).toMatchObject({ status: 'fail', dishSearch: { hits: 29 } });
  });

  it('does not let a packaged namesake stand in for a missing generic dish', async () => {
    const fixture = sample();
    const dish = fixture.dishes[0]!;
    const [first, second] = fixture.searches.get(dish.query)!;
    for (const identity of [{ brand: 'Тестовый бренд' }, { barcode: barcode(555) }]) {
      fixture.searches.set(dish.query, [{ ...first!, ...identity }, second!]);
      expect(await fixture.run()).toMatchObject({ status: 'fail', dishSearch: { hits: 29 } });
    }
  });

  it('requires separate result cards for all variants in the same dish search', async () => {
    const fixture = sample();
    const dish = fixture.dishes[0]!;
    const first = fixture.searches.get(dish.query)![0]!;
    fixture.searches.set(dish.query, [{ ...first, names: { ru: dish.variants[1]! } }]);
    expect(await fixture.run()).toMatchObject({ status: 'fail', dishSearch: { hits: 29, thresholdMet: false } });
  });

  it('labels small samples diagnostic even with perfect matches', async () => {
    const fixture = sample(2, 1);
    expect(await fixture.run()).toMatchObject({ status: 'diagnostic', productLookup: { thresholdMet: true },
      dishSearch: { thresholdMet: true } });
  });

  it('rejects duplicate controls rather than letting them inflate the denominator', async () => {
    const fixture = sample(2, 1);
    fixture.products.push({ ...fixture.products[0]! });
    await expect(fixture.run()).rejects.toThrow('Duplicate product GTIN');
  });
});
