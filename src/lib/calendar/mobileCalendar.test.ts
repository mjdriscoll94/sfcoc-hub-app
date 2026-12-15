import { describe, expect, it } from 'vitest';
import {
  allDayLastDateKey, calendarRange, churchDateKey, isCalendarRange, occurrenceDays,
} from './mobileCalendar';

describe('mobile calendar ranges', () => {
  it('shows three consecutive days, a Sunday-start week, and full months and years', () => {
    expect(calendarRange('threeDays', '2026-12-30')).toEqual({ from: '2026-12-30', to: '2027-01-02' });
    expect(calendarRange('week', '2026-12-03')).toEqual({ from: '2026-11-29', to: '2026-12-06' });
    expect(calendarRange('month', '2028-02-29')).toEqual({ from: '2028-02-01', to: '2028-03-01' });
    expect(calendarRange('year', '2028-06-14')).toEqual({ from: '2028-01-01', to: '2029-01-01' });
  });

  it('allows a leap year and rejects invalid or oversized requests', () => {
    expect(isCalendarRange('2028-01-01', '2029-01-01')).toBe(true);
    expect(isCalendarRange('2026-01-01', '2028-01-01')).toBe(false);
    expect(isCalendarRange('2026-02-30', '2026-03-15')).toBe(false);
    expect(isCalendarRange('2026-03-15', '2026-03-15')).toBe(false);
    expect(isCalendarRange('2200-01-01', '2200-01-08')).toBe(false);
  });
});

describe('dates shown for calendar occurrences', () => {
  it('includes an evening occurrence on the last visible day of a three-day view', () => {
    const range = calendarRange('threeDays', '2026-12-27');
    const event = { id: 'study', title: 'Study', startDate: Date.parse('2026-12-30T01:00:00Z') };
    expect(occurrenceDays(event, range)).toEqual(['2026-12-29']);
    expect(occurrenceDays(event, { ...range, to: '2026-12-29' })).toEqual([]);
  });

  it('keeps evening events on the Chicago date and treats midnight as an exclusive end', () => {
    const startDate = Date.parse('2026-12-04T01:00:00Z');
    expect(churchDateKey(startDate)).toBe('2026-12-03');
    expect(occurrenceDays({
      id: 'evening', title: 'Evening event', startDate, endDate: Date.parse('2026-12-04T06:00:00Z'),
    }, { from: '2026-12-01', to: '2027-01-01' })).toEqual(['2026-12-03']);
  });

  it('keeps a single all-day Sunday on Sunday and includes all days across DST', () => {
    expect(allDayLastDateKey(new Date('2026-11-15T06:00:00Z'), new Date('2026-11-16T05:59:59Z')))
      .toBe('2026-11-15');
    expect(allDayLastDateKey(new Date('2026-10-31T05:00:00Z'), new Date('2026-11-03T05:59:59Z')))
      .toBe('2026-11-02');
    expect(occurrenceDays({
      id: 'retreat', title: 'Retreat', allDay: true, startDate: Date.parse('2026-10-31T05:00:00Z'),
      dateKey: '2026-10-31', endDateKey: '2026-11-02',
    }, { from: '2026-11-01', to: '2026-11-03' })).toEqual(['2026-11-01', '2026-11-02']);
  });
});
