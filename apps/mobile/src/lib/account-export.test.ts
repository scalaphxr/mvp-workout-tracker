import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { exportSyncedAccountData } from './account-export';
import { useAuthStore } from './auth-store';

const { createFile, deleteFile, networkState, pickDirectory, writeSync } = vi.hoisted(() => ({
  createFile: vi.fn(), deleteFile: vi.fn(), networkState: vi.fn(), pickDirectory: vi.fn(), writeSync: vi.fn(),
}));
vi.mock('expo-constants', () => ({ default: { expoConfig: {} } }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'ef3577e9-bd8e-4e16-a4cf-e4351aec2e9b' }));
vi.mock('expo-file-system', () => ({ Directory: { pickDirectoryAsync: pickDirectory } }));
vi.mock('expo-network', () => ({ getNetworkStateAsync: networkState }));
vi.mock('./storage', () => ({ secureStorage: { get: () => null, set: () => {}, remove: () => {} } }));

const tokens = (sub: string, version = 'initial') => ({
  access_token: `header.${btoa(JSON.stringify({ sub }))}.${version}`,
  refresh_token: `${sub}:${version}`,
  expires_in: 900,
});
const signIn = (account: string, version?: string) => useAuthStore.getState().setSession(tokens(account, version));
const signOut = () => useAuthStore.getState().clearSession();
const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const body = {
  version: 1,
  profile: { id: 'A', display_name: 'Тест' },
  workouts: { sessions: [{ id: 'workout', notes: 'Приседания' }], exercises: [], sets: [], position_outcomes: [] },
  body_logs: [], activity_logs: [], interval_presets: [], diary_entries: [], recipes: [], nutrition_goals: null,
};
const run = (signal = new AbortController().signal) => exportSyncedAccountData('A', signal, vi.fn());

beforeEach(() => {
  signIn('A');
  networkState.mockResolvedValue({ isConnected: true });
  pickDirectory.mockResolvedValue({ createFile });
  createFile.mockReturnValue({ writeSync, delete: deleteFile });
  fetchMock.mockImplementation(async () => Response.json(body));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  signOut();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it('uses a current-account bearer GET and writes the complete JSON only to the picked folder', async () => {
  const phases = vi.fn();
  await expect(exportSyncedAccountData('A', new AbortController().signal, phases)).resolves.toBe('saved');
  expect(phases.mock.calls).toEqual([['picking'], ['preparing']]);
  expect(pickDirectory).toHaveBeenCalledExactlyOnceWith();
  expect(pickDirectory).toHaveBeenCalledBefore(fetchMock);
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/\/v1\/me\/export$/), {
    method: 'GET', headers: { Authorization: `Bearer ${tokens('A').access_token}` }, body: undefined,
    signal: expect.any(AbortSignal),
  });
  expect(createFile).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^mvp-synced-data-.*\.json$/), 'application/json');
  expect(writeSync).toHaveBeenCalledExactlyOnceWith(JSON.stringify(body));
  expect(deleteFile).not.toHaveBeenCalled();
});

it('allows a token refresh for the same account', async () => {
  const refreshed = tokens('A', 'refreshed');
  fetchMock.mockResolvedValueOnce(Response.json({ error: { code: 'unauthorized', message: 'Expired' } }, { status: 401 }))
    .mockResolvedValueOnce(Response.json(refreshed));
  await expect(run()).resolves.toBe('saved');
  expect(fetchMock.mock.calls[2]?.[1].headers).toEqual({ Authorization: `Bearer ${refreshed.access_token}` });
  expect(writeSync).toHaveBeenCalledOnce();
});

it('does not open a picker or fetch for a changed account', async () => {
  signIn('B');
  await expect(run()).resolves.toBe('discarded');
  expect(networkState).not.toHaveBeenCalled();
  expect(pickDirectory).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});

it('stops offline before opening the picker', async () => {
  networkState.mockResolvedValue({ isConnected: false });
  await expect(run()).resolves.toBe('offline');
  expect(pickDirectory).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});

it.each([false, true])('classifies a failed fetch with connection status %s', async (isConnected) => {
  networkState.mockResolvedValueOnce({ isConnected: true }).mockResolvedValueOnce({ isConnected });
  fetchMock.mockRejectedValue(new Error('unreachable'));
  await expect(run()).resolves.toBe(isConnected ? 'failed' : 'offline');
  expect(createFile).not.toHaveBeenCalled();
});

