import { Timestamp } from 'firebase-admin/firestore';
import { chicagoInstant, churchTime, validCalendarDay } from '@/lib/calendar/churchTime';
import { dateOnlyKeyFromUtc } from '@/lib/calendar/dateOnly';
import { allDayLastDateKey, CHURCH_TIME_ZONE, churchDateKey, dateForKey, shiftCalendarDay, weekdayForKey } from '@/lib/calendar/mobileCalendar';
import { expandEventToInstances, getNthWeekdayInMonth } from '@/lib/calendar/recurrence';
import type { CalendarEvent } from '@/lib/firebase/models';
import { recurrenceTypes, type StaffEventFields } from './contracts';
import { documentId, readText, StaffError } from './server';

const dateOf = (date: Date, allDay?: boolean) => allDay ? dateOnlyKeyFromUtc(date) : churchDateKey(date.getTime());

export function calendarFields(event: CalendarEvent): StaffEventFields {
  const end = event.endDate ?? event.startDate;
  return {
    title: event.title, description: event.description ?? '', location: event.location ?? '', categoryId: event.categoryId ?? '',
    startDay: dateOf(event.startDate, event.allDay),
    endDay: event.allDay ? allDayLastDateKey(event.startDate, end) : dateOf(end),
    startTime: churchTime(event.startDate), endTime: churchTime(end), allDay: event.allDay === true,
    repeat: event.recurrenceType ?? 'none', interval: event.recurrenceInterval ?? 1,
    until: event.recurrenceUntil ? churchDateKey(event.recurrenceUntil.getTime()) : '',
    weekdays: event.recurrenceByWeekday ?? [], monthlyMode: event.recurrenceMonthlyMode ?? 'sameDay',
    nth: event.recurrenceNthOccurrence ?? 1, weekday: event.recurrenceWeekday ?? 0,
  };
}

export function staffOccurrences(event: CalendarEvent, from: string, to: string): CalendarEvent[] {
  if (!event.hasRecurrence) {
    const day = dateOf(event.startDate, event.allDay);
    return day >= from && day < to ? [event] : [];
  }
  const startDay = dateOf(event.startDate, event.allDay);
  const series = event.allDay ? {
    ...event, startDate: chicagoInstant(startDay, '00:00:00'),
    endDate: chicagoInstant(allDayLastDateKey(event.startDate, event.endDate ?? event.startDate), '23:59:59'),
  } : event;
  return expandEventToInstances({ ...series, calendarTimeZone: CHURCH_TIME_ZONE },
    chicagoInstant(from, '00:00'), chicagoInstant(shiftCalendarDay(to, -1), '23:59:59'));
}

export function parseCalendarFields(value: unknown) {
  if (!value || typeof value !== 'object') throw new StaffError('Enter event details.');
  const fields = value as Partial<StaffEventFields>;
  const title = readText(fields.title, 200);
  const startDay = readText(fields.startDay, 10);
  const endDay = readText(fields.endDay, 10);
  const repeat = recurrenceTypes.find(item => item === fields.repeat);
  const until = readText(fields.until, 10);
  const allDay = fields.allDay === true;
  const interval = fields.interval;
  const startTime = allDay ? '00:00:00' : readText(fields.startTime, 5);
  const endTime = allDay ? '23:59:59' : readText(fields.endTime, 5);
  if (!title || !validCalendarDay(startDay) || !validCalendarDay(endDay) || !repeat
    || (!allDay && ![startTime, endTime].every(time => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)))
    || typeof interval !== 'number' || !Number.isInteger(interval) || interval < 1 || interval > 365
    || (until && (!validCalendarDay(until) || until < startDay))) {
    throw new StaffError('Enter a valid title, date, time, and repeat schedule.');
  }
  const monthlyMode = fields.monthlyMode === 'nthWeekday' ? 'nthWeekday' : 'sameDay';
  const nth = fields.nth;
  const weekday = fields.weekday;
  let calendarStart = startDay;
  let calendarEnd = endDay;
  if (repeat === 'monthly' && monthlyMode === 'nthWeekday') {
    if (typeof nth !== 'number' || ![-1, 1, 2, 3, 4, 5].includes(nth) || typeof weekday !== 'number'
      || !Number.isInteger(weekday) || weekday < 0 || weekday > 6) throw new StaffError('Choose a valid monthly weekday.');
    const nthDate = getNthWeekdayInMonth(Number(startDay.slice(0, 4)), Number(startDay.slice(5, 7)) - 1, nth, weekday);
    if (!nthDate) throw new StaffError('That weekday does not occur in the starting month.');
    calendarStart = startDay.slice(0, 8) + String(nthDate.getDate()).padStart(2, '0');
    calendarEnd = shiftCalendarDay(calendarStart, (dateForKey(endDay).getTime() - dateForKey(startDay).getTime()) / 86400000);
  }
  const start = chicagoInstant(calendarStart, startTime);
  const end = chicagoInstant(calendarEnd, endTime);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end < start || (until && until < calendarStart)) {
    throw new StaffError('The end must follow the start. Choose times that exist in Sioux Falls.');
  }
  const weekdays = Array.isArray(fields.weekdays) ? fields.weekdays.filter(day => Number.isInteger(day) && day >= 0 && day <= 6) : [];
  return {
    title, description: readText(fields.description, 5000) || null, location: readText(fields.location, 300) || null,
    categoryId: documentId(fields.categoryId) ? fields.categoryId : null,
    allDay, calendarTimeZone: CHURCH_TIME_ZONE, startDate: Timestamp.fromDate(start), endDate: Timestamp.fromDate(end), recurrenceType: repeat,
    recurrenceInterval: interval, hasRecurrence: repeat !== 'none',
    recurrenceUntil: repeat !== 'none' && until ? Timestamp.fromDate(chicagoInstant(until, '12:00')) : null,
    recurrenceByWeekday: repeat === 'weekly' ? Array.from(new Set(weekdays.length ? weekdays : [weekdayForKey(calendarStart)])) : null,
    recurrenceMonthlyMode: repeat === 'monthly' ? monthlyMode : null,
    recurrenceNthOccurrence: repeat === 'monthly' && monthlyMode === 'nthWeekday' ? nth ?? null : null,
    recurrenceWeekday: repeat === 'monthly' && monthlyMode === 'nthWeekday' ? weekday ?? null : null,
  };
}
