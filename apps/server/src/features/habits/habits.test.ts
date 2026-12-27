/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest';
import { createTestApp } from '../../../test/helpers.js';
import { createHabitsFeature } from './index.js';
import { addDays, bucketKey, daysBetween, localMinutes } from './trends.js';

const NOW = Date.parse('2026-12-26T15:00:00Z');

async function setup(signedIn = true) {
  const { app, ctx } = await createTestApp({
    signedIn,
    features: [{ name: 'habits', register: createHabitsFeature({ now: () => NOW }) }],
  });
  const call = async (method: string, path: string, body?: unknown) => {
    const init: RequestInit = { method };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers = { 'content-type': 'application/json' };
    }
    const res = await app.request(`/api/habits${path}`, init);
    const text = await res.text();
    return { status: res.status, body: text ? (JSON.parse(text) as any) : undefined };
  };
  const create = async (body: Record<string, unknown>) => {
    const r = await call('POST', '', { startDate: '2026-12-01', ...body });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body as { id: string };
  };
  return { app, ctx, call, create };
}

describe('habits: auth', () => {
  it('needs a session for every route', async () => {
    const { call } = await setup(false);
    expect((await call('GET', '')).status).toBe(401);
    expect((await call('GET', '/day/2026-12-26')).status).toBe(401);
    expect((await call('POST', '', { name: 'x', kind: 'check' })).status).toBe(401);
  });
});

describe('habits: definitions', () => {
  it('creates, lists in order, reorders, patches', async () => {
    const { call, create } = await setup();
    const a = await create({ name: 'Brush teeth', kind: 'check' });
    const b = await create({ name: 'Water', kind: 'number', unit: 'cups', target: 8 });
    const list = await call('GET', '');
    expect(list.body.habits.map((h: any) => h.name)).toEqual(['Brush teeth', 'Water']);
    expect(list.body.habits[1]).toMatchObject({
      kind: 'number',
      unit: 'cups',
      target: 8,
      targetDirection: 'at_least',
      days: 127,
      startDate: '2026-12-01',
      reminderEnabled: false,
      archivedAt: null,
    });

    const reordered = await call('PUT', '/order', { ids: [b.id, a.id] });
    expect(reordered.body.habits.map((h: any) => h.id)).toEqual([b.id, a.id]);

    const patched = await call('PATCH', `/${a.id}`, { name: 'Teeth', description: '' });
    expect(patched.body).toMatchObject({ name: 'Teeth', description: null });
  });

  it('defaults the start date to today in the saved time zone', async () => {
    const { call } = await setup();
    // 15:00 UTC on the 26th is already 04:00 on the 27th in Auckland.
    await call('PUT', '/settings', { timeZone: 'Pacific/Auckland' });
    const r = await call('POST', '', { name: 'x', kind: 'check' });
    expect(r.body.startDate).toBe('2026-12-27');
    await call('PUT', '/settings', { timeZone: 'America/Chicago' });
    const r2 = await call('POST', '', { name: 'y', kind: 'check' });
    expect(r2.body.startDate).toBe('2026-12-26');
  });

  it('validates fields and cross-field rules, and a failed patch changes nothing', async () => {
    const { call, create } = await setup();
    expect((await call('POST', '', { name: '', kind: 'check' })).status).toBe(400);
    expect((await call('POST', '', { name: 'x', kind: 'nope' })).status).toBe(400);
    expect((await call('POST', '', { name: 'x', kind: 'check', extra: 1 })).status).toBe(400);
    expect((await call('POST', '', { name: 'x', kind: 'check', days: 0 })).status).toBe(400);
    expect(
      (await call('POST', '', { name: 'x', kind: 'check', reminderEnabled: true })).status,
    ).toBe(400);
    expect(
      (await call('POST', '', { name: 'x', kind: 'scale', scaleLabels: ['a', 'b'] })).status,
    ).toBe(400);
    expect((await call('GET', '')).body.habits).toHaveLength(0);

    const mood = await create({ name: 'Mood', kind: 'scale' });
    expect((await call('PATCH', `/${mood.id}`, { scaleMax: 1 })).status).toBe(400);
    expect((await call('GET', '')).body.habits[0].scaleMax).toBe(5);
    // `kind` is fixed once created.
    expect((await call('PATCH', `/${mood.id}`, { kind: 'check' })).status).toBe(400);
    expect((await call('PATCH', `/${crypto.randomUUID()}`, { name: 'x' })).status).toBe(404);
  });

  it('archives and restores; delete removes history too', async () => {
    const { call, create, ctx } = await setup();
    const h = await create({ name: 'Shower', kind: 'check' });
    await call('PUT', `/${h.id}/values/2026-12-20`, { value: 1 });
    const archived = await call('POST', `/${h.id}/archive`);
    expect(archived.body.archivedAt).toBe(new Date(NOW).toISOString());
    expect((await call('POST', `/${h.id}/restore`)).body.archivedAt).toBeNull();
    expect((await call('DELETE', `/${h.id}`)).status).toBe(200);
    expect((await call('DELETE', `/${h.id}`)).status).toBe(404);
    expect(ctx.db.all('SELECT * FROM habit_values')).toHaveLength(0);
  });
});

