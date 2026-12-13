import type { CsvCell } from '@/lib/csv';
import { inPeriod, periodSlug, type MonthPeriod, type Period } from '@/lib/periods';

/**
 * Pure helpers for the MARS net log. Everything is UTC: dates and times come straight from
 * the ISO instants (`2026-12-10T14:05:00.000Z` → date `2026-12-10`, time `14:05`), and months
 * are UTC months.
 */

export interface CheckinTimes {
  startedAt: string;
  endedAt: string | null;
  pausedMs: number;
  pausedAt: string | null;
}

const MS_PER_TENTH = 360_000; // 6 minutes

/**
 * Active time on the net in ms: end (or `now` while running) − start − paused, where a pause
 * still open counts up to the end. Never negative.
 */
export function activeMs(c: CheckinTimes, now: number = Date.now()): number {
  const start = Date.parse(c.startedAt);
  const end = c.endedAt ? Date.parse(c.endedAt) : now;
  const openPause = c.pausedAt ? Math.max(0, end - Date.parse(c.pausedAt)) : 0;
  return Math.max(0, end - start - c.pausedMs - openPause);
}

/**
 * Hours in tenths, always rounded UP to the next 0.1 h (whole seconds first, so a few
 * milliseconds over never add a tenth): 0 s → 0, 1 s … 6:00 → 1, 6:01 → 2.
 */
export function tenthsOf(ms: number): number {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  return Math.ceil((seconds * 1000) / MS_PER_TENTH);
}

/** Tenths as "1.3". */
export function formatTenths(tenths: number): string {
  return (tenths / 10).toFixed(1);
}

/** Elapsed time as H:MM:SS. */
export function formatClock(ms: number): string {
  const s = Math.floor(Math.max(0, ms) / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** UTC date part, YYYY-MM-DD. */
export const utcDate = (iso: string) => iso.slice(0, 10);
/** UTC time part, HH:MM. */
export const utcTime = (iso: string) => iso.slice(11, 16);

/** The current UTC month. */
export function currentUtcMonth(now: Date = new Date()): MonthPeriod {
  return { kind: 'month', year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 };
}

/* ------------------------------------------------------------------ net presets */

export interface NetPreset {
  name: string;
  /** Name used during an exercise ("6EX1"), if any. */
  exercise?: string;
}

/** Parse "6TX1=6EX1, 6TX2=6EX2, 6IX1" (commas or new lines). Blank and duplicate names drop. */
export function parseNetPresets(text: string): NetPreset[] {
  const out: NetPreset[] = [];
  const seen = new Set<string>();
  for (const part of text.split(/[,\n]/)) {
    // Split on the first "=" only: "A=B=C" is name A, exercise "B=C" (kept, not cut short).
    const eq = part.indexOf('=');
    const name = (eq < 0 ? part : part.slice(0, eq)).trim();
    const exercise = eq < 0 ? '' : part.slice(eq + 1).trim();
    if (!name || seen.has(name.toUpperCase())) continue;
    seen.add(name.toUpperCase());
    out.push(exercise ? { name, exercise } : { name });
  }
  return out;
}

/**
 * The net name after flipping the Exercise toggle: a preset's normal name becomes its exercise
 * name when turning on (6TX1 → 6EX1), and back when turning off. Other names are unchanged.
 */
export function netForExercise(
  net: string,
  exercise: boolean,
  presets: readonly NetPreset[],
): string {
  const n = net.trim().toUpperCase();
  for (const p of presets) {
    if (!p.exercise) continue;
    if (exercise && p.name.toUpperCase() === n) return p.exercise;
    if (!exercise && p.exercise.toUpperCase() === n) return p.name;
  }
  return net;
}

/** Names to offer as quick picks: the normal names, or the exercise names during an exercise. */
export function presetChoices(presets: readonly NetPreset[], exercise: boolean): string[] {
  return presets.map((p) => (exercise && p.exercise ? p.exercise : p.name));
}

/** True when the name is an exercise name of a preset (picking it turns Exercise on). */
export function isExerciseNet(net: string, presets: readonly NetPreset[]): boolean {
  const n = net.trim().toUpperCase();
  return presets.some((p) => p.exercise?.toUpperCase() === n);
}

/* ------------------------------------------------------------------ periods and totals */

export interface LoggedCheckin extends CheckinTimes {
  id: string;
  net: string;
  messages: number;
  ncs: boolean;
  ancs: boolean;
  exercise: boolean;
  freq: string;
  comment: string;
}

/** Finished check-ins whose UTC start date falls in the period, newest first. */
export function checkinsInPeriod<T extends LoggedCheckin>(all: readonly T[], period: Period): T[] {
  return all
    .filter((c) => c.endedAt !== null && inPeriod(utcDate(c.startedAt), period))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt) || b.id.localeCompare(a.id));
}

