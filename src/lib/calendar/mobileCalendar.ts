import { dateOnlyKeyFromUtc } from './dateOnly';

export type CalendarView = 'threeDays' | 'week' | 'month' | 'year' | 'upcoming';
/** Church calendar dates. The first day is included and the end date is excluded. */
export type DateRange = { from: string; to: string };

export const CHURCH_TIME_ZONE = 'America/Chicago';
const DAY_MS = 86_400_000;
const churchDateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: CHURCH_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
});

export function churchDateKey(timestamp: number): string {
  const parts = churchDateFormatter.formatToParts(timestamp);
  const part = (name: 'year' | 'month' | 'day') => parts.find(value => value.type === name)?.value ?? '';
  return [part('year'), part('month'), part('day')].join('-');
}

export function dateForKey(key: string): Date {
  return new Date(key + 'T00:00:00Z');
}

export function shiftCalendarDay(key: string, days: number): string {
  return dateOnlyKeyFromUtc(new Date(dateForKey(key).getTime() + days * DAY_MS));
}

export function weekdayForKey(key: string): number {
  return dateForKey(key).getUTCDay();
}

export function shiftCalendarMonth(key: string, months: number): string {
  const date = dateForKey(key.slice(0, 7) + '-01');
  date.setUTCMonth(date.getUTCMonth() + months);
  return dateOnlyKeyFromUtc(date);
}

export function calendarRange(view: CalendarView, anchor: string): DateRange {
  switch (view) {
    case 'week': {
      const from = shiftCalendarDay(anchor, -weekdayForKey(anchor));
      return { from, to: shiftCalendarDay(from, 7) };
    }
    case 'month':
      return { from: anchor.slice(0, 7) + '-01', to: shiftCalendarMonth(anchor, 1) };
    case 'year':
      return { from: anchor.slice(0, 4) + '-01-01', to: shiftCalendarMonth(anchor.slice(0, 4) + '-01-01', 12) };
    case 'threeDays':
      return { from: anchor, to: shiftCalendarDay(anchor, 3) };
    case 'upcoming':
      return { from: anchor, to: shiftCalendarDay(anchor, 91) };
  }
}

export function isCalendarRange(from: string, to: string): boolean {
  const valid = (key: string) => /^\d{4}-\d{2}-\d{2}$/.test(key)
    && Number.isFinite(dateForKey(key).getTime()) && dateOnlyKeyFromUtc(dateForKey(key)) === key;
  return valid(from) && valid(to) && from >= '1900-01-01' && to <= '2200-01-01'
    && to > from && dateForKey(to).getTime() - dateForKey(from).getTime() <= 366 * DAY_MS;
}

export function allDayLastDateKey(start: Date, end: Date): string {
  // All-day records span whole civil days. Round away the offset change on DST weekends.
  const days = Math.max(1, Math.round((end.getTime() - start.getTime()) / DAY_MS));
  return shiftCalendarDay(dateOnlyKeyFromUtc(start), days - 1);
}

export type CalendarOccurrence = {
  id: string;
  title: string;
  detail?: string;
  body?: string;
  startDate: number;
  endDate?: number;
  dateKey?: string;
  endDateKey?: string;
  allDay?: boolean;
};

export function occurrenceDateSpan(event: Pick<CalendarOccurrence, 'startDate' | 'endDate' | 'dateKey' | 'endDateKey'>) {
  const first = event.dateKey ?? churchDateKey(event.startDate);
  // A timed event ending exactly at midnight belongs to the previous day.
  const last = event.endDateKey ?? (event.endDate !== undefined && event.endDate > event.startDate
    ? churchDateKey(event.endDate - 1)
    : first);
  return { first, last };
}

export function occurrenceDays(event: CalendarOccurrence, range: DateRange): string[] {
  const { first, last } = occurrenceDateSpan(event);
  const days: string[] = [];
  for (let day = first < range.from ? range.from : first; day <= last && day < range.to; day = shiftCalendarDay(day, 1)) {
    days.push(day);
  }
  return days;
}
