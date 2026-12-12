import type { ActivityLogRow, Exercise, SessionRow, SetLogRow } from '@mvp/schemas';
import type { TFunction } from 'i18next';

import type { WorkoutTotals } from '../data/history';
import { formatCardio, formatDistance, formatDuration, formatNumber, toLocalDate } from './format';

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

/** Feature the leading workout only if it is the newest entry; it occupies one list slot. */
export function workoutLedger(workouts: readonly JournalWorkout[], activities: readonly JournalActivity[], limit: number, preview: boolean) {
  const months = workoutJournalMonths(workouts, activities, limit);
  const leading = months[0]?.[1][0];
  if (!preview || leading?.kind !== 'workout') return { feature: null, months };
  const [month, entries] = months[0]!;
  return { feature: leading, months: entries.length > 1 ? [[month, entries.slice(1)] as const, ...months.slice(1)] : months.slice(1) };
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

export function workoutElapsedClock(seconds: number): string {
  const elapsed = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(elapsed / 60);
  const remainder = String(elapsed % 60).padStart(2, '0');
  return minutes < 60 ? `${minutes}:${remainder}`
    : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${remainder}`;
}

/** Separate recorded measurements for the ledger; missing values never become zero or a plan. */
export function loggedSetMeasurements(
  t: TFunction, locale: string, weight: (kg: number) => string,
  set: Pick<SetLogRow, 'weight_kg' | 'reps' | 'duration_sec' | 'distance_m' | 'speed_kmh' | 'incline_pct' |
    'resistance_level' | 'avg_hr' | 'calories'>,
  tracking?: Exercise['tracking'],
) {
  const { reps, weight_kg: kg, duration_sec: seconds, distance_m: meters } = set;
  const bodyweight = tracking === 'reps' && reps !== null && (kg === null || kg === 0);
  const fields: { key: string; label: string; value: string }[] = [];
  const load = bodyweight ? t('kind.bodyweight') : kg === null ? null : weight(kg);
  if (load !== null) fields.push({ key: 'weight', label: t('workoutHistoryJournal.weight'), value: load });
  if (reps !== null) fields.push({ key: 'reps', label: t('workoutHistoryJournal.reps'), value: formatNumber(reps, locale) });
  if (seconds !== null) fields.push({ key: 'time', label: t('summary.duration'), value: formatJournalDuration(t, seconds) });
  if (meters !== null) fields.push({ key: 'distance', label: t('workoutHistoryJournal.distance'), value: formatDistance(t, locale, meters) });
  const extra = formatCardio(t, locale, { ...set, duration_sec: null, distance_m: null });
  return { fields, extra };
}
