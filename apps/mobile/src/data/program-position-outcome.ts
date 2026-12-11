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
  if (terminal.kind === 'replaced') return terminal;
  return { kind: terminal.kind };
}