it.each(['ERR_PICKER_CANCELLED', 'ERR_FILE_PICKING_CANCELLED'])('handles native cancellation: %s', async (code) => {
  pickDirectory.mockRejectedValue({ code });
  await expect(run()).resolves.toBe('cancelled');
  expect(fetchMock).not.toHaveBeenCalled();
  expect(createFile).not.toHaveBeenCalled();
});

it('handles a picker error separately from cancellation', async () => {
  pickDirectory.mockRejectedValue(new Error('picker unavailable'));
  await expect(run()).resolves.toBe('failed');
  expect(fetchMock).not.toHaveBeenCalled();
});

it.each([[413, 'validation_error', 'tooLarge'], [500, 'internal', 'failed']] as const)(
  'handles HTTP %i without creating a file', async (status, code, result) => {
    fetchMock.mockResolvedValueOnce(Response.json({ error: { code, message: 'test error' } }, { status }));
    await expect(run()).resolves.toBe(result);
    expect(createFile).not.toHaveBeenCalled();
  },
);

it.each([{ version: 1 }, { ...body, profile: { id: 'B' } }])('refuses a malformed or wrong-account response', async (response) => {
  fetchMock.mockResolvedValueOnce(Response.json(response));
  await expect(run()).resolves.toBe('failed');
  expect(createFile).not.toHaveBeenCalled();
});

it('removes the just-created destination file if writing fails', async () => {
  writeSync.mockImplementation(() => { throw new Error('provider out of space'); });
  await expect(run()).resolves.toBe('failed');
  expect(deleteFile).toHaveBeenCalledOnce();
});

it('does not open the picker after switching away and back during network preflight', async () => {
  const network = Promise.withResolvers<{ isConnected: boolean }>();
  networkState.mockReturnValue(network.promise);
  const exporting = run();
  signIn('B');
  signIn('A');
  network.resolve({ isConnected: true });
  await expect(exporting).resolves.toBe('discarded');
  expect(pickDirectory).not.toHaveBeenCalled();
});

it('does not fetch or save after logout and re-login with the picker open', async () => {
  const picker = Promise.withResolvers<{ createFile: typeof createFile }>();
  pickDirectory.mockReturnValue(picker.promise);
  const exporting = run();
  await vi.waitFor(() => expect(pickDirectory).toHaveBeenCalled());
  signOut();
  signIn('A');
  picker.resolve({ createFile });
  await expect(exporting).resolves.toBe('discarded');
  expect(fetchMock).not.toHaveBeenCalled();
  expect(createFile).not.toHaveBeenCalled();
});

it.each(['logout', 'switch', 'switch back', 'unmount'] as const)('discards a late response after %s', async (change) => {
  const responseBody = Promise.withResolvers<typeof body>();
  const json = vi.fn(() => responseBody.promise);
  const response = Response.json(body);
  Object.defineProperty(response, 'json', { value: json });
  fetchMock.mockResolvedValueOnce(response);
  const controller = new AbortController();
  const exporting = run(controller.signal);
  await vi.waitFor(() => expect(json).toHaveBeenCalledOnce());
  if (change === 'logout') signOut();
  if (change === 'switch' || change === 'switch back') signIn('B');
  if (change === 'switch back') signIn('A');
  if (change === 'unmount') controller.abort();
  expect(fetchMock.mock.calls[0]?.[1].signal?.aborted).toBe(true);
  responseBody.resolve(body);
  await expect(exporting).resolves.toBe('discarded');
  expect(createFile).not.toHaveBeenCalled();
  expect(writeSync).not.toHaveBeenCalled();
});

it('discards a stale connection recheck rather than publishing an offline result', async () => {
  const network = Promise.withResolvers<{ isConnected: boolean }>();
  networkState.mockResolvedValueOnce({ isConnected: true }).mockReturnValueOnce(network.promise);
  fetchMock.mockRejectedValue(new Error('unreachable'));
  const exporting = run();
  await vi.waitFor(() => expect(networkState).toHaveBeenCalledTimes(2));
  signOut();
  network.resolve({ isConnected: false });
  await expect(exporting).resolves.toBe('discarded');
  expect(createFile).not.toHaveBeenCalled();
});
