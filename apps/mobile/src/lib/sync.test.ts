import { createTestDb } from '@mvp/db/sqlite/testing';
import { uuidv7 } from '@mvp/domain';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { DataContext } from '../data/context';
import { getSession, startFreeSession } from '../data/sessions';
import { getSyncState, pendingChanges, setSyncState } from '../data/sync';
import { useAuthStore } from './auth-store';
import { deleteAccount, localWorkoutOwner, syncNow, useSync } from './sync';

vi.mock('expo-constants', () => ({ default: {} }));
vi.mock('@/data/sync', () => import('../data/sync'));
vi.mock('@/data/custom-exercises', () => import('../data/custom-exercises'));
vi.mock('@/i18n', () => ({ default: {} }));
vi.mock('./storage', () => ({
  secureStorage: { get: () => null, set: () => {}, remove: () => {} },
  settingsStorage: { get: () => null, set: () => {} },
}));
vi.mock('./db', () => ({ data: () => ctx }));
vi.mock('./gym', () => ({ ensureDefaultGym: vi.fn() }));
vi.mock('./catalog', () => ({ setCustomExercises: vi.fn(), useCatalog: { getState: vi.fn() } }));
vi.mock('./local', () => ({ mutate: vi.fn(), useActiveProgram: { getState: vi.fn() } }));
vi.mock('./preferences', () => ({ usePreferences: { getState: vi.fn() } }));

let ctx: DataContext;
const tokens = (sub: string, version = 'initial') => ({
  access_token: `header.${btoa(JSON.stringify({ sub }))}.${version}`,
  refresh_token: `${sub}:${version}`,
  expires_in: 900,
});
const signIn = (sub: string, version?: string) => useAuthStore.getState().setSession(tokens(sub, version));
const page = (cursor: string, has_more = false) => ({
  cursor, has_more, changes: [], session_position_outcomes: '1',
});
const outcomeCursor = 'pull_cursor_with_position_outcomes';
const unauthorized = () => Response.json({ error: { code: 'unauthorized', message: 'Expired' } }, { status: 401 });

function deferredResponse() {
  let release!: (response: Response) => void;
  const response = new Promise<Response>((resolve) => { release = resolve; });
  return { response, release };
}

const fetchMock = () => {
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
  vi.stubGlobal('fetch', fetch);
  return fetch;
};

beforeEach(async () => {
  let tick = Date.UTC(2026, 0, 1);
  ctx = {
    db: await createTestDb(),
    now: () => new Date(++tick).toISOString(),
    newId: () => uuidv7(++tick, new Uint8Array(10)),
  };
  useSync.setState({ status: 'idle', syncedAt: null });
});

afterEach(() => {
  useAuthStore.getState().clearSession();
  vi.unstubAllGlobals();
});

it('does not send guest data without an identifiable signed-in account', async () => {
  const workout = startFreeSession(ctx);
  const fetch = fetchMock();
  await expect(syncNow(true)).resolves.toBeUndefined();
  useAuthStore.getState().setSession({ access_token: 'bad-token', refresh_token: 'test' });
  await expect(syncNow(true)).rejects.toMatchObject({ code: 'unauthorized' });
  expect(fetch).not.toHaveBeenCalled();
  expect(pendingChanges(ctx).sent.map(({ id }) => id)).toEqual([workout.id]);
  expect(localWorkoutOwner(ctx)).toBeNull();
});

it('discards a stale push ack and prevents another account from retrying the pending workout', async () => {
  const workout = startFreeSession(ctx);
  const { response, release } = deferredResponse();
  const fetch = fetchMock().mockReturnValueOnce(response);
  signIn('A');
  const attempt = syncNow(true);
  const stale = expect(attempt).rejects.toMatchObject({ code: 'unauthorized' });
  expect(syncNow(true)).toBe(attempt);
  const background = syncNow();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  expect(fetch.mock.calls[0]).toEqual([
    expect.stringMatching(/\/v1\/sync\/push$/),
    expect.objectContaining({ headers: expect.objectContaining({ Authorization: `Bearer ${tokens('A').access_token}` }) }),
  ]);

  signIn('B');
  // The server might already have accepted A's request, but the client has no ack yet.
  await syncNow(true);
  release(Response.json({ accepted: [workout.id], rejected: [], cursor: '1' }));
  await stale;
  await expect(background).resolves.toBeUndefined();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(getSession(ctx, workout.id)?.session).toEqual(workout);
  expect(pendingChanges(ctx).sent.map(({ id }) => id)).toEqual([workout.id]);
  expect(localWorkoutOwner(ctx)).toBe('A');
  expect(getSyncState(ctx, 'synced_at')).toBeNull();
  expect(useSync.getState()).toEqual({ status: 'other_account', syncedAt: null });
});