describe('habits: one day', () => {
  it('lists scheduled habits, plus unscheduled or archived ones only when they have data', async () => {
    const { call, create } = await setup();
    const daily = await create({ name: 'Teeth', kind: 'check' });
    // Monday, Wednesday, Friday.
    const gym = await create({ name: 'Gym', kind: 'check', days: 1 | 4 | 16 });
    const later = await create({ name: 'Later', kind: 'check', startDate: '2026-12-30' });

    // 2026-12-26 is a Saturday.
    let day = await call('GET', '/day/2026-12-26');
    expect(day.body.habits.map((h: any) => h.id)).toEqual([daily.id]);
    expect(day.body.entries[0]).toMatchObject({ value: null, scheduled: true, events: [] });

    await call('PUT', `/${gym.id}/values/2026-12-26`, { value: 1 });
    day = await call('GET', '/day/2026-12-26');
    expect(day.body.habits.map((h: any) => h.id)).toEqual([daily.id, gym.id]);
    expect(day.body.entries[1]).toMatchObject({ value: 1, scheduled: false });

    // Monday 2026-12-28: gym is scheduled; "later" has not started.
    day = await call('GET', '/day/2026-12-28');
    expect(day.body.habits.map((h: any) => h.id)).toEqual([daily.id, gym.id]);
    expect((await call('GET', '/day/2026-12-30')).body.habits.map((h: any) => h.id)).toContain(
      later.id,
    );

    // Archived on 2026-12-26: hidden afterwards, still shown on earlier days.
    await call('POST', `/${daily.id}/archive`);
    expect((await call('GET', '/day/2026-12-27')).body.habits).toHaveLength(0);
    expect((await call('GET', '/day/2026-12-24')).body.habits.map((h: any) => h.id)).toEqual([
      daily.id,
    ]);
  });

  it('rejects impossible dates', async () => {
    const { call } = await setup();
    expect((await call('GET', '/day/2026-02-30')).status).toBe(400);
    expect((await call('GET', '/day/26-12-2026')).status).toBe(400);
  });

  it('checkbox: 1 stores, 0 deletes the row; other values are refused', async () => {
    const { call, create, ctx } = await setup();
    const h = await create({ name: 'Teeth', kind: 'check' });
    const set = await call('PUT', `/${h.id}/values/2026-12-26`, { value: 1 });
    expect(set.body).toMatchObject({ value: 1, note: null, scheduled: true });
    expect(ctx.db.all('SELECT * FROM habit_values')).toHaveLength(1);
    await call('PUT', `/${h.id}/values/2026-12-26`, { value: 0 });
    expect(ctx.db.all('SELECT * FROM habit_values')).toHaveLength(0);
    expect((await call('PUT', `/${h.id}/values/2026-12-26`, { value: 2 })).status).toBe(400);
  });

  it('keeps a note on a day with no value, and clears it on request', async () => {
    const { call, create, ctx } = await setup();
    const h = await create({ name: 'Water', kind: 'number' });
    await call('PUT', `/${h.id}/values/2026-12-26`, { value: 3, note: 'felt bloated' });
    let r = await call('PUT', `/${h.id}/values/2026-12-26`, { value: 0 });
    expect(r.body).toMatchObject({ value: 0, note: 'felt bloated' });
    r = await call('PUT', `/${h.id}/values/2026-12-26`, { value: 0, note: '' });
    expect(r.body).toMatchObject({ value: null, note: null });
    expect(ctx.db.all('SELECT * FROM habit_values')).toHaveLength(0);
  });

  it('scale: whole steps within the range; 0 is kept when the scale starts at 0', async () => {
    const { call, create } = await setup();
    const mood = await create({ name: 'Mood', kind: 'scale' });
    expect((await call('PUT', `/${mood.id}/values/2026-12-26`, { value: 6 })).status).toBe(400);
    expect((await call('PUT', `/${mood.id}/values/2026-12-26`, { value: 2.5 })).status).toBe(400);
    expect((await call('PUT', `/${mood.id}/values/2026-12-26`, { value: 4 })).body.value).toBe(4);
    const pain = await create({ name: 'Pain', kind: 'scale', scaleMin: 0, scaleMax: 10 });
    const r = await call('PUT', `/${pain.id}/values/2026-12-26`, { value: 0 });
    expect(r.body.value).toBe(0);
  });

  it('increment: parallel taps all count, never below 0, numbers only', async () => {
    const { call, create } = await setup();
    const h = await create({ name: 'Water', kind: 'number' });
    await Promise.all(
      Array.from({ length: 20 }, () =>
        call('POST', `/${h.id}/values/2026-12-26/increment`, { by: 1 }),
      ),
    );
    expect((await call('GET', '/day/2026-12-26')).body.entries[0].value).toBe(20);
    const down = await call('POST', `/${h.id}/values/2026-12-26/increment`, { by: -50 });
    expect(down.body.value).toBeNull();
    expect((await call('POST', `/${h.id}/values/2026-12-26/increment`, { by: 0 })).status).toBe(
      400,
    );
    const check = await create({ name: 'Teeth', kind: 'check' });
    expect((await call('POST', `/${check.id}/values/2026-12-26/increment`, { by: 1 })).status).toBe(
      409,
    );
  });
});

