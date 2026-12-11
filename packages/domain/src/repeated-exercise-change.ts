export type ProgramExerciseAppearance =
  | { readonly outcome: 'performed' | 'removed' | 'skipped' }
  | { readonly outcome: 'replaced'; readonly replacementId: string };

export type RepeatedExerciseChangeRecommendation =
  | { kind: 'replace'; replacementId: string }
  | { kind: 'review' };

/**
 * The caller supplies appearances of one program exercise from completed workouts only,
 * oldest first, including removals and skips. Workouts without that planned exercise are omitted.
 * This rule only recommends a change; it does not edit the program.
 */
export function recommendRepeatedExerciseChange(
  appearances: readonly ProgramExerciseAppearance[],
): RepeatedExerciseChangeRecommendation | null {
  const recent = appearances.slice(-3);
  if (recent.length < 3 || recent.some(({ outcome }) => outcome === 'performed')) {
    return null;
  }

  const first = recent[0];
  if (
    first?.outcome === 'replaced' &&
    recent.every((entry) => entry.outcome === 'replaced' && entry.replacementId === first.replacementId)
  ) {
    return { kind: 'replace', replacementId: first.replacementId };
  }

  return { kind: 'review' };
}
