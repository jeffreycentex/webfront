import { centsToDecimal } from '@/lib/money';
import type { RecordOf } from '@/data';
import { toCsv, type CsvCell } from '@/lib/csv';
import { inPeriod, periodSlug, type Period } from '@/lib/periods';

/** Pure helpers for the expenses page, search and CSV export (no React, no IndexedDB). */

export type Expense = RecordOf<'expenses'>;

/** The CSV columns, in order (exactly as agreed in the plan). */
export const CSV_HEADER = [
  'Date',
  'What',
  'Where',
  'Amount (USD)',
  'Purpose',
  'Business expense',
  'Category',
  'Notes',
] as const;

/** Newest first: by date, then by creation (ids are time-ordered UUIDv7). */
export function compareNewestFirst(a: Expense, b: Expense): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/** Oldest first (CSV order). */
export function compareOldestFirst(a: Expense, b: Expense): number {
  return -compareNewestFirst(a, b);
}

/** Lowercase, accents removed, for forgiving text matching ("cafe" finds "Café"). */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

const TEXT_FIELDS = ['what', 'where', 'purpose', 'category', 'notes'] as const;

/** True when every word of `query` appears in one of the text fields. */
export function matchesText(e: Expense, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold(TEXT_FIELDS.map((f) => e[f]).join('\n'));
  return words.every((w) => hay.includes(w));
}

export interface ExpenseFilter {
  period: Period;
  businessOnly: boolean;
  text: string;
}

/** The entries shown for a period with the page filters, newest first. */
export function filterExpenses(all: readonly Expense[], f: ExpenseFilter): Expense[] {
  return all
    .filter(
      (e) =>
        inPeriod(e.date, f.period) && (!f.businessOnly || e.business) && matchesText(e, f.text),
    )
    .sort(compareNewestFirst);
}

/** How many entries fall in the period (no other filters). */
export function inPeriodCount(all: readonly Expense[], period: Period): number {
  let n = 0;
  for (const e of all) if (inPeriod(e.date, period)) n++;
  return n;
}

export interface Totals {
  count: number;
  totalCents: number;
  businessCents: number;
}

export function totals(list: readonly Expense[]): Totals {
  let totalCents = 0;
  let businessCents = 0;
  for (const e of list) {
    totalCents += e.amountCents;
    if (e.business) businessCents += e.amountCents;
  }
  return { count: list.length, totalCents, businessCents };
}

/**
 * Earlier values of a text field for suggestions: distinct (case-insensitive), most recently
 * used first, at most `limit`.
 */
export function suggestions(
  all: readonly Expense[],
  field: 'where' | 'purpose' | 'category',
  limit = 50,
): string[] {
  const sorted = [...all].sort(compareNewestFirst);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const e of sorted) {
    const v = e[field].trim();
    if (!v) continue;
    const k = fold(v);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(v);
    if (out.length >= limit) break;
  }
  return out;
}

/** One CSV row per expense, oldest first. Amounts are numbers (dollars), booleans Yes/No. */
export function expenseCsvRows(list: readonly Expense[]): CsvCell[][] {
  return [...list]
    .sort(compareOldestFirst)
    .map((e) => [
      e.date,
      e.what,
      e.where,
      centsToDecimal(e.amountCents),
      e.purpose,
      e.business,
      e.category,
      e.notes,
    ]);
}

/** `expenses-2026-12.csv`, `expenses-business-2026.csv`. */
export function csvFilename(period: Period, businessOnly: boolean): string {
  return `expenses-${businessOnly ? 'business-' : ''}${periodSlug(period)}.csv`;
}

/**
 * The export for a period: every entry in it (or only business ones). The page's text filter
 * deliberately does not apply: the file is for the books, not for the current search.
 */
export function buildExpenseCsv(
  all: readonly Expense[],
  period: Period,
  businessOnly: boolean,
): { filename: string; text: string; count: number } {
  const list = all.filter((e) => inPeriod(e.date, period) && (!businessOnly || e.business));
  return {
    filename: csvFilename(period, businessOnly),
    text: toCsv(CSV_HEADER, expenseCsvRows(list)),
    count: list.length,
  };
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/** "Dec 7"; with the year when it is not `today`'s year ("Dec 7, 2025"). */
export function formatDay(iso: string, today: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const base = `${SHORT_MONTHS[Number(m[2]) - 1] ?? m[2]} ${Number(m[3])}`;
  return m[1] === today.slice(0, 4) ? base : `${base}, ${m[1]}`;
}

/** A valid calendar date `YYYY-MM-DD`. */
export function isValidDate(iso: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}
