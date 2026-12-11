import { expect, it } from 'vitest';

import { classifyCompletedPosition, type CompletedPositionEvidence, type ProgramPositionOutcome } from './program-position-outcome';

const work = { is_warmup: false };
const warmup = { is_warmup: true };
const replacement = { kind: 'replaced', exerciseId: 'replacement' } as const;

it.each<[string, CompletedPositionEvidence, ProgramPositionOutcome]>([
  ['original working set before a split', { originalSets: [work], terminal: replacement }, { kind: 'performed' }],
  ['original working set before removal', { originalSets: [work], terminal: { kind: 'removed' } }, { kind: 'performed' }],
  ['only original warm-up before replacement', { originalSets: [warmup], terminal: replacement }, replacement],
  ['explicit removal without original sets', { originalSets: [], terminal: { kind: 'removed' } }, { kind: 'removed' }],
  ['unchanged without any sets', { originalSets: [], terminal: { kind: 'unchanged' } }, { kind: 'skipped' }],
  ['unchanged with only a warm-up', { originalSets: [warmup], terminal: { kind: 'unchanged' } }, { kind: 'skipped' }],
  ['missing proof of original sets', { originalSets: null, terminal: replacement }, { kind: 'unknown' }],
  ['missing terminal evidence', { originalSets: [], terminal: { kind: 'unknown' } }, { kind: 'unknown' }],
])('classifies %s', (_description, evidence, outcome) => {
  expect(classifyCompletedPosition(evidence)).toEqual(outcome);
});
