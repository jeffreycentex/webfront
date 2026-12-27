/**
 * Local calendar dates (`YYYY-MM-DD`) for the Today page. All maths is on the date string via
 * UTC, so daylight-saving changes never skip or repeat a day.
 */

export { localToday } from '@/lib/periods';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function parts(date: string): [number, number, number] {
  return date.split('-').map(Number) as [number, number, number];
}

/** A real calendar date? (rejects 2026-02-30) */
export function isDate(s: string | null | undefined): s is string {
  if (!s || !DATE.test(s)) return false;
  const [y, m, d] = parts(s);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = parts(date);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** "Saturday, 26 December 2026" in the device's locale. */
export function longDate(date: string, locale?: string): string {
  const [y, m, d] = parts(date);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** "Sat, Dec 26" style short label. */
export function shortDate(date: string, locale?: string): string {
  const [y, m, d] = parts(date);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

const pad = (n: number) => String(n).padStart(2, '0');

/** The current local time, HH:MM. */
export function nowTime(now: Date = new Date()): string {
  return `${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

/**
 * `date` + `time` as an ISO time with this device's UTC offset at that moment,
 * e.g. 2026-12-26T08:15:00-06:00 (what the server stores for events).
 */
export function withOffset(date: string, time: string): string {
  const [y, m, d] = parts(date);
  const [hh, mm] = time.split(':').map(Number) as [number, number];
  const local = new Date(y, m - 1, d, hh, mm);
  const off = -local.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const abs = Math.abs(off);
  return `${date}T${pad(hh)}:${pad(mm)}:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** HH:MM from an ISO time with offset (the wall-clock time it was logged at). */
export function timeOf(occurredAt: string): string {
  return /T(\d{2}:\d{2})/.exec(occurredAt)?.[1] ?? '';
}

/** "8:15 AM" style display of HH:MM in the device's locale. */
export function displayTime(hhmm: string, locale?: string): string {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  return new Date(Date.UTC(2000, 0, 1, h, m)).toLocaleTimeString(locale, {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  });
}
