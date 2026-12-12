import { createInstance, type TFunction } from 'i18next';
import { expect, it } from 'vitest';

import en from '../i18n/locales/en.json';
import ru from '../i18n/locales/ru.json';
import { formatWeight } from './format';
import {
  formatJournalDuration, formatLoggedSet, workoutDetailMode, workoutJournalMonths, workoutJournalTitle,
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
    formatLoggedSet(t, 'en', (kg) => formatWeight(t, 'en', kg, 'lb'), { ...empty, ...fields }, tracking);
  expect(display({ weight_kg: 80, reps: 8 }, 'weight_reps')).toBe('176.4 lb × 8');
  expect(display({ weight_kg: 0, reps: 8 }, 'weight_reps')).toBe('0 lb × 8');
  expect(display({ reps: 1 }, 'weight_reps')).toBe('1 rep');
  expect(display({ reps: 8 }, 'reps')).toBe('Body weight × 8');
  expect(display({ duration_sec: 45 }, 'time')).toBe('45 s');
  expect(display({ duration_sec: 1500, distance_m: 3200, speed_kmh: 8 }, 'distance_time')).toBe('25 min · 3.2 km, 8 km/h');
  expect(display({})).toBe('No measurements recorded');
});

it('preserves actual duration and localizes values without rounding a short session up to a minute', async () => {
  const t = await translator('ru');
  expect(formatJournalDuration(t, 12)).toBe('12 с');
  expect(formatJournalDuration(t, 3667)).toBe('1 ч 1 мин 7 с');
  expect(t('workoutHistoryJournal.warmupSet', { number: '1' })).toBe('Разминка 1');
});
