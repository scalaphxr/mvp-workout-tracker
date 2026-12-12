import type { ActivityLogRow, Exercise, SessionRow, SetLogRow } from '@mvp/schemas';
import type { TFunction } from 'i18next';

import type { WorkoutTotals } from '../data/history';
import { formatCardio, formatDuration, formatNumber, toLocalDate } from './format';

export type JournalWorkout = Pick<WorkoutTotals, 'dayTitle' | 'programTitle' | 'exerciseCount' | 'durationSec'> & {
  session: Pick<SessionRow, 'id' | 'started_at' | 'program_id'>;
};
export type JournalActivity = Pick<ActivityLogRow,
  'id' | 'started_at' | 'activity_type' | 'duration_sec' | 'distance_m' | 'avg_hr' | 'calories' | 'intensity'>;

type JournalEntry = { date: Date } & (
  { kind: 'workout'; workout: JournalWorkout } | { kind: 'activity'; activity: JournalActivity }
);

/** Mix activities and workouts chronologically, grouped by the user's local calendar month. */
export function workoutJournalMonths(workouts: readonly JournalWorkout[], activities: readonly JournalActivity[], limit: number) {
  const entries: JournalEntry[] = [
    ...workouts.map((workout) => ({ kind: 'workout' as const, date: new Date(workout.session.started_at), workout })),
    ...activities.map((activity) => ({ kind: 'activity' as const, date: new Date(activity.started_at), activity })),
  ];
  entries.sort((a, b) => b.date.getTime() - a.date.getTime());
  const months = new Map<string, JournalEntry[]>();
  for (const entry of entries.slice(0, limit)) {
    const month = toLocalDate(entry.date).slice(0, 7);
    const group = months.get(month);
    if (group) group.push(entry);
    else months.set(month, [entry]);
  }
  return [...months.entries()];
}

export function workoutJournalTitle(day: string, program: string, fallback: string) {
  const title = day.trim() || program.trim() || fallback;
  return { title, program: program.trim() !== title ? program.trim() : '' };
}

export function workoutDetailMode(status: SessionRow['status'], justFinished?: string) {
  return status === 'finished' ? (justFinished === '1' ? 'celebration' : 'recorded') : status;
}

/** Unlike the rounded totals on reports, keep recorded minutes and seconds. */
export function formatJournalDuration(t: TFunction, seconds: number) {
  const elapsed = Math.max(0, Math.round(seconds));
  if (elapsed < 3600) return formatDuration(t, elapsed);
  const hours = Math.floor(elapsed / 3600);
  const min = Math.floor(elapsed / 60) % 60;
  const sec = elapsed % 60;
  const hoursAndMinutes = min ? t('units.hourMin', { hours, min }) : t('units.hour', { hours });
  return sec ? `${hoursAndMinutes} ${t('units.sec', { value: sec })}` : hoursAndMinutes;
}

/** Display only actual measurements; a missing weight is not a recorded zero. */
export function formatLoggedSet(
  t: TFunction, locale: string, weight: (kg: number) => string,
  set: Pick<SetLogRow, 'weight_kg' | 'reps' | 'duration_sec' | 'distance_m' | 'speed_kmh' | 'incline_pct' |
    'resistance_level' | 'avg_hr' | 'calories'>,
  tracking?: Exercise['tracking'],
): string {
  const { reps: count, weight_kg: kg } = set;
  const bodyweight = tracking === 'reps' && (kg === null || kg === 0);
  let strength = kg !== null && !bodyweight ? weight(kg) : null;
  if (count !== null) {
    const reps = formatNumber(count, locale);
    strength = bodyweight ? t('workoutHistoryJournal.bodyweightReps', { reps })
      : strength !== null ? t('summary.nextWeight', { weight: strength, reps })
        : t('workoutHistoryJournal.loggedReps', { count, reps });
  }
  const duration = set.duration_sec === null ? null : formatJournalDuration(t, set.duration_sec);
  const cardio = formatCardio(t, locale, { ...set, duration_sec: null });
  return [strength, duration, cardio].filter(Boolean).join(' · ') || t('workoutHistoryJournal.noSetMeasurements');
}
