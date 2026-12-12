import { expect, it } from 'vitest';

import { homeFoodModel } from './home-food-model';

it('separates known zero, unknown, and a partial zero', () => {
  const model = homeFoodModel({ count: 2, amounts: { kcal: 0, fat: 0 }, coverage: { kcal: 2, fat: 1 } }, { kcal: 2000 }, true);
  expect(model.calories).toEqual({ amount: 0, target: 2000, ratio: 0, partial: false });
  expect(model.macros).toMatchObject([{ key: 'protein', amount: undefined, partial: false },
    { key: 'fat', amount: 0, partial: true }, { key: 'carbs', amount: undefined, partial: false }]);
  expect(model.balance).toEqual({ kind: 'remaining', amount: 2000, partial: false });
});

it('shows eaten calories for historical days without claiming a remaining balance', () => {
  const summary = { count: 1, amounts: { kcal: 500 }, coverage: { kcal: 1 } };
  expect(homeFoodModel(summary, { kcal: 2000 }, false)).toMatchObject({
    calories: { amount: 500, ratio: 0.25 }, balance: undefined,
  });
  expect(homeFoodModel(summary, {}, true)).toMatchObject({ calories: { amount: 500, target: undefined, ratio: undefined }, balance: undefined });
});

it('never claims remaining calories from partial data but can show a minimum excess', () => {
  const summary = { count: 2, amounts: { kcal: 1500 }, coverage: { kcal: 1 } };
  expect(homeFoodModel(summary, { kcal: 2000 }, true)).toMatchObject({ calories: { partial: true }, balance: undefined });
  expect(homeFoodModel(summary, { kcal: 1400 }, true)).toMatchObject({
    calories: { partial: true, ratio: 1 }, balance: { kind: 'over', amount: 100, partial: true },
  });
});

it('does not draw a track or calculate balance for an empty diary', () => {
  expect(homeFoodModel({ count: 0, amounts: {}, coverage: {} }, { kcal: 2000 }, true)).toMatchObject({
    calories: { amount: undefined, target: 2000, ratio: undefined, partial: false }, balance: undefined,
  });
});
