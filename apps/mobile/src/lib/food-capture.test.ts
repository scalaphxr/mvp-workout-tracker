import { FoodDetailSchema } from '@mvp/schemas';
import { beforeEach, expect, it, vi } from 'vitest';
import { capturedProduct, capturePermissionDenied, initialProductQuantity, recognitionOutcome } from './food-capture';
import { queueDiaryPositions, readFoodEntries } from './food-log';
import { transferFoodHistory } from './food-transfer';
import { nutritionNumber } from './food-copy';
import { formatNumber } from './format';

const storage = vi.hoisted(() => new Map<string, string>());
vi.mock('./storage', () => ({ settingsStorage: {
  get: (key: string) => storage.get(key) ?? null,
  set: (key: string, value: string) => storage.set(key, value),
  keys: () => [...storage.keys()],
} }));
beforeEach(() => storage.clear());

const product = FoodDetailSchema.parse({ id: '471bedae-1338-44cb-a511-f5bd15880707', source: 'usda', verified: true,
  name: 'Selected replacement', serving_unit: 'ml', kcal: 47, protein: 4, fat: 0, carbs: 10, servings: [] });
const target = { date: '2026-11-25', meal: 'dinner' } as const;
const photo = { items: [{ query: 'Tentative match', grams: 140, estimated: true }], transcript: null };
const voice = { items: [{ query: 'Spoken dish', grams: 50, estimated: false }], transcript: 'Fifty grams' };

it('uses the package quantity for barcode scans and keeps the normal serving for search', () => {
  const iceCream = { ...product, serving_unit: 'g' as const, package_quantity: 92 };
  expect(initialProductQuantity(iceCream, true)).toBe(92);
  expect(initialProductQuantity(iceCream, false)).toBe(100);
  expect(initialProductQuantity(product, true)).toBeNull();
  expect(initialProductQuantity({ ...product, package_quantity: 330 }, true)).toBe(330);
  expect(initialProductQuantity({ ...product, serving_unit: 'portion' }, true)).toBe(1);
});

it.each([photo, voice])('prepares review only; a response dies with its old date or meal context', async (result) => {
  const controller = new AbortController();
  let release!: () => void;
  const response = new Promise<typeof result>((resolve) => { release = () => resolve(result); });
  let current = true;
  const review = response.then((value) => recognitionOutcome(value, controller.signal, current));
  current = false;
  controller.abort();
  release();
  expect(await review).toBe('abandoned');
  expect(readFoodEntries(target.date, 'account')).toHaveLength(0);
  expect(recognitionOutcome(result, new AbortController().signal, true)).toBe('review');
  expect(recognitionOutcome({ items: [], transcript: null }, new AbortController().signal, true)).toBe('empty');
});

it('keeps edited replacement, quantity and unit on double confirm, timeout and offline partial replay', async () => {
  const first = capturedProduct(target, 'draft:submission:photo-item', product, 180, 'ml')!;
  const second = capturedProduct(target, 'draft:submission:voice-item', product, 0.5, 'portion', 200)!;
  expect(capturedProduct(target, 'bad', product, 180, 'g')).toBeNull();
  for (let confirmation = 0; confirmation < 2; confirmation++) {
    queueDiaryPositions('account', target.date, target.meal, 'submission', product.name, [first, second]);
  }
  expect(readFoodEntries(target.date, 'account')).toHaveLength(1);
  const persisted = new Map<string, unknown>();
  const save = vi.fn(async (value: typeof first) => {
    if (save.mock.calls.length === 2) throw new Error('offline before second save');
    persisted.set(value.source_id!, value);
    if (save.mock.calls.length === 3) throw new Error('response lost after server commit');
  });
  const sync = () => transferFoodHistory('account', () => 'account', save, vi.fn());
  await expect(sync()).rejects.toThrow('offline');
  await expect(sync()).rejects.toThrow('response lost');
  await sync();
  await sync();
  expect(save.mock.calls.map(([value]) => value.source_id)).toEqual([
    first.source_id, second.source_id, second.source_id, second.source_id,
  ]);
  expect([...persisted.values()]).toMatchObject([
    { date: target.date, meal_type: 'dinner', grams: 180, snapshot: { name: product.name, unit: 'ml', amounts: { kcal: 84.6, fat: 0 } } },
    { date: target.date, meal_type: 'dinner', grams: 0.5, snapshot: { name: product.name, unit: 'portion', amounts: { kcal: 47 } } },
  ]);
});

it('keeps locale and rounding separate when reusing number formatters', () => {
  expect(nutritionNumber(106.666667, 'en')).toBe('106.7');
  expect(nutritionNumber(1.25, 'ru')).toBe('1,3');
  expect(formatNumber(1.25, 'ru')).toBe('1,25');
  expect(nutritionNumber(1.25, 'en', 0)).toBe('1');
  expect(nutritionNumber(1.2345, 'en', 3)).toBe('1.235');
  expect(nutritionNumber(1.25, 'en')).toBe('1.3');
});

it('distinguishes browser and native permission denials from capture failures', () => {
  expect(capturePermissionDenied(new DOMException('Denied', 'NotAllowedError'))).toBe(true);
  expect(capturePermissionDenied({ code: 'ERR_MEDIA_LIBRARY_PERMISSIONS' })).toBe(true);
  expect(capturePermissionDenied(new Error('Cannot read file'))).toBe(false);
});
