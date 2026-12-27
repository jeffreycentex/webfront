import { z } from 'zod';
import { colourKeySchema } from '../colours.js';
import { defineSetting } from '../collections/settings.js';

/**
 * Habit tracker (server-only; not synced, not in IndexedDB). See
 * docs/PLAN-2026-12-journal-habits.md.
 *
 *   GET    /api/habits                                   → HabitListResponse
 *   POST   /api/habits                     HabitCreate   → Habit
 *   PATCH  /api/habits/:id                 HabitPatch    → Habit
 *   POST   /api/habits/:id/archive                       → Habit
 *   POST   /api/habits/:id/restore                       → Habit
 *   DELETE /api/habits/:id                               → OkResponse (history too)
 *   PUT    /api/habits/order               { ids }       → HabitListResponse
 *   GET    /api/habits/day/:date                         → HabitDayResponse
 *   PUT    /api/habits/:id/values/:date    HabitValueSet → HabitDayEntry
 *   POST   /api/habits/:id/values/:date/increment { by } → HabitDayEntry
 *   POST   /api/habits/:id/events          HabitEventCreate → HabitEvent
 *   PATCH  /api/habits/:id/events/:eventId HabitEventPatch  → HabitEvent
 *   DELETE /api/habits/:id/events/:eventId               → OkResponse
 *   GET    /api/habits/trends?from&to&bucket             → HabitTrendsResponse
 *   GET    /api/habits/history?from&to                   → HabitHistoryResponse (CSV export)
 *   GET    /api/habits/settings                          → HabitSettings
 *   PUT    /api/habits/settings            HabitSettingsUpdate → HabitSettings
 *
 * Dates are the owner's local calendar dates; the server never decides what "today" is.
 */

export const HABITS_API = '/api/habits';

export const HABIT_KINDS = ['check', 'number', 'scale', 'event'] as const;
export const habitKindSchema = z.enum(HABIT_KINDS);
export type HabitKind = z.infer<typeof habitKindSchema>;

export const TARGET_DIRECTIONS = ['at_least', 'at_most'] as const;
export const targetDirectionSchema = z.enum(TARGET_DIRECTIONS);
export type TargetDirection = z.infer<typeof targetDirectionSchema>;

/** A real calendar date, YYYY-MM-DD (z.iso.date also rejects 2026-02-30). */
export const habitDateSchema = z.iso.date();
/** Local wall-clock time, HH:MM (24 h). */
export const clockTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');
/** A local time with its UTC offset, e.g. 2026-12-26T08:15:00-06:00. */
export const occurredAtSchema = z.iso.datetime({ offset: true, local: false });

/** Days of the week as a bitmask: Monday = 1 … Sunday = 64. */
export const ALL_DAYS = 127;
export const DAY_BITS = [1, 2, 4, 8, 16, 32, 64] as const;
export const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export const daysMaskSchema = z.int().min(1).max(ALL_DAYS);

/** Bit for a date's weekday (Monday = 1 … Sunday = 64). */
export function dayBit(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return 1 << ((dow + 6) % 7);
}

export const MAX_HABIT_NAME = 100;
export const MAX_HABIT_NOTE = 1000;
export const MAX_HABIT_VALUE = 1_000_000;
export const MAX_SCALE_STEPS = 11;

const name = z.string().trim().min(1).max(MAX_HABIT_NAME);
const shortText = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === '' ? null : s))
    .nullable();
const scaleBound = z.int().min(0).max(10);
const eventBound = z.int().min(-1000).max(1000);

export const habitSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  colour: colourKeySchema.nullable(),
  icon: z.string().nullable(),
  position: z.int(),
  kind: habitKindSchema,
  unit: z.string().nullable(),
  target: z.number().nullable(),
  targetDirection: targetDirectionSchema,
  scaleMin: z.int(),
  scaleMax: z.int(),
  scaleLabels: z.array(z.string()).nullable(),
  eventValueLabel: z.string().nullable(),
  eventValueMin: z.int().nullable(),
  eventValueMax: z.int().nullable(),
  days: daysMaskSchema,
  startDate: habitDateSchema,
  reminderEnabled: z.boolean(),
  reminderTime: clockTimeSchema.nullable(),
  reminderMessage: z.string().nullable(),
  archivedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Habit = z.infer<typeof habitSchema>;

/** Fields the owner can set. `kind` is fixed once created (history would not fit another kind). */
const editableFields = {
  name,
  description: optionalText(500),
  colour: colourKeySchema.nullable(),
  icon: optionalText(50),
  unit: optionalText(30),
  target: z.number().min(0).max(MAX_HABIT_VALUE).nullable(),
  targetDirection: targetDirectionSchema,
  scaleMin: scaleBound,
  scaleMax: scaleBound,
  scaleLabels: z.array(shortText(30)).max(MAX_SCALE_STEPS).nullable(),
  eventValueLabel: optionalText(40),
  eventValueMin: eventBound.nullable(),
  eventValueMax: eventBound.nullable(),
  days: daysMaskSchema,
  startDate: habitDateSchema,
  reminderEnabled: z.boolean(),
  reminderTime: clockTimeSchema.nullable(),
  reminderMessage: optionalText(200),
};

