import type { BarcodeResult, FoodDetail } from '@mvp/schemas';
import { expect, it, vi } from 'vitest';

import { confirmedServing, createFoodScan } from './food-scan';

const target = { date: '2026-11-25', meal: 'dinner' } as const;
const barcode = '96385074';
const food = { id: 'food-id' } as FoodDetail;
const found = { found: true, barcode, food, source: 'local' } as const;
const handlers = () => ({ start: vi.fn(), resolved: vi.fn(), failed: vi.fn() });

it('accepts one result per scanner session and allows scanning again after closing the card', async () => {
  const lookup = vi.fn().mockResolvedValue(found);
  const scan = createFoodScan(target, lookup);
  const callbacks = handlers();
  await Promise.all([scan.submit(barcode, callbacks), scan.submit(barcode, callbacks)]);
  await scan.submit(barcode, callbacks);
  expect(callbacks.start).toHaveBeenCalledTimes(1);
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(callbacks.resolved).toHaveBeenCalledExactlyOnceWith(found, target);

  scan.cancel();
  const reopened = createFoodScan(target, lookup);
  await reopened.submit(barcode, callbacks);
  expect(lookup).toHaveBeenCalledTimes(2);
  expect(callbacks.resolved).toHaveBeenCalledTimes(2);
});

it.each(['resolved', 'failed'])('cancels the request and ignores a stale %s lookup after a rescan', async (outcome) => {
  const stale = Promise.withResolvers<BarcodeResult>();
  const callbacks = handlers();
  const lookup = vi.fn().mockReturnValueOnce(stale.promise).mockResolvedValueOnce(found);
  const scan = createFoodScan(target, lookup);
  const waiting = scan.submit(barcode, callbacks);
  scan.cancel();
  expect(lookup.mock.calls[0]?.[1].aborted).toBe(true);

  const newScan = createFoodScan(target, lookup);
  await newScan.submit(barcode, callbacks);
  if (outcome === 'resolved') stale.resolve({ found: false, barcode });
  else stale.reject(new Error('late request failure'));
  await waiting;
  expect(callbacks.resolved).toHaveBeenCalledExactlyOnceWith(found, target);
  expect(callbacks.failed).not.toHaveBeenCalled();
});

it('carries the scan target into confirmation even if the selected day has changed', async () => {
  const save = vi.fn();
  const scan = createFoodScan(target, async () => found);
  let confirm: ((grams: number) => void) | undefined;
  await scan.submit(barcode, {
    ...handlers(),
    resolved: (result, captured) => {
      if (result.found) confirm = (grams) => save(confirmedServing(captured, result.food.id, grams, 'confirmation-id'));
    },
  });
  expect(save).not.toHaveBeenCalled();
  confirm?.(150);
  expect(save).toHaveBeenCalledExactlyOnceWith({
    date: target.date, meal_type: target.meal, food_id: food.id, grams: 150, source_id: 'confirmation-id',
  });
});