describe('habits: events', () => {
  it('adds, edits and deletes events; the day value is the count', async () => {
    const { call, create } = await setup();
    const h = await create({
      name: 'Bowel movement',
      kind: 'event',
      eventValueLabel: 'Bristol type',
      eventValueMin: 1,
      eventValueMax: 7,
    });
    const e1 = await call('POST', `/${h.id}/events`, {
      date: '2026-12-26',
      occurredAt: '2026-12-26T08:15:00-06:00',
      value: 4,
    });
    expect(e1.status).toBe(201);
    await call('POST', `/${h.id}/events`, {
      date: '2026-12-26',
      occurredAt: '2026-12-26T19:40:00-06:00',
      note: 'after dinner',
    });
    let day = await call('GET', '/day/2026-12-26');
    expect(day.body.entries[0].value).toBe(2);
    expect(day.body.entries[0].events.map((e: any) => e.occurredAt)).toEqual([
      '2026-12-26T08:15:00-06:00',
      '2026-12-26T19:40:00-06:00',
    ]);

    const patched = await call('PATCH', `/${h.id}/events/${e1.body.id}`, { value: 3, note: 'ok' });
    expect(patched.body).toMatchObject({ value: 3, note: 'ok' });
    expect((await call('PATCH', `/${h.id}/events/${e1.body.id}`, { value: 9 })).status).toBe(400);

    expect((await call('DELETE', `/${h.id}/events/${e1.body.id}`)).status).toBe(200);
    expect((await call('DELETE', `/${h.id}/events/${e1.body.id}`)).status).toBe(404);
    day = await call('GET', '/day/2026-12-26');
    expect(day.body.entries[0].value).toBe(1);
  });

  it('refuses events on other kinds, values on event habits, and bad times', async () => {
    const { call, create } = await setup();
    const ev = await create({ name: 'BM', kind: 'event' });
    const check = await create({ name: 'Teeth', kind: 'check' });
    const at = { date: '2026-12-26', occurredAt: '2026-12-26T08:15:00-06:00' };
    expect((await call('POST', `/${check.id}/events`, at)).status).toBe(409);
    expect((await call('PUT', `/${ev.id}/values/2026-12-26`, { value: 1 })).status).toBe(409);
    expect(
      (await call('POST', `/${ev.id}/events`, { ...at, occurredAt: '2026-12-26 08:15' })).status,
    ).toBe(400);
    // An event id under the wrong habit is not found.
    const e = await call('POST', `/${ev.id}/events`, at);
    expect((await call('DELETE', `/${check.id}/events/${e.body.id}`)).status).toBe(404);
  });
});

