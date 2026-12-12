export type ProgramPositionOutcome =
  | { kind: 'performed' | 'removed' | 'skipped' | 'unknown' }
  | { kind: 'replaced'; exerciseId: string };

type TerminalPosition =
  | { kind: 'unchanged' | 'removed' | 'unknown' }
  | { kind: 'replaced'; exerciseId: string };

export interface CompletedPositionEvidence {
  /** Sets explicitly attributed to the original exercise at completion, not to its replacements.
   * null means not recorded; [] means explicitly no sets. */
  originalSets: readonly { is_warmup: boolean }[] | null;
  terminal: TerminalPosition;
}

/** Classifies a completed program position from explicit evidence, not from current plan rows. */
export function classifyCompletedPosition(evidence: CompletedPositionEvidence): ProgramPositionOutcome {
  const { originalSets, terminal } = evidence;
  if (originalSets === null) return { kind: 'unknown' };
  if (originalSets.some((set) => !set.is_warmup)) return { kind: 'performed' };
  if (terminal.kind === 'unchanged') return { kind: 'skipped' };
  if (terminal.kind === 'replaced') return { kind: 'replaced', exerciseId: terminal.exerciseId };
  return { kind: terminal.kind };
}

/** Equality over existing sync row versions, not a comparison to workout timestamps.
 * Include the owning day ID (including for shared slots), so a move cannot alias another day.
 * Like sync, this cannot distinguish concurrent or legacy writes reusing the same row version. */
export function programSlotRevision(
  item: { updated_at: string }, day: { id: string; updated_at: string },
): string {
  return JSON.stringify([item.updated_at, day.id, day.updated_at]);
}

export interface ProgramPositionSnapshot {
  readonly sessionId: string;
  /** Stable position identity, independent of exercise ID and session display order. */
  readonly programItemId: string;
  readonly outcome: Readonly<ProgramPositionOutcome>;
}

/**
 * Builds one final snapshot per position in a completed workout's captured roster.
 * Callers supply the roster and evidence; missing evidence is unknown, never a skip.
 * The stable identity is (sessionId, programItemId), so retries need no new IDs.
 */
export function buildProgramPositionSnapshots(
  sessionId: string,
  programItemIds: readonly string[],
  evidenceByPosition: ReadonlyMap<string, CompletedPositionEvidence>,
): ReadonlyMap<string, ProgramPositionSnapshot> {
  const snapshots = new Map<string, ProgramPositionSnapshot>();
  for (const programItemId of programItemIds) {
    if (snapshots.has(programItemId)) throw new Error(`Duplicate program position: ${programItemId}`);
    const evidence = evidenceByPosition.get(programItemId);
    snapshots.set(programItemId, {
      sessionId,
      programItemId,
      outcome: evidence ? classifyCompletedPosition(evidence) : { kind: 'unknown' },
    });
  }
  for (const programItemId of evidenceByPosition.keys()) {
    if (!snapshots.has(programItemId)) throw new Error(`Evidence outside workout roster: ${programItemId}`);
  }
  return snapshots;
}
