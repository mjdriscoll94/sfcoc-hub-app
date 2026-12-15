import { addDays, addWeeks, addMonths, addYears, endOfDay, startOfWeek } from 'date-fns';
import { chicagoInstant, projectChurchTime, restoreChurchTime } from './churchTime';
import { dateOnlyKeyFromUtc } from './dateOnly';
import { allDayLastDateKey, CHURCH_TIME_ZONE } from './mobileCalendar';
import type { CalendarEvent, RecurrenceType } from '@/lib/firebase/models';

/** Map Firestore document data (client or admin SDK) to CalendarEvent */
export function calendarEventFromFirestore(id: string, d: Record<string, unknown>): CalendarEvent {
  const startDate = (d.startDate as { toDate?: () => Date })?.toDate?.() ?? new Date(d.startDate as string);
  const endRaw = d.endDate;
  const endDate =
    endRaw != null
      ? (endRaw as { toDate?: () => Date }).toDate?.() ?? new Date(endRaw as string)
      : undefined;
  const untilRaw = d.recurrenceUntil;
  const recurrenceUntil =
    untilRaw != null
      ? (untilRaw as { toDate?: () => Date }).toDate?.() ?? new Date(untilRaw as string)
      : undefined;
  const rt = (d.recurrenceType as RecurrenceType | undefined) ?? 'none';
  const monthlyMode = (d.recurrenceMonthlyMode as CalendarEvent['recurrenceMonthlyMode']) ?? 'sameDay';
  const nth = d.recurrenceNthOccurrence;
  const wd = d.recurrenceWeekday;
  const interval = d.recurrenceInterval;
  const byWeekday = d.recurrenceByWeekday;
  const rex = d.recurrenceExceptions;
  return {
    id,
    title: (d.title as string) ?? '',
    description: d.description as string | undefined,
    startDate,
    endDate,
    allDay: (d.allDay as boolean) ?? false,
    location: d.location as string | undefined,
    categoryId: d.categoryId as string | undefined,
    categoryName: d.categoryName as string | undefined,
    categoryColor: d.categoryColor as string | undefined,
    createdAt: (d.createdAt as { toDate?: () => Date })?.toDate?.(),
    createdBy: d.createdBy as string | undefined,
    recurrenceType: rt,
    // Untagged timed series are from the original church calendar. Interpret
    // their stored start in Sioux Falls to keep future occurrences at that hour.
    calendarTimeZone: d.calendarTimeZone === CHURCH_TIME_ZONE || (!d.calendarTimeZone && !d.allDay)
      ? CHURCH_TIME_ZONE : undefined,
    recurrenceInterval: typeof interval === 'number' && interval > 0 ? interval : undefined,
    recurrenceUntil,
    hasRecurrence: (d.hasRecurrence as boolean | undefined) ?? rt !== 'none',
    recurrenceByWeekday: Array.isArray(byWeekday) ? (byWeekday as unknown[]).filter((x) => typeof x === 'number') as number[] : undefined,
    recurrenceMonthlyMode: monthlyMode,
    recurrenceNthOccurrence: typeof nth === 'number' ? nth : undefined,
    recurrenceWeekday: typeof wd === 'number' ? wd : undefined,
    parentEventId: undefined,
    recurrenceExceptions: Array.isArray(rex)
      ? (rex as unknown[]).filter((x): x is string => typeof x === 'string')
      : undefined,
  };
}

const MAX_SERIES_YEARS = 3;
const MAX_ITERATIONS = 4000;