function checkRanges(
  h: {
    scaleMin?: number | undefined;
    scaleMax?: number | undefined;
    scaleLabels?: string[] | null | undefined;
    eventValueMin?: number | null | undefined;
    eventValueMax?: number | null | undefined;
  },
  ctx: z.RefinementCtx,
) {
  if (h.scaleMin !== undefined && h.scaleMax !== undefined && h.scaleMin >= h.scaleMax) {
    ctx.addIssue({ code: 'custom', path: ['scaleMax'], message: 'Must be above the minimum' });
  }
  if (
    h.scaleLabels &&
    h.scaleMin !== undefined &&
    h.scaleMax !== undefined &&
    h.scaleLabels.length !== h.scaleMax - h.scaleMin + 1
  ) {
    ctx.addIssue({ code: 'custom', path: ['scaleLabels'], message: 'One label per step' });
  }
  if (h.eventValueMin != null && h.eventValueMax != null && h.eventValueMin >= h.eventValueMax) {
    ctx.addIssue({ code: 'custom', path: ['eventValueMax'], message: 'Must be above the minimum' });
  }
}

export const habitCreateSchema = z
  .object(editableFields)
  .partial()
  .extend({ name, kind: habitKindSchema })
  .strict()
  .superRefine(checkRanges);
export type HabitCreate = z.input<typeof habitCreateSchema>;

export const habitPatchSchema = z
  .object(editableFields)
  .partial()
  .strict()
  .superRefine(checkRanges);
export type HabitPatch = z.input<typeof habitPatchSchema>;

export const habitListResponseSchema = z.object({ habits: z.array(habitSchema) });
export type HabitListResponse = z.infer<typeof habitListResponseSchema>;

export const habitOrderSchema = z.object({ ids: z.array(z.uuid()).min(1).max(500) }).strict();

/* ------------------------------------------------------------------ one day */

