import { parseNumber } from '@mvp/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useDiaryDay, useNutritionAccount } from '@/hooks/use-diary-day';
import { useFoodGoals } from '@/hooks/use-food-account';
import { useLocale } from '@/hooks/use-locale';
import { nutritionAccount, useAuthStore } from '@/lib/auth-store';
import { foodCopy } from '@/lib/food-copy';
import { asTargets, hasUnclaimedGuestGoals, resetGuestGoalClaim, saveAccountGoals, withTargets } from '@/lib/food-goals';
import { formatNumber, toLocalDate } from '@/lib/format';
import { macroKeys, type Macro } from '@/lib/nutrition';
import { usePreferences } from '@/lib/preferences';

import { Button } from './button';
import { ProfileRow } from './profile-layout';
import { ThemedText } from './themed-text';
import { Panel, TextField } from './ui';

export function NutritionGoals() {
  const account = useNutritionAccount();
  return <GoalsPanel key={account ?? 'guest'} account={account} />;
}

function GoalsPanel({ account }: { account: string | null }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const labels = foodCopy(locale);
  const router = useRouter();
  const client = useQueryClient();
  const local = usePreferences((state) => state.nutritionGoals);
  const server = useFoodGoals();
  const today = useDiaryDay(toLocalDate(new Date()));
  const goals = account ? asTargets(server.data?.goals) : hasUnclaimedGuestGoals() ? local : {};
  const displayed = account ? asTargets(today.goals) : goals;
  const profile = usePreferences((state) => state.nutritionProfile);
  const mode = usePreferences((state) => state.nutritionTargetMode);
  const set = usePreferences((state) => state.set);
  const [editing, setEditing] = useState<Partial<Record<Macro, string>> | null>(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const values = macroKeys.map((key) => [key, editing?.[key]?.trim() ?? ''] as const);
  const invalid = values.some(([key, value]) => {
    if (!value) return false;
    const parsed = parseNumber(value);
    return parsed === null || (account && key !== 'kcal' ? parsed < 0 : parsed <= 0) || parsed > 100000;
  });
  const targets = Object.fromEntries(values.flatMap(([key, value]) => {
    const amount = parseNumber(value);
    return amount === null ? [] : [[key, amount]];
  }));
  const next = withTargets(targets, server.data?.goals);
  const configured = macroKeys.filter((key) => goals[key] !== undefined);

  async function save(nextTargets: typeof next) {
    if (saving || account !== nutritionAccount(useAuthStore.getState().session)) return;
    setSaving(true);
    setFailed(false);
    try {
      if (account) {
        if (!nextTargets.success) return;
        await saveAccountGoals(client, account, nextTargets.data);
      } else {
        resetGuestGoalClaim();
        set({ nutritionGoals: targets, nutritionTargetMode: 'manual' });
      }
      setEditing(null);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <ProfileRow icon="flame-outline" title={t('stitch.nutritionGoals')} expanded={open}
        subtitle={displayed.kcal === undefined ? undefined : t('profile.kcalPerDay', { value: formatNumber(displayed.kcal, locale) })}
        onPress={() => setOpen((expanded) => !expanded)} />
      {open && <Panel>
        {failed && <ThemedText accessibilityRole="alert" themeColor="danger">{labels.error}</ThemedText>}
        {editing ? (
          <>
            {values.map(([key]) => (
              <View key={key} style={styles.field}>
                <ThemedText type="small">{t(`food.nutrients.${key}`)}</ThemedText>
                <TextField label={t(`food.nutrients.${key}`)} keyboardType="decimal-pad"
                  value={editing[key] ?? ''} maxLength={8} onChangeText={(text) => setEditing({ ...editing, [key]: text })} />
              </View>
            ))}
            {invalid && <ThemedText type="small" themeColor="danger">{t('stitch.invalidTarget')}</ThemedText>}
            <Button title={t('stitch.done')} disabled={invalid || (!!account && !next.success)} loading={saving}
              onPress={() => void save(next)} />
          </>
        ) : (
          <>
            {!account && hasUnclaimedGuestGoals() && profile && mode === 'estimated' && <ThemedText type="smallBold" themeColor="accent">
              {t(`nutritionSetup.goals.${profile.goal}`)}
            </ThemedText>}
            {account && today.training && today.goals && <ThemedText type="small">{labels.training}</ThemedText>}
            {macroKeys.filter((key) => displayed[key] !== undefined).map((key) => (
              <ThemedText key={key} type="small">{t(`food.nutrients.${key}`)} · {displayed[key]}</ThemedText>
            ))}
            {account && server.isPending && <ThemedText>{labels.loading}</ThemedText>}
            {account && server.isError && <Button variant="secondary" title={labels.retry} onPress={() => void server.refetch()} />}
            {account && server.data?.candidate && <>
              <ThemedText>{labels.localGoalsConflict}</ThemedText>
              <Button variant="secondary" title={labels.useLocalGoals} loading={saving}
                onPress={() => void save(withTargets(asTargets(server.data?.candidate), server.data?.goals))} />
            </>}
            <Button title={t(profile ? 'nutritionSetup.recalculate' : 'nutritionSetup.calculate')}
              onPress={() => router.push('/nutrition-setup')} />
            <Button variant="secondary" title={t('nutritionSetup.editManually')} disabled={!!account && !server.data} onPress={() =>
              setEditing(Object.fromEntries(configured.map((key) => [key, String(goals[key])])))
            } />
          </>
        )}
      </Panel>}
    </>
  );
}

const styles = StyleSheet.create({
  field: { gap: Spacing.xs },
});
