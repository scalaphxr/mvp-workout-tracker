import { describe, expect, it } from 'vitest';

import { recommendRepeatedExerciseChange } from './index';

const replaced = { outcome: 'replaced', replacementId: 'replacement-a' } as const;
const otherReplacement = { outcome: 'replaced', replacementId: 'replacement-b' } as const;
const removed = { outcome: 'removed' } as const;
const skipped = { outcome: 'skipped' } as const;
const performed = { outcome: 'performed' } as const;

describe('recommendRepeatedExerciseChange', () => {
  it('does not recommend a change before three appearances', () => {
    expect(recommendRepeatedExerciseChange([])).toBeNull();
    expect(recommendRepeatedExerciseChange([replaced])).toBeNull();
    expect(recommendRepeatedExerciseChange([replaced, replaced])).toBeNull();
  });

  it('recommends the same replacement after three consecutive identical replacements', () => {
    expect(recommendRepeatedExerciseChange([replaced, replaced, replaced])).toEqual({
      kind: 'replace',
      replacementId: 'replacement-a',
    });
  });

  it('recommends review when the replacements differ', () => {
    expect(recommendRepeatedExerciseChange([replaced, otherReplacement, replaced])).toEqual({
      kind: 'review',
    });
  });

  it('recommends review for removals, skips, and mixed modifications', () => {
    expect(recommendRepeatedExerciseChange([removed, removed, removed])).toEqual({ kind: 'review' });
    expect(recommendRepeatedExerciseChange([skipped, skipped, skipped])).toEqual({ kind: 'review' });
    expect(recommendRepeatedExerciseChange([replaced, removed, skipped])).toEqual({ kind: 'review' });
  });

  it('resets on a performed appearance and considers only the latest three', () => {
    const history = Object.freeze([replaced, replaced, replaced, performed]);
    expect(recommendRepeatedExerciseChange(history)).toBeNull();
    expect(recommendRepeatedExerciseChange([...history, skipped])).toBeNull();
    expect(recommendRepeatedExerciseChange([...history, skipped, skipped])).toBeNull();
    expect(recommendRepeatedExerciseChange([...history, skipped, skipped, skipped])).toEqual({
      kind: 'review',
    });
  });
});
