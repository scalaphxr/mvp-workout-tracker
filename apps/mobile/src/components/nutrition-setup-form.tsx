import { parseNumber } from '@mvp/domain';
import { BODY_WEIGHT_LIMITS } from '@mvp/schemas';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { listWeights, setWeight } from '@/data/body';
import { useNutritionAccount } from '@/hooks/use-diary-day';
import { useFoodGoals } from '@/hooks/use-food-account';
import { nutritionAccount, useAuthStore } from '@/lib/auth-store';
import { hasUnclaimedGuestGoals, readAccountSetup, resetGuestGoalClaim,
  saveAccountGoals, saveAccountSetup, withTargets } from '@/lib/food-goals';
import { toLocalDate } from '@/lib/format';
import { mutate, useLocal } from '@/lib/local';
import { macroKeys } from '@/lib/nutrition';
import {
  bodyFatLimits, estimateNutritionTargets, heightLimits, inRange, type NutritionActivity,
  type NutritionGoal, nutritionActivityOptions, nutritionGoalOptions,
} from '@/lib/nutrition-targets';
import { usePreferences } from '@/lib/preferences';
import { localWorkoutOwner, syncNow } from '@/lib/sync';
import { fromUnits, toUnits, useUnits } from '@/lib/units';

import { Button } from './button';
import { Chip } from './chip';
import { ToggleSwitch } from './toggle-switch';
import { ThemedText } from './themed-text';
import { Panel, Screen, ScreenActions, TextField } from './ui';

interface NutritionSetupFormProps {
  readonly onSave: () => void;
  readonly onSkip?: () => void;
}

export function NutritionSetupForm({ onSave, onSkip }: NutritionSetupFormProps) {
  const account = useNutritionAccount();
  return <SetupForm key={account ?? 'guest'} account={account} onSave={onSave} onSkip={onSkip} />;
}

