import { createInstance, type TFunction } from 'i18next';
import { expect, it } from 'vitest';

import en from '../i18n/locales/en.json';
import ru from '../i18n/locales/ru.json';
import { formatWeight } from './format';
import {
  formatJournalDuration, loggedSetMeasurements, workoutDetailMode, workoutElapsedClock, workoutJournalMonths,
  workoutJournalTitle, workoutLedger,
} from './workout-journal';

async function translator(lng: 'ru' | 'en') {
  const instance = createInstance();
  await instance.init({ lng, resources: { en: { translation: en }, ru: { translation: ru } } });
  return instance.t as TFunction;
}

it('merges activity and workout dates before limiting the preview and groups by local month', () => {
  const date = (month: number, day: number) => new Date(2026, month - 1, day, 12).toISOString();
  const workout = (id: string, month: number, day: number) => ({
    session: { id, started_at: date(month, day), program_id: null },
    dayTitle: '', programTitle: '', exerciseCount: 2, durationSec: 83,
  });
  const activity = {
    id: 'walk', started_at: date(10, 4), activity_type: 'walking', duration_sec: 1800,
    distance_m: 3200, avg_hr: null, calories: null, intensity: null,
  };
  const workouts = [workout('september', 9, 30), workout('october', 10, 5)];
  const order = (limit: number) => workoutJournalMonths(workouts, [activity], limit)
    .map(([month, entries]) => [month, entries.map((entry) => entry.kind === 'workout' ? entry.workout.session.id : entry.activity.id)]);
  expect(order(10)).toEqual([['2026-10', ['october', 'walk']], ['2026-09', ['september']]]);
  expect(order(2)).toEqual([['2026-10', ['october', 'walk']]]);
  expect(workoutJournalMonths([], [activity], 3)[0]?.[1][0]?.kind).toBe('activity');

  const preview = workoutLedger(workouts, [activity], 2, true);
  expect(preview.feature?.workout.session.id).toBe('october');
  expect(preview.months.map(([month, entries]) => [month, entries.map((entry) => entry.kind)]))
    .toEqual([['2026-10', ['activity']]]);
  expect(workoutLedger(workouts, [activity], 1, true).months).toEqual([]);
  expect(workoutLedger(workouts, [activity], 2, false)).toMatchObject({ feature: null, months: [['2026-10', [
    { kind: 'workout' }, { kind: 'activity' },
  ]]] });
  expect(workoutLedger(workouts.slice(0, 1), [activity], 2, true)).toMatchObject({ feature: null });
});

it('uses the day title first, with program and free-workout fallbacks', () => {
  expect(workoutJournalTitle('Leg day', 'Strength', 'Free workout')).toEqual({ title: 'Leg day', program: 'Strength' });
  expect(workoutJournalTitle('', 'Strength', 'Free workout')).toEqual({ title: 'Strength', program: '' });
  expect(workoutJournalTitle('', '', 'Free workout')).toEqual({ title: 'Free workout', program: '' });
});

it('celebrates only the explicitly just-finished route and never active or abandoned workouts', () => {
  expect(workoutDetailMode('finished')).toBe('recorded');
  expect(workoutDetailMode('finished', '1')).toBe('celebration');
  expect(workoutDetailMode('active', '1')).toBe('active');
  expect(workoutDetailMode('abandoned', '1')).toBe('abandoned');
});

it('shows actual strength, bodyweight, hold and cardio measurements with existing units', async () => {
  const t = await translator('en');
  const empty = { weight_kg: null, reps: null, duration_sec: null, distance_m: null, speed_kmh: null,
    incline_pct: null, resistance_level: null, avg_hr: null, calories: null };
  const display = (fields: Partial<Record<keyof typeof empty, number>>, tracking?: 'weight_reps' | 'reps' | 'time' | 'distance_time') =>
    loggedSetMeasurements(t, 'en', (kg) => formatWeight(t, 'en', kg, 'lb'), { ...empty, ...fields }, tracking);
  const values = (logged: ReturnType<typeof display>) => logged.fields.map(({ key, value }) => [key, value]);
  expect(values(display({ weight_kg: 80, reps: 8 }, 'weight_reps'))).toEqual([['weight', '176.4 lb'], ['reps', '8']]);
  expect(values(display({ weight_kg: 0, reps: 8 }, 'weight_reps'))).toEqual([['weight', '0 lb'], ['reps', '8']]);
  expect(values(display({ reps: 1 }, 'weight_reps'))).toEqual([['reps', '1']]);
  expect(values(display({ reps: 8 }, 'reps'))).toEqual([['weight', 'Body weight'], ['reps', '8']]);
  expect(values(display({ duration_sec: 45 }, 'time'))).toEqual([['time', '45 s']]);
  const cardio = display({ duration_sec: 1500, distance_m: 3200, speed_kmh: 8 }, 'distance_time');
  expect(values(cardio)).toEqual([['time', '25 min'], ['distance', '3.2 km']]);
  expect(cardio.extra).toBe('8 km/h');
  expect(values(display({ duration_sec: 0, distance_m: 0 }, 'distance_time'))).toEqual([['time', '0 s'], ['distance', '0 km']]);
  expect(display({})).toEqual({ fields: [], extra: '' });
});

it('preserves actual duration and localizes values without rounding a short session up to a minute', async () => {
  const t = await translator('ru');
  expect(formatJournalDuration(t, 12)).toBe('12 с');
  expect(formatJournalDuration(t, 3667)).toBe('1 ч 1 мин 7 с');
  expect(t('workoutHistoryJournal.warmupSet', { number: '1' })).toBe('Разминка 1');
  expect(workoutElapsedClock(12)).toBe('0:12');
  expect(workoutElapsedClock(3205)).toBe('53:25');
  expect(workoutElapsedClock(3667)).toBe('1:01:07');
});
