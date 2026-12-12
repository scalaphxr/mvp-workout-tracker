import { create } from 'zustand';

import { getSyncState, pendingCount, runSync, setSyncState, wipeLocalData, WORKOUT_OWNER_KEY } from '@/data/sync';
import { listCustomExercises } from '@/data/custom-exercises';
import type { DataContext } from '@/data/context';
import i18n from '@/i18n';

import { api, ApiRequestError } from './api';
import { nutritionAccount, useAuthStore } from './auth-store';
import { setCustomExercises, useCatalog } from './catalog';
import { data } from './db';
import { ensureDefaultGym } from './gym';
import { mutate, useActiveProgram } from './local';
import { usePreferences } from './preferences';
import { settingsStorage } from './storage';

const DEVICE_ID_KEY = 'device.id';
const SYNCED_AT_KEY = 'synced_at';

export function localWorkoutOwner(ctx: DataContext) {
  return getSyncState(ctx, WORKOUT_OWNER_KEY);
}

function deviceId(): string {
  let id = settingsStorage.get(DEVICE_ID_KEY);
  if (!id) {
    id = data().newId();
    settingsStorage.set(DEVICE_ID_KEY, id);
  }
  return id;
}

function watchAccount(account: string, onChange?: () => void) {
  let current = true;
  const dispose = useAuthStore.subscribe(({ session }) => {
    if (nutritionAccount(session) === account) return;
    // Invalidate permanently, even if the original account comes back before the response.
    current = false;
    dispose();
    onChange?.();
  });
  return {
    account,
    dispose,
    isCurrent: () => current,
    assertCurrent() {
      if (!current) throw new ApiRequestError('unauthorized', 'Session changed');
    },
  };
}

type AccountScope = ReturnType<typeof watchAccount>;

type SyncStatus =
  | 'idle'
  | 'syncing'
  | 'failed'
  /** The data on this phone belongs to another account: it is not mixed into this one. */
  | 'other_account';

export const useSync = create<{ status: SyncStatus; syncedAt: string | null }>(() => ({
  status: 'idle',
  syncedAt: null,
}));

let running: { scope: AccountScope; attempt: Promise<void> } | null = null;

/**
 * Sends what is waiting and takes what is new, in the background. Does nothing for a guest.
 * Concurrent calls share a live attempt for the same account. Strict callers see failures,
 * including a session change; background callers do not.
 */
export function syncNow(strict = false): Promise<void> {
  const { session } = useAuthStore.getState();
  if (!session) return Promise.resolve();
  const account = nutritionAccount(session);
  if (!account) {
    useSync.setState({ status: 'failed' });
    return strict
      ? Promise.reject(new ApiRequestError('unauthorized', 'Cannot identify sync account'))
      : Promise.resolve();
  }

  if (!running?.scope.isCurrent() || running.scope.account !== account) {
    const scope = watchAccount(account, () => {
      if (running?.scope === scope && useSync.getState().status === 'syncing') {
        useSync.setState({ status: 'idle' });
      }
    });
    const attempt = Promise.resolve().then(() => sync(scope)).finally(() => {
      scope.dispose();
      if (running?.scope === scope) running = null;
    });
    running = { scope, attempt };
  }
  return strict ? running.attempt : running.attempt.catch(() => {});
}

async function sync(scope: AccountScope): Promise<void> {
  scope.assertCurrent();
  const ctx = data();

  // The first account to send local data or apply a server page owns the synced store.
  // Another account must not send or pull into that store.
  const owner = localWorkoutOwner(ctx);
  if (owner !== null && owner !== scope.account) {
    useSync.setState({ status: 'other_account' });
    return;
  }

  useSync.setState({ status: 'syncing' });
  try {
    const { pulled } = await runSync(ctx, {
      push: (changes) => api.syncPush(deviceId(), changes),
      pull: (cursor, outcomeCursor) => api.syncPull(cursor, outcomeCursor),
    }, scope);
    scope.assertCurrent();
    const syncedAt = ctx.now();
    setSyncState(ctx, SYNCED_AT_KEY, syncedAt);
    useSync.setState({ status: 'idle', syncedAt });
    // Rows from the server changed the database behind the screens: let them read again.
    if (pulled > 0 && scope.isCurrent()) {
      setCustomExercises(listCustomExercises(ctx));
      mutate(() => {});
    }
  } catch (error) {
    scope.assertCurrent();
    useSync.setState({ status: 'failed' });
    throw error;
  }
}

/**
 * Deletes the account on the server, then everything of it on this phone: the app starts over
 * as on the first launch. Nothing is touched on the phone unless the server has done its part,
 * and data on the phone that belongs to another account stays.
 */
export async function deleteAccount(): Promise<void> {
  const { session } = useAuthStore.getState();
  if (!session) return;
  const account = nutritionAccount(session);
  if (!account) throw new ApiRequestError('unauthorized', 'Cannot identify sync account');
  const scope = watchAccount(account);
  try {
    // A sync on its way would push rows after the account is gone or pull them back in.
    await running?.attempt.catch(() => {});
    scope.assertCurrent();
    await api.deleteAccount();
    scope.assertCurrent();

    // Data of another account on this phone (see `other_account`) is not this account's to delete.
    const owner = localWorkoutOwner(data());
    if (owner === null || owner === account) {
      mutate((ctx) => {
        wipeLocalData(ctx);
        ensureDefaultGym(ctx, useCatalog.getState().catalog, i18n.t('gym.defaultName'));
      });
      useActiveProgram.getState().set(null);
      setCustomExercises([]);
      usePreferences.getState().set({
        heightCm: null, nutritionProfile: null, nutritionGoals: {}, nutritionTargetMode: 'manual',
      });
      useSync.setState({ syncedAt: null });
    }
    useSync.setState({ status: 'idle' });
    scope.assertCurrent();
    useAuthStore.getState().clearSession();
  } finally {
    scope.dispose();
  }
}

/** What the profile shows about sync, read once the database is open. */
export function loadSyncInfo(): void {
  useSync.setState({ syncedAt: getSyncState(data(), SYNCED_AT_KEY) });
}

export const pendingRows = () => pendingCount(data());
