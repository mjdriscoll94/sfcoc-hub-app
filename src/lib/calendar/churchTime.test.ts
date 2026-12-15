import { describe, expect, it } from 'vitest';
import { chicagoInstant, churchTime, churchTimeLabel, validCalendarDay } from './churchTime';
import { calendarEventFromFirestore, expandEventToInstances } from './recurrence';

describe('church-local recurring events', () => {
  it('keeps a weekly event at the same Sioux Falls time across daylight saving', () => {
    const events = expandEventToInstances({
      id: 'service', title: 'Evening service',
      startDate: chicagoInstant('2027-03-07', '19:00'),
      endDate: chicagoInstant('2027-03-07', '20:00'),
      recurrenceType: 'weekly', recurrenceByWeekday: [0], recurrenceInterval: 1,
      recurrenceUntil: chicagoInstant('2027-03-21', '12:00'),
      calendarTimeZone: 'America/Chicago',
    }, chicagoInstant('2027-03-07', '00:00'), chicagoInstant('2027-03-23', '00:00'));
    expect(events.map(event => event.startDate.toISOString())).toEqual([
      '2027-03-08T01:00:00.000Z', '2027-03-15T00:00:00.000Z', '2027-03-22T00:00:00.000Z',
    ]);
    expect(events.map(event => churchTime(event.startDate))).toEqual(['19:00', '19:00', '19:00']);
  });

  it('uses Chicago dates for skipped occurrences even after midnight UTC', () => {
    const events = expandEventToInstances({
      id: 'service', title: 'Evening service',
      startDate: chicagoInstant('2027-03-07', '19:00'),
      recurrenceType: 'weekly', recurrenceByWeekday: [0],
      recurrenceExceptions: ['2027-03-14'],
      calendarTimeZone: 'America/Chicago',
    }, chicagoInstant('2027-03-07', '00:00'), chicagoInstant('2027-03-22', '00:00'));
    expect(events.map(event => event.id)).toEqual(['service__2027-03-07', 'service__2027-03-21']);
  });

  it('rejects invalid dates and times that fall inside the spring daylight saving gap', () => {
    expect(validCalendarDay('2027-02-29')).toBe(false);
    expect(validCalendarDay('2028-02-29')).toBe(true);
    expect(chicagoInstant('2027-03-14', '02:30').getTime()).toBeNaN();
  });

  it('keeps legacy timed calendar records at the same hour when clocks fall back', () => {
    const service = calendarEventFromFirestore('legacy', {
      title: 'Evening service', startDate: '2026-10-26T00:00:00Z', endDate: '2026-10-26T01:00:00Z',
      recurrenceType: 'weekly', recurrenceByWeekday: [0],
    });
    const events = expandEventToInstances(service, chicagoInstant('2026-10-25', '00:00'), chicagoInstant('2026-11-08', '23:59'));
    expect(events.map(event => event.startDate.toISOString())).toEqual([
      '2026-10-26T00:00:00.000Z', '2026-11-02T01:00:00.000Z', '2026-11-09T01:00:00.000Z',
    ]);
    expect(events.map(event => churchTimeLabel(event.startDate))).toEqual(['7:00 PM', '7:00 PM', '7:00 PM']);
  });
});
