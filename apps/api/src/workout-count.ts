import { and, eq, isNull, sessions, sql } from '@mvp/db';

import type { AuthDeps } from './auth';

/** Counts server-owned sessions. Sync ownership does not establish who originally logged them. */
export async function countCompletedWorkouts(db: AuthDeps['db'], userId: string): Promise<number> {
  const [result] = await db.select({ total: sql`count(*)`.mapWith(Number) }).from(sessions).where(and(
    eq(sessions.ownerId, userId),
    eq(sessions.status, 'finished'),
    sql`${sessions.finishedAt} is not null`,
    isNull(sessions.deletedAt),
  ));
  return result?.total ?? 0;
}
