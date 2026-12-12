import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Platform } from 'react-native';

import { ProfileDivider, ProfileRow } from '@/components/profile-layout';
import { ThemedText } from '@/components/themed-text';
import { exportSyncedAccountData, type ExportPhase, type ExportResult } from '@/lib/account-export';
import { nutritionAccount, useAuthStore } from '@/lib/auth-store';

type State = 'idle' | ExportPhase | Exclude<ExportResult, 'cancelled' | 'discarded'>;

export function ProfileAccountExport() {
  const { t } = useTranslation();
  const account = useAuthStore((state) => nutritionAccount(state.session));
  const [state, setState] = useState<State>('idle');
  const job = useRef<AbortController | null>(null);

  useEffect(() => {
    const unsubscribe = useAuthStore.subscribe((next, previous) => {
      if (nutritionAccount(next.session) !== nutritionAccount(previous.session)) {
        job.current?.abort();
        setState('idle');
      }
    });
    return () => {
      unsubscribe();
      job.current?.abort();
    };
  }, []);

  if (!account || (Platform.OS !== 'ios' && Platform.OS !== 'android')) return null;

  const start = async () => {
    if (job.current || nutritionAccount(useAuthStore.getState().session) !== account) return;
    const controller = new AbortController();
    job.current = controller;
    setState('preparing');
    try {
      const result = await exportSyncedAccountData(account, controller.signal, setState);
      if (!controller.signal.aborted && nutritionAccount(useAuthStore.getState().session) === account) {
        setState(result === 'cancelled' || result === 'discarded' ? 'idle' : result);
      }
    } finally {
      job.current = null;
    }
  };

  const pending = state === 'picking' || state === 'preparing';
  return (
    <>
      <ProfileDivider />
      <ProfileRow icon="document-text-outline" title={t('profile.export.title')}
        subtitle={t('profile.export.scope')} onPress={pending ? undefined : () => void start()}
        trailing={pending ? <ActivityIndicator /> : undefined} />
      {state !== 'idle' && (
        <ThemedText type="small" accessibilityLiveRegion="polite"
          themeColor={state === 'failed' ? 'danger' : 'textSecondary'}>
          {t(`profile.export.${state}`)}
        </ThemedText>
      )}
    </>
  );
}
