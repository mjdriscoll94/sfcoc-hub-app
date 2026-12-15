import { CHURCH_TIME_ZONE, dateForKey } from './mobileCalendar';

const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: CHURCH_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const displayTime = new Intl.DateTimeFormat('en-US', {
  timeZone: CHURCH_TIME_ZONE, hour: 'numeric', minute: '2-digit',
});

function parts(date: Date) {
  return Object.fromEntries(formatter.formatToParts(date).map(({ type, value }) => [type, value]));
}

export function churchTime(date: Date) {
  const p = parts(date);
  return p.hour + ':' + p.minute;
}

export function churchTimeLabel(date: Date) {
  return displayTime.format(date);
}

export function chicagoInstant(day: string, time: string): Date {
  const desired = new Date(day + 'T' + time + 'Z').getTime();
  if (!Number.isFinite(desired)) return new Date(NaN);
  let guess = desired;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const p = parts(new Date(guess));
    const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    if (wall === desired) return new Date(guess);
    guess += desired - wall;
  }
  return new Date(NaN);
}

export function validCalendarDay(value: string) {
  const date = dateForKey(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= '1900-01-01' && value < '2200-01-01'
    && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function projectChurchTime(date: Date): Date {
  const p = parts(date);
  return new Date(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second, date.getMilliseconds());
}

export function restoreChurchTime(date: Date): Date {
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-');
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(part => String(part).padStart(2, '0')).join(':');
  const instant = chicagoInstant(day, time);
  if (Number.isFinite(instant.getTime())) return instant;
  // Preserve the minute when a repeating time falls in the missing spring-forward hour.
  return chicagoInstant(day, '03:' + time.slice(3));
}
