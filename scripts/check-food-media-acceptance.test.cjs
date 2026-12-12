'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { evaluatePhotos, evaluateVoice } = require('./check-food-media-acceptance.cjs');

const controls = (prefix, build) => Array.from({ length: 40 }, (_, index) => ({
  id: `${prefix}${String(index + 1).padStart(2, '0')}`,
  ...build(index),
}));
const photos = () => controls('F', (index) => ({
  correct: index < 32,
  ...(index % 10 < 5 ? { expectedKcal: 200, estimatedKcal: index < 20 ? 240 : 260 } : {}),
}));
const voice = () => controls('V', (index) => index < 30
  ? { correct: index < 27 } : { asksForMissing: true });

test('photo recognition and the median use the E8 pass boundaries', () => {
  const sample = photos();
  assert.deepEqual(evaluatePhotos([...sample].reverse()), {
    status: 'pass', recognitionStatus: 'pass', correct: 32, photoCount: 40,
    calorieStatus: 'pass', medianRelativeError: 0.25, weighedCount: 20, missingEstimates: [],
  });
  sample[0].correct = false;
  assert.equal(evaluatePhotos(sample).status, 'fail');
  sample[0].correct = true;
  sample[0].estimatedKcal = 280;
  assert.equal(evaluatePhotos(sample).calorieStatus, 'fail');
});

test('a missing kcal estimate prevents a pass; measured zero is not missing', () => {
  const sample = photos();
  sample[0].estimatedKcal = null;
  assert.equal(evaluatePhotos(sample).status, 'incomplete');
  assert.deepEqual(evaluatePhotos(sample).missingEstimates, ['F01']);
  sample[0].estimatedKcal = 0;
  assert.deepEqual(evaluatePhotos(sample).missingEstimates, []);
  sample[0].expectedKcal = 0;
  assert.throws(() => evaluatePhotos(sample), /positive weighed reference/);
});

test('E9 requires 27 full phrases and all ten clarifications separately', () => {
  const sample = voice();
  assert.equal(evaluateVoice(sample).status, 'pass');
  sample[0].correct = false;
  assert.equal(evaluateVoice(sample).status, 'fail');
  sample[0].correct = true;
  sample[39].asksForMissing = false;
  assert.deepEqual(evaluateVoice(sample), {
    status: 'fail', fullCorrect: 27, fullCount: 30, incompleteCount: 10, missedClarifications: ['V40'],
  });
});

test('partial, duplicated and malformed results cannot count as acceptance', () => {
  const sample = voice();
  assert.throws(() => evaluateVoice(sample.slice(1)), /all 40/);
  assert.throws(() => evaluateVoice([...sample.slice(1), sample[1]]), /Duplicate ID/);
  sample[0].id = 'V80';
  assert.throws(() => evaluateVoice(sample), /Missing control V01/);
  sample[0].id = 'V01';
  sample[0].correct = 'false';
  assert.throws(() => evaluateVoice(sample), /expected boolean correct/);
});

test('fixture IDs and the weighed subset agree with the published control lists', () => {
  const doc = (file) => readFileSync(join(__dirname, '../docs', file), 'utf8');
  const photoRows = [...doc('food-photo-controls.md').matchAll(/^\| (F\d\d) \| (.*) \| (В|—) \|$/gm)];
  assert.deepEqual(photoRows.map(([, id]) => id), photos().map(({ id }) => id));
  assert.deepEqual(photoRows.filter(([, , , marker]) => marker === 'В').map(([, id]) => id),
    photos().filter(({ expectedKcal }) => expectedKcal !== undefined).map(({ id }) => id));
  const voiceRows = [...doc('food-voice-controls.md').matchAll(/^\| (V\d\d) \|/gm)];
  assert.deepEqual(voiceRows.map(([, id]) => id), voice().map(({ id }) => id));
});