function toDateKey(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function isRecurrenceExceptionSkipped(base: CalendarEvent, instanceStart: Date): boolean {
  const ex = base.recurrenceExceptions;
  if (!ex?.length) return false;
  const dateKey = toDateKey(
    instanceStart.getFullYear(),
    instanceStart.getMonth(),
    instanceStart.getDate()
  );
  return ex.includes(dateKey);
}

/**
 * Nth weekday of a calendar month. nth: 1–5 = first through fifth; -1 = last.
 * Returns null if the nth weekday does not exist (e.g. fifth Tuesday).
 */
export function getNthWeekdayInMonth(
  year: number,
  monthIndex: number,
  nth: number,
  weekday: number
): Date | null {
  if (nth === -1) {
    const lastDay = new Date(year, monthIndex + 1, 0);
    for (let day = lastDay.getDate(); day >= 1; day--) {
      const dt = new Date(year, monthIndex, day);
      if (dt.getDay() === weekday) return dt;
    }
    return null;
  }
  const first = new Date(year, monthIndex, 1);
  const firstDow = first.getDay();
  const offset = (weekday - firstDow + 7) % 7;
  const dayOfMonth = 1 + offset + 7 * (nth - 1);
  const result = new Date(year, monthIndex, dayOfMonth);
  if (result.getMonth() !== monthIndex) return null;
  return result;
}

function applyTimeFrom(baseTime: Date, on: Date): Date {
  const out = new Date(on);
  out.setHours(
    baseTime.getHours(),
    baseTime.getMinutes(),
    baseTime.getSeconds(),
    baseTime.getMilliseconds()
  );
  return out;
}

function nextOccurrenceSimple(from: Date, type: RecurrenceType, interval: number): Date {
  switch (type) {
    case 'daily':
      return addDays(from, interval);
    case 'weekly':
      return addWeeks(from, interval);
    case 'monthly':
      return addMonths(from, interval);
    case 'yearly':
      return addYears(from, interval);
    default:
      return addDays(from, 1);
  }
}

function advanceMonth(year: number, month: number, interval: number): [number, number] {
  const next = month + interval;
  return [year + Math.floor(next / 12), next % 12];
}

function expandMonthlyNthWeekday(
  base: CalendarEvent,
  rangeStart: Date,
  rangeEnd: Date,
  seriesEnd: Date,
  durationMs: number
): CalendarEvent[] {
  const nth = base.recurrenceNthOccurrence ?? 1;
  const weekday = base.recurrenceWeekday ?? 0;
  const interval = Math.max(1, base.recurrenceInterval ?? 1);
  const timeSrc = base.startDate;

  const at = (year: number, month: number): Date | null => {
    const d = getNthWeekdayInMonth(year, month, nth, weekday);
    if (!d) return null;
    return applyTimeFrom(timeSrc, d);
  };

  let y = base.startDate.getFullYear();
  let m = base.startDate.getMonth();
  const out: CalendarEvent[] = [];

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const c = at(y, m);
    if (!c) {
      [y, m] = advanceMonth(y, m, interval);
      continue;
    }
    if (c > seriesEnd) break;
    if (c >= base.startDate && c >= rangeStart && c <= rangeEnd) {
      const instStart = new Date(c);
      if (!isRecurrenceExceptionSkipped(base, instStart)) {
        const instEnd = new Date(instStart.getTime() + durationMs);
        const dateKey = toDateKey(instStart.getFullYear(), instStart.getMonth(), instStart.getDate());
        const parentId = base.id ?? 'event';
        out.push({
          ...base,
          id: `${parentId}__${dateKey}`,
          parentEventId: base.id,
          startDate: instStart,
          endDate: instEnd,
        });
      }
    }
    [y, m] = advanceMonth(y, m, interval);
  }

  return out;
}

function expandWeeklyByWeekday(
  base: CalendarEvent,
  rangeStart: Date,
  rangeEnd: Date,
  seriesEnd: Date,
  durationMs: number,
  intervalWeeks: number,
  weekdays: number[]
): CalendarEvent[] {
  const sorted = Array.from(new Set(weekdays))
    .filter((d) => d >= 0 && d <= 6)
    .sort((a, b) => a - b);
  if (sorted.length === 0) return [];

  const baseStart = base.startDate;
  const baseWeekStart = startOfWeek(baseStart, { weekStartsOn: 0 }); // Sunday
  const timeSrc = baseStart;

  const out: CalendarEvent[] = [];
  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const wkStart = addWeeks(baseWeekStart, i * intervalWeeks);
    for (const wd of sorted) {
      const day = new Date(wkStart);
      day.setDate(day.getDate() + wd);
      const occStart = applyTimeFrom(timeSrc, day);
      if (occStart < baseStart) continue; // don't generate before first occurrence
      if (occStart > seriesEnd) return out;
      if (occStart < rangeStart || occStart > rangeEnd) continue;

      const instStart = new Date(occStart);
      if (isRecurrenceExceptionSkipped(base, instStart)) continue;
      const instEnd = new Date(instStart.getTime() + durationMs);
      const dateKey = toDateKey(instStart.getFullYear(), instStart.getMonth(), instStart.getDate());
      const parentId = base.id ?? 'event';
      out.push({
        ...base,
        id: `${parentId}__${dateKey}`,
        parentEventId: base.id,
        startDate: instStart,
        endDate: instEnd,
      });
    }
  }
  return out;
}

/**
 * Expand a stored calendar event into display instances for [rangeStart, rangeEnd].
 * Non-recurring: one instance if its start falls in range.
 * Recurring: virtual instances with id `${parentId}__YYYY-MM-DD` and parentEventId set.
 */
