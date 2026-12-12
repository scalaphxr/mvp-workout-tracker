#!/usr/bin/env node
'use strict';

const fs = require('node:fs');

const idFor = (prefix, index) => `${prefix}${String(index + 1).padStart(2, '0')}`;
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const requireBoolean = (row, field) => {
  if (typeof row[field] !== 'boolean') throw new Error(`${row.id}: expected boolean ${field}`);
  return row[field];
};

function orderedControls(rows, prefix) {
  if (!Array.isArray(rows) || rows.length !== 40) throw new Error(`Expected all 40 ${prefix} controls`);
  const byId = new Map();
  for (const row of rows) {
    if (!isRecord(row) || typeof row.id !== 'string') throw new Error('Each result needs an id');
    if (byId.has(row.id)) throw new Error(`Duplicate ID: ${row.id}`);
    byId.set(row.id, row);
  }
  return Array.from({ length: 40 }, (_, index) => {
    const id = idFor(prefix, index);
    const row = byId.get(id);
    if (!row) throw new Error(`Missing control ${id}`);
    return row;
  });
}

function evaluatePhotos(rows) {
  const errors = [];
  const missingEstimates = [];
  let correct = 0;
  for (const [index, row] of orderedControls(rows, 'F').entries()) {
    if (requireBoolean(row, 'correct')) correct++;
    if (index % 10 >= 5) continue; // F01–05, F11–15, F21–25, F31–35 are weighed.
    if (!Number.isFinite(row.expectedKcal) || row.expectedKcal <= 0) {
      throw new Error(`${row.id}: expected a positive weighed reference in expectedKcal`);
    }
    if (row.estimatedKcal === null) {
      missingEstimates.push(row.id);
      continue;
    }
    if (!Number.isFinite(row.estimatedKcal) || row.estimatedKcal < 0) {
      throw new Error(`${row.id}: expected nonnegative estimatedKcal or null for a missing estimate`);
    }
    errors.push(Math.abs(row.estimatedKcal - row.expectedKcal) / row.expectedKcal);
  }
  errors.sort((a, b) => a - b);
  const mid = Math.floor(errors.length / 2);
  const medianRelativeError = errors.length === 0 ? null
    : errors.length % 2 ? errors[mid] : (errors[mid - 1] + errors[mid]) / 2;
  const calorieStatus = missingEstimates.length ? 'incomplete' : medianRelativeError <= 0.25 ? 'pass' : 'fail';
  const recognitionStatus = correct >= 32 ? 'pass' : 'fail';
  return {
    status: recognitionStatus === 'fail' || calorieStatus === 'fail' ? 'fail' : calorieStatus,
    recognitionStatus, correct, photoCount: 40,
    calorieStatus, medianRelativeError, weighedCount: 20, missingEstimates,
  };
}

function evaluateVoice(rows) {
  let fullCorrect = 0;
  const missedClarifications = [];
  for (const [index, row] of orderedControls(rows, 'V').entries()) {
    if (index < 30) {
      if (requireBoolean(row, 'correct')) fullCorrect++;
    } else if (!requireBoolean(row, 'asksForMissing')) missedClarifications.push(row.id);
  }
  return {
    status: fullCorrect >= 27 && missedClarifications.length === 0 ? 'pass' : 'fail',
    fullCorrect, fullCount: 30, incompleteCount: 10, missedClarifications,
  };
}

if (require.main === module) {
  try {
    const [mode, file, ...rest] = process.argv.slice(2);
    if ((mode !== 'photo' && mode !== 'voice') || !file || rest.length) {
      throw new Error('Usage: node scripts/check-food-media-acceptance.cjs photo|voice path-to-results.json');
    }
    const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
    const result = mode === 'photo' ? evaluatePhotos(rows) : evaluateVoice(rows);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (result.status !== 'pass') process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}

module.exports = { evaluatePhotos, evaluateVoice };
