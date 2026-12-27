import {
  HABITS_API,
  MAX_HABIT_VALUE,
  MAX_TREND_DAYS,
  habitCreateSchema,
  habitDateSchema,
  habitEventCreateSchema,
  habitEventPatchSchema,
  habitIncrementSchema,
  habitOrderSchema,
  habitPatchSchema,
  habitRangeQuerySchema,
  habitSettingsUpdateSchema,
  habitTrendsQuerySchema,
  habitValueSetSchema,
  type Habit,
  type HabitDayEntry,
  type HabitDayResponse,
  type HabitHistoryResponse,
  type HabitListResponse,
  type HabitPatch,
  type HabitTrendsResponse,
  type OkResponse,
} from '@webfront/shared';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { App, AppContext, AppEnv } from '../../context.js';
import { AppError, badRequest, notFound } from '../../http/errors.js';
import { parseJson, parseParams, parseQuery } from '../../http/validate.js';
import { HabitStore, toEvent } from './store.js';
import { dateIn, daysBetween, habitTrend } from './trends.js';

/**
 * Feature: habits — the habit tracker behind the Today page. Server-only: plain tables
 * (migration 070), nothing synced, so nothing is stored on the owner's devices. Every route
 * needs a session; the global auth middleware already applies Origin, CSRF and fetch-metadata
 * checks. See docs/PLAN-2026-12-journal-habits.md and packages/shared/src/api/habits.ts.
 *
 * Reminders are not sent yet: the settings (time zone, summary, quiet hours) and per-habit
 * reminder fields are stored so that adding them later needs no migration.
 */

const MAX_BODY_BYTES = 16 * 1024;

const idParams = z.object({ id: z.uuid() });
const dayParams = z.object({ date: habitDateSchema });
const valueParams = z.object({ id: z.uuid(), date: habitDateSchema });
const eventParams = z.object({ id: z.uuid(), eventId: z.uuid() });

const wrongKind = (message: string) => new AppError(409, 'wrong_kind', message);

function validTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Rules that span fields, checked on the merged habit (a patch may change one side only). */
function checkHabit(h: Habit): void {
  if (h.scaleMin >= h.scaleMax) throw badRequest('The scale maximum must be above its minimum');
  if (h.scaleLabels && h.scaleLabels.length !== h.scaleMax - h.scaleMin + 1) {
    throw badRequest('Give one scale label per step, or none');
  }
  if (h.eventValueMin !== null && h.eventValueMax !== null && h.eventValueMin >= h.eventValueMax) {
    throw badRequest('The event value maximum must be above its minimum');
  }
  if (h.reminderEnabled && !h.reminderTime) throw badRequest('A reminder needs a time');
}

/** The value a habit of this kind may store, or a 400. */
function checkValue(h: Habit, value: number | null): void {
  if (value === null) return;
  if (h.kind === 'check' && value !== 0 && value !== 1) {
    throw badRequest('A checkbox habit takes 1 (done) or 0 / null (not done)');
  }
  if (
    h.kind === 'scale' &&
    (!Number.isInteger(value) || value < h.scaleMin || value > h.scaleMax)
  ) {
    throw badRequest(`Pick a whole number from ${h.scaleMin} to ${h.scaleMax}`);
  }
}

function checkEventValue(h: Habit, value: number | null | undefined): void {
  if (value === null || value === undefined) return;
  if (h.eventValueMin !== null && value < h.eventValueMin) {
    throw badRequest(`The value must be at least ${h.eventValueMin}`);
  }
  if (h.eventValueMax !== null && value > h.eventValueMax) {
    throw badRequest(`The value must be at most ${h.eventValueMax}`);
  }
}

function checkRange(from: string, to: string): void {
  if (daysBetween(from, to) > MAX_TREND_DAYS) {
    throw badRequest(`A range may cover at most ${MAX_TREND_DAYS} days`);
  }
}

export interface HabitsFeatureOptions {
  now?: () => number;
}

