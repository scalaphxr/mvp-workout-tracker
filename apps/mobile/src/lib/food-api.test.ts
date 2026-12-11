import type { FoodDetail } from '@mvp/schemas';
import { afterEach, expect, it, vi } from 'vitest';

import { useAuthStore } from './auth-store';
import { foodApi } from './food-api';

const { apiUrl, networkState } = vi.hoisted(() => ({
  apiUrl: 'https://nutrition.test',
  networkState: vi.fn(),
}));
vi.mock('expo-constants', () => ({
  default: { expoGoConfig: {}, expoConfig: { extra: { expoGoApiUrl: apiUrl } } },
}));
vi.mock('expo-network', () => ({ getNetworkStateAsync: networkState }));
vi.mock('./storage', () => ({
  secureStorage: { get: () => null, set: () => {}, remove: () => {} },
}));

const tokens = (sub: string, version: string) => ({
  access_token: 'header.' + btoa(JSON.stringify({ sub })) + '.' + version,
  refresh_token: sub + ':' + version,
  expires_in: 900,
});

afterEach(() => {
  vi.useRealTimers();
  networkState.mockReset();
  vi.unstubAllGlobals();
  useAuthStore.getState().clearSession();
});

it('uses an available food card before requesting the server', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const food = { id: 'existing-card', barcode: '96385074' } as FoodDetail;
  await expect(foodApi.barcode('96385074', undefined, undefined, food)).resolves.toEqual({
    found: true, food, barcode: food.barcode, source: 'local',
  });
  expect(fetch).not.toHaveBeenCalled();
});

it('returns a barcode miss without substituting a product (SPEC.md E5)', async () => {
  const miss = { found: false, barcode: '96385074' };
  const fetch = vi.fn().mockResolvedValue(Response.json(miss));
  vi.stubGlobal('fetch', fetch);

  await expect(foodApi.barcode(miss.barcode)).resolves.toEqual(miss);
  expect(fetch).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/\/api\/foods\/barcode\/96385074$/), {
    method: 'GET', headers: {}, body: undefined, signal: expect.any(AbortSignal),
  });
  expect(networkState).not.toHaveBeenCalled();
});

it.each([[false, 'offline'], [true, 'network']])('classifies a network failure with connection status %s', async (isConnected, code) => {
  networkState.mockResolvedValue({ isConnected });
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network failed')));
  await expect(foodApi.barcode('96385074')).rejects.toMatchObject({ code });
});

it('ends a hanging client request at the lookup deadline', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn().mockImplementation(() => new Promise(() => {}));
  vi.stubGlobal('fetch', fetch);
  const lookup = expect(foodApi.barcode('96385074')).rejects.toMatchObject({ code: 'food_lookup_timeout' });
  await vi.advanceTimersByTimeAsync(10_000);
  await lookup;
  expect(fetch.mock.calls[0]?.[1].signal.aborted).toBe(true);
});

it('aborts the client request when the scanner closes', async () => {
  const controller = new AbortController();
  const fetch = vi.fn().mockImplementation(() => new Promise(() => {}));
  vi.stubGlobal('fetch', fetch);
  const lookup = expect(foodApi.barcode('96385074', undefined, controller.signal)).rejects.toMatchObject({ code: 'aborted' });
  controller.abort();
  await lookup;
  expect(fetch.mock.calls[0]?.[1].signal.aborted).toBe(true);
});

it('does not send a pending import under another account or let an old refresh restore the old session', async () => {
  const first = tokens('A', 'first');
  const second = tokens('B', 'first');
  useAuthStore.getState().setSession(first);
  let releaseRefresh: (response: Response) => void = () => { throw new Error('Refresh did not start'); };
  const waiting = new Promise<Response>((resolve) => { releaseRefresh = resolve; });
  const fetch = vi.fn<(url: string, options: RequestInit) => Promise<Response>>()
    .mockResolvedValueOnce(Response.json({ error: { code: 'unauthorized', message: 'Expired' } }, { status: 401 }))
    .mockReturnValueOnce(waiting);
  vi.stubGlobal('fetch', fetch);

  const position = { date: '2026-11-25', meal_type: 'lunch', grams: 1, source_id: 'guest:one',
    snapshot: { name: 'Test', unit: 'portion', amounts: { kcal: 10, protein: 0, fat: 0, carbs: 0 } } } as const;
  const pending = expect(foodApi.savePosition(position, 'A')).rejects.toMatchObject({ code: 'unauthorized' });
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(fetch.mock.calls[0]?.[1].headers).toMatchObject({ Authorization: 'Bearer ' + first.access_token });
  useAuthStore.getState().setSession(second);
  releaseRefresh(Response.json(tokens('A', 'refreshed')));
  await pending;
  await expect(foodApi.savePosition(position, 'A')).rejects.toMatchObject({ code: 'unauthorized' });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(useAuthStore.getState().session?.accessToken).toBe(second.access_token);
});
