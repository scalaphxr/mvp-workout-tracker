import { toLocalDate } from './format';
import { dateFromCalendarDay } from './week';

const historyWindow = 31; // Maximum inclusive date range accepted by the diary history API.
const dayKey = (day: number) => toLocalDate(dateFromCalendarDay(day));
type HasRecord = (date: string) => boolean;

function countBackwards(last: number, hasRecord: HasRecord, first = -Infinity) {
  let day = last;
  while (day >= first && hasRecord(dayKey(day))) day--;
  return last - day;
}

// Today's deadline has not passed: a series ending yesterday is still current.
export function currentFoodStreak(today: number, hasRecord: HasRecord) {
  return countBackwards(hasRecord(dayKey(today)) ? today : today - 1, hasRecord);
}

export async function loadFoodStreak(today: number,
  loadDays: (start: string, end: string) => Promise<ReadonlySet<string>>,
) {
  let total = 0;
  let end = today;
  for (;;) {
    const start = end - historyWindow + 1;
    const days = await loadDays(dayKey(start), dayKey(end));
    const last = end === today && !days.has(dayKey(today)) ? today - 1 : end;
    const count = countBackwards(last, (date) => days.has(date), start);
    total += count;
    if (last - count >= start) return total;
    end = start - 1;
  }
}
