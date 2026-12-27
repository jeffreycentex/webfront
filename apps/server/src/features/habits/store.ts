import { randomUUID } from 'node:crypto';
import {
  ALL_DAYS,
  dayBit,
  type ColourKey,
  type Habit,
  type HabitCreate,
  type HabitDayEntry,
  type HabitEvent,
  type HabitKind,
  type HabitPatch,
  type HabitSettings,
  type HabitSettingsUpdate,
  type TargetDirection,
} from '@webfront/shared';
import type { Db } from '../../db/database.js';

/**
 * Persistence for the habit tracker: plain SQLite tables (migration 070), not the synced
 * `records` table. Values and events are keyed by the owner's local date.
 */

interface HabitRow {
  id: string;
  name: string;
  description: string | null;
  colour: string | null;
  icon: string | null;
  position: number;
  kind: HabitKind;
  unit: string | null;
  target: number | null;
  target_direction: TargetDirection;
  scale_min: number;
  scale_max: number;
  scale_labels: string | null;
  event_value_label: string | null;
  event_value_min: number | null;
  event_value_max: number | null;
  days: number;
  start_date: string;
  reminder_enabled: number;
  reminder_time: string | null;
  reminder_message: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ValueRow {
  habit_id: string;
  date: string;
  value: number | null;
  note: string | null;
  updated_at: string;
}

export interface EventRow {
  id: string;
  habit_id: string;
  date: string;
  occurred_at: string;
  value: number | null;
  note: string | null;
  created_at: string;
  updated_at: string;
}

interface SettingsRow {
  time_zone: string | null;
  summary_enabled: number;
  summary_time: string | null;
  quiet_start: string | null;
  quiet_end: string | null;
  updated_at: string;
}

function parseLabels(raw: string | null): string[] | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) && v.every((s) => typeof s === 'string') ? v : null;
  } catch {
    return null;
  }
}