describe('habits: trends and history', () => {
  it('buckets by week and counts scheduled days only', async () => {
    const { call, create } = await setup();
    await call('PUT', '/settings', { timeZone: 'America/Chicago' }); // today: Sat 26
    // Weekdays only (Mon–Fri = 31).
    const h = await create({ name: 'Walk', kind: 'check', days: 31 });
    // Mon 14 … Fri 18 done except Wed 16; Sat 19 done although unscheduled; Mon 21 – Wed 23
    // done; Thu 24 and Fri 25 missed.
    for (const d of ['14', '15', '17', '18', '19', '21', '22', '23']) {
      await call('PUT', `/${h.id}/values/2026-12-${d}`, { value: 1 });
    }
    const r = await call('GET', `/trends?from=2026-12-14&to=2026-12-24&bucket=week`);
    expect(r.status).toBe(200);
    const t = r.body.trends[0];
    expect(t.buckets).toHaveLength(2);
    expect(t.buckets[0]).toMatchObject({
      start: '2026-12-14',
      end: '2026-12-20',
      scheduledDays: 5,
      doneDays: 5,
      doneScheduledDays: 4,
      metDays: null,
    });
    expect(t.buckets[1]).toMatchObject({ start: '2026-12-21', end: '2026-12-24' });
    expect(t.currentStreak).toBe(0); // Thu 24 and Fri 25 have passed undone
    expect(t.longestStreak).toBe(5); // Thu 17, Fri 18, Mon 21 – Wed 23
  });

  it('days after today are neither due nor missed, and today does not break a streak', async () => {
    const { call, create } = await setup();
    await call('PUT', '/settings', { timeZone: 'America/Chicago' }); // today: Sat 26
    const h = await create({ name: 'Teeth', kind: 'check' });
    for (let d = 20; d <= 25; d++) {
      await call('PUT', `/${h.id}/values/2026-12-${d}`, { value: 1 });
    }
    const r = await call('GET', `/trends?from=2026-12-01&to=2026-12-31&bucket=month`);
    const t = r.body.trends[0];
    expect(t.buckets[0]).toMatchObject({ scheduledDays: 26, doneScheduledDays: 6 });
    expect(t.currentStreak).toBe(6); // the 20th to the 25th; today not done yet
    await call('PUT', `/${h.id}/values/2026-12-26`, { value: 1 });
    const t2 = (await call('GET', `/trends?from=2026-12-01&to=2026-12-31&bucket=month`)).body
      .trends[0];
    expect(t2.currentStreak).toBe(7);
  });

  it('numbers: sum, average, min, max over recorded days, and target days', async () => {
    const { call, create } = await setup();
    const h = await create({ name: 'Water', kind: 'number', target: 8 });
    await call('PUT', `/${h.id}/values/2026-12-01`, { value: 6 });
    await call('PUT', `/${h.id}/values/2026-12-02`, { value: 9 });
    const r = await call('GET', `/trends?from=2026-12-01&to=2026-12-31&bucket=month`);
    expect(r.body.trends[0].buckets[0]).toMatchObject({
      sum: 15,
      avg: 7.5,
      min: 6,
      max: 9,
      count: 2,
      metDays: 1,
    });
  });

  it('events: count per day, and the time of day of each', async () => {
    const { call, create } = await setup();
    const h = await create({ name: 'BM', kind: 'event' });
    for (const t of ['08:15', '19:40']) {
      await call('POST', `/${h.id}/events`, {
        date: '2026-12-26',
        occurredAt: `2026-12-26T${t}:00-06:00`,
      });
    }
    const r = await call('GET', `/trends?from=2026-12-25&to=2026-12-26&bucket=day`);
    const t = r.body.trends[0];
    expect(t.buckets.map((b: any) => b.count)).toEqual([0, 2]);
    expect(t.eventMinutes).toEqual([495, 1180]);
  });

  it('rejects reversed and over-long ranges', async () => {
    const { call } = await setup();
    expect((await call('GET', `/trends?from=2026-12-02&to=2026-12-01`)).status).toBe(400);
    expect((await call('GET', `/trends?from=2020-01-01&to=2026-12-01`)).status).toBe(400);
    expect((await call('GET', `/history?from=2020-01-01&to=2026-12-01`)).status).toBe(400);
  });

  it('history returns raw values and events in range', async () => {
    const { call, create } = await setup();
    const a = await create({ name: 'Water', kind: 'number' });
    const b = await create({ name: 'BM', kind: 'event' });
    await call('PUT', `/${a.id}/values/2026-12-20`, { value: 4, note: 'hot day' });
    await call('PUT', `/${a.id}/values/2026-11-20`, { value: 1 });
    await call('POST', `/${b.id}/events`, {
      date: '2026-12-21',
      occurredAt: '2026-12-21T07:00:00-06:00',
    });
    const r = await call('GET', `/history?from=2026-12-01&to=2026-12-31`);
    expect(r.body.values).toEqual([
      { habitId: a.id, date: '2026-12-20', value: 4, note: 'hot day' },
    ]);
    expect(r.body.events).toHaveLength(1);
    expect(r.body.habits).toHaveLength(2);
  });
});