function SetupForm({ account, onSave, onSkip }: NutritionSetupFormProps & { account: string | null }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const serverGoals = useFoodGoals();
  const units = useUnits();
  const canUseDeviceWeight = useLocal((ctx) => {
    const owner = localWorkoutOwner(ctx);
    return !owner || owner === account;
  }, [account]);
  const previousWeight = useLocal((ctx) => canUseDeviceWeight ? listWeights(ctx).at(-1)?.weight_kg : undefined, [canUseDeviceWeight]);
  const localHeight = usePreferences((state) => state.heightCm);
  const localProfile = usePreferences((state) => state.nutritionProfile);
  const [setup] = useState(() => account ? readAccountSetup(account) : null);
  const previousHeight = account ? setup?.heightCm ?? null : hasUnclaimedGuestGoals() ? localHeight : null;
  const profile = account ? setup?.profile : hasUnclaimedGuestGoals() ? localProfile : null;
  const [baseline] = useState(previousWeight ?? setup?.weightKg);
  const initialWeight = baseline === undefined ? '' : String(Math.round(toUnits(baseline, units) * 10) / 10);
  const [weight, setWeightText] = useState(initialWeight);
  const [height, setHeight] = useState(previousHeight === null ? '' : String(previousHeight));
  const [fat, setFat] = useState(profile ? String(profile.bodyFatPercent) : '');
  const [adult, setAdult] = useState(!!profile);
  const [activity, setActivity] = useState<NutritionActivity | null>(profile?.activity ?? null);
  const [goal, setGoal] = useState<NutritionGoal>(profile?.goal ?? 'maintenance');
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  const parsedWeight = parseNumber(weight);
  const weightKg = weight === initialWeight && baseline !== undefined
    ? baseline : parsedWeight === null ? null : Math.round(fromUnits(parsedWeight, units) * 1000) / 1000;
  const heightCm = parseNumber(height);
  const bodyFatPercent = parseNumber(fat);
  const complete = adult && activity !== null && inRange(weightKg, BODY_WEIGHT_LIMITS) &&
    inRange(heightCm, heightLimits) && inRange(bodyFatPercent, bodyFatLimits);
  const targets = complete ? estimateNutritionTargets({ weightKg, heightCm, bodyFatPercent, activity, goal }) : null;

  async function save() {
    if (!targets || !complete || saving || account !== nutritionAccount(useAuthStore.getState().session)) return;
    setSaving(true);
    setFailed(false);
    try {
      const profile = { bodyFatPercent, activity, goal };
      if (account) {
        const base = serverGoals.data ?? (await serverGoals.refetch()).data;
        if (!base) throw new Error('Account goals unavailable');
        const next = withTargets(targets, base.goals);
        if (!next.success) throw next.error;
        await saveAccountGoals(client, account, next.data);
        if (account !== nutritionAccount(useAuthStore.getState().session)) return;
        saveAccountSetup(account, { heightCm, weightKg, profile });
      } else {
        resetGuestGoalClaim();
      }
      if (canUseDeviceWeight && weightKg !== baseline) {
        mutate((ctx) => setWeight(ctx, toLocalDate(new Date()), weightKg));
        void syncNow();
      }
      usePreferences.getState().set({
        ...(canUseDeviceWeight && { heightCm }),
        ...(!account && { nutritionProfile: profile, nutritionGoals: targets, nutritionTargetMode: 'estimated' }),
      });
    } catch {
      setFailed(true);
      return;
    } finally {
      setSaving(false);
    }
    onSave();
  }

  const fields = [
    { label: t(units === 'lb' ? 'weight.labelLb' : 'weight.label'), value: weight, onChange: setWeightText,
      invalid: weight.trim() !== '' && !inRange(weightKg, BODY_WEIGHT_LIMITS) },
    { label: t('stitch.height'), value: height, onChange: setHeight,
      invalid: height.trim() !== '' && !inRange(heightCm, heightLimits) },
    { label: t('nutritionSetup.bodyFat'), value: fat, onChange: setFat,
      invalid: fat.trim() !== '' && !inRange(bodyFatPercent, bodyFatLimits) },
  ];

  return (
    <Screen footer={<ScreenActions>
      <Button title={t('nutritionSetup.save')} disabled={!targets} loading={saving} onPress={() => void save()} />
      {onSkip && <Button compact variant="secondary" title={t('onboarding.later')} onPress={onSkip} />}
    </ScreenActions>}>
      {onSkip && <ThemedText type="largeTitle" accessibilityRole="header">{t('nutritionSetup.title')}</ThemedText>}
      <ThemedText themeColor="textSecondary">{t('nutritionSetup.intro')}</ThemedText>
      <Panel title={t('stitch.measurements')}>
        {fields.map(({ label, value, onChange, invalid }) => (
          <View key={label} style={styles.field}>
            <ThemedText type="small">{label}</ThemedText>
            <TextField label={label} value={value} inputMode="decimal" maxLength={8} onChangeText={onChange} />
            {invalid && <ThemedText type="small" themeColor="danger">{t('nutritionSetup.invalidMeasurement')}</ThemedText>}
          </View>
        ))}
        <ThemedText type="small" themeColor="textSecondary">{t('nutritionSetup.bodyFatHint')}</ThemedText>
        <View style={styles.confirmation}>
          <ThemedText style={styles.label}>{t('nutritionSetup.adult')}</ThemedText>
          <ToggleSwitch label={t('nutritionSetup.adult')} value={adult} onValueChange={setAdult} />
        </View>
      </Panel>
      <Panel title={t('nutritionSetup.activityTitle')}>
        <View style={styles.chips}>
          {nutritionActivityOptions.map((value) => <Chip key={value} label={t(`nutritionSetup.activity.${value}`)}
            selected={activity === value} onPress={() => setActivity(value)} onCard />)}
        </View>
      </Panel>
      <Panel title={t('nutritionSetup.goalTitle')}>
        <View style={styles.chips}>
          {nutritionGoalOptions.map((value) => <Chip key={value} label={t(`nutritionSetup.goals.${value}`)}
            selected={goal === value} onPress={() => setGoal(value)} onCard />)}
        </View>
      </Panel>
      {targets && <Panel title={t('nutritionSetup.estimate')}>
        {macroKeys.map((key) => <ThemedText key={key} type="small">
          {t(`food.nutrients.${key}`)} · {t(key === 'kcal' ? 'units.kcal' : 'food.weight', { value: targets[key] })}
        </ThemedText>)}
      </Panel>}
      {complete && !targets && <ThemedText accessibilityRole="alert" themeColor="danger">{t('nutritionSetup.unavailable')}</ThemedText>}
      {failed && <ThemedText accessibilityRole="alert" themeColor="danger">{t('nutritionSetup.saveFailed')}</ThemedText>}
    </Screen>
  );
}

const styles = StyleSheet.create({
  field: { gap: Spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  confirmation: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 48 },
  label: { flex: 1 },
});