export function createHabitsFeature(options: HabitsFeatureOptions = {}) {
  return (app: App, ctx: AppContext): void => {
    const now = options.now ?? Date.now;
    const store = new HabitStore(ctx.db, now);
    const log = ctx.logger.child({ feature: 'habits' });

    const habitOr404 = (id: string): Habit => {
      const h = store.get(id);
      if (!h) throw notFound('No such habit');
      return h;
    };

    const r = new Hono<AppEnv>();
    r.use(
      '*',
      ctx.requireAuth,
      bodyLimit({
        maxSize: MAX_BODY_BYTES,
        onError: () => {
          throw new AppError(413, 'payload_too_large', 'Request body too large');
        },
      }),
    );

    /* ---- settings (registered before /:id so the path is not read as an id) ---- */

    r.get('/settings', (c) => c.json(store.settings()));

    r.put('/settings', async (c) => {
      const body = await parseJson(c, habitSettingsUpdateSchema);
      if (body.timeZone && !validTimeZone(body.timeZone)) throw badRequest('Unknown time zone');
      return c.json(store.updateSettings(body));
    });

    /* ---- definitions ---- */

    const list = (): HabitListResponse => ({ habits: store.list() });

    r.get('/', (c) => c.json(list()));

    r.post('/', async (c) => {
      const body = await parseJson(c, habitCreateSchema);
      const today = dateIn(now(), store.settings().timeZone);
      const habit = ctx.db.transaction(() => {
        const h = store.create(body, today);
        checkHabit(h);
        return h;
      });
      log.info('habit created', { habitId: habit.id, kind: habit.kind });
      return c.json(habit, 201);
    });

    r.put('/order', async (c) => {
      const { ids } = await parseJson(c, habitOrderSchema);
      store.reorder(ids);
      return c.json(list());
    });

    r.patch('/:id', async (c) => {
      const { id } = parseParams(c, idParams);
      habitOr404(id);
      const body: HabitPatch = await parseJson(c, habitPatchSchema);
      const habit = ctx.db.transaction(() => {
        const h = store.patch(id, body)!;
        checkHabit(h);
        return h;
      });
      return c.json(habit);
    });

    r.post('/:id/archive', (c) => {
      const { id } = parseParams(c, idParams);
      habitOr404(id);
      return c.json(store.setArchived(id, true));
    });

    r.post('/:id/restore', (c) => {
      const { id } = parseParams(c, idParams);
      habitOr404(id);
      return c.json(store.setArchived(id, false));
    });

    r.delete('/:id', (c) => {
      const { id } = parseParams(c, idParams);
      if (!store.remove(id)) throw notFound('No such habit');
      log.info('habit deleted', { habitId: id });
      return c.json<OkResponse>({ ok: true });
    });

    /* ---- one day ---- */

    r.get('/day/:date', (c) => {
      const { date } = parseParams(c, dayParams);
      return c.json<HabitDayResponse>({ date, ...store.day(date) });
    });

    r.put('/:id/values/:date', async (c) => {
      const { id, date } = parseParams(c, valueParams);
      const h = habitOr404(id);
      if (h.kind === 'event') throw wrongKind('Event habits are logged with events, not values');
      const body = await parseJson(c, habitValueSetSchema);
      checkValue(h, body.value);
      store.setValue(id, date, body.value, body.note, h.kind === 'scale');
      return c.json<HabitDayEntry>(store.entry(h, date));
    });

    r.post('/:id/values/:date/increment', async (c) => {
      const { id, date } = parseParams(c, valueParams);
      const h = habitOr404(id);
      if (h.kind !== 'number') throw wrongKind('Only number habits can be counted up or down');
      const { by } = await parseJson(c, habitIncrementSchema);
      store.increment(id, date, by, MAX_HABIT_VALUE);
      return c.json<HabitDayEntry>(store.entry(h, date));
    });

    /* ---- events ---- */

    r.post('/:id/events', async (c) => {
      const { id } = parseParams(c, idParams);
      const h = habitOr404(id);
      if (h.kind !== 'event') throw wrongKind('Only event habits take events');
      const body = await parseJson(c, habitEventCreateSchema);
      checkEventValue(h, body.value);
      const row = store.addEvent(id, {
        date: body.date,
        occurredAt: body.occurredAt,
        value: body.value ?? null,
        note: body.note ?? null,
      });
      return c.json(toEvent(row), 201);
    });

    r.patch('/:id/events/:eventId', async (c) => {
      const { id, eventId } = parseParams(c, eventParams);
      const h = habitOr404(id);
      const row = store.event(id, eventId);
      if (!row) throw notFound('No such event');
      const body = await parseJson(c, habitEventPatchSchema);
      checkEventValue(h, body.value);
      const next = store.updateEvent({
        ...row,
        ...(body.date !== undefined ? { date: body.date } : {}),
        ...(body.occurredAt !== undefined ? { occurred_at: body.occurredAt } : {}),
        ...(body.value !== undefined ? { value: body.value } : {}),
        ...(body.note !== undefined ? { note: body.note } : {}),
      });
      return c.json(toEvent(next));
    });

    r.delete('/:id/events/:eventId', (c) => {
      const { id, eventId } = parseParams(c, eventParams);
      habitOr404(id);
      if (!store.removeEvent(id, eventId)) throw notFound('No such event');
      return c.json<OkResponse>({ ok: true });
    });

    /* ---- trends and history ---- */

    r.get('/trends', (c) => {
      const q = parseQuery(c, habitTrendsQuerySchema);
      checkRange(q.from, q.to);
      const habits = q.habitId ? [habitOr404(q.habitId)] : store.list();
      const values = store.valuesBetween(q.from, q.to, q.habitId);
      const events = store.eventsBetween(q.from, q.to, q.habitId);
      const today = dateIn(now(), store.settings().timeZone);
      const trends = habits.map((h) =>
        habitTrend(
          h,
          q.from,
          q.to,
          q.bucket,
          values.filter((v) => v.habit_id === h.id),
          events.filter((e) => e.habit_id === h.id),
          today,
        ),
      );
      return c.json<HabitTrendsResponse>({
        from: q.from,
        to: q.to,
        bucket: q.bucket,
        habits,
        trends,
      });
    });

    r.get('/history', (c) => {
      const q = parseQuery(c, habitRangeQuerySchema);
      checkRange(q.from, q.to);
      return c.json<HabitHistoryResponse>({
        from: q.from,
        to: q.to,
        habits: store.list(),
        values: store.valuesBetween(q.from, q.to).map((v) => ({
          habitId: v.habit_id,
          date: v.date,
          value: v.value,
          note: v.note,
        })),
        events: store.eventsBetween(q.from, q.to).map(toEvent),
      });
    });

    app.route(HABITS_API, r);
  };
}

export const register = createHabitsFeature();