/** Count, hours (sum of each entry's rounded tenths) and messages. */
export function totals(list: readonly LoggedCheckin[]): {
  count: number;
  tenths: number;
  messages: number;
} {
  let tenths = 0;
  let messages = 0;
  for (const c of list) {
    tenths += tenthsOf(activeMs(c));
    messages += c.messages;
  }
  return { count: list.length, tenths, messages };
}

/** The running check-in, if any (the earliest, should two devices have started one). */
export function runningCheckin<T extends LoggedCheckin>(all: readonly T[]): T | undefined {
  return all
    .filter((c) => c.endedAt === null)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt))[0];
}

/* ------------------------------------------------------------------ CSV */

export function csvFilename(period: Period): string {
  return `mars-${periodSlug(period)}.csv`;
}

const yesNo = (b: boolean) => (b ? 'Yes' : 'No');

export function buildCsvRows(
  all: readonly LoggedCheckin[],
  period: Period,
): { header: string[]; rows: CsvCell[][] } {
  const list = checkinsInPeriod(all, period).reverse(); // oldest first in the file
  const header = [
    'Date (UTC)',
    'Net',
    'Start (UTC)',
    'End (UTC)',
    'Paused (min)',
    'Hours',
    'Messages',
    'NCS',
    'ANCS',
    'Exercise',
    'Freq',
    'Comment',
  ];
  const rows: CsvCell[][] = list.map((c) => [
    utcDate(c.startedAt),
    c.net,
    utcTime(c.startedAt),
    c.endedAt ? utcTime(c.endedAt) : '',
    Math.round(c.pausedMs / 60_000),
    formatTenths(tenthsOf(activeMs(c))),
    c.messages,
    yesNo(c.ncs),
    yesNo(c.ancs),
    yesNo(c.exercise),
    c.freq,
    c.comment,
  ]);
  const t = totals(list);
  rows.push(['Total', '', '', '', '', formatTenths(t.tenths), t.messages, '', '', '', '', '']);
  return { header, rows };
}

/* ------------------------------------------------------------------ manual entries */

export interface EntryDraft {
  net: string;
  /** UTC date of the start, YYYY-MM-DD. */
  date: string;
  /** UTC HH:MM. */
  start: string;
  /** UTC HH:MM; earlier than `start` means the next day. */
  end: string;
  pausedMin: string;
  messages: string;
  ncs: boolean;
  ancs: boolean;
  exercise: boolean;
  freq: string;
  comment: string;
}

export type EntryErrors = Partial<
  Record<'date' | 'start' | 'end' | 'pausedMin' | 'messages', string>
>;

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function wholeNumber(text: string): number | null {
  const t = text.trim();
  if (t === '') return 0;
  return /^\d{1,6}$/.test(t) ? Number(t) : null;
}

