import type {
  Habit,
  HabitDayEntry,
  HabitDayResponse,
  HabitEvent,
  HabitEventCreate,
  HabitEventPatch,
} from '@webfront/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isUnreachable } from '@/lib/api';
import { useOnline, useToast } from '@/ui';
import { habitsApi } from './api';

export type DayStatus = 'loading' | 'ready' | 'offline' | 'error';

export interface HabitDay {
  status: DayStatus;
  habits: Habit[];
  entries: Map<string, HabitDayEntry>;
  reload(): void;
  setValue(habit: Habit, value: number | null, note?: string | null): Promise<void>;
  increment(habit: Habit, by: number): Promise<void>;
  addEvent(habit: Habit, input: HabitEventCreate): Promise<void>;
  patchEvent(habit: Habit, eventId: string, patch: HabitEventPatch): Promise<void>;
  removeEvent(habit: Habit, eventId: string): Promise<void>;
  /** Show a habit that is not scheduled that day so it can be logged anyway. */
  showExtra(habit: Habit): void;
}

const emptyEntry = (h: Habit, date: string): HabitDayEntry => ({
  habitId: h.id,
  date,
  value: null,
  note: null,
  events: [],
  scheduled: false,
});

/**
 * One day's habits from the server. Changes show at once (optimistic) and are replaced by the
 * server's answer; on failure the day is reloaded and a toast explains. Offline: status
 * `offline` (habits are server-only by design).
 */
export function useHabitDay(date: string): HabitDay {
  const online = useOnline();
  const { toast } = useToast();
  const [status, setStatus] = useState<DayStatus>('loading');
  const [data, setData] = useState<HabitDayResponse | null>(null);
  const [extra, setExtra] = useState<Habit[]>([]);
  const [tick, setTick] = useState(0);
  const dateRef = useRef(date);
  dateRef.current = date;

  useEffect(() => {
    setExtra([]);
  }, [date]);

  useEffect(() => {
    if (!online) {
      setStatus('offline');
      return;
    }
    const ctrl = new AbortController();
    setStatus((s) => (s === 'ready' && data?.date === date ? 'ready' : 'loading'));
    habitsApi.day(date, ctrl.signal).then(
      (res) => {
        setData(res);
        setStatus('ready');
      },
      (err: unknown) => {
        if ((err as Error)?.name === 'AbortError') return;
        setStatus(isUnreachable(err) ? 'offline' : 'error');
      },
    );
    return () => ctrl.abort();
    // `data` is only read to keep the old day on screen while refreshing the same date.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, online, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);

  /** Replace (or add) one entry, only if the day has not changed meanwhile. */
  const put = useCallback((forDate: string, entry: HabitDayEntry) => {
    if (dateRef.current !== forDate) return;
    setData((d) => {
      if (!d || d.date !== forDate) return d;
      const i = d.entries.findIndex((e) => e.habitId === entry.habitId);
      const entries = [...d.entries];
      if (i >= 0) entries[i] = entry;
      else entries.push(entry);
      return { ...d, entries };
    });
  }, []);

  const current = useCallback(
    (h: Habit): HabitDayEntry =>
      data?.entries.find((e) => e.habitId === h.id) ?? emptyEntry(h, date),
    [data, date],
  );

  const run = useCallback(
    async <T>(optimistic: HabitDayEntry, request: () => Promise<T>, done: (r: T) => void) => {
      const forDate = date;
      put(forDate, optimistic);
      try {
        done(await request());
      } catch (err) {
        toast({
          title: isUnreachable(err) ? 'Not saved: no connection' : 'Not saved',
          description: err instanceof Error ? err.message : undefined,
          tone: 'error',
        });
        reload();
      }
    },
    [date, put, reload, toast],
  );

  const setValue = useCallback(
    (h: Habit, value: number | null, note?: string | null) => {
      const cur = current(h);
      const nextNote = note === undefined ? cur.note : note || null;
      return run(
        { ...cur, value: value === 0 && h.kind !== 'scale' ? null : value, note: nextNote },
        () => habitsApi.setValue(h.id, date, value, note),
        (entry) => put(date, entry),
      );
    },
    [current, date, put, run],
  );

  const increment = useCallback(
    (h: Habit, by: number) => {
      const cur = current(h);
      const next = Math.max(0, (cur.value ?? 0) + by);
      return run(
        { ...cur, value: next === 0 ? null : next },
        () => habitsApi.increment(h.id, date, by),
        (entry) => put(date, entry),
      );
    },
    [current, date, put, run],
  );

  const withEvents = (cur: HabitDayEntry, events: HabitEvent[]): HabitDayEntry => {
    const sorted = [...events].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
    return { ...cur, events: sorted, value: sorted.length > 0 ? sorted.length : null };
  };

  const addEvent = useCallback(
    (h: Habit, input: HabitEventCreate) =>
      run(
        current(h),
        () => habitsApi.addEvent(h.id, input),
        (ev) => {
          if (ev.date === date) {
            const cur = current(h);
            put(date, withEvents(cur, [...cur.events, ev]));
          }
        },
      ),
    [current, date, put, run],
  );

  const patchEvent = useCallback(
    (h: Habit, eventId: string, patch: HabitEventPatch) =>
      run(
        current(h),
        () => habitsApi.patchEvent(h.id, eventId, patch),
        (ev) => {
          const cur = current(h);
          const rest = cur.events.filter((e) => e.id !== eventId);
          put(date, withEvents(cur, ev.date === date ? [...rest, ev] : rest));
        },
      ),
    [current, date, put, run],
  );

  const removeEvent = useCallback(
    (h: Habit, eventId: string) => {
      const cur = current(h);
      return run(
        withEvents(
          cur,
          cur.events.filter((e) => e.id !== eventId),
        ),
        () => habitsApi.removeEvent(h.id, eventId),
        () => {},
      );
    },
    [current, run],
  );

  const showExtra = useCallback((h: Habit) => {
    setExtra((xs) => (xs.some((x) => x.id === h.id) ? xs : [...xs, h]));
  }, []);

  const habits = data && data.date === date ? data.habits : [];
  const shown = [...habits, ...extra.filter((x) => !habits.some((h) => h.id === x.id))];
  const entries = new Map<string, HabitDayEntry>();
  for (const h of shown) entries.set(h.id, current(h));

  return {
    status,
    habits: shown,
    entries,
    reload,
    setValue,
    increment,
    addEvent,
    patchEvent,
    removeEvent,
    showExtra,
  };
}