export const habitEventSchema = z.object({
  id: z.uuid(),
  habitId: z.uuid(),
  date: habitDateSchema,
  occurredAt: z.string(),
  value: z.number().nullable(),
  note: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type HabitEvent = z.infer<typeof habitEventSchema>;

export const habitDayEntrySchema = z.object({
  habitId: z.uuid(),
  date: habitDateSchema,
  /** check: 1 or null; number: the recorded value; scale: the chosen step; event: the count. */
  value: z.number().nullable(),
  note: z.string().nullable(),
  /** Events that day (event habits only; [] otherwise), oldest first. */
  events: z.array(habitEventSchema),
  /** Scheduled that day (otherwise listed only because it has data). */
  scheduled: z.boolean(),
});
export type HabitDayEntry = z.infer<typeof habitDayEntrySchema>;

export const habitDayResponseSchema = z.object({
  date: habitDateSchema,
  /** Habits shown that day (scheduled and active, or with data), in the owner's order. */
  habits: z.array(habitSchema),
  entries: z.array(habitDayEntrySchema),
});
export type HabitDayResponse = z.infer<typeof habitDayResponseSchema>;

export const habitValueSetSchema = z
  .object({
    value: z.number().min(0).max(MAX_HABIT_VALUE).nullable(),
    /** Omit to keep the current note; null or '' clears it. */
    note: optionalText(MAX_HABIT_NOTE).optional(),
  })
  .strict();
export type HabitValueSet = z.input<typeof habitValueSetSchema>;

export const habitIncrementSchema = z
  .object({
    by: z
      .int()
      .min(-100)
      .max(100)
      .refine((n) => n !== 0, 'Must not be 0'),
  })
  .strict();

export const habitEventCreateSchema = z
  .object({
    date: habitDateSchema,
    occurredAt: occurredAtSchema,
    value: z.number().min(-1000).max(1000).nullable().optional(),
    note: optionalText(MAX_HABIT_NOTE).optional(),
  })
  .strict();
export type HabitEventCreate = z.input<typeof habitEventCreateSchema>;

export const habitEventPatchSchema = habitEventCreateSchema.partial().strict();
export type HabitEventPatch = z.input<typeof habitEventPatchSchema>;

/* ------------------------------------------------------------------ trends */

export const TREND_BUCKETS = ['day', 'week', 'month'] as const;
export const trendBucketSchema = z.enum(TREND_BUCKETS);
export type TrendBucket = z.infer<typeof trendBucketSchema>;

/** Longest range one trends or export request may cover. */
export const MAX_TREND_DAYS = 3 * 366;

export const habitRangeQuerySchema = z
  .object({ from: habitDateSchema, to: habitDateSchema })
  .refine((q) => q.from <= q.to, { message: '`from` must not be after `to`', path: ['from'] });

export const habitTrendsQuerySchema = z
  .object({
    from: habitDateSchema,
    to: habitDateSchema,
    bucket: trendBucketSchema.default('day'),
    habitId: z.uuid().optional(),
  })
  .refine((q) => q.from <= q.to, { message: '`from` must not be after `to`', path: ['from'] });

export const trendBucketStatsSchema = z.object({
  /** First and last date of the bucket (clipped to the requested range). */
  start: habitDateSchema,
  end: habitDateSchema,
  /** Days the habit was scheduled (and started, and not archived). */
  scheduledDays: z.int(),
  /** Days with a value above 0 (or at least one event). Counted on any day, scheduled or not. */
  doneDays: z.int(),
  /** Scheduled days that were done. completion = doneScheduledDays / scheduledDays. */
  doneScheduledDays: z.int(),
  /** Days the target was met (null when the habit has no target). */
  metDays: z.int().nullable(),
  /** Over days with a recorded value (number, scale) or over all days (event counts). */
  sum: z.number().nullable(),
  avg: z.number().nullable(),
  min: z.number().nullable(),
  max: z.number().nullable(),
  /** Days with a recorded value (number, scale), or total events (event). */
  count: z.int(),
});
export type TrendBucketStats = z.infer<typeof trendBucketStatsSchema>;

export const habitTrendSchema = z.object({
  habitId: z.uuid(),
  buckets: z.array(trendBucketStatsSchema),
  /** Consecutive done scheduled days ending at `to` (an unfinished `to` does not break it). */
  currentStreak: z.int(),
  /** Longest run of done scheduled days within the range. */
  longestStreak: z.int(),
  /** Event habits: time of day of each event in range, minutes after local midnight. */
  eventMinutes: z.array(z.int()).nullable(),
});
export type HabitTrend = z.infer<typeof habitTrendSchema>;

export const habitTrendsResponseSchema = z.object({
  from: habitDateSchema,
  to: habitDateSchema,
  bucket: trendBucketSchema,
  habits: z.array(habitSchema),
  trends: z.array(habitTrendSchema),
});
export type HabitTrendsResponse = z.infer<typeof habitTrendsResponseSchema>;

/** Raw values and events in a range; the web app turns it into CSV (lib/csv). */
export const habitHistoryResponseSchema = z.object({
  from: habitDateSchema,
  to: habitDateSchema,
  habits: z.array(habitSchema),
  values: z.array(
    z.object({
      habitId: z.uuid(),
      date: habitDateSchema,
      value: z.number().nullable(),
      note: z.string().nullable(),
    }),
  ),
  events: z.array(habitEventSchema),
});
export type HabitHistoryResponse = z.infer<typeof habitHistoryResponseSchema>;

/* ------------------------------------------------------------------ settings */

export const habitSettingsSchema = z.object({
  timeZone: z.string().nullable(),
  summaryEnabled: z.boolean(),
  summaryTime: clockTimeSchema.nullable(),
  quietStart: clockTimeSchema.nullable(),
  quietEnd: clockTimeSchema.nullable(),
  updatedAt: z.string().nullable(),
});
export type HabitSettings = z.infer<typeof habitSettingsSchema>;

export const habitSettingsUpdateSchema = z
  .object({
    timeZone: z.string().min(1).max(64).nullable(),
    summaryEnabled: z.boolean(),
    summaryTime: clockTimeSchema.nullable(),
    quietStart: clockTimeSchema.nullable(),
    quietEnd: clockTimeSchema.nullable(),
  })
  .partial()
  .strict();
export type HabitSettingsUpdate = z.input<typeof habitSettingsUpdateSchema>;

/* ------------------------------------------------------------------ synced settings */

/** Today page (habits + journal). Off by default; switched on in Settings > Today. */
export const todaySettings = {
  enabled: defineSetting('today.enabled', z.boolean(), false),
} as const;

/** Journal template and lookup (synced settings; no migration). */
export const journalSettings = {
  includeWeather: defineSetting('journal.includeWeather', z.boolean(), true),
  includeCalendar: defineSetting('journal.includeCalendar', z.boolean(), true),
  /** Optional question written under the heading of each new entry. */
  prompt: defineSetting('journal.prompt', z.string().max(300), ''),
  /** The `Journal` wiki page; null until the first entry creates it. */
  rootPageId: defineSetting('journal.rootPageId', z.uuid().nullable(), null),
  /**
   * True: journal entries are written only when Save (or ⌘S) is pressed; unsaved text stays on
   * this device and comes back when the entry is opened again. False: autosave like the wiki.
   */
  manualSave: defineSetting('journal.manualSave', z.boolean(), true),
} as const;
