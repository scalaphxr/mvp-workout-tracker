import {
  and, desc, eq, inArray, isNotNull, isNull,
  program_days, program_items, programs, session_exercises, session_position_outcomes, sessions,
} from '@mvp/db/sqlite';
import {
  type ProgramExerciseAppearance,
  type RepeatedExerciseChangeRecommendation,
  recommendRepeatedExerciseChange,
} from '@mvp/domain';

import type { DataContext } from './context';
import { programSlotRevision } from './program-position-outcome';

/** Read-only T4 suggestion for the current exercise of a live program item. */
export function getProgramPositionSuggestion(
  ctx: DataContext,
  itemId: string,
): RepeatedExerciseChangeRecommendation | null {
  const slot = ctx.db.select({ item: program_items, day: program_days }).from(program_items)
    .innerJoin(program_days, eq(program_days.id, program_items.program_day_id))
    .innerJoin(programs, eq(programs.id, program_days.program_id))
    .where(and(eq(program_items.id, itemId), isNull(program_items.deleted_at),
      isNull(program_days.deleted_at), isNull(programs.deleted_at))).get();
  if (!slot) return null;

  const { item, day } = slot;
  const revision = programSlotRevision(item, day);
  const newest = ctx.db.select({
    sessionId: sessions.id, finishedAt: sessions.finished_at, outcome: session_position_outcomes,
  }).from(sessions)
    .innerJoin(program_days, and(eq(program_days.id, sessions.program_day_id),
      eq(program_days.program_id, day.program_id), eq(program_days.kind, 'regular')))
    .leftJoin(session_position_outcomes, and(eq(session_position_outcomes.session_id, sessions.id),
      eq(session_position_outcomes.program_item_id, itemId), isNull(session_position_outcomes.deleted_at)))
    .where(and(eq(sessions.program_id, day.program_id),
      day.kind === 'regular' ? eq(sessions.program_day_id, day.id) : undefined,
      eq(sessions.status, 'finished'), isNotNull(sessions.finished_at), isNull(sessions.deleted_at)))
    .orderBy(desc(sessions.started_at), desc(sessions.id)).limit(3).all();
  // Keep sessions with absent, legacy, or stale snapshots as barriers rather than bridging them.
  if (newest.length < 3 || newest.some(({ outcome }) => outcome?.slot_revision !== revision || outcome.outcome === 'unknown')) {
    return null;
  }

  const terminalRows = ctx.db.select().from(session_exercises).where(and(
    eq(session_exercises.program_item_id, itemId),
    inArray(session_exercises.session_id, newest.map(({ sessionId }) => sessionId)),
  )).all();
  const appearances: ProgramExerciseAppearance[] = [];
  for (const { sessionId, finishedAt, outcome } of newest.reverse()) {
    // Splits leave the slot ID on the terminal fragment only. A removal keeps its tombstone.
    // Use this recorded lineage for identity, never the outcome kind or current plan alone.
    const [terminal, duplicate] = terminalRows.filter((row) => row.session_id === sessionId);
    if (!terminal || duplicate || !outcome || !finishedAt || terminal.updated_at > finishedAt ||
      (terminal.substituted_from_id ?? terminal.exercise_id) !== item.exercise_id) return null;

    switch (outcome.outcome) {
      case 'performed':
        appearances.push({ outcome: 'performed' });
        break;
      case 'removed':
        if (terminal.deleted_at === null) return null;
        appearances.push({ outcome: 'removed' });
        break;
      case 'skipped':
        if (terminal.deleted_at !== null || terminal.exercise_id !== item.exercise_id) return null;
        appearances.push({ outcome: 'skipped' });
        break;
      case 'replaced':
        if (!outcome.replacement_exercise_id || terminal.deleted_at !== null || terminal.exercise_id === item.exercise_id ||
          terminal.exercise_id !== outcome.replacement_exercise_id) return null;
        appearances.push({ outcome: 'replaced', replacementId: outcome.replacement_exercise_id });
        break;
      default:
        return null;
    }
  }
  return recommendRepeatedExerciseChange(appearances);
}
