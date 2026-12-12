import { parseNumber } from '@mvp/domain';
import { BODY_WEIGHT_LIMITS } from '@mvp/schemas';

import { toLocalDate } from './format';

export const WEIGHT_RECEIPT_MS = 3500;
export const REMINDER_NOTIFICATION_KIND = 'reminder';

export function weightCheckInTime(day: Date, time: string): Date {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), match ? Number(match[1]) : 8, match ? Number(match[2]) : 0);
}

/** Refresh only when the prompt can change, or the local day rolls over. */
export function nextWeightCheckInUpdate(now: Date, time: string, receiptUntil?: number): number {
  const due = weightCheckInTime(now, time).getTime();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  const current = now.getTime();
  return Math.min(due > current ? due : midnight, receiptUntil !== undefined && receiptUntil > current ? receiptUntil : midnight);
}

export function weightCheckInState({ now, time, date, logged, skippedOn, receiptUntil }: {
  now: Date; time: string; date: string; logged: boolean; skippedOn: string | null; receiptUntil?: number;
}): 'hidden' | 'due' | 'saved' {
  if (date !== toLocalDate(now)) return 'hidden';
  if (logged) return receiptUntil !== undefined && receiptUntil > now.getTime() ? 'saved' : 'hidden';
  if (skippedOn === date || now < weightCheckInTime(now, time)) return 'hidden';
  return 'due';
}

/** Only current weight reminders can open a new check-in, not stale or unrelated alerts. */
export function weightReminderDate(data: Record<string, unknown> | undefined, now: Date): string | null {
  const today = toLocalDate(now);
  return data?.kind === REMINDER_NOTIFICATION_KIND && data?.reminder === 'weight' && data?.date === today ? today : null;
}

/** A decimal measurement, stored in kilograms to the gram. Never turns a blank into a value. */
export function weightCheckInValue(text: string, toKg: (value: number) => number): number | null {
  // A decimal separator at the end is a normal intermediate state when typing.
  const value = parseNumber(text.trim().replace(/[.,]$/, ''));
  if (value === null) return null;
  const kg = Math.round(toKg(Math.round(value * 10) / 10) * 1000) / 1000;
  return kg >= BODY_WEIGHT_LIMITS.min && kg <= BODY_WEIGHT_LIMITS.max ? kg : null;
}
