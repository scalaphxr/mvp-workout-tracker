import { scaleFood } from '@mvp/domain';
import type { Food, FoodDetail, FoodRecognitionResponse, Meal } from '@mvp/schemas';
import type { DiaryPosition } from './food-log';

type CaptureTarget = { date: string; meal: Meal };
export type DiaryUnit = 'g' | 'ml' | 'portion';

export function initialProductQuantity(food: FoodDetail, scanned: boolean) {
  if (scanned && food.serving_unit !== 'portion') return food.package_quantity ?? null;
  return food.servings.find((item) => item.is_default)?.grams ?? (food.serving_unit === 'portion' ? 1 : 100);
}

export function capturedProduct(
  target: CaptureTarget, source_id: string, food: Food, amount: number, unit: DiaryUnit, portionSize?: number,
): DiaryPosition | null {
  const normal = food.serving_unit === unit ? amount : unit === 'portion' && portionSize ? amount * portionSize : null;
  if (!normal || amount <= 0 || amount > 10_000) return null;
  return {
    date: target.date, meal_type: target.meal, source_id, grams: amount,
    snapshot: { name: food.name, unit, unknown_macros: food.unknown_macros,
      amounts: scaleFood(food, food.serving_unit === 'portion' ? normal * 100 : normal) },
  };
}

export function recognitionOutcome(response: FoodRecognitionResponse, signal: AbortSignal, current: boolean) {
  if (signal.aborted || !current) return 'abandoned';
  return response.items.length ? 'review' : 'empty';
}

export function capturePermissionDenied(error: unknown) {
  if (!error || typeof error !== 'object') return false;
  const { name, code } = error as { name?: unknown; code?: unknown };
  return name === 'NotAllowedError' || name === 'SecurityError' ||
    (typeof code === 'string' && /PERMISSION|NOT_ALLOWED/i.test(code));
}
