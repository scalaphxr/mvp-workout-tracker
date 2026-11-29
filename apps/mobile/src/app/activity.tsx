import {
  ACTIVITY_TYPES,
  CARDIO_LIMITS,
  formatClock,
  isKnownActivity,
  MAX_DURATION_SEC,
  parseDuration,
  parseNumber,
} from '@mvp/domain';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { EmptyState } from '@/components/empty-state';
import { ThemedText } from '@/components/themed-text';
import { ConfirmButton, LinkRow, Panel, Screen, ScreenActions, StepButton, TextField } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { deleteActivity, getActivity, saveActivity } from '@/data/activities';
import { useLocale } from '@/hooks/use-locale';
import { activityName, toLocalDate } from '@/lib/format';
import { mutate, useLocal } from '@/lib/local';
import { parseWeekDate } from '@/lib/week';

const DAYS = ['today', 'yesterday', 'dayBefore'] as const;
const INTENSITIES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

/** A number field of the form, as typed: kilometres for a distance stored in metres. */
const typed = (value: number | null, scale = 1) => (value === null ? '' : String(value / scale));
const clockTime = (date: Date) =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

/** A free record of any activity outside the program: a new one, or the one with `id`. */
export default function ActivityScreen() {
  const { id, date } = useLocalSearchParams<{ id?: string; date?: string }>();
  const { t } = useTranslation();
  const locale = useLocale();
  const router = useRouter();
  const existing = useLocal((ctx) => (id ? getActivity(ctx, id) : null), [id]);

  const [type, setType] = useState(existing?.activity_type ?? '');
  const [ownType, setOwnType] = useState(
    existing && !isKnownActivity(existing.activity_type) ? existing.activity_type : '',
  );
  const [own, setOwn] = useState(existing !== null && !isKnownActivity(existing.activity_type));
  // How many days ago it was; an older record keeps its own day until another one is picked.
  const [daysAgo, setDaysAgo] = useState<number | null>(existing ? null : 0);
  const [time, setTime] = useState(existing ? clockTime(new Date(existing.started_at)) : '');
  const [duration, setDuration] = useState(existing ? formatClock(existing.duration_sec) : '');
  const [intensity, setIntensity] = useState<number | null>(existing?.intensity ?? null);
  const [distance, setDistance] = useState(typed(existing?.distance_m ?? null, 1000));
  const [hr, setHr] = useState(typed(existing?.avg_hr ?? null));
  const [calories, setCalories] = useState(typed(existing?.calories ?? null));
  const [notes, setNotes] = useState(existing?.notes ?? '');
  // A message is about what was filled in: once any of it changes, the message no longer applies.
  const filled = JSON.stringify([type, ownType, own, duration, distance, hr, calories, daysAgo, date, time]);
  const [failure, setFailure] = useState<{ text: string; filled: string } | null>(null);
  const error = failure?.filled === filled ? failure.text : null;
  const setError = (text: string) => setFailure({ text, filled });
  // The days the chips stand for, fixed when the screen opens.
  const [openedAt] = useState(() => Date.now());
  const selectedDate = date ? parseWeekDate(date) : null;
  const day = (offset: number) => {
    const result = new Date(openedAt);
    result.setDate(result.getDate() - offset);
    return toLocalDate(result);
  };
  const existingDay = existing ? toLocalDate(new Date(existing.started_at)) : null;
  const currentDay = selectedDate ? toLocalDate(selectedDate) : daysAgo === null ? existingDay : day(daysAgo);
  const chooseQuickDate = (offset: number) => {
    if (date) router.setParams({ date: '' });
    setDaysAgo(offset);
  };

  if (id && !existing) {
    return <EmptyState title={t('activity.notFoundTitle')} text={t('activity.notFoundText')} />;
  }

  /** A number field: `undefined` when it is filled in wrong. */
  const number = (text: string, field: 'distance_m' | 'avg_hr' | 'calories', scale = 1) => {
    if (text.trim() === '') return null;
    const value = parseNumber(text);
    if (value === null) return undefined;
    const scaled = Math.round(value * scale);
    const { min, max } = CARDIO_LIMITS[field];
    return scaled >= min && scaled <= max ? scaled : undefined;
  };

  const save = () => {
    const activityType = own ? ownType.trim() : type;
    if (activityType === '') return setError(t('activity.chooseType'));
    const seconds = parseDuration(duration);
    if (!seconds || seconds > MAX_DURATION_SEC) return setError(t('cardio.invalidTime'));
    const fields = {
      distance_m: number(distance, 'distance_m', 1000),
      avg_hr: number(hr, 'avg_hr'),
      calories: number(calories, 'calories'),
    };
    for (const [field, value] of Object.entries(fields)) {
      if (value === undefined) {
        const label = t(`cardio.fields.${field as keyof typeof fields}`);
        return setError(t('cardio.invalidField', { field: label }));
      }
    }
    const now = new Date();
    const elapsed = new Date(now.getTime() - seconds * 1000);
    const chosen = currentDay ? parseWeekDate(currentDay) : null;
    if (chosen) {
      if (!time.trim() && currentDay === toLocalDate(now) && elapsed < chosen) {
        elapsed.setTime(chosen.getTime());
      } else {
        elapsed.setFullYear(chosen.getFullYear(), chosen.getMonth(), chosen.getDate());
      }
    }
    if (time.trim()) {
      const clock = time.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
      if (!clock) return setError(t('stitch.invalidActivityTime'));
      elapsed.setHours(Number(clock[1]), Number(clock[2]), 0, 0);
      if (elapsed > now) return setError(t('stitch.futureActivityTime'));
    }
    const startedAt = existing && currentDay === existingDay && time === clockTime(new Date(existing.started_at))
      ? existing.started_at : new Date(Math.min(now.getTime(), elapsed.getTime())).toISOString();

    mutate((ctx) =>
      saveActivity(
        ctx,
        {
          activity_type: activityType,
          started_at: startedAt,
          duration_sec: seconds,
          intensity,
          distance_m: fields.distance_m ?? null,
          avg_hr: fields.avg_hr ?? null,
          calories: fields.calories ?? null,
          notes: notes.trim(),
        },
        existing?.id,
      ),
    );
    router.back();
  };

  const olderDay = currentDay !== null && !DAYS.some((_, offset) => day(offset) === currentDay);
  const seconds = parseDuration(duration) ?? 0;
  const shiftDuration = (amount: number) =>
    setDuration(formatClock(Math.min(MAX_DURATION_SEC, Math.max(60, seconds + amount))));

  return (
    <Screen footer={<ScreenActions><Button title={t('activity.save')} onPress={save} /></ScreenActions>}>
      <Stack.Screen
        options={{ title: existing ? t('activity.editTitle') : t('activity.newTitle') }}
      />

      <Panel><LinkRow icon="time-outline" title={t('stitch.activityHistory')}
        onPress={() => router.navigate({ pathname: '/progress', params: { view: 'history' } })} /></Panel>

      <Panel title={t('activity.type')}>
        <View style={styles.chips}>
          {ACTIVITY_TYPES.map((key) => (
            <Chip
              key={key}
              label={activityName(t, key)}
              selected={!own && type === key}
              onPress={() => {
                setOwn(false);
                setType(key);
              }}
            />
          ))}
          <Chip label={t('activity.own')} selected={own} onPress={() => setOwn(true)} />
        </View>
        {own && (
          <TextField
            label={t('activity.own')}
            value={ownType}
            placeholder={t('activity.ownPlaceholder')}
            maxLength={60}
            autoFocus={!existing}
            onChangeText={setOwnType}
          />
        )}
      </Panel>

      <Panel title={t('activity.day')}>
        <View style={styles.chips}>
          {olderDay && (
            <Chip
              label={new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(
                parseWeekDate(currentDay)!,
              )}
              selected
              onPress={() => router.push({ pathname: '/calendar', params: { pickActivity: '1', id, date: currentDay } })}
            />
          )}
          {DAYS.map((key, offset) => (
            <Chip
              key={key}
              label={t(`activity.${key}`)}
              selected={day(offset) === currentDay}
              onPress={() => chooseQuickDate(offset)}
            />
          ))}
          <Chip label={t('stitch.chooseActivityDate')} selected={false}
            onPress={() => router.push({ pathname: '/calendar', params: { pickActivity: '1', id, date: currentDay ?? undefined } })} />
        </View>
        <TextField label={t('stitch.activityTime')} placeholder={t('stitch.activityTime')} value={time}
          maxLength={5} keyboardType="numbers-and-punctuation" onChangeText={setTime} />
      </Panel>

      <Panel title={t('activity.duration')}>
        <View style={styles.duration}>
          <StepButton label={t('item.decrease')} icon="remove" disabled={seconds <= 60} onPress={() => shiftDuration(-300)} />
          <TextField
          label={t('activity.duration')}
          value={duration}
          placeholder={t('cardio.timePlaceholder')}
          keyboardType="numbers-and-punctuation"
          onChangeText={setDuration}
          style={styles.durationValue}
          />
          <StepButton label={t('item.increase')} icon="add" disabled={seconds >= MAX_DURATION_SEC}
            onPress={() => shiftDuration(300)} />
        </View>
      </Panel>

      <Panel title={t('activity.intensity')}>
        <ThemedText type="small" themeColor="textSecondary">
          {t('activity.intensityHint')}
        </ThemedText>
        <View style={styles.chips}>
          {INTENSITIES.map((value) => (
            <Chip
              key={value}
              label={String(value)}
              selected={intensity === value}
              onPress={() => setIntensity(intensity === value ? null : value)}
            />
          ))}
        </View>
      </Panel>

      <Panel><View style={styles.numbers}>
        {(
          [
            ['distance_m', distance, setDistance],
            ['avg_hr', hr, setHr],
            ['calories', calories, setCalories],
          ] as const
        ).map(([field, value, set]) => (
          <View key={field} style={styles.number}>
            <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
              {t(`cardio.fields.${field}`)}
            </ThemedText>
            <TextField
              label={t(`cardio.fields.${field}`)}
              value={value}
              keyboardType="decimal-pad"
              onChangeText={set}
            />
          </View>
        ))}
      </View></Panel>

      <Panel title={t('activity.notes')}>
        <TextField
          label={t('activity.notes')}
          value={notes}
          placeholder={t('activity.notesPlaceholder')}
          maxLength={1000}
          multiline
          onChangeText={setNotes}
        />
      </Panel>

      {error && (
        <ThemedText type="small" themeColor="danger">
          {error}
        </ThemedText>
      )}
      <View style={styles.actions}>
        {existing && (
          <ConfirmButton
            title={t('activity.delete')}
            onConfirm={() => {
              mutate((ctx) => deleteActivity(ctx, existing.id));
              router.back();
            }}
          />
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  duration: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  durationValue: { flex: 1, textAlign: 'center' },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  numbers: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  number: {
    flexBasis: '30%',
    flexGrow: 1,
    gap: Spacing.half,
  },
  actions: {
    gap: Spacing.two,
  },
});
