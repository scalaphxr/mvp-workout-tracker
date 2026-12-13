import { createDb } from '@mvp/db';
import { expect, it } from 'vitest';
import { importFoodRows } from '../scripts/food-import';
import { mapUsda } from '../scripts/food-sources';
import { rehearseRollback } from '../scripts/rehearse-catalog';

it('rolls back a catalog addition and a revision with changed nutrition and servings', async () => {
  const handle = await createDb('pglite://memory');
  try {
    await handle.migrate();
    const milk = (fdcId: number, kcal: number, grams: number) => {
      const item = mapUsda({ fdcId, description: 'Sample milk',
        foodNutrients: [{ nutrient: { id: 1008, unitName: 'kcal' }, amount: kcal }] }, false)!;
      return { food: { ...item.food, provider_revision: kcal }, servings: [{ label: 'Cup', grams }] };
    };
    async function* seed() { yield milk(90001, 48, 200); }
    expect(await importFoodRows(handle.db, seed())).toMatchObject({ added: 1 });
    const sample = [milk(90001, 63, 250), milk(90002, 52, 180)];
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(await rehearseRollback(handle.db, sample)).toMatchObject({
        write: { added: 1, updated: 1 }, repeat: { skipped: 2 },
      });
    }
  } finally {
    await handle.close();
  }
}, 30_000);
