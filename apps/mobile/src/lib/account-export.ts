import { randomUUID } from 'expo-crypto';
import { Directory } from 'expo-file-system';
import { getNetworkStateAsync } from 'expo-network';
import { z } from 'zod';

import { ApiRequestError, authedRequest } from './api';
import { nutritionAccount, useAuthStore } from './auth-store';

const rows = z.array(z.unknown());
// Validate the envelope but preserve the server's full export, including row fields.
const exportSchema = z.looseObject({
  version: z.literal(1),
  profile: z.looseObject({ id: z.string() }),
  workouts: z.looseObject({ sessions: rows, exercises: rows, sets: rows, position_outcomes: rows }),
  body_logs: rows,
  activity_logs: rows,
  interval_presets: rows,
  diary_entries: rows,
  recipes: rows,
  nutrition_goals: z.looseObject({}).nullable(),
});

export type ExportPhase = 'picking' | 'preparing';
export type ExportResult = 'saved' | 'cancelled' | 'discarded' | 'offline' | 'tooLarge' | 'failed';

const currentAccount = () => nutritionAccount(useAuthStore.getState().session);
const networkState = () => getNetworkStateAsync().catch(() => undefined);

function pickerCancelled(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error &&
    (error.code === 'ERR_PICKER_CANCELLED' || error.code === 'ERR_FILE_PICKING_CANCELLED');
}

/** No export data is retained by the caller, a query cache, or app-owned temporary files. */
export async function exportSyncedAccountData(
  account: string,
  signal: AbortSignal,
  onPhase: (phase: ExportPhase) => void,
): Promise<ExportResult> {
  const request = new AbortController();
  const abort = () => request.abort();
  const active = () => !signal.aborted && !request.signal.aborted && currentAccount() === account;
  if (!active()) return 'discarded';
  signal.addEventListener('abort', abort);
  // Invalidate permanently on the first transition away, even if the user switches back.
  const unsubscribe = useAuthStore.subscribe(({ session }) => {
    if (nutritionAccount(session) !== account) abort();
  });

  try {
    const network = await networkState();
    if (!active()) return 'discarded';
    if (network?.isConnected === false) return 'offline';

    onPhase('picking');
    if (!active()) return 'discarded';
    let directory: Directory;
    try {
      directory = await Directory.pickDirectoryAsync();
    } catch (error) {
      if (!active()) return 'discarded';
      return pickerCancelled(error) ? 'cancelled' : 'failed';
    }
    if (!active()) return 'discarded';

    onPhase('preparing');
    if (!active()) return 'discarded';
    let data: z.output<typeof exportSchema>;
    try {
      data = await authedRequest('/v1/me/export', { schema: exportSchema, signal: request.signal }, account);
    } catch (error) {
      if (!active()) return 'discarded';
      if (error instanceof ApiRequestError) {
        // This input-free GET uses validation_error for its 413 export budget limit.
        if (error.code === 'validation_error') return 'tooLarge';
        if (error.code === 'network') {
          const after = await networkState();
          if (!active()) return 'discarded';
          if (after?.isConnected === false) return 'offline';
        }
      }
      return 'failed';
    }
    if (!active()) return 'discarded';
    if (data.profile.id !== account) return 'failed';

    const contents = JSON.stringify(data);
    const filename = `mvp-synced-data-${new Date().toISOString().slice(0, 10)}-${randomUUID()}.json`;
    if (!active()) return 'discarded';
    // createFile supports Android SAF content URIs and iOS picked file URLs. Keep
    // creation and writing synchronous so no account transition can land between them.
    const file = directory.createFile(filename, 'application/json');
    let saved = false;
    try {
      if (!active()) return 'discarded';
      file.writeSync(contents);
      saved = active();
      return saved ? 'saved' : 'discarded';
    } finally {
      if (!saved) {
        try { file.delete(); } catch { /* The destination provider may refuse cleanup. */ }
      }
    }
  } catch {
    return active() ? 'failed' : 'discarded';
  } finally {
    unsubscribe();
    signal.removeEventListener('abort', abort);
  }
}
