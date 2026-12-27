import {
  HABITS_API,
  habitDayEntrySchema,
  habitDayResponseSchema,
  habitEventSchema,
  habitHistoryResponseSchema,
  habitListResponseSchema,
  habitSchema,
  habitSettingsSchema,
  habitTrendsResponseSchema,
  okResponseSchema,
  type HabitCreate,
  type HabitEventCreate,
  type HabitEventPatch,
  type HabitPatch,
  type HabitSettingsUpdate,
  type TrendBucket,
} from '@webfront/shared';
import { apiFetch } from '@/lib/api';

/** Habit tracker calls. Server-only data: nothing here is stored on the device. */

const opt = (signal?: AbortSignal) => (signal ? { signal } : {});

export const habitsApi = {
  list: (signal?: AbortSignal) =>
    apiFetch(HABITS_API, { schema: habitListResponseSchema, ...opt(signal) }).then((r) => r.habits),
  create: (body: HabitCreate) =>
    apiFetch(HABITS_API, { method: 'POST', body, schema: habitSchema }),
  patch: (id: string, body: HabitPatch) =>
    apiFetch(`${HABITS_API}/${id}`, { method: 'PATCH', body, schema: habitSchema }),
  archive: (id: string) =>
    apiFetch(`${HABITS_API}/${id}/archive`, { method: 'POST', schema: habitSchema }),
  restore: (id: string) =>
    apiFetch(`${HABITS_API}/${id}/restore`, { method: 'POST', schema: habitSchema }),
  remove: (id: string) =>
    apiFetch(`${HABITS_API}/${id}`, { method: 'DELETE', schema: okResponseSchema }),
  reorder: (ids: string[]) =>
    apiFetch(`${HABITS_API}/order`, {
      method: 'PUT',
      body: { ids },
      schema: habitListResponseSchema,
    }).then((r) => r.habits),

  day: (date: string, signal?: AbortSignal) =>
    apiFetch(`${HABITS_API}/day/${date}`, { schema: habitDayResponseSchema, ...opt(signal) }),
  setValue: (id: string, date: string, value: number | null, note?: string | null) =>
    apiFetch(`${HABITS_API}/${id}/values/${date}`, {
      method: 'PUT',
      body: note === undefined ? { value } : { value, note },
      schema: habitDayEntrySchema,
    }),
  increment: (id: string, date: string, by: number) =>
    apiFetch(`${HABITS_API}/${id}/values/${date}/increment`, {
      method: 'POST',
      body: { by },
      schema: habitDayEntrySchema,
    }),
  addEvent: (id: string, body: HabitEventCreate) =>
    apiFetch(`${HABITS_API}/${id}/events`, { method: 'POST', body, schema: habitEventSchema }),
  patchEvent: (id: string, eventId: string, body: HabitEventPatch) =>
    apiFetch(`${HABITS_API}/${id}/events/${eventId}`, {
      method: 'PATCH',
      body,
      schema: habitEventSchema,
    }),
  removeEvent: (id: string, eventId: string) =>
    apiFetch(`${HABITS_API}/${id}/events/${eventId}`, {
      method: 'DELETE',
      schema: okResponseSchema,
    }),

  trends: (
    q: { from: string; to: string; bucket: TrendBucket; habitId?: string },
    signal?: AbortSignal,
  ) => {
    const p = new URLSearchParams({ from: q.from, to: q.to, bucket: q.bucket });
    if (q.habitId) p.set('habitId', q.habitId);
    return apiFetch(`${HABITS_API}/trends?${p}`, {
      schema: habitTrendsResponseSchema,
      ...opt(signal),
    });
  },
  history: (from: string, to: string) =>
    apiFetch(`${HABITS_API}/history?${new URLSearchParams({ from, to })}`, {
      schema: habitHistoryResponseSchema,
    }),

  settings: (signal?: AbortSignal) =>
    apiFetch(`${HABITS_API}/settings`, { schema: habitSettingsSchema, ...opt(signal) }),
  saveSettings: (body: HabitSettingsUpdate) =>
    apiFetch(`${HABITS_API}/settings`, { method: 'PUT', body, schema: habitSettingsSchema }),
};
