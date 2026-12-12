import {
  BarcodeResultSchema, type CreateDiaryEntrySchema, type CreateFoodSchema, DiaryEntrySchema, DiaryResponseSchema,
  DiaryHistorySchema, FoodDetailSchema, FoodListSchema, type BarcodeResult, type FoodDetail, type FoodGoals, NutritionGoalsSchema,
  type PatchDiaryEntrySchema, type RepeatMeal, RepeatMealResultSchema,
} from '@mvp/schemas';
import { getNetworkStateAsync } from 'expo-network';
import type { z } from 'zod';

import { ApiRequestError, authedRequest, request } from './api';
import { useAuthStore } from './auth-store';

const optionalAuth = useAuthStore.getState;
export const foodSearchDebounceMs = 120;
export const foodSearchStaleMs = 30_000;

async function lookupBarcode(code: string, account?: string, signal?: AbortSignal, local?: FoodDetail): Promise<BarcodeResult> {
  if (local) return { found: true, barcode: code, food: local, source: 'local' };
  const controller = new AbortController();
  const path = '/api/foods/barcode/' + encodeURIComponent(code);
  const options = { schema: BarcodeResultSchema, signal: controller.signal };
  let rejectLookup: (error: ApiRequestError) => void = () => {};
  const stopped = new Promise<never>((_, reject) => { rejectLookup = reject; });
  const stop = (error: ApiRequestError) => {
    rejectLookup(error);
    controller.abort();
  };
  const cancel = () => stop(new ApiRequestError('aborted', 'Product lookup cancelled'));
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) cancel();
  const timeout = setTimeout(() => {
    stop(new ApiRequestError('food_lookup_timeout', 'Product lookup timed out'));
  }, 10_000);
  try {
    const remote = async () => {
      try {
        return await (account ? authedRequest(path, options, account) : request(path, options));
      } catch (error) {
        if (!controller.signal.aborted && error instanceof ApiRequestError && error.code === 'network') {
          const network = await getNetworkStateAsync().catch(() => undefined);
          if (network?.isConnected === false || network?.isInternetReachable === false) {
            throw new ApiRequestError('offline', 'The device is offline');
          }
        }
        throw error;
      }
    };
    return await (controller.signal.aborted ? stopped : Promise.race([stopped, remote()]));
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', cancel);
  }
}

export const foodApi = {
  search: (q: string, mine = false, signal?: AbortSignal, account?: string, cursor?: string) => {
    const path = '/api/foods/search?' + new URLSearchParams({ q, limit: '20', mine: mine ? '1' : '0', ...(cursor && { cursor }) });
    const options = { schema: FoodListSchema, signal };
    return account || optionalAuth().session ? authedRequest(path, options, account) : request(path, options);
  },
  recent: (signal?: AbortSignal, account?: string) => authedRequest('/api/foods/recent', { schema: FoodListSchema, signal }, account),
  product: (id: string, account?: string, signal?: AbortSignal) => {
    const path = '/api/foods/' + encodeURIComponent(id);
    const options = { schema: FoodDetailSchema, signal };
    return account || optionalAuth().session ? authedRequest(path, options, account) : request(path, options);
  },
  barcode: lookupBarcode,
  create: (body: z.input<typeof CreateFoodSchema>, account?: string) =>
    authedRequest('/api/foods', { method: 'POST', body, schema: FoodDetailSchema }, account),
  day: (date: string, planned: boolean, signal?: AbortSignal, account?: string) => authedRequest('/api/diary?' + new URLSearchParams({
    date, training_planned: planned ? '1' : '0', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  }), { schema: DiaryResponseSchema, signal }, account),
  history: (start: string, end: string, account: string, signal?: AbortSignal) =>
    authedRequest('/api/diary/history?' + new URLSearchParams({ start, end }), { schema: DiaryHistorySchema, signal }, account),
  repeat: (body: RepeatMeal, account: string, signal?: AbortSignal) =>
    authedRequest('/api/diary/repeat', { method: 'POST', body, schema: RepeatMealResultSchema, signal }, account),
  savePosition: (body: z.input<typeof CreateDiaryEntrySchema>, account: string, signal?: AbortSignal) =>
    authedRequest('/api/diary', { method: 'POST', body, schema: DiaryEntrySchema, signal }, account),
  change: (id: string, body: z.input<typeof PatchDiaryEntrySchema>, account: string) =>
    authedRequest(`/api/diary/${id}`, { method: 'PATCH', body, schema: DiaryEntrySchema }, account),
  remove: (id: string, account: string) => authedRequest(`/api/diary/${id}`, { method: 'DELETE', schema: DiaryEntrySchema }, account),
  restore: (id: string, account: string) => authedRequest(`/api/diary/${id}/restore`, { method: 'POST', schema: DiaryEntrySchema }, account),
  goals: (account: string, signal?: AbortSignal) =>
    authedRequest('/api/nutrition-goals', { schema: NutritionGoalsSchema.nullable(), signal }, account),
  saveGoals: (body: FoodGoals, account: string, ifMissing = false) => authedRequest('/api/nutrition-goals' + (ifMissing ? '?if_missing=1' : ''), {
    method: 'PUT', body, schema: NutritionGoalsSchema,
  }, account),
};

export function foodHistoryQuery(start: string, end: string, account: string | null) {
  return {
    queryKey: ['food-diary', account, 'history', start, end],
    queryFn: ({ signal }: { signal: AbortSignal }) => foodApi.history(start, end, account!, signal),
  };
}

export function foodProductQuery(id: string, account: string | null) {
  return {
    queryKey: ['food-card', account, id],
    staleTime: foodSearchStaleMs,
    queryFn: ({ signal }: { signal: AbortSignal }) => foodApi.product(id, account ?? undefined, signal),
  };
}