/** Start and end instants for a draft (end rolls to the next day when before the start). */
export function draftInstants(d: Pick<EntryDraft, 'date' | 'start' | 'end'>): {
  startedAt: string;
  endedAt: string;
  nextDay: boolean;
} | null {
  if (!DATE_RE.test(d.date) || !TIME_RE.test(d.start) || !TIME_RE.test(d.end)) return null;
  const start = Date.parse(`${d.date}T${d.start}:00.000Z`);
  if (Number.isNaN(start)) return null;
  let end = Date.parse(`${d.date}T${d.end}:00.000Z`);
  const nextDay = end < start;
  if (nextDay) end += 86_400_000;
  return {
    startedAt: new Date(start).toISOString(),
    endedAt: new Date(end).toISOString(),
    nextDay,
  };
}

export function entryErrors(d: EntryDraft): EntryErrors {
  const e: EntryErrors = {};
  if (!DATE_RE.test(d.date) || Number.isNaN(Date.parse(`${d.date}T00:00:00Z`)))
    e.date = 'Enter a date.';
  if (!TIME_RE.test(d.start)) e.start = 'Enter a time (HH:MM).';
  if (!TIME_RE.test(d.end)) e.end = 'Enter a time (HH:MM).';
  const paused = wholeNumber(d.pausedMin);
  if (paused === null) e.pausedMin = 'Whole minutes.';
  const messages = wholeNumber(d.messages);
  if (messages === null) e.messages = 'A whole number.';
  const inst = draftInstants(d);
  if (inst && paused !== null) {
    const span = Date.parse(inst.endedAt) - Date.parse(inst.startedAt);
    if (paused * 60_000 > span) e.pausedMin = 'Longer than the net.';
  }
  return e;
}

export const hasErrors = (e: EntryErrors) => Object.keys(e).length > 0;

/** Record fields from a valid draft. */
export function fieldsFromDraft(d: EntryDraft) {
  const inst = draftInstants(d)!;
  return {
    net: d.net.trim(),
    startedAt: inst.startedAt,
    endedAt: inst.endedAt,
    pausedMs: (wholeNumber(d.pausedMin) ?? 0) * 60_000,
    pausedAt: null,
    messages: wholeNumber(d.messages) ?? 0,
    ncs: d.ncs,
    ancs: d.ancs,
    exercise: d.exercise,
    freq: d.freq.trim(),
    comment: d.comment.trim(),
  };
}

/** Draft for editing an entry (or a blank one starting now, for a new entry). */
export function draftFrom(c: LoggedCheckin | null, now: Date = new Date()): EntryDraft {
  if (!c) {
    const iso = now.toISOString();
    return {
      net: '',
      date: utcDate(iso),
      start: utcTime(iso),
      end: utcTime(iso),
      pausedMin: '',
      messages: '',
      ncs: false,
      ancs: false,
      exercise: false,
      freq: '',
      comment: '',
    };
  }
  return {
    net: c.net,
    date: utcDate(c.startedAt),
    start: utcTime(c.startedAt),
    end: utcTime(c.endedAt ?? c.startedAt),
    pausedMin: c.pausedMs ? String(Math.round(c.pausedMs / 60_000)) : '',
    messages: c.messages ? String(c.messages) : '',
    ncs: c.ncs,
    ancs: c.ancs,
    exercise: c.exercise,
    freq: c.freq,
    comment: c.comment,
  };
}

/** Earlier net names and frequencies, most used first (for suggestions). */
export function suggestions(all: readonly LoggedCheckin[], key: 'net' | 'freq'): string[] {
  const counts = new Map<string, number>();
  for (const c of all) {
    const v = c[key].trim();
    if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([v]) => v);
}

/** Case-insensitive substring score for search (1 = starts with, 0.7 = contains). */
export function matchScore(text: string, query: string): number {
  const t = text.toLowerCase();
  const q = query.toLowerCase();
  if (!q || !t) return 0;
  if (t.startsWith(q)) return 1;
  return t.includes(q) ? 0.7 : 0;
}