it('discards stale pull rows and cursor even when the same account signs back in', async () => {
  setSyncState(ctx, 'pull_cursor', '10');
  setSyncState(ctx, outcomeCursor, '20');
  const id = ctx.newId();
  const stamp = ctx.now();
  const { response, release } = deferredResponse();
  const fetch = fetchMock().mockReturnValueOnce(response);
  signIn('A');
  const stale = expect(syncNow(true)).rejects.toMatchObject({ code: 'unauthorized' });
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  useAuthStore.getState().clearSession();
  signIn('A', 'signed-in-again');
  release(Response.json({ ...page('21', true), changes: [{ table: 'sessions', row: {
    id, status: 'finished', started_at: stamp, finished_at: stamp, program_id: null,
    program_day_id: null, cycle_number: 1, notes: '', wellbeing: null,
    created_at: stamp, updated_at: stamp, deleted_at: null,
  } }] }));
  await stale;
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(getSession(ctx, id)).toBeNull();
  expect(getSyncState(ctx, 'pull_cursor')).toBe('10');
  expect(getSyncState(ctx, outcomeCursor)).toBe('20');
  expect(getSyncState(ctx, 'synced_at')).toBeNull();
  expect(localWorkoutOwner(ctx)).toBeNull();
});

it('pins partial progress to its owner and does not join that attempt from another account', async () => {
  const workout = startFreeSession(ctx);
  const { response, release } = deferredResponse();
  const fetch = fetchMock()
    .mockResolvedValueOnce(Response.json({ accepted: [workout.id], rejected: [], cursor: '1' }))
    .mockResolvedValueOnce(Response.json(page('2', true)))
    .mockReturnValueOnce(response);
  signIn('A');
  const stale = expect(syncNow(true)).rejects.toMatchObject({ code: 'unauthorized' });
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  expect(fetch.mock.calls[2]?.[0]).toContain('&outcome_cursor=2');
  expect(localWorkoutOwner(ctx)).toBe('A');
  expect(pendingChanges(ctx).sent).toEqual([]);

  signIn('B');
  await expect(syncNow(true)).resolves.toBeUndefined();
  expect(useSync.getState().status).toBe('other_account');
  release(Response.json(page('3', true)));
  await stale;
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(getSyncState(ctx, outcomeCursor)).toBe('2');
  expect(getSyncState(ctx, 'synced_at')).toBeNull();
  expect(useSync.getState().status).toBe('other_account');
});

it('allows the usual same-account refresh and claims the phone on the first applied page', async () => {
  const fetch = fetchMock()
    .mockResolvedValueOnce(unauthorized())
    .mockResolvedValueOnce(Response.json(tokens('A', 'refreshed')))
    .mockResolvedValueOnce(Response.json(page('1')));
  signIn('A');
  await syncNow(true);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(fetch.mock.calls[1]?.[0]).toMatch(/\/v1\/auth\/refresh$/);
  expect(fetch.mock.calls[2]?.[1].headers).toMatchObject({ Authorization: `Bearer ${tokens('A', 'refreshed').access_token}` });
  expect(getSyncState(ctx, outcomeCursor)).toBe('1');
  expect(localWorkoutOwner(ctx)).toBe('A');
  expect(useSync.getState()).toEqual({ status: 'idle', syncedAt: getSyncState(ctx, 'synced_at') });
  expect(useSync.getState().syncedAt).not.toBeNull();
});

it('does not refresh or retry a stale unauthorized response using the new account', async () => {
  const { response, release } = deferredResponse();
  const fetch = fetchMock().mockReturnValueOnce(response);
  signIn('A');
  const stale = expect(syncNow(true)).rejects.toMatchObject({ code: 'unauthorized' });
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  signIn('B');
  release(unauthorized());
  await stale;
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(useAuthStore.getState().session?.accessToken).toBe(tokens('B').access_token);
});

it('does not restore the old session or retry when the account changes during refresh', async () => {
  const { response, release } = deferredResponse();
  const fetch = fetchMock().mockResolvedValueOnce(unauthorized()).mockReturnValueOnce(response);
  signIn('A');
  const stale = expect(syncNow(true)).rejects.toMatchObject({ code: 'unauthorized' });
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(fetch.mock.calls[1]?.[0]).toMatch(/\/v1\/auth\/refresh$/);
  signIn('B');
  release(Response.json(tokens('A', 'refreshed')));
  await stale;
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(useAuthStore.getState().session?.accessToken).toBe(tokens('B').access_token);
});

it('does not delete the replacement account after waiting for the old sync', async () => {
  const { response, release } = deferredResponse();
  const fetch = fetchMock().mockReturnValueOnce(response);
  signIn('A');
  const attempt = syncNow();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  const deletion = expect(deleteAccount()).rejects.toMatchObject({ code: 'unauthorized' });
  signIn('B');
  release(Response.json(page('1')));
  await attempt;
  await deletion;
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(useAuthStore.getState().session?.accessToken).toBe(tokens('B').access_token);
});