describe('habits: settings', () => {
  it('starts empty, saves a valid time zone and refuses an unknown one', async () => {
    const { call } = await setup();
    expect((await call('GET', '/settings')).body).toEqual({
      timeZone: null,
      summaryEnabled: false,
      summaryTime: null,
      quietStart: null,
      quietEnd: null,
      updatedAt: null,
    });
    const saved = await call('PUT', '/settings', { timeZone: 'America/Chicago' });
    expect(saved.body.timeZone).toBe('America/Chicago');
    expect((await call('PUT', '/settings', { timeZone: 'Mars/Olympus' })).status).toBe(400);
    expect((await call('PUT', '/settings', { summaryTime: '25:00' })).status).toBe(400);
    const more = await call('PUT', '/settings', { summaryEnabled: true, summaryTime: '21:00' });
    expect(more.body).toMatchObject({
      timeZone: 'America/Chicago',
      summaryEnabled: true,
      summaryTime: '21:00',
    });
  });
});

describe('habits: date helpers', () => {
  it('adds days across months and years, and counts inclusive ranges', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
    expect(daysBetween('2026-12-01', '2026-12-31')).toBe(31);
  });

  it('finds the bucket: Monday for weeks, the 1st for months', () => {
    expect(bucketKey('2026-12-27', 'week')).toBe('2026-12-21'); // Sunday → previous Monday
    expect(bucketKey('2026-12-21', 'week')).toBe('2026-12-21');
    expect(bucketKey('2026-12-27', 'month')).toBe('2026-12-01');
  });

  it('reads the local wall-clock time from an offset time', () => {
    expect(localMinutes('2026-12-26T08:15:00-06:00')).toBe(495);
    expect(localMinutes('nope')).toBeNull();
  });
});
