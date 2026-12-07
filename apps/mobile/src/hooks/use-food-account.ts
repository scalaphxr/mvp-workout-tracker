import type { FoodGoals } from '@mvp/schemas';
import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { addNetworkStateListener } from 'expo-network';
import { useEffect } from 'react';

import { nutritionAccount, useAuthStore } from '@/lib/auth-store';
import { foodApi } from '@/lib/food-api';
import { claimGuestGoals, dismissGuestGoals, foodGoalsKey, initializeGoals } from '@/lib/food-goals';
import { transferFoodHistory, withFoodTransferLock } from '@/lib/food-transfer';
import { usePreferences } from '@/lib/preferences';
import { useSync } from '@/lib/sync';

const currentAccount = () => nutritionAccount(useAuthStore.getState().session);
const transferKey = (account: string | null) => ['food-transfer', account] as const;

export function useFoodGoals(enabled = true) {
  const account = useAuthStore((s) => nutritionAccount(s.session));
  return useQuery({
    queryKey: foodGoalsKey(account), enabled: enabled && !!account, staleTime: 30_000,
    queryFn: async ({ signal }) => {
      const owner = account!;
      const candidate = await withFoodTransferLock(() => currentAccount() === owner
        ? claimGuestGoals(owner, usePreferences.getState().nutritionGoals) : null);
      const server = await foodApi.goals(owner, signal);
      const goals = await initializeGoals(server, candidate, (local) => foodApi.saveGoals(local, owner, true));
      const fields = ['kcal_target', 'protein_g', 'fat_g', 'carbs_g'] as const satisfies readonly (keyof FoodGoals)[];
      const matches = candidate && goals && fields.every((key) => goals[key] === candidate[key]);
      if (matches) dismissGuestGoals(owner);
      return { goals, candidate: matches ? null : candidate };
    },
  });
}

export async function refreshFoodTransfer(client: QueryClient, account: string) {
  const queryKey = transferKey(account);
  const running = client.isFetching({ queryKey }) > 0;
  await client.invalidateQueries({ queryKey }, { cancelRefetch: false });
  if (running) await client.invalidateQueries({ queryKey });
}

export function useFoodTransfer(active = true) {
  const client = useQueryClient();
  const account = useAuthStore((s) => nutritionAccount(s.session));
  return useQuery({
    queryKey: transferKey(account), enabled: active && !!account,
    retry: false, staleTime: Infinity,
    queryFn: async () => {
      const owner = account!;
      let transferred = 0;
      try {
        await transferFoodHistory(owner, currentAccount, async (position) => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 15000);
          try {
            await foodApi.savePosition(position, owner, controller.signal);
          } finally {
            clearTimeout(timer);
          }
        }, () => { transferred += 1; });
      } finally {
        if (transferred && currentAccount() === owner) {
          void client.invalidateQueries({ queryKey: ['food-diary', owner] });
        }
      }
      return transferred;
    },
  });
}

export function FoodAccountDriver() {
  const client = useQueryClient();
  const account = useAuthStore((s) => nutritionAccount(s.session));
  const syncedAt = useSync((s) => s.syncedAt);
  useFoodTransfer();
  useFoodGoals();

  useEffect(() => useAuthStore.subscribe((next, previous) => {
    const old = nutritionAccount(previous.session);
    if (!old || old === nutritionAccount(next.session)) return;
    for (const prefix of ['food-goals', 'food-transfer', 'food-diary', 'food-search', 'food-card-by-barcode', 'recipe', 'recipes']) {
      client.removeQueries({ queryKey: [prefix, old] });
    }
  }), [client]);

  useEffect(() => {
    if (account && syncedAt) void client.invalidateQueries({ queryKey: ['food-diary', account] });
  }, [account, client, syncedAt]);

  useEffect(() => {
    if (!account) return;
    const subscription = addNetworkStateListener((state) => {
      if (state.isConnected && state.isInternetReachable !== false) void refreshFoodTransfer(client, account);
    });
    return () => subscription.remove();
  }, [account, client]);

  return null;
}
