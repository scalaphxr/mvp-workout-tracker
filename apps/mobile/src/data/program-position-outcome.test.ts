import { expect, it } from 'vitest';

import {
  buildProgramPositionSnapshots,
  classifyCompletedPosition,
  type CompletedPositionEvidence,
  type ProgramPositionOutcome,
} from './program-position-outcome';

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

it('builds one repeatable final snapshot per roster position, including unknowns', () => {
  const roster = ['partial', 'removed', 'skipped', 'replaced', 'unrecorded'];
  const evidence = new Map<string, CompletedPositionEvidence>([
    ['replaced', { originalSets: [warmup], terminal: replacement }],
    ['skipped', { originalSets: [], terminal: { kind: 'unchanged' } }],
    ['partial', { originalSets: [work], terminal: replacement }],
    ['removed', { originalSets: [], terminal: { kind: 'removed' } }],
  ]);
  const snapshots = buildProgramPositionSnapshots('session', roster, evidence);
  const expected: ProgramPositionOutcome[] = [
    { kind: 'performed' }, { kind: 'removed' }, { kind: 'skipped' }, replacement, { kind: 'unknown' },
  ];
  expect([...snapshots]).toEqual(roster.map((programItemId, index) => [
    programItemId, { sessionId: 'session', programItemId, outcome: expected[index] },
  ]));
  expect(buildProgramPositionSnapshots('session', roster, new Map([...evidence].reverse()))).toEqual(snapshots);
  expect(buildProgramPositionSnapshots('other-session', roster, evidence).get('partial')?.sessionId).toBe('other-session');
  expect(snapshots.get('replaced')?.outcome).not.toBe(replacement);
});

it('rejects duplicate positions and evidence attributed outside the captured roster', () => {
  expect(() => buildProgramPositionSnapshots('session', ['item', 'item'], new Map())).toThrow('Duplicate program position');
  expect(() => buildProgramPositionSnapshots('session', ['item'], new Map([
    ['other', { originalSets: [], terminal: { kind: 'removed' } }],
  ]))).toThrow('Evidence outside workout roster');
});
