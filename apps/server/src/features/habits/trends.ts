import type { Habit, HabitTrend, TrendBucket, TrendBucketStats } from '@webfront/shared';
import { isScheduled, type EventRow, type ValueRow } from './store.js';

/**
 * Trend maths (pure; no storage). Works over local calendar dates as strings, so no time zone
 * is involved: every day of the range is visited once.
 */

/** `YYYY-MM-DD` plus `n` days. */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Days from `a` to `b` inclusive. */
export function daysBetween(a: string, b: string): number {
  const ms = (s: string) => {
    const [y, m, d] = s.split('-').map(Number) as [number, number, number];
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((ms(b) - ms(a)) / 86_400_000) + 1;
}

/** Key of the bucket a date falls in: the date, its week's Monday, or its month's first day. */
export function bucketKey(date: string, bucket: TrendBucket): string {
  if (bucket === 'day') return date;
  if (bucket === 'month') return `${date.slice(0, 8)}01`;
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // Monday = 0
  return addDays(date, -dow);
}

/** Minutes after local midnight from an ISO time with offset (`…T08:15:00-06:00` → 495). */
export function localMinutes(occurredAt: string): number | null {
  const m = /T(\d{2}):(\d{2})/.exec(occurredAt);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

interface Day {
  date: string;
  scheduled: boolean;
  /** check/number/scale: the stored value (null = no entry); event: the count (0 = none). */
  value: number | null;
  done: boolean;
}

function dayValues(
  h: Habit,
  from: string,
  to: string,
  values: readonly ValueRow[],
  events: readonly EventRow[],
  today: string,
): Day[] {
  const byDate = new Map<string, number | null>();
  if (h.kind === 'event') {
    for (const e of events) byDate.set(e.date, ((byDate.get(e.date) as number) ?? 0) + 1);
  } else {
    for (const v of values) byDate.set(v.date, v.value);
  }
  const out: Day[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const raw = byDate.get(date);
    const value = h.kind === 'event' ? (raw ?? 0) : (raw ?? null);
    const done = h.kind === 'scale' ? value !== null : value !== null && value > 0;
    // Days still to come are not due yet, so they count neither as done nor as missed.
    out.push({ date, scheduled: date <= today && isScheduled(h, date), value, done });
  }
  return out;
}

function targetMet(h: Habit, d: Day): boolean | null {
  if (h.target === null || h.kind === 'check') return null;
  if (h.kind === 'event') {
    const n = d.value ?? 0;
    return h.targetDirection === 'at_least' ? n >= h.target : n <= h.target;
  }
  if (d.value === null) return false;
  return h.targetDirection === 'at_least' ? d.value >= h.target : d.value <= h.target;
}

function stats(h: Habit, days: readonly Day[]): TrendBucketStats {
  const hasTarget = h.target !== null && h.kind !== 'check';
  let scheduledDays = 0;
  let doneDays = 0;
  let doneScheduledDays = 0;
  let metDays = 0;
  const nums: number[] = [];
  for (const d of days) {
    if (d.scheduled) scheduledDays++;
    if (d.done) doneDays++;
    if (d.done && d.scheduled) doneScheduledDays++;
    if (targetMet(h, d)) metDays++;
    if (h.kind === 'event') nums.push(d.value ?? 0);
    else if ((h.kind === 'number' || h.kind === 'scale') && d.value !== null) nums.push(d.value);
  }
  const sum = nums.length > 0 ? nums.reduce((a, b) => a + b, 0) : null;
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    start: days[0]!.date,
    end: days[days.length - 1]!.date,
    scheduledDays,
    doneDays,
    doneScheduledDays,
    metDays: hasTarget ? metDays : null,
    sum: h.kind === 'check' ? doneDays : sum === null ? null : round(sum),
    avg: h.kind === 'check' || sum === null ? null : round(sum / nums.length),
    min: h.kind === 'check' || nums.length === 0 ? null : Math.min(...nums),
    max: h.kind === 'check' || nums.length === 0 ? null : Math.max(...nums),
    count: h.kind === 'event' ? (sum ?? 0) : h.kind === 'check' ? doneDays : nums.length,
  };
}

/** Longest run of done scheduled days, and the run ending today (default: the last day). */
export function streaks(
  days: readonly Day[],
  today = days[days.length - 1]?.date,
): { current: number; longest: number } {
  const scheduled = days.filter((d) => d.scheduled);
  let longest = 0;
  let run = 0;
  for (const d of scheduled) {
    run = d.done ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  let current = 0;
  let i = scheduled.length - 1;
  // Today may still be in progress: if it is not done yet it does not break the streak.
  if (i >= 0 && !scheduled[i]!.done && scheduled[i]!.date === today) i--;
  for (; i >= 0 && scheduled[i]!.done; i--) current++;
  return { current, longest };
}

export function habitTrend(
  h: Habit,
  from: string,
  to: string,
  bucket: TrendBucket,
  values: readonly ValueRow[],
  events: readonly EventRow[],
  today: string = to,
): HabitTrend {
  const days = dayValues(h, from, to, values, events, today);
  const groups = new Map<string, Day[]>();
  for (const d of days) {
    const key = bucketKey(d.date, bucket);
    let g = groups.get(key);
    if (!g) groups.set(key, (g = []));
    g.push(d);
  }
  const { current, longest } = streaks(days, today);
  return {
    habitId: h.id,
    buckets: [...groups.values()].map((g) => stats(h, g)),
    currentStreak: current,
    longestStreak: longest,
    eventMinutes:
      h.kind === 'event'
        ? events.map((e) => localMinutes(e.occurred_at)).filter((m): m is number => m !== null)
        : null,
  };
}

/** The calendar date at `ms` in a time zone (the server's own zone when none is set). */
export function dateIn(ms: number, timeZone: string | null): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timeZone ?? undefined,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(ms);
}