function expandLocalEventToInstances(
  base: CalendarEvent,
  rangeStart: Date,
  rangeEnd: Date
): CalendarEvent[] {
  const r = base.recurrenceType;
  if (!r || r === 'none') {
    const s = base.startDate;
    const e = base.endDate ?? base.startDate;
    if (e < rangeStart || s > rangeEnd) {
      return [];
    }
    return [base];
  }

  const durationMs = (base.endDate ?? base.startDate).getTime() - base.startDate.getTime();
  const seriesEnd = base.recurrenceUntil
    ? endOfDay(base.recurrenceUntil)
    : endOfDay(addYears(base.startDate, MAX_SERIES_YEARS));
  const interval = Math.max(1, base.recurrenceInterval ?? 1);

  if (
    r === 'monthly' &&
    base.recurrenceMonthlyMode === 'nthWeekday' &&
    base.recurrenceNthOccurrence != null &&
    base.recurrenceWeekday != null
  ) {
    return expandMonthlyNthWeekday(base, rangeStart, rangeEnd, seriesEnd, durationMs);
  }

  if (r === 'weekly' && base.recurrenceByWeekday && base.recurrenceByWeekday.length > 0) {
    return expandWeeklyByWeekday(
      base,
      rangeStart,
      rangeEnd,
      seriesEnd,
      durationMs,
      interval,
      base.recurrenceByWeekday
    );
  }

  let cursor = new Date(base.startDate);
  let index = 0;
  function advance() {
    index += 1;
    if (base.calendarTimeZone === CHURCH_TIME_ZONE && (r === 'monthly' || r === 'yearly')) {
      return nextOccurrenceSimple(base.startDate, r, index * interval);
    }
    return nextOccurrenceSimple(cursor, r!, interval);
  }
  let iterations = 0;

  while (cursor < rangeStart && cursor <= seriesEnd && iterations < MAX_ITERATIONS) {
    cursor = advance();
    iterations++;
  }

  const out: CalendarEvent[] = [];
  iterations = 0;
  while (cursor <= rangeEnd && cursor <= seriesEnd && iterations < MAX_ITERATIONS) {
    const instStart = new Date(cursor);
    if (!isRecurrenceExceptionSkipped(base, instStart)) {
      const instEnd = new Date(instStart.getTime() + durationMs);
      const dateKey = toDateKey(instStart.getFullYear(), instStart.getMonth(), instStart.getDate());
      const parentId = base.id ?? 'event';
      out.push({
      ...base,
      id: `${parentId}__${dateKey}`,
      parentEventId: base.id,
      startDate: instStart,
      endDate: instEnd,
    });
    }
    cursor = advance();
    iterations++;
  }

  return out;
}

export function expandEventToInstances(base: CalendarEvent, rangeStart: Date, rangeEnd: Date): CalendarEvent[] {
  if (base.allDay && !base.calendarTimeZone && base.recurrenceType && base.recurrenceType !== 'none') {
    // Older all-day series use UTC dates, including records stored at midnight UTC.
    // Rebase those dates to church midnight before expanding in the church's time zone.
    return expandEventToInstances({
      ...base,
      startDate: chicagoInstant(dateOnlyKeyFromUtc(base.startDate), '00:00'),
      endDate: base.endDate ? chicagoInstant(allDayLastDateKey(base.startDate, base.endDate), '23:59:59') : undefined,
      recurrenceUntil: base.recurrenceUntil ? chicagoInstant(dateOnlyKeyFromUtc(base.recurrenceUntil), '12:00') : undefined,
      calendarTimeZone: CHURCH_TIME_ZONE,
    }, rangeStart, rangeEnd);
  }
  if (base.calendarTimeZone !== CHURCH_TIME_ZONE || !base.recurrenceType || base.recurrenceType === 'none') {
    return expandLocalEventToInstances(base, rangeStart, rangeEnd);
  }
  const projected = {
    ...base,
    startDate: projectChurchTime(base.startDate),
    endDate: base.endDate ? projectChurchTime(base.endDate) : undefined,
    recurrenceUntil: base.recurrenceUntil ? projectChurchTime(base.recurrenceUntil) : undefined,
  };
  return expandLocalEventToInstances(projected, projectChurchTime(rangeStart), projectChurchTime(rangeEnd))
    .map(event => ({
      ...event,
      startDate: restoreChurchTime(event.startDate),
      endDate: event.endDate ? restoreChurchTime(event.endDate) : undefined,
      recurrenceUntil: base.recurrenceUntil,
    }));
}

/** Dedupe by Firestore id, merge query results */
export function dedupeEventsById(events: CalendarEvent[]): CalendarEvent[] {
  const map = new Map<string, CalendarEvent>();
  for (const ev of events) {
    if (ev.id) map.set(ev.id, ev);
  }
  return Array.from(map.values());
}

export function expandAllEvents(
  raw: CalendarEvent[],
  rangeStart: Date,
  rangeEnd: Date
): CalendarEvent[] {
  const unique = dedupeEventsById(raw);
  const expanded: CalendarEvent[] = [];
  for (const ev of unique) {
    expanded.push(...expandEventToInstances(ev, rangeStart, rangeEnd));
  }
  expanded.sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
  return expanded;
}
