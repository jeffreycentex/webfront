/**
 * Month and year periods for Finance and Mileage views and CSV exports. Dates are local
 * `YYYY-MM-DD` strings compared as strings (see the collection docs in @webfront/shared).
 */

export type MonthPeriod = { kind: 'month'; year: number; month: number };
export type YearPeriod = { kind: 'year'; year: number };
export type Period = MonthPeriod | YearPeriod;

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** Today's local date, YYYY-MM-DD. */
export function localToday(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function currentMonth(now: Date = new Date()): MonthPeriod {
  return { kind: 'month', year: now.getFullYear(), month: now.getMonth() + 1 };
}

/** The month or year a date belongs to. */
export function periodOf(date: string, kind: Period['kind']): Period {
  const year = Number(date.slice(0, 4));
  return kind === 'year' ? { kind, year } : { kind, year, month: Number(date.slice(5, 7)) };
}

/** Inclusive first and last day, YYYY-MM-DD. */
export function periodRange(p: Period): { from: string; to: string } {
  if (p.kind === 'year') return { from: `${pad(p.year, 4)}-01-01`, to: `${pad(p.year, 4)}-12-31` };
  const last = new Date(Date.UTC(p.year, p.month, 0)).getUTCDate();
  return {
    from: `${pad(p.year, 4)}-${pad(p.month)}-01`,
    to: `${pad(p.year, 4)}-${pad(p.month)}-${pad(last)}`,
  };
}

export function inPeriod(date: string, p: Period): boolean {
  const { from, to } = periodRange(p);
  return date >= from && date <= to;
}

/** Move by `n` months (month periods) or years (year periods). */
export function shiftPeriod(p: Period, n: number): Period {
  if (p.kind === 'year') return { kind: 'year', year: p.year + n };
  const idx = p.year * 12 + (p.month - 1) + n;
  return { kind: 'month', year: Math.floor(idx / 12), month: (idx % 12) + 1 };
}

/** "December 2026" / "2026" in the user's locale. */
export function periodLabel(p: Period): string {
  if (p.kind === 'year') return String(p.year);
  return new Date(Date.UTC(p.year, p.month - 1, 15)).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** File name part: "2026-12" / "2026". */
export function periodSlug(p: Period): string {
  return p.kind === 'year' ? pad(p.year, 4) : `${pad(p.year, 4)}-${pad(p.month)}`;
}
