import { intervalPhases, intervalTotalSec } from '@mvp/domain';
import { INTERVAL_LIMITS } from '@mvp/schemas';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { EmptyState } from '@/components/empty-state';
import { IntervalFeedbackSettings } from '@/components/settings';
import { ThemedText } from '@/components/themed-text';
import { ConfirmButton, Panel, Screen, ScreenActions, Stepper, TextField } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import {
  deleteIntervalPreset,
  getIntervalPreset,
  type IntervalPresetInput,
  saveIntervalPreset,
} from '@/data/intervals';
import { formatDuration } from '@/lib/format';
import { useIntervalTimer } from '@/lib/interval-timer';
import { mutate, useLocal } from '@/lib/local';

const NEW_PRESET: Omit<IntervalPresetInput, 'title'> = {
  work_sec: 30,
  rest_sec: 15,
  rounds: 8,
  cycles: 1,
  cycle_rest_sec: 60,
};

/** A preset of the user's own: a new one, or the one with `id`. */
export default function IntervalPresetScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { t } = useTranslation();
  const router = useRouter();
  const start = useIntervalTimer((state) => state.start);
  const existing = useLocal((ctx) => (id ? getIntervalPreset(ctx, id) : null), [id]);
  const [form, setForm] = useState<IntervalPresetInput>(() => existing ?? { ...NEW_PRESET, title: '' });

  if (id && !existing) {
    return <EmptyState title={t('interval.notFoundTitle')} text={t('interval.notFoundText')} />;
  }

  const change = (patch: Partial<IntervalPresetInput>) => setForm((current) => ({ ...current, ...patch }));
  const title = form.title.trim();
  const total = intervalTotalSec(intervalPhases(form, 0));

  const save = (run: boolean) => {
    if (!title) return;
    const preset = mutate((ctx) => saveIntervalPreset(ctx, { ...form, title }, existing?.id));
    if (run) {
      start(preset.title, preset);
      router.replace('/interval/run');
    } else {
      router.back();
    }
  };

  /** A stepper of one field, in seconds shown as "1 min 30 s" or as a bare count. */
  const field = (key: keyof typeof INTERVAL_LIMITS, label: string, step: number, seconds: boolean) => (
    <Stepper
      label={label}
      value={form[key]}
      text={seconds ? formatDuration(t, form[key]) : undefined}
      min={INTERVAL_LIMITS[key].min}
      max={INTERVAL_LIMITS[key].max}
      step={step}
      onChange={(value) => change({ [key]: value })}
    />
  );

  return (
    <Screen footer={<ScreenActions>
      <Button title={t('stitch.saveAndStartTimer')} disabled={title === ''} onPress={() => save(true)} />
    </ScreenActions>}>
      <Stack.Screen
        options={{ title: existing ? t('interval.form.editTitle') : t('interval.form.newTitle') }}
      />
      <Panel title={t('interval.form.title')}>
        <TextField
          label={t('interval.form.title')}
          value={form.title}
          placeholder={t('interval.form.titlePlaceholder')}
          maxLength={80}
          onChangeText={(text) => change({ title: text })}
        />
        <Button compact variant="secondary" title={t('interval.form.save')} disabled={title === ''} onPress={() => save(false)} />
      </Panel>

      <Panel>
        {field('work_sec', t('interval.form.work'), 5, true)}
        <View style={styles.chips}>
          {[20, 30, 45, 60].map((seconds) => (
            <Chip key={seconds} label={formatDuration(t, seconds)} onCard selected={form.work_sec === seconds}
              onPress={() => change({ work_sec: seconds })} />
          ))}
        </View>
        {field('rest_sec', t('interval.form.rest'), 5, true)}
        <View style={styles.chips}>
          {[10, 15, 30, 60].map((seconds) => (
            <Chip key={seconds} label={formatDuration(t, seconds)} onCard selected={form.rest_sec === seconds}
              onPress={() => change({ rest_sec: seconds })} />
          ))}
        </View>
      </Panel>
      <Panel>
        {field('rounds', t('interval.form.rounds'), 1, false)}
        {field('cycles', t('interval.form.cycles'), 1, false)}
        {form.cycles > 1 && field('cycle_rest_sec', t('interval.form.cycleRest'), 15, true)}
      </Panel>

      <Panel title={t('stitch.timerFeedback')}><IntervalFeedbackSettings /></Panel>
      <Panel><ThemedText type="section" themeColor="accent">
        {t('interval.form.total', { time: formatDuration(t, total) })}
      </ThemedText></Panel>

      <View style={styles.actions}>
        {existing && (
          <ConfirmButton
            title={t('interval.form.delete')}
            onConfirm={() => {
              mutate((ctx) => deleteIntervalPreset(ctx, existing.id));
              router.back();
            }}
          />
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one },
  actions: {
    gap: Spacing.two,
  },
});
