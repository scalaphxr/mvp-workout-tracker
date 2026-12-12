import { describe, expect, it } from 'vitest';

import { type AcceptanceFood, evaluateCatalogAcceptance } from './catalog-acceptance';

const panel = { kcal: 100, protein: 10, fat: 4, carbs: 6 };
const barcode = (i: number) => {
  const digits = `900${String(i).padStart(9, '0')}`;
  const sum = [...digits].reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
  return digits + (10 - sum % 10) % 10;
};

function sample(productCount = 100, dishCount = 30) {
  const products = Array.from({ length: productCount }, (_, i) => ({
    barcode: barcode(i), query: `Тестовый товар ${i}`, name: `Тестовый товар ${i}`,
    brand: 'Тестовый бренд', retailer: `Тестовая сеть ${i % 2}`, evidence: `mock-label-${i}`,
    auditedOn: '2026-01-01', per100g: panel,
  }));
  const dishes = Array.from({ length: dishCount }, (_, i) => ({
    query: `Тестовое блюдо ${i}`, variants: [`Вариант А ${i}`, `Вариант Б ${i}`], evidence: `mock-dish-${i}`,
  }));
  const food = (id: string, name: string, code: string | null, brand: string | null): AcceptanceFood => ({
    id, name, barcode: code, brand, serving_unit: 'g', unknown_macros: [], ...panel,
  });
  const cards = products.map((p, i) => food(String(i), p.name, p.barcode, p.brand));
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
      serving_unit: 'ml', unknown_macros: ['fat'], kcal: 120 });
    expect(await fixture.run()).toMatchObject({ status: 'fail', productLookup: { hits: 99 }, productLabels: { failed: 1 } });
    const { products } = await fixture.run();
    expect(products[0]?.labelIssues).toEqual(expect.arrayContaining([
      expect.stringContaining('name:'), expect.stringContaining('brand:'), expect.stringContaining('basis:'),
      expect.stringContaining('fat: unknown'), expect.stringContaining('kcal: expected'),
    ]));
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
