import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

import { diaryEntries, users } from './schema';

it('upgrades a populated food diary and keeps the quantity, original facts and goals', async () => {
  const allMigrations = fileURLToPath(new URL('../drizzle', import.meta.url));
  const base = await mkdtemp(join(tmpdir(), 'mvp-food-upgrade-'));
  const engine = new PGlite({ extensions: { pg_trgm } });
  const db = drizzle(engine);
  try {
    await cp(allMigrations, base, { recursive: true });
    const journalFile = join(base, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalFile, 'utf8')) as { entries: { idx: number }[] };
    journal.entries = journal.entries.filter(({ idx }) => idx <= 11);
    await writeFile(journalFile, JSON.stringify(journal));
    await migrate(db, { migrationsFolder: base });

    const user = '81c09c15-1336-41ac-afd1-ad2c834fd16f';
    await db.insert(users).values({ id: user }).returning({ id: users.id });
    const product = await engine.query<{ id: string }>(`insert into foods (name,serving_unit,source,kcal,protein,fat,carbs)
      values ('Milk','ml','usda',50,3,2,5) returning id`);
    const snapshot = { kcal: 50, protein: 3, fat: 2, carbs: 5, fiber: null, sugar: null, saturated_fat: null,
      sodium_mg: null, micronutrients: { calcium_mg: 120 } };
    await engine.query(`insert into diary_entries
      (user_id,date,meal_type,food_id,food_name_snapshot,per_100_snapshot,grams,kcal,protein,fat,carbs,micronutrients_snapshot)
      values ($1,'2026-11-25','breakfast',$2,'Milk',$3,200,100,6,4,10,'{"calcium_mg":240}')`,
    [user, product.rows[0]!.id, snapshot]);
    await engine.query('insert into nutrition_goals (user_id,kcal_target,protein_g,fat_g,carbs_g) values ($1,2000,110,60,220)', [user]);
    await migrate(db, { migrationsFolder: allMigrations });
    await migrate(db, { migrationsFolder: allMigrations });

    expect(await db.select().from(diaryEntries)).toMatchObject([{
      date: '2026-11-25', meal_type: 'breakfast', food_name_snapshot: 'Milk', serving_unit: 'ml',
      grams: 200, kcal: 100, per_100_snapshot: snapshot, micronutrients_snapshot: { calcium_mg: 240 },
      source_id: null, unknown_macros: [],
    }]);
    expect((await engine.query('select kcal_target from nutrition_goals')).rows).toEqual([{ kcal_target: '2000' }]);
  } finally {
    await engine.close();
    await rm(base, { recursive: true, force: true });
  }
}, 20_000);
