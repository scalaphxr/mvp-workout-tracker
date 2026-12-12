import { AppIcon as Ionicons } from '@/components/app-icon';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { AppleHealthSettings } from '@/components/apple-health';
import { Button } from '@/components/button';
import { GraffitiIcon } from '@/components/graffiti-icon';
import { NutritionGoals } from '@/components/nutrition-goals';
import { ProfileAccountExport } from '@/components/profile-account-export';
import { ProfileAchievements } from '@/components/profile-achievements';
import { ProfileDivider, ProfileOptions, ProfileRow, ProfileSection } from '@/components/profile-layout';
import { ProfileMeasurements } from '@/components/profile-measurements';
import { AppearanceSettings, ReminderSettings, TrainingSettings } from '@/components/settings';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { ConfirmButton, DestructiveTextButton, Group, ProgressTrack, Screen } from '@/components/ui';
import { ContentLayout, Layout, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { getLanguagePreference, type LanguagePreference, setLanguagePreference } from '@/i18n';
import { api, ApiRequestError } from '@/lib/api';
import { useAuthStore } from '@/lib/auth-store';
import { pendingCount } from '@/data/sync';
import { latestWeight } from '@/data/body';
import { finishedWorkoutCount } from '@/data/history';
import { useLocale } from '@/hooks/use-locale';
import { useLocal } from '@/lib/local';
import { formatNumber } from '@/lib/format';
import { usePreferences } from '@/lib/preferences';
import { deleteAccount, syncNow, useSync } from '@/lib/sync';
import { useHeightFormat, useWeightFormat } from '@/lib/units';

const LANGUAGES = [
  { value: 'system', label: 'profile.languageSystem' },
  { value: 'ru', label: 'profile.languageRu' },
  { value: 'en', label: 'profile.languageEn' },
] as const satisfies readonly { value: LanguagePreference; label: string }[];

const WORKOUT_LEVELS = [
  { minimum: 0, name: 'profile.levels.beginner', icon: 'leaf-outline' },
  { minimum: 5, name: 'profile.levels.amateur', icon: 'flash-outline' },
  { minimum: 20, name: 'profile.levels.experienced', icon: 'ribbon-outline' },
  { minimum: 50, name: 'profile.levels.veteran', icon: 'medal-outline' },
  { minimum: 100, name: 'profile.levels.legend', icon: 'trophy-outline' },
] as const;

export default function ProfileScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();

  return (
    <Screen title={t('tabs.profile')}>
      <ProfileSpotlight />
      <ProfileAchievements />
      <ProfileSection title={t('profile.account')} icon="settings-outline">
        <ProfileMeasurements />
        <ProfileDivider />
        <NutritionGoals />
        <AccountStatus />
        <ProfileAccountExport />
      </ProfileSection>

      <ProfileSection title={t('profile.training')} icon="barbell-outline">
        <TrainingSettings />
        <ProfileDivider />
        <ProfileRow icon="business-outline" title={t('gym.title')} onPress={() => router.push('/gym')} />
      </ProfileSection>

      <ProfileSection title={t('stitch.appearance')} icon="sunny-outline">
        <AppearanceSettings />
      </ProfileSection>

      <ProfileSection title={t('reminders.title')} icon="alarm-outline">
        <ReminderSettings inline />
        <ProfileDivider />
        <ProfileRow icon="notifications-outline" title={t('stitch.nextReminders')} onPress={() => router.push('/reminders')} />
      </ProfileSection>

      <ProfileSection title={t('sync.title')} icon="sync-outline">
        <AppleHealthSettings />
        <ProfileDivider />
        <SyncInfo />
      </ProfileSection>

      <ProfileSection title={t('profile.language')} icon="globe-outline">
        <LanguagePicker />
      </ProfileSection>

      <ProfileSection title={t('profile.supportBlock')} icon="chatbubble-ellipses-outline">
        <ProfileRow icon="chatbox-ellipses-outline" title={t('stitch.faq')} onPress={() => router.push('/help')} />
        <ProfileDivider />
        <ProfileRow icon="mail-outline" title={t('support.title')} onPress={() => router.push('/support')} />
        <ProfileDivider />
        <ProfileRow icon="information-circle-outline" title={t('stitch.appVersion')} trailing={
          <View style={[styles.version, { backgroundColor: theme.backgroundSelected }]}>
            <ThemedText type="smallBold" themeColor="textSecondary">MVP {Constants.expoConfig?.version ?? '—'}</ThemedText>
          </View>} />
      </ProfileSection>

      <SignOut />
      <DeleteAccount />
    </Screen>
  );
}

