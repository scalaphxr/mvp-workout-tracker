import Constants from 'expo-constants';
import { EmailSchema } from '@mvp/schemas';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, StyleSheet, Switch, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { ThemedText } from '@/components/themed-text';
import { CardLabel, Panel, Screen, ScreenActions, TextField } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { listWorkoutTotals } from '@/data/history';
import { api, ApiRequestError } from '@/lib/api';
import { useAuthStore } from '@/lib/auth-store';
import { useLocal } from '@/lib/local';
import { useSync } from '@/lib/sync';

const CATEGORIES = ['supportIssue', 'supportSync', 'supportIdea', 'supportOther'] as const;
/** What is attached to every message: the version, the device and the last sync. */
function details() {
  return {
    app_version: Constants.expoConfig?.version ?? 'unknown',
    device: `${Platform.OS} ${String(Platform.Version)}`.slice(0, 200),
    last_sync_at: useSync.getState().syncedAt,
  };
}

/** The support form (spec: "Поддержка"): an answer comes by email within 48 hours. */
export default function SupportScreen() {
  const { t } = useTranslation();
  const locale = useLocale();
  const theme = useTheme();
  const router = useRouter();
  const signedIn = useAuthStore((state) => state.session !== null);
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('supportIssue');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed' | 'limited'>('idle');
  const [attach, setAttach] = useState(false);
  const last = useLocal((ctx) => listWorkoutTotals(ctx, 1)[0] ?? null);
  const categoryLabel = t(`stitch.${category}`);
  const log = attach && last ? `\n\n${t('stitch.workoutDiagnostics', {
    type: last.session.program_id ? t('screenHeader.program') : t('workout.freeTitle'),
    seconds: Math.round(last.durationSec),
  })}` : '';
  const limit = 5000 - categoryLabel.length - 2 - log.length;
  const wrongEmail = email.trim() !== '' && !EmailSchema.safeParse(email.trim()).success;

  const send = async () => {
    setState('sending');
    try {
      await api.support({
        message: `${categoryLabel}\n\n${message.trim()}${log}`,
        ...(email.trim() && { email: email.trim() }),
        locale,
        ...details(),
      });
      setState('sent');
    } catch (error) {
      setState(error instanceof ApiRequestError && error.code === 'rate_limited' ? 'limited' : 'failed');
    }
  };

  if (state === 'sent') {
    return (
      <Screen>
        <ThemedText type="heading" style={styles.title}>{t('support.sentTitle')}</ThemedText>
        <ThemedText themeColor="textSecondary">{t('support.sentText')}</ThemedText>
        <Button title={t('support.close')} onPress={() => router.back()} />
      </Screen>
    );
  }

  const { app_version, device, last_sync_at } = details();
  return (
    <Screen footer={<ScreenActions><Button
      title={t('support.send')} loading={state === 'sending'}
      disabled={wrongEmail || message.trim() === '' || message.trim().length > limit} onPress={() => void send()} />
    </ScreenActions>}>
      <ThemedText themeColor="textSecondary">{t('support.intro')}</ThemedText>
      <Panel title={t('stitch.activityCategory')}>
        <View style={styles.categories}>
          {CATEGORIES.map((item) => (
            <Chip key={item} label={t(`stitch.${item}`)} onCard selected={category === item} onPress={() => setCategory(item)} />
          ))}
        </View>
      </Panel>
      {!signedIn && (
        <Panel title={t('support.email')}>
          <TextField
            label={t('support.email')} value={email} placeholder="you@example.com" keyboardType="email-address"
            autoCapitalize="none" autoComplete="email" onChangeText={setEmail} />
          {wrongEmail && <ThemedText type="small" themeColor="danger">{t('errors.invalidEmail')}</ThemedText>}
        </Panel>
      )}
      <Panel title={t('support.message')}>
        <TextField
          label={t('support.message')}
          value={message}
          placeholder={t('support.messagePlaceholder')}
          maxLength={limit}
          multiline
          style={styles.message}
          onChangeText={setMessage}
        />
        <ThemedText type="small" themeColor="textSecondary" style={styles.counter}>{message.length} / {limit}</ThemedText>
        <Button compact variant="secondary" title={t('stitch.clear')} disabled={!message} onPress={() => setMessage('')} />
      </Panel>
      {last && <Panel>
        <View style={styles.toggleRow}>
          <ThemedText type="smallBold" style={styles.toggleLabel}>{t('stitch.attachWorkout')}</ThemedText>
          <Switch accessibilityLabel={t('stitch.attachWorkout')} value={attach} onValueChange={setAttach}
            trackColor={{ true: theme.accent }} />
        </View>
        <ThemedText type="small" themeColor="textSecondary">{t('stitch.attachWorkoutHint')}</ThemedText>
      </Panel>}
      <Panel>
        <CardLabel icon="attach-outline" title={t('support.attached')} />
        <ThemedText type="small" themeColor="textSecondary">
          {t('support.details', {
            version: app_version,
            device,
            sync: last_sync_at
              ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
                  new Date(last_sync_at),
                )
              : t('support.never'),
          })}
        </ThemedText>
      </Panel>
      {(state === 'failed' || state === 'limited') && (
        <ThemedText type="small" themeColor="danger">
          {state === 'limited' ? t('support.limited') : t('support.failed')}
        </ThemedText>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  categories: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  counter: { textAlign: 'right' },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  toggleLabel: { flex: 1 },
  title: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: 700,
  },
  message: {
    minHeight: 140,
    paddingTop: Spacing.three,
    textAlignVertical: 'top',
  },
});