export function toHabit(r: HabitRow): Habit {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    colour: r.colour as ColourKey | null,
    icon: r.icon,
    position: r.position,
    kind: r.kind,
    unit: r.unit,
    target: r.target,
    targetDirection: r.target_direction,
    scaleMin: r.scale_min,
    scaleMax: r.scale_max,
    scaleLabels: parseLabels(r.scale_labels),
    eventValueLabel: r.event_value_label,
    eventValueMin: r.event_value_min,
    eventValueMax: r.event_value_max,
    days: r.days,
    startDate: r.start_date,
    reminderEnabled: r.reminder_enabled === 1,
    reminderTime: r.reminder_time,
    reminderMessage: r.reminder_message,
    archivedAt: r.archived_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function toEvent(r: EventRow): HabitEvent {
  return {
    id: r.id,
    habitId: r.habit_id,
    date: r.date,
    occurredAt: r.occurred_at,
    value: r.value,
    note: r.note,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/** Whether the habit counts on `date`: right weekday, on or after its start, not yet archived. */
export function isScheduled(h: Habit, date: string): boolean {
  if (date < h.startDate) return false;
  if (h.archivedAt && date > h.archivedAt.slice(0, 10)) return false;
  return (h.days & dayBit(date)) !== 0;
}

/** Column name for each editable field. */
const COLUMNS: Record<keyof HabitPatch, string> = {
  name: 'name',
  description: 'description',
  colour: 'colour',
  icon: 'icon',
  unit: 'unit',
  target: 'target',
  targetDirection: 'target_direction',
  scaleMin: 'scale_min',
  scaleMax: 'scale_max',
  scaleLabels: 'scale_labels',
  eventValueLabel: 'event_value_label',
  eventValueMin: 'event_value_min',
  eventValueMax: 'event_value_max',
  days: 'days',
  startDate: 'start_date',
  reminderEnabled: 'reminder_enabled',
  reminderTime: 'reminder_time',
  reminderMessage: 'reminder_message',
};

function columnValue(key: keyof HabitPatch, value: unknown): string | number | null {
  if (value === null || value === undefined) return null;
  if (key === 'scaleLabels') return JSON.stringify(value);
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value as string | number;
}

export class HabitStore {
  constructor(
    private readonly db: Db,
    private readonly now: () => number,
  ) {}

  private iso() {
    return new Date(this.now()).toISOString();
  }

  /* ---- habits ---- */

  list(): Habit[] {
    return this.db
      .all<HabitRow>('SELECT * FROM habits ORDER BY position, created_at, id')
      .map(toHabit);
  }

  get(id: string): Habit | undefined {
    const r = this.db.get<HabitRow>('SELECT * FROM habits WHERE id = ?', id);
    return r ? toHabit(r) : undefined;
  }

  /** `today` (client's local date) is the default start date. */
  create(input: HabitCreate & { name: string }, today: string): Habit {
    const id = randomUUID();
    const now = this.iso();
    const max = this.db.get<{ m: number | null }>('SELECT MAX(position) AS m FROM habits');
    this.db.run(
      `INSERT INTO habits (id, name, kind, position, days, start_date, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      input.name,
      input.kind,
      (max?.m ?? -1) + 1,
      ALL_DAYS,
      today,
      now,
      now,
    );
    const { name: _n, kind: _k, ...rest } = input;
    if (Object.keys(rest).length > 0) this.patch(id, rest as HabitPatch);
    return this.get(id)!;
  }

  patch(id: string, patch: HabitPatch): Habit | undefined {
    const sets: string[] = [];
    const params: (string | number | null)[] = [];
    for (const [key, value] of Object.entries(patch) as [keyof HabitPatch, unknown][]) {
      if (value === undefined) continue;
      sets.push(`${COLUMNS[key]} = ?`);
      params.push(columnValue(key, value));
    }
    if (sets.length > 0) {
      sets.push('updated_at = ?');
      params.push(this.iso());
      this.db.run(`UPDATE habits SET ${sets.join(', ')} WHERE id = ?`, ...params, id);
    }
    return this.get(id);
  }

  setArchived(id: string, archived: boolean): Habit | undefined {
    const now = this.iso();
    this.db.run(
      'UPDATE habits SET archived_at = ?, updated_at = ? WHERE id = ?',
      archived ? now : null,
      now,
      id,
    );
    return this.get(id);
  }

  /** Hard delete; values, events and reminder log rows go with it (ON DELETE CASCADE). */
  remove(id: string): boolean {
    return this.db.run('DELETE FROM habits WHERE id = ?', id).changes > 0;
  }

  /** Put `ids` first, in that order; habits not listed keep their relative order after them. */
  reorder(ids: string[]): void {
    const all = this.list().map((h) => h.id);
    const known = new Set(all);
    const first = [...new Set(ids)].filter((id) => known.has(id));
    const listed = new Set(first);
    const order = [...first, ...all.filter((id) => !listed.has(id))];
    this.db.transaction(() => {
      order.forEach((id, i) => this.db.run('UPDATE habits SET position = ? WHERE id = ?', i, id));
    });
  }

  /* ---- values ---- */

  value(habitId: string, date: string): ValueRow | undefined {
    return this.db.get<ValueRow>(
      'SELECT * FROM habit_values WHERE habit_id = ? AND date = ?',
      habitId,
      date,
    );
  }

  /**
   * Set a day's value and/or note. `note === undefined` keeps the current note. A row with no
   * value (null, or 0 unless `keepZero`) and no note is deleted: no row means not done.
   */
  setValue(
    habitId: string,
    date: string,
    value: number | null,
    note?: string | null,
    /** Scales: 0 can be a real answer, so only null clears. */
    keepZero = false,
  ): void {
    const current = this.value(habitId, date);
    const nextNote = note === undefined ? (current?.note ?? null) : note;
    const empty = (value === null || (value === 0 && !keepZero)) && !nextNote;
    if (empty) {
      this.db.run('DELETE FROM habit_values WHERE habit_id = ? AND date = ?', habitId, date);
      return;
    }
    this.db.run(
      `INSERT INTO habit_values (habit_id, date, value, note, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (habit_id, date) DO UPDATE SET value = excluded.value, note = excluded.note,
         updated_at = excluded.updated_at`,
      habitId,
      date,
      value,
      nextNote,
      this.iso(),
    );
  }

  /** Add `by` to the day's value (never below 0), in one transaction. Returns the new value. */
  increment(habitId: string, date: string, by: number, max: number): number {
    return this.db.transaction(() => {
      const current = this.value(habitId, date);
      const next = Math.min(max, Math.max(0, (current?.value ?? 0) + by));
      this.setValue(habitId, date, next);
      return next;
    });
  }

  valuesBetween(from: string, to: string, habitId?: string): ValueRow[] {
    return habitId
      ? this.db.all<ValueRow>(
          'SELECT * FROM habit_values WHERE habit_id = ? AND date BETWEEN ? AND ? ORDER BY date',
          habitId,
          from,
          to,
        )
      : this.db.all<ValueRow>(
          'SELECT * FROM habit_values WHERE date BETWEEN ? AND ? ORDER BY date',
          from,
          to,
        );
  }

  /* ---- events ---- */

  event(habitId: string, id: string): EventRow | undefined {
    return this.db.get<EventRow>(
      'SELECT * FROM habit_events WHERE id = ? AND habit_id = ?',
      id,
      habitId,
    );
  }

  addEvent(
    habitId: string,
    input: { date: string; occurredAt: string; value: number | null; note: string | null },
  ): EventRow {
    const now = this.iso();
    const row: EventRow = {
      id: randomUUID(),
      habit_id: habitId,
      date: input.date,
      occurred_at: input.occurredAt,
      value: input.value,
      note: input.note,
      created_at: now,
      updated_at: now,
    };
    this.db.run(
      `INSERT INTO habit_events (id, habit_id, date, occurred_at, value, note, created_at, updated_at)
       VALUES (@id, @habit_id, @date, @occurred_at, @value, @note, @created_at, @updated_at)`,
      { ...row },
    );
    return row;
  }

  updateEvent(row: EventRow): EventRow {
    const next = { ...row, updated_at: this.iso() };
    this.db.run(
      `UPDATE habit_events SET date = @date, occurred_at = @occurred_at, value = @value,
         note = @note, updated_at = @updated_at WHERE id = @id`,
      { ...next },
    );
    return next;
  }

  removeEvent(habitId: string, id: string): boolean {
    return (
      this.db.run('DELETE FROM habit_events WHERE id = ? AND habit_id = ?', id, habitId).changes > 0
    );
  }

  eventsBetween(from: string, to: string, habitId?: string): EventRow[] {
    return habitId
      ? this.db.all<EventRow>(
          `SELECT * FROM habit_events WHERE habit_id = ? AND date BETWEEN ? AND ?
           ORDER BY date, occurred_at, created_at`,
          habitId,
          from,
          to,
        )
      : this.db.all<EventRow>(
          `SELECT * FROM habit_events WHERE date BETWEEN ? AND ?
           ORDER BY date, occurred_at, created_at`,
          from,
          to,
        );
  }

  /* ---- one day ---- */

  /** The day's entry for one habit. */
  entry(h: Habit, date: string): HabitDayEntry {
    if (h.kind === 'event') {
      const events = this.eventsBetween(date, date, h.id).map(toEvent);
      return {
        habitId: h.id,
        date,
        value: events.length > 0 ? events.length : null,
        note: null,
        events,
        scheduled: isScheduled(h, date),
      };
    }
    const v = this.value(h.id, date);
    return {
      habitId: h.id,
      date,
      value: v?.value ?? null,
      note: v?.note ?? null,
      events: [],
      scheduled: isScheduled(h, date),
    };
  }

  /** Habits for a day: scheduled ones plus any with data that day, in the owner's order. */
  day(date: string): { habits: Habit[]; entries: HabitDayEntry[] } {
    const habits: Habit[] = [];
    const entries: HabitDayEntry[] = [];
    for (const h of this.list()) {
      const e = this.entry(h, date);
      const hasData = e.value !== null || e.note !== null;
      if (e.scheduled || hasData) {
        habits.push(h);
        entries.push(e);
      }
    }
    return { habits, entries };
  }

  /* ---- settings ---- */

  settings(): HabitSettings {
    const r = this.db.get<SettingsRow>('SELECT * FROM habit_settings WHERE id = 1');
    return {
      timeZone: r?.time_zone ?? null,
      summaryEnabled: r?.summary_enabled === 1,
      summaryTime: r?.summary_time ?? null,
      quietStart: r?.quiet_start ?? null,
      quietEnd: r?.quiet_end ?? null,
      updatedAt: r?.updated_at ?? null,
    };
  }

  updateSettings(u: HabitSettingsUpdate): HabitSettings {
    const merged = { ...this.settings(), ...u };
    this.db.run(
      `INSERT INTO habit_settings (id, time_zone, summary_enabled, summary_time, quiet_start, quiet_end, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET time_zone = excluded.time_zone,
         summary_enabled = excluded.summary_enabled, summary_time = excluded.summary_time,
         quiet_start = excluded.quiet_start, quiet_end = excluded.quiet_end,
         updated_at = excluded.updated_at`,
      merged.timeZone,
      merged.summaryEnabled ? 1 : 0,
      merged.summaryTime,
      merged.quietStart,
      merged.quietEnd,
      this.iso(),
    );
    return this.settings();
  }
}
