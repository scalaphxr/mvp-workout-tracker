import { and, eq, inArray, isNull, session_exercises, session_position_outcomes, set_logs } from '@mvp/db/sqlite';

import { type DataContext, fresh } from './context';
import { buildProgramPositionSnapshots, type CompletedPositionEvidence } from './program-position-outcome';
import { getSyncState, setSyncState } from './sync';

interface PositionLineage {
  itemId: string;
  originalExerciseId: string;
  fragmentIds: string[];
  readonly slotRevision?: string; // Older staged rosters have no known revision.
  ambiguous?: boolean;
}

// Local-only staging. No outcome rows exist until completion.
const key = (sessionId: string) => `workout-outcome-lineage:${sessionId}`;
const load = (ctx: DataContext, sessionId: string): PositionLineage[] | null => {
  const value = getSyncState(ctx, key(sessionId));
  return value === null ? null : JSON.parse(value) as PositionLineage[];
};

export function captureWorkoutRoster(ctx: DataContext, sessionId: string, rows: readonly {
  id: string; exercise_id: string; program_item_id: string; slotRevision: string;
}[]): void {
  const roster: PositionLineage[] = rows.map((row) => ({
    itemId: row.program_item_id, originalExerciseId: row.exercise_id, fragmentIds: [row.id], slotRevision: row.slotRevision,
  }));
  setSyncState(ctx, key(sessionId), JSON.stringify(roster));
}

export function recordWorkoutSplit(ctx: DataContext, sessionId: string, before: string, after: string): void {
  const roster = load(ctx, sessionId);
  const position = roster?.find(({ fragmentIds }) => fragmentIds.includes(before));
  if (!position) return;
  if (position.fragmentIds.at(-1) === before) position.fragmentIds.push(after);
  else position.ambiguous = true; // A detached fragment was split again, not the terminal row.
  setSyncState(ctx, key(sessionId), JSON.stringify(roster));
}

export function discardWorkoutRoster(ctx: DataContext, sessionId: string): void {
  setSyncState(ctx, key(sessionId), null);
}

export function persistWorkoutOutcomes(ctx: DataContext, sessionId: string): void {
  const roster = load(ctx, sessionId);
  if (!roster) return; // A legacy or remote workout has no captured roster on this device.
  const rows = ctx.db.select().from(session_exercises).where(eq(session_exercises.session_id, sessionId)).all();
  const byId = new Map(rows.map((row) => [row.id, row]));
  const revisions = new Map(roster.map(({ itemId, slotRevision }) => [itemId, slotRevision]));
  const evidence = new Map<string, CompletedPositionEvidence>();
  for (const { itemId, originalExerciseId, fragmentIds, ambiguous } of roster) {
    if (ambiguous) continue;
    const terminal = byId.get(fragmentIds.at(-1)!);
    // Unobserved mutations (e.g. a split on another device) must not manufacture evidence.
    if (!terminal || terminal.program_item_id !== itemId ||
      rows.some((row) => row.program_item_id === itemId && row.id !== terminal.id) ||
      fragmentIds.some((id) => !byId.has(id))) continue;
    if (terminal.exercise_id !== originalExerciseId && terminal.substituted_from_id !== originalExerciseId) continue;
    const originalIds = fragmentIds.filter((id) => {
      const row = byId.get(id)!;
      return row.deleted_at === null && row.exercise_id === originalExerciseId;
    });
    const originalSets = originalIds.length ? ctx.db.select({ is_warmup: set_logs.is_warmup }).from(set_logs)
      .where(and(inArray(set_logs.session_exercise_id, originalIds), isNull(set_logs.deleted_at))).all() : [];
    evidence.set(itemId, {
      originalSets,
      terminal: terminal.deleted_at !== null ? { kind: 'removed' }
        : terminal.exercise_id === originalExerciseId ? { kind: 'unchanged' }
        : { kind: 'replaced', exerciseId: terminal.exercise_id },
    });
  }
  for (const { programItemId, outcome } of buildProgramPositionSnapshots(sessionId, roster.map((p) => p.itemId), evidence).values()) {
    ctx.db.insert(session_position_outcomes).values({
      ...fresh(ctx), session_id: sessionId, program_item_id: programItemId, outcome: outcome.kind,
      replacement_exercise_id: outcome.kind === 'replaced' ? outcome.exerciseId : null,
      slot_revision: revisions.get(programItemId) ?? null,
    }).run();
  }
  discardWorkoutRoster(ctx, sessionId);
}
