// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import type { Habit, HabitDayEntry, HabitDayResponse } from '@webfront/shared';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, isDate, longDate, timeOf, withOffset } from './dates';
import { daysLabel } from './HabitForm';
import { HabitsBlock } from './HabitsBlock';
import { buildTemplate, weatherLine } from './template';
import { rangeOf, shiftRange } from './TrendsPage';
import { useHabitDay } from './useHabitDay';

/* ------------------------------------------------------------------ pure helpers */

describe('dates', () => {
  it('validates real dates and steps across months', () => {
    expect(isDate('2026-12-26')).toBe(true);
    expect(isDate('2026-02-30')).toBe(false);
    expect(isDate('26-12-2026')).toBe(false);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('writes event times with the device offset and reads the wall-clock time back', () => {
    const iso = withOffset('2026-12-26', '08:15');
    expect(iso).toMatch(/^2026-12-26T08:15:00[+-]\d{2}:\d{2}$/);
    expect(timeOf(iso)).toBe('08:15');
    // The offset is the device's own at that moment.
    const off = -new Date(2026, 11, 26, 8, 15).getTimezoneOffset();
    const sign = off >= 0 ? '+' : '-';
    const hh = String(Math.floor(Math.abs(off) / 60)).padStart(2, '0');
    expect(iso.endsWith(`${sign}${hh}:${String(Math.abs(off) % 60).padStart(2, '0')}`)).toBe(true);
  });

  it('labels the date in full', () => {
    expect(longDate('2026-12-26', 'en-US')).toBe('Saturday, December 26, 2026');
  });
});

describe('schedule labels', () => {
  it('names common schedules', () => {
    expect(daysLabel(127)).toBe('Every day');
    expect(daysLabel(31)).toBe('Weekdays');
    expect(daysLabel(96)).toBe('Weekends');
    expect(daysLabel(1 | 4 | 16)).toBe('Mon, Wed, Fri');
  });
});

describe('trend ranges', () => {
  it('weeks start on Monday; months and years cover the whole period', () => {
    expect(rangeOf('week', '2026-12-27')).toEqual({
      kind: 'week',
      from: '2026-12-21',
      to: '2026-12-27',
    });
    expect(rangeOf('month', '2026-02-10')).toEqual({
      kind: 'month',
      from: '2026-02-01',
      to: '2026-02-28',
    });
    expect(rangeOf('year', '2026-06-01')).toMatchObject({ from: '2026-01-01', to: '2026-12-31' });
  });

  it('steps backwards and forwards', () => {
    expect(shiftRange(rangeOf('month', '2026-12-01'), 1).from).toBe('2027-01-01');
    expect(shiftRange(rangeOf('week', '2026-12-21'), -1).from).toBe('2026-12-14');
    expect(shiftRange(rangeOf('year', '2026-12-21'), -1).from).toBe('2025-01-01');
  });
});

describe('journal template', () => {
  it('has the date, weather, calendar and prompt, in that order', () => {
    const text = buildTemplate({
      date: '2026-12-26',
      locale: 'en-US',
      weather: {
        day: { date: '2026-12-26', code: 0, max: 68.4, min: 45, precipitation: 10 },
        unit: 'fahrenheit',
        place: 'Austin',
      },
      events: [],
      prompt: 'What went well?',
    });
    expect(text.split('\n')[0]).toBe('# Saturday, December 26, 2026');
    expect(text).toContain('**Weather** (Austin): Clear, high 68°F, low 45°F, 10% chance of rain');
    expect(text).not.toContain('**Calendar**');
    expect(text).toContain('*What went well?*');
  });

  it('leaves out rain at 0% and missing temperatures', () => {
    expect(
      weatherLine({
        day: { date: '2026-12-26', code: 3, max: null, min: 2, precipitation: 0 },
        unit: 'celsius',
        place: 'Oslo',
      }),
    ).toBe('**Weather** (Oslo): Overcast, low 2°C');
  });

  it('lists calendar events and escapes Markdown in titles', () => {
    const event = {
      id: 'e1',
      title: 'Dentist *2* [[x]]',
      allDay: true,
      start: '2026-12-26',
      end: '2026-12-27',
    };
    const text = buildTemplate({
      date: '2026-12-26',
      weather: null,
      events: [
        {
          event: event as never,
          span: { allDay: true, startDay: '2026-12-26', lastDay: '2026-12-26' } as never,
          day: '2026-12-26',
          isFirstDay: true,
          isLastDay: true,
          dayNumber: 1,
          dayCount: 1,
        },
      ],
      prompt: '',
    });
    expect(text).toContain('**Calendar**');
    expect(text).toContain('- All day: Dentist \\*2\\* \\[\\[x\\]\\]');
  });
});

/* ------------------------------------------------------------------ habits block */

const habit = (over: Partial<Habit>): Habit => ({
  id: crypto.randomUUID(),
  name: 'Habit',
  description: null,
  colour: null,
  icon: null,
  position: 0,
  kind: 'check',
  unit: null,
  target: null,
  targetDirection: 'at_least',
  scaleMin: 1,
  scaleMax: 5,
  scaleLabels: null,
  eventValueLabel: null,
  eventValueMin: null,
  eventValueMax: null,
  days: 127,
  startDate: '2026-01-01',
  reminderEnabled: false,
  reminderTime: null,
  reminderMessage: null,
  archivedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...over,
});

const DATE = '2026-12-26';
const teeth = habit({ name: 'Brush teeth' });
const water = habit({ name: 'Water', kind: 'number', unit: 'cups', target: 8 });
const mood = habit({
  name: 'Mood',
  kind: 'scale',
  scaleLabels: ['Awful', 'Poor', 'OK', 'Good', 'Great'],
});
const bm = habit({ name: 'Bowel movement', kind: 'event' });

const entry = (h: Habit, over: Partial<HabitDayEntry> = {}): HabitDayEntry => ({
  habitId: h.id,
  date: DATE,
  value: null,
  note: null,
  events: [],
  scheduled: true,
  ...over,
});

type Call = { method: string; path: string; body: unknown };
let calls: Call[] = [];
let day: HabitDayResponse;

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => value });
}