function ProfileSpotlight() {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const weight = useWeightFormat();
  const formatHeight = useHeightFormat();
  const signedIn = useAuthStore((state) => state.session !== null);
  const account = useQuery({ queryKey: ['me'], queryFn: api.me, enabled: signedIn });
  const user = signedIn ? account.data?.user : undefined;
  const name = user?.display_name?.trim() || user?.email?.split('@')[0];
  const initials = name?.split(/\s+/).slice(0, 2).map((part) => [...part][0]).join('').toLocaleUpperCase(locale);
  const loggedWeight = useLocal(latestWeight);
  const workouts = useLocal(finishedWorkoutCount);
  const height = usePreferences((state) => state.heightCm);
  const levelIndex = WORKOUT_LEVELS.findLastIndex(({ minimum }) => workouts >= minimum);
  const level = WORKOUT_LEVELS[levelIndex]!;
  const nextLevel = WORKOUT_LEVELS[levelIndex + 1];
  const progressLabel = nextLevel
    ? t('profile.nextLevel', { level: t(nextLevel.name) })
    : t('profile.maxLevel');
  const progress = nextLevel ? (workouts / nextLevel.minimum) * 100 : 100;
  const stats = [
    { key: 'height', label: t('stitch.heightLabel'), value: height === null ? '—' : formatHeight(height) },
    { key: 'weight', label: t('stitch.profileWeight'), value: loggedWeight === null ? '—' : weight(loggedWeight) },
    { key: 'workouts', label: t('profile.workoutCount'), value: formatNumber(workouts, locale) },
  ];

  return (
    <View style={[styles.spotlight, { backgroundColor: theme.backgroundElement }]}>
      <View style={styles.identity}>
        <View aria-hidden style={[styles.avatar, { backgroundColor: theme.accent }]}>
          {initials ? (
            <ThemedText type="section" themeColor="onAccent" style={styles.initials} numberOfLines={1}>
              {initials}
            </ThemedText>
          ) : <GraffitiIcon name="profile" size={26} color={theme.onAccent} />}
        </View>
        <View style={styles.identityText}>
          <ThemedText type="heading" accessibilityRole="header" numberOfLines={2}>
            {name || t(signedIn ? 'profile.account' : 'profile.guestName')}
          </ThemedText>
          <View style={[styles.levelBadge, { backgroundColor: theme.accentSoft }]}>
            <Ionicons name={level.icon} size={15} color={theme.accent} aria-hidden />
            <ThemedText type="smallBold" themeColor="accent" style={styles.levelText}>{t(level.name)}</ThemedText>
          </View>
        </View>
      </View>
      <View style={[styles.levelProgress, { backgroundColor: theme.background }]}>
        <View style={styles.progressLabels}>
          <ThemedText type="small" themeColor="textSecondary" style={styles.progressLabel}>{progressLabel}</ThemedText>
          {nextLevel && (
            <ThemedText type="smallBold" themeColor="accent" style={styles.progressCount}>
              {formatNumber(workouts, locale)} / {formatNumber(nextLevel.minimum, locale)}
            </ThemedText>
          )}
        </View>
        <ProgressTrack label={progressLabel} value={progress} />
      </View>
      <View style={[styles.stats, { backgroundColor: theme.background }]}>
        {stats.map(({ key, label, value }) => (
          <View key={key} style={styles.stat}>
            <ThemedText type="small" themeColor="textSecondary" style={styles.statLabel}>{label}</ThemedText>
            <ThemedText type="heading" themeColor={key === 'workouts' ? 'accent' : 'text'} style={styles.statValue}>
              {value}
            </ThemedText>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Where the user's data stands: what is on the server and what is still waiting to go. */
function SyncInfo() {
  const { t } = useTranslation();
  const locale = useLocale();
  const theme = useTheme();
  const signedIn = useAuthStore((state) => state.session !== null);
  const { status, syncedAt } = useSync();
  const pending = useLocal(pendingCount);

  const state = !signedIn
    ? t('sync.guest')
    : status === 'syncing'
      ? t('sync.syncing')
      : status === 'failed'
        ? t('sync.failed')
        : status === 'other_account'
          ? t('sync.otherAccount')
          : syncedAt
            ? t('sync.syncedAt', {
                time: new Intl.DateTimeFormat(locale, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }).format(new Date(syncedAt)),
              })
            : t('sync.never');

  return (
    <ProfileRow icon="cloud-done-outline" title={t('profile.backup')}
      subtitle={pending > 0 ? `${state}\n${t('sync.pending', { count: pending })}` : state}
      trailing={signedIn && status !== 'other_account' ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('sync.now')} disabled={status === 'syncing'}
          onPress={() => void syncNow()} style={({ pressed }) => [styles.syncButton, {
            backgroundColor: theme.background, opacity: pressed ? 0.7 : 1,
          }]}>
          {status === 'syncing' ? <ActivityIndicator color={theme.accent} />
            : <Ionicons name="sync-outline" size={20} color={theme.accent} aria-hidden />}
        </Pressable>
      ) : undefined} />
  );
}

function AccountStatus() {
  const { t } = useTranslation();
  const router = useRouter();
  const session = useAuthStore((state) => state.session);

  const me = useQuery({ queryKey: ['me'], queryFn: api.me, enabled: session !== null });

  if (!session) {
    return (
      <>
        <ProfileDivider />
        <ProfileRow icon="log-in-outline" title={t('profile.signIn')} subtitle={t('profile.guestText')}
          onPress={() => router.push('/sign-in')} />
      </>
    );
  }

  // An expired session signs the user out on its own; anything else is worth a retry.
  const failed =
    me.isError && !(me.error instanceof ApiRequestError && me.error.code === 'invalid_refresh_token');

  return (
    <>
      <ProfileDivider />
      {me.data ? (
        <ProfileRow icon="person-circle-outline" title={me.data.user.display_name || t('profile.signedInAs')}
          subtitle={me.data.user.email ?? undefined} />
      ) : failed ? (
        <>
          <ThemedText type="small" themeColor="danger">
            {t('profile.loadError')}
          </ThemedText>
          <Button variant="secondary" title={t('profile.retry')} onPress={() => me.refetch()} />
        </>
      ) : (
        <ActivityIndicator />
      )}
    </>
  );
}

function SignOut() {
  const { t } = useTranslation();
  const theme = useTheme();
  const queryClient = useQueryClient();
  const session = useAuthStore((state) => state.session);
  const clearSession = useAuthStore((state) => state.clearSession);
  if (!session) return null;

  const signOut = () => {
    api.logout(session.refreshToken).catch(() => {});
    clearSession();
    queryClient.removeQueries({ queryKey: ['me'] });
  };
  return (
    <View style={[styles.signOut, { backgroundColor: theme.backgroundElement }]}>
      <DestructiveTextButton title={t('profile.signOutFull')} icon="log-out-outline" onPress={signOut} />
    </View>
  );
}

/** Deleting the account is final, so it is the last thing on the screen and asks once more. */
function DeleteAccount() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const signedIn = useAuthStore((state) => state.session !== null);
  const [state, setState] = useState<'idle' | 'deleting' | 'failed'>('idle');

  if (!signedIn) return null;

  const remove = async () => {
    setState('deleting');
    try {
      await deleteAccount();
      queryClient.removeQueries({ queryKey: ['me'] });
      setState('idle');
    } catch {
      setState('failed');
    }
  };

  return (
    <Group title={t('profile.deleteTitle')}>
      <ThemedView type="backgroundElement" style={styles.card}>
        <ThemedText type="small" themeColor="textSecondary">
          {t('profile.deleteText')}
        </ThemedText>
        {state === 'failed' && (
          <ThemedText type="small" themeColor="danger">
            {t('profile.deleteFailed')}
          </ThemedText>
        )}
        {state === 'deleting' ? (
          <ActivityIndicator />
        ) : (
          <ConfirmButton title={t('profile.delete')} onConfirm={() => void remove()} />
        )}
      </ThemedView>
    </Group>
  );
}

function LanguagePicker() {
  const { t } = useTranslation();
  const [preference, setPreference] = useState(getLanguagePreference);
  const [open, setOpen] = useState(false);
  const options = LANGUAGES.map(({ value, label }) => ({ value, label: t(label) }));

  const select = (value: LanguagePreference) => {
    setPreference(value);
    setLanguagePreference(value);
    setOpen(false);
  };

  return (
    <>
      <ProfileRow icon="language-outline" title={t('profile.appLanguage')}
        value={options.find((option) => option.value === preference)?.label}
        expanded={open} onPress={() => setOpen((value) => !value)} />
      {open && <ProfileOptions options={options} value={preference} onChange={select} />}
    </>
  );
}

const styles = StyleSheet.create({
  spotlight: { ...ContentLayout.card, borderRadius: Radius.modal, gap: Spacing.lg },
  identity: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  avatar: { width: 56, height: 56, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  initials: { maxWidth: '100%', paddingHorizontal: Spacing.xs },
  identityText: { flex: 1, minWidth: 0, gap: Spacing.xs },
  levelBadge: { alignSelf: 'flex-start', maxWidth: '100%', flexDirection: 'row', alignItems: 'center',
    gap: Spacing.xs, paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xs, borderRadius: Radius.control },
  levelText: { flexShrink: 1 },
  levelProgress: { padding: Spacing.md, gap: Spacing.sm, borderRadius: Radius.control },
  progressLabels: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
  progressLabel: { flex: 1 },
  progressCount: { fontVariant: ['tabular-nums'] },
  stats: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.xs, borderRadius: Spacing.sm,
    paddingVertical: Spacing.md, paddingHorizontal: Spacing.xs },
  stat: { flex: 1, minWidth: 0, alignItems: 'center', gap: Spacing.xs },
  statLabel: { fontSize: 12, lineHeight: 16, textAlign: 'center' },
  statValue: { fontSize: 20, lineHeight: 25, textAlign: 'center', fontVariant: ['tabular-nums'] },
  version: { borderRadius: Radius.control, paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xs },
  syncButton: { width: Layout.touchTarget, height: Layout.touchTarget, borderRadius: Radius.control,
    alignItems: 'center', justifyContent: 'center' },
  signOut: { ...ContentLayout.card, borderRadius: Radius.control, padding: Spacing.xs },
  card: {
    ...ContentLayout.card,
    gap: Spacing.lg,
  },
});
