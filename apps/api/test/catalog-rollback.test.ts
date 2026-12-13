import { createDb } from '@mvp/db';
import { expect, it } from 'vitest';
import { importFoodRows } from '../scripts/food-import';
import { mapUsda } from '../scripts/food-sources';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { copyOffline, rehearseRollback } from '../scripts/rehearse-catalog';

it.each(['ok', 'before', 'source pid', 'copy pid', 'source hash', 'copy hash'])('offline snapshot: %s', async mode => {
  const root = await mkdtemp(join(tmpdir(), 'catalog-test-'));
  const source = join(root, 'source'), copy = join(root, 'copy');
  const pid = join(mode === 'copy pid' ? copy : source, 'postmaster.pid');
  try {
    await mkdir(join(source, 'base'), { recursive: true });
    await writeFile(join(source, 'base', 'data'), 'a');
    if (mode === 'before') await writeFile(pid, '123');
    const run = copyOffline(source, copy, async (...args) => {
      await cp(...args);
      if (mode.endsWith('pid')) await writeFile(pid, '123');
      if (mode.endsWith('hash')) await writeFile(join(mode === 'copy hash' ? copy : source, 'base', 'data'), 'b');
    });
    if (mode === 'ok') return await run;
    await expect(run).rejects.toThrow(mode.endsWith('hash') ? /SHA256/ : /postmaster\.pid/);
    if (!mode.endsWith('hash')) expect(await readFile(pid, 'utf8')).toBe('123');
  } finally { await rm(root, { recursive: true, force: true }); }
});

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
