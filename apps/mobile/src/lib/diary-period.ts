import { toLocalDate } from './format';
import { calendarDayIndex, dateFromCalendarDay, parseWeekDate, weekOf } from './week';

export type DiaryPeriod = 'week' | 'month';

export function diaryPeriod(date: string, period: DiaryPeriod, includeWeekNeighbors = false) {
  const at = parseWeekDate(date)!;
  const days = period === 'week' ? weekOf(at) : Array.from(
    { length: new Date(at.getFullYear(), at.getMonth() + 1, 0).getDate() },
    (_, index) => new Date(at.getFullYear(), at.getMonth(), index + 1),
  );
  // The date strip shows the day before and after the selection, including across week boundaries.
  const dates = (period === 'week' && includeWeekNeighbors ? [
    dateFromCalendarDay(calendarDayIndex(days[0]!) - 1), ...days,
    dateFromCalendarDay(calendarDayIndex(days.at(-1)!) + 1),
  ] : days).map(toLocalDate);
  return { dates, start: dates[0]!, end: dates.at(-1)! };
}

export function moveDiaryPeriod(date: string, period: DiaryPeriod, direction: -1 | 1) {
  const at = parseWeekDate(date)!;
  return period === 'week' ? toLocalDate(dateFromCalendarDay(calendarDayIndex(at) + direction * 7))
    : toLocalDate(new Date(at.getFullYear(), at.getMonth() + direction, 1));
}
