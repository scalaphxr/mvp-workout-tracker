import { parseNumber } from '@mvp/domain';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { macroKeys, type Macro } from '@/lib/nutrition';
import { usePreferences } from '@/lib/preferences';

import { Button } from './button';
import { ThemedText } from './themed-text';
import { Panel, TextField } from './ui';

export function NutritionGoals() {
  const { t } = useTranslation();
  const router = useRouter();
  const goals = usePreferences((state) => state.nutritionGoals);
  const profile = usePreferences((state) => state.nutritionProfile);
  const mode = usePreferences((state) => state.nutritionTargetMode);
  const set = usePreferences((state) => state.set);
  const [editing, setEditing] = useState<Partial<Record<Macro, string>> | null>(null);
  const values = macroKeys.map((key) => [key, editing?.[key]?.trim() ?? ''] as const);
  const invalid = values.some(([, value]) => {
    if (!value) return false;
    const parsed = parseNumber(value);
    return parsed === null || parsed <= 0 || parsed > 100000;
  });
  const configured = macroKeys.filter((key) => goals[key]);

  return (
    <Panel title={t('stitch.nutritionGoals')}>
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
          <Button title={t('stitch.done')} disabled={invalid} onPress={() => {
            const next: Partial<Record<Macro, number>> = {};
            for (const [key, value] of values) {
              const amount = parseNumber(value);
              if (amount !== null && amount > 0) next[key] = amount;
            }
            set({ nutritionGoals: next, nutritionTargetMode: 'manual' });
            setEditing(null);
          }} />
        </>
      ) : (
        <>
          {profile && mode === 'estimated' && <ThemedText type="smallBold" themeColor="accent">
            {t(`nutritionSetup.goals.${profile.goal}`)}
          </ThemedText>}
          {configured.map((key) => (
            <ThemedText key={key} type="small">{t(`food.nutrients.${key}`)} · {goals[key]}</ThemedText>
          ))}
          <Button title={t(profile ? 'nutritionSetup.recalculate' : 'nutritionSetup.calculate')}
            onPress={() => router.push('/nutrition-setup')} />
          <Button variant="secondary" title={t('nutritionSetup.editManually')} onPress={() =>
            setEditing(Object.fromEntries(configured.map((key) => [key, String(goals[key])])))
          } />
        </>
      )}
    </Panel>
  );
}

const styles = StyleSheet.create({
  field: { gap: Spacing.one },
});
