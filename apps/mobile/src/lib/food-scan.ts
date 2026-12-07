import type { BarcodeResult, Meal } from '@mvp/schemas';

export type DiaryTarget = { date: string; meal: Meal };

export function createFoodScan(
  target: DiaryTarget,
  lookup: (barcode: string, signal: AbortSignal) => Promise<BarcodeResult>,
) {
  const controller = new AbortController();
  let submitted = false;
  return {
    cancel: () => controller.abort(),
    async submit(barcode: string, handlers: {
      start(): void;
      resolved(result: BarcodeResult, target: DiaryTarget): void;
      failed(error: unknown): void;
    }) {
      if (submitted || controller.signal.aborted) return;
      submitted = true;
      handlers.start();
      try {
        const result = await lookup(barcode, controller.signal);
        if (!controller.signal.aborted) handlers.resolved(result, target);
      } catch (error) {
        if (!controller.signal.aborted) handlers.failed(error);
      }
    },
  };
}

export function confirmedServing(target: DiaryTarget, foodId: string, grams: number, sourceId: string) {
  return { date: target.date, meal_type: target.meal, food_id: foodId, grams, source_id: sourceId };
}
