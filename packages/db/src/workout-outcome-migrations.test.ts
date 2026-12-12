import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import Database from 'better-sqlite3';
import { drizzle as sqliteDrizzle } from 'drizzle-orm/better-sqlite3';
import { migrate as migrateSqlite } from 'drizzle-orm/expo-sqlite/migrator';
import { drizzle as pgDrizzle } from 'drizzle-orm/pglite';
import { migrate as migratePg } from 'drizzle-orm/pglite/migrator';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

import { sessionPositionOutcomes, sessions, users } from './schema';
import { localMigrations, outbox, session_position_outcomes, sessions as localSessions } from './sqlite';

const sessionId = 'c3cbfc39-cad5-4eb1-b40a-247798b0f43c';
const itemId = 'e9292d48-2633-4ba8-b935-25baa3f188a9';
const stamp = '2026-10-04T10:00:00.000Z';
const ownerId = '81c09c15-1336-41ac-afd1-ad2c834fd16f';

it('upgrades SQLite without backfill and queues only locally written outcomes', async () => {
  const engine = new Database(':memory:');
  engine.pragma('foreign_keys = ON');
  const db = sqliteDrizzle(engine);
  try {
    await migrateSqlite(db as never, {
      ...localMigrations,
      journal: { entries: localMigrations.journal.entries.filter(({ idx }) => idx <= 8) },
    });
    const stamps = { created_at: stamp, updated_at: stamp };
    db.insert(localSessions).values({
      ...stamps, id: sessionId, cycle_number: 1, status: 'finished', started_at: stamp, finished_at: stamp, notes: 'legacy',
    }).run();
    const queued = db.select().from(outbox).all();
    expect(queued).toContainEqual({ row_id: sessionId, table_name: 'sessions' });

    await migrateSqlite(db as never, {
      ...localMigrations,
      journal: { entries: localMigrations.journal.entries.filter(({ tag }) => tag !== '0011_slot_revision') },
    });
    engine.prepare(`insert into session_position_outcomes
      (id, created_at, updated_at, session_id, program_item_id, outcome) values (?, ?, ?, ?, ?, ?)`)
      .run('legacy-outcome', stamp, stamp, sessionId, 'legacy-item', 'skipped');
    const queuedBeforeRevision = db.select().from(outbox).all();
    await migrateSqlite(db as never, localMigrations);
    await migrateSqlite(db as never, localMigrations);
    expect(db.select().from(localSessions).all()).toMatchObject([{ id: sessionId, notes: 'legacy' }]);
    expect(db.select().from(session_position_outcomes).all()).toMatchObject([{ id: 'legacy-outcome', slot_revision: null }]);
    expect(db.select().from(outbox).all()).toEqual(queuedBeforeRevision);

    const outcome = { ...stamps, session_id: sessionId, program_item_id: itemId, outcome: 'removed' as const };
    db.insert(session_position_outcomes).values({ ...outcome, id: 'outcome', slot_revision: 'new-version' }).run();
    expect(() => db.insert(session_position_outcomes).values({ ...outcome, id: 'duplicate' }).run()).toThrow(/unique/i);
    expect(() => db.insert(session_position_outcomes).values({
      ...outcome, id: 'invalid', program_item_id: 'other', outcome: 'replaced',
    }).run()).toThrow(/check/i);
    expect(db.select().from(session_position_outcomes).all()).toContainEqual(expect.objectContaining({
      program_item_id: itemId, outcome: 'removed', slot_revision: 'new-version',
    }));
    expect(db.select().from(outbox).all()).toEqual([
      ...queuedBeforeRevision, { row_id: 'outcome', table_name: 'session_position_outcomes' },
    ]);
  } finally {
    engine.close();
  }
});

it('upgrades PostgreSQL without backfill and stores one outcome per historical position', async () => {
  const migrations = fileURLToPath(new URL('../drizzle', import.meta.url));
  const prior = await mkdtemp(join(tmpdir(), 'mvp-outcomes-upgrade-'));
  const engine = new PGlite({ extensions: { pg_trgm } });
  const db = pgDrizzle(engine);
  try {
    await cp(migrations, prior, { recursive: true });
    const journalFile = join(prior, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalFile, 'utf8')) as { entries: { tag: string }[] };
    journal.entries = journal.entries.filter(({ tag }) => tag !== '0038_slot_revision');
    await writeFile(journalFile, JSON.stringify(journal));
    await migratePg(db, { migrationsFolder: prior });
    await db.insert(users).values({ id: ownerId });
    await db.insert(sessions).values({
      id: sessionId, ownerId, cycleNumber: 1, status: 'finished', startedAt: new Date(stamp), notes: 'legacy',
    });

    const legacyId = 'c0dd9923-fe71-4e16-9b82-a79a342e3315';
    await engine.query(`insert into session_position_outcomes
      (id, owner_id, session_id, program_item_id, outcome) values ($1, $2, $3, $4, 'skipped')`,
    [legacyId, ownerId, sessionId, ownerId]);
    await migratePg(db, { migrationsFolder: migrations });
    await migratePg(db, { migrationsFolder: migrations });
    expect(await db.select().from(sessions)).toMatchObject([{ id: sessionId, notes: 'legacy' }]);
    expect(await db.select().from(sessionPositionOutcomes)).toMatchObject([{ id: legacyId, slotRevision: null }]);

    const outcome = { ownerId, sessionId, programItemId: itemId, outcome: 'removed' as const };
    await db.insert(sessionPositionOutcomes).values({ ...outcome, id: '3acc3553-b9a8-4971-a191-ace91a9bac57', slotRevision: 'new-version' });
    await expect(db.insert(sessionPositionOutcomes).values({
      ...outcome, id: '0a1e1bac-5d4b-4725-a848-4b1549538513',
    })).rejects.toMatchObject({ cause: { code: '23505' } });
    await expect(db.insert(sessionPositionOutcomes).values({
      ...outcome, id: 'b264e987-c68b-4bb7-ac37-b4dc0421df14', programItemId: legacyId, outcome: 'replaced',
    })).rejects.toMatchObject({ cause: { code: '23514' } });
    expect(await db.select().from(sessionPositionOutcomes)).toContainEqual(expect.objectContaining({
      programItemId: itemId, outcome: 'removed', slotRevision: 'new-version',
    }));
  } finally {
    await engine.close();
    await rm(prior, { recursive: true, force: true });
  }
}, 20_000);