beforeEach(() => {
  calls = [];
  setOnline(true);
  day = {
    date: DATE,
    habits: [teeth, water, mood, bm],
    entries: [entry(teeth), entry(water, { value: 3 }), entry(mood), entry(bm)],
  };
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = {
      method: init?.method ?? 'GET',
      path: String(input),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    const m = /\/api\/habits\/([^/]+)\/values\/([^/]+)(\/increment)?$/.exec(call.path);
    if (call.path === `/api/habits/day/${DATE}`) return json(day);
    if (m) {
      const h = day.habits.find((x) => x.id === m[1])!;
      const cur = day.entries.find((e) => e.habitId === h.id)!;
      const b = call.body as { value?: number | null; by?: number };
      const value = m[3] ? Math.max(0, (cur.value ?? 0) + b.by!) : (b.value ?? null);
      return json(entry(h, { value: value === 0 ? null : value }));
    }
    if (call.path === `/api/habits/${bm.id}/events`) {
      const b = call.body as { date: string; occurredAt: string };
      return json(
        {
          id: crypto.randomUUID(),
          habitId: bm.id,
          date: b.date,
          occurredAt: b.occurredAt,
          value: null,
          note: null,
          createdAt: 'x',
          updatedAt: 'x',
        },
        201,
      );
    }
    return json({ error: { code: 'not_found', message: 'nope' } }, 404);
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Harness() {
  const d = useHabitDay(DATE);
  return <HabitsBlock date={DATE} day={d} allHabits={day.habits} />;
}

const renderBlock = () =>
  render(
    <MemoryRouter>
      <Harness />
    </MemoryRouter>,
  );

const row = (name: string) => screen.getByText(name).closest('li')!;

describe('HabitsBlock', () => {
  it('shows each kind with its control and the current values', async () => {
    renderBlock();
    expect(await screen.findByRole('checkbox', { name: 'Brush teeth' })).not.toBeChecked();
    expect(screen.getByLabelText('Water')).toHaveValue('3');
    expect(within(row('Water')).getByText('/ 8')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '4: Good' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(
      within(row('Bowel movement')).getByRole('button', { name: /Add event/ }),
    ).toBeInTheDocument();
  });

  it('ticking a checkbox saves 1 for the day', async () => {
    const user = userEvent.setup();
    renderBlock();
    await user.click(await screen.findByRole('checkbox', { name: 'Brush teeth' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'PUT',
        path: `/api/habits/${teeth.id}/values/${DATE}`,
        body: { value: 1 },
      }),
    );
    expect(screen.getByRole('checkbox', { name: 'Brush teeth' })).toBeChecked();
  });

  it('+ and − count on the server, and the field shows the result', async () => {
    const user = userEvent.setup();
    renderBlock();
    await user.click(await screen.findByRole('button', { name: 'One more Water' }));
    await waitFor(() => expect(screen.getByLabelText('Water')).toHaveValue('4'));
    expect(calls.at(-1)).toMatchObject({
      method: 'POST',
      path: `/api/habits/${water.id}/values/${DATE}/increment`,
      body: { by: 1 },
    });
  });

  it('typing a number saves it on blur', async () => {
    renderBlock();
    const input = await screen.findByLabelText('Water');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '7' } });
    fireEvent.blur(input);
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'PUT',
        path: `/api/habits/${water.id}/values/${DATE}`,
        body: { value: 7 },
      }),
    );
  });

  it('a scale step is chosen, and clicking it again clears it', async () => {
    const user = userEvent.setup();
    renderBlock();
    const good = await screen.findByRole('button', { name: '4: Good' });
    await user.click(good);
    await waitFor(() => expect(good).toHaveAttribute('aria-pressed', 'true'));
    await user.click(good);
    await waitFor(() => expect(good).toHaveAttribute('aria-pressed', 'false'));
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.body)).toEqual([
      { value: 4 },
      { value: null },
    ]);
  });

  it('adds an event with a time and lists it', async () => {
    const user = userEvent.setup();
    renderBlock();
    await user.click(await screen.findByRole('button', { name: /Add event/ }));
    const time = screen.getByLabelText('Time');
    fireEvent.change(time, { target: { value: '08:15' } });
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() =>
      expect(
        within(row('Bowel movement')).getByLabelText('Bowel movement count'),
      ).toHaveTextContent('1'),
    );
    const post = calls.find((c) => c.path === `/api/habits/${bm.id}/events`)!;
    expect(post.body).toMatchObject({ date: DATE, value: null, note: null });
    expect((post.body as { occurredAt: string }).occurredAt).toMatch(/^2026-12-26T08:15:00/);
  });

  it('offline: says habits need a connection and makes no requests', async () => {
    setOnline(false);
    renderBlock();
    expect(await screen.findByText('Habits need a connection')).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it('a failed save is rolled back by reloading the day', async () => {
    const user = userEvent.setup();
    renderBlock();
    const box = await screen.findByRole('checkbox', { name: 'Brush teeth' });
    const ok = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === 'PUT'
        ? new Response(JSON.stringify({ error: { code: 'internal_error', message: 'boom' } }), {
            status: 500,
            headers: { 'content-type': 'application/json' },
          })
        : ok(input, init),
    );
    await user.click(box);
    await waitFor(() =>
      expect(screen.getByRole('checkbox', { name: 'Brush teeth' })).not.toBeChecked(),
    );
  });
});
