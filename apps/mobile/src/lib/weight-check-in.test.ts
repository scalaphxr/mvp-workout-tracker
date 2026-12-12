import { describe, expect, it } from 'vitest';

import { fromUnits, toUnits } from './format';
import { nextWeightCheckInUpdate, WEIGHT_RECEIPT_MS, weightCheckInState, weightCheckInTime, weightCheckInValue, weightReminderDate } from './weight-check-in';

const today = '2026-12-10';
const yesterday = '2026-12-09';
const day = (hour: number, minute = 0) => new Date(2026, 11, 10, hour, minute);
const state = (patch: Partial<Parameters<typeof weightCheckInState>[0]> = {}) =>
  weightCheckInState({ date: today, now: day(8, 30), time: '08:30', logged: false, skippedOn: null, ...patch });

it('only prompts for today, starting at its configured local time', () => {
  expect(state({ now: day(8, 29) })).toBe('hidden');
  expect(state()).toBe('due');
  expect(state({ date: yesterday })).toBe('hidden');
  expect(state({ date: '2026-12-11' })).toBe('hidden');
  expect(weightCheckInTime(day(12), 'bad time')).toEqual(day(8));
});

it('suppresses logged and skipped days without carrying a skip into the next day', () => {
  expect(state({ logged: true })).toBe('hidden');
  expect(state({ skippedOn: today })).toBe('hidden');
  expect(state({ skippedOn: yesterday })).toBe('due');
});

it('shows a receipt only for a saved measurement and only until it expires', () => {
  const now = day(9);
  const receiptUntil = now.getTime() + WEIGHT_RECEIPT_MS;
  expect(state({ now, receiptUntil, logged: true })).toBe('saved');
  expect(state({ now, receiptUntil, logged: false })).toBe('due');
  expect(state({ now: new Date(receiptUntil), receiptUntil, logged: true })).toBe('hidden');
  expect(state({ now, date: yesterday, receiptUntil, logged: true })).toBe('hidden');
});

it('refreshes at the next visible boundary without polling', () => {
  const midnight = new Date(2026, 11, 11).getTime();
  expect(nextWeightCheckInUpdate(day(7), '08:30')).toBe(day(8, 30).getTime());
  expect(nextWeightCheckInUpdate(day(8, 30), '08:30')).toBe(midnight);
  expect(nextWeightCheckInUpdate(day(9), '08:30', day(9, 1).getTime())).toBe(day(9, 1).getTime());
  expect(nextWeightCheckInUpdate(day(9), '08:30', day(8).getTime())).toBe(midnight);
  expect(nextWeightCheckInUpdate(day(23, 59), '08:30', midnight + WEIGHT_RECEIPT_MS)).toBe(midnight);
});

it('routes only the current date’s weight alert and ignores unrelated or expired payloads', () => {
  const payload = { kind: 'reminder', reminder: 'weight', date: today };
  expect(weightReminderDate(payload, day(12))).toBe(today);
  expect(weightReminderDate({ ...payload, date: yesterday }, day(12))).toBeNull();
  expect(weightReminderDate({ ...payload, reminder: 'workout' }, day(12))).toBeNull();
  expect(weightReminderDate({ kind: 'reminder' }, day(12))).toBeNull();
  expect(weightReminderDate(undefined, day(12))).toBeNull();
});

describe('weight input', () => {
  const kg = (input: string) => weightCheckInValue(input, (value) => value);

  it('starts blank, accepts both decimal separators, and rejects invalid weights', () => {
    for (const invalid of ['', ' ', '0', '-78', '2', '9999', '7e1', '78,2.1', '78 kg']) expect(kg(invalid)).toBeNull();
    expect(kg('78,2')).toBe(78.2);
    expect(kg('78,')).toBe(78);
    expect(kg(' 78.26 ')).toBe(78.3);
  });

  it('converts pounds to kilograms with enough precision to round-trip', () => {
    const result = weightCheckInValue('172,4', (value) => fromUnits(value, 'lb'));
    expect(result).toBe(78.199);
    expect(Math.round(toUnits(result!, 'lb') * 10) / 10).toBe(172.4);
    expect(weightCheckInValue('2', (value) => fromUnits(value, 'lb'))).toBeNull();
  });
});
