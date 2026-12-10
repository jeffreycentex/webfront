import { MAX_MILES, roundMiles } from '@webfront/shared';
import type { CsvCell } from '@/lib/csv';
import { centsToDecimal } from '@/lib/money';
import { inPeriod, periodSlug, type Period } from '@/lib/periods';

/**
 * Pure mileage helpers (no data access): parsing, totals, amounts and CSV rows. Miles are
 * stored and summed through `roundMiles` (one decimal); money is computed in integer cents.
 */

export interface TripLike {
  date: string;
  from: string;
  to: string;
  miles: number;
  purpose: string;
  roundTrip: boolean;
}

export interface RouteLike {
  from: string;
  to: string;
  miles: number;
  defaultPurpose: string;
}

/** Rates per year in dollars per mile, e.g. { "2026": 0.7 }. */
export type Rates = Readonly<Record<string, number>>;

/**
 * Parse typed miles: "32", "32.5", " 1,204.3 ", ".5". Returns the value rounded to one decimal,
 * or null when it is not a number or is outside 0 to 100,000.
 */
export function parseMiles(input: string): number | null {
  const s = input.trim().replace(/,/g, '');
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(s)) return null;
  const n = roundMiles(Number(s));
  if (!Number.isFinite(n) || n < 0 || n > MAX_MILES) return null;
  return n;
}

/** Error text for a miles field, or null when valid. */
export function milesError(input: string): string | null {
  if (!input.trim()) return 'Enter the miles.';
  return parseMiles(input) === null ? 'Enter a number from 0 to 100,000, like 32 or 32.5.' : null;
}

/** "32", "32.5", "1,204.3" (at most one decimal). */
export function formatMiles(miles: number): string {
  return roundMiles(miles).toLocaleString('en-US', { maximumFractionDigits: 1 });
}

/** Text for the miles input after doubling or halving (no thousands separators). */
export function milesInputText(miles: number): string {
  return String(roundMiles(miles));
}

/** Total miles of a log entry: one-way miles, doubled for a round trip. */
export function entryMiles(oneWay: number, roundTrip: boolean): number {
  return roundMiles(roundTrip ? oneWay * 2 : oneWay);
}

/** One-way miles of an entry (halved for a round trip). */
export function oneWayMiles(total: number, roundTrip: boolean): number {
  return roundMiles(roundTrip ? total / 2 : total);
}

/**
 * The fields of a trip logged from a saved route. From, to, miles and purpose are COPIED, so
 * later edits to the route never change this trip.
 */
export function tripFromRoute(
  route: RouteLike & { id: string },
  date: string,
  roundTrip = false,
): TripLike & { routeId: string; notes: string } {
  return {
    date,
    from: route.from,
    to: route.to,
    miles: entryMiles(route.miles, roundTrip),
    purpose: route.defaultPurpose,
    roundTrip,
    routeId: route.id,
    notes: '',
  };
}

/** Default name for a route saved from a typed trip: "From → To". */
export function defaultRouteName(from: string, to: string): string {
  const f = from.trim();
  const t = to.trim();
  if (f && t) return `${f} → ${t}`;
  return f || t || 'Route';
}

/** One line per saved route for a dropdown: "Business Office → Mission Crossing (16 mi)". */
export function routeOptionLabel(r: { name: string; miles: number }): string {
  return `${r.name} (${formatMiles(r.miles)} mi)`;
}

/** Sum of miles, through `roundMiles` at every step so floats never drift. */
export function sumMiles(trips: readonly { miles: number }[]): number {
  return trips.reduce((total, t) => roundMiles(total + roundMiles(t.miles)), 0);
}

/**
 * Amount in cents for `miles` at `rate` dollars per mile, rounded half up to the cent.
 * Uses integer tenths of a mile and thousandths of a dollar, so 0.1 + 0.2 style drift cannot
 * change the cent.
 */
export function amountCents(miles: number, rate: number): number {
  const tenths = Math.round(miles * 10);
  const milliDollars = Math.round(rate * 1000);
  // tenths × milli-dollars = 1/10,000 dollar = 1/100 cent.
  return Math.round((tenths * milliDollars) / 100);
}

/** "$0.70", "$0.725". */
export function formatRate(rate: number): string {
  return rate.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 3,
  });
}

/** The rate for a year, or null when none is set. */
export function rateForYear(rates: Rates, year: number | string): number | null {
  const r = rates[String(year)];
  return typeof r === 'number' && Number.isFinite(r) ? r : null;
}

export interface Totals {
  count: number;
  miles: number;
  /** The period's rate (dollars per mile) or null. */
  rate: number | null;
  /** Total miles × rate in cents, or null when the period's year has no rate. */
  amountCents: number | null;
}

/** Totals for the trips of one period (a month or a year: always within one year). */
export function periodTotals(
  trips: readonly { miles: number }[],
  period: Period,
  rates: Rates,
): Totals {
  const miles = sumMiles(trips);
  const rate = rateForYear(rates, period.year);
  return {
    count: trips.length,
    miles,
    rate,
    // The sum of each trip's rounded amount, exactly as the CSV rows add up.
    amountCents:
      rate === null ? null : trips.reduce((sum, t) => sum + amountCents(t.miles, rate), 0),
  };
}

/** Trips in the period, newest first (date, then id descending: ids are time-ordered). */
export function tripsInPeriod<T extends { date: string; id: string }>(
  trips: readonly T[],
  period: Period,
): T[] {
  return trips
    .filter((t) => inPeriod(t.date, period))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}

/** File name for the export: mileage-2026-12.csv / mileage-2026.csv. */
export function csvFilename(period: Period): string {
  return `mileage-${periodSlug(period)}.csv`;
}

/**
 * Header and rows for the CSV of one period: sorted by date ascending; Miles and amounts are
 * numbers (so spreadsheets can sum them); Rate and Amount only when the period's year has a rate.
 */
export function buildCsvRows(
  trips: readonly (TripLike & { id?: string })[],
  period: Period,
  rates: Rates,
): { header: string[]; rows: CsvCell[][] } {
  const rate = rateForYear(rates, period.year);
  const header = ['Date', 'From', 'To', 'Purpose', 'Miles', 'Round trip'];
  if (rate !== null) header.push('Rate (USD/mi)', 'Amount (USD)');
  const sorted = trips
    .filter((t) => inPeriod(t.date, period))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.id ?? '').localeCompare(b.id ?? ''));
  const rows = sorted.map((t) => {
    const miles = roundMiles(t.miles);
    const row: CsvCell[] = [t.date, t.from, t.to, t.purpose, miles, t.roundTrip ? 'Yes' : 'No'];
    if (rate !== null) row.push(rate, centsToDecimal(amountCents(miles, rate)));
    return row;
  });
  return { header, rows };
}

/** Earlier purposes, most recently used first, without duplicates (case-insensitive). */
export function purposeSuggestions(
  trips: readonly { purpose: string; date: string }[],
  routes: readonly { defaultPurpose: string }[] = [],
  limit = 20,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (p: string) => {
    const v = p.trim();
    const k = v.toLowerCase();
    if (!v || seen.has(k)) return;
    seen.add(k);
    out.push(v);
  };
  [...trips].sort((a, b) => b.date.localeCompare(a.date)).forEach((t) => add(t.purpose));
  routes.forEach((r) => add(r.defaultPurpose));
  return out.slice(0, limit);
}

/* ------------------------------------------------------------------------- rates (settings) */

export interface RateDraft {
  year: string;
  rate: string;
}

/** Parse a rate typed in dollars per mile: "0.7", "0.725", "$0.67". Up to 3 decimals, 0 to 10. */
export function parseRate(input: string): number | null {
  const s = input.trim().replace(/^\$/, '');
  if (!/^(\d+(\.\d{0,3})?|\.\d{1,3})$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || n > 10) return null;
  return n;
}

export interface RateErrors {
  /** Per row: an error for the year and/or the rate. */
  rows: { year?: string; rate?: string }[];
  ok: boolean;
}

/** Check the rows of the rates editor. */
export function validateRates(rows: readonly RateDraft[]): RateErrors {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.year.trim(), (counts.get(r.year.trim()) ?? 0) + 1);
  const out = rows.map((r) => {
    const e: { year?: string; rate?: string } = {};
    const y = r.year.trim();
    if (!/^\d{4}$/.test(y) || Number(y) < 1900 || Number(y) > 2200) e.year = 'Enter a year.';
    else if ((counts.get(y) ?? 0) > 1) e.year = 'This year is listed twice.';
    if (parseRate(r.rate) === null) e.rate = 'Enter dollars per mile, like 0.7 or 0.725.';
    return e;
  });
  return { rows: out, ok: out.every((e) => !e.year && !e.rate) };
}

/** Rows (valid ones) to the stored setting value. */
export function ratesFromDraft(rows: readonly RateDraft[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const rate = parseRate(r.rate);
    if (/^\d{4}$/.test(r.year.trim()) && rate !== null) out[r.year.trim()] = rate;
  }
  return out;
}

/** The stored setting as editor rows, newest year first. */
export function draftFromRates(rates: Rates): RateDraft[] {
  return Object.keys(rates)
    .sort((a, b) => b.localeCompare(a))
    .map((year) => ({ year, rate: String(rates[year]) }));
}

/* ------------------------------------------------------------------------------- search */

/** 1 exact, 0.8 prefix, 0.6 word prefix, 0.4 contains, 0 no match (case-insensitive). */
export function matchScore(text: string, query: string): number {
  const t = text.toLowerCase();
  const q = query.trim().toLowerCase();
  if (!q || !t) return 0;
  if (t === q) return 1;
  if (t.startsWith(q)) return 0.8;
  if (t.split(/[\s→\-/,]+/).some((w) => w.startsWith(q))) return 0.6;
  return t.includes(q) ? 0.4 : 0;
}

/** "Mon 7 Dec" style short date for a local YYYY-MM-DD. */
export function formatTripDate(date: string, withYear = false): string {
  const d = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });
}
