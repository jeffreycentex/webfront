/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest';
import { createTestApp } from '../../../test/helpers.js';
import type { HttpGet, HttpResult } from '../favicons/httpClient.js';
import { register as syncRegister } from '../sync/index.js';
import { ALERTS_SEEN_KEY, FRESH_MS, STALE_MS, createWeatherFeature } from './index.js';

function ok(url: string, json: unknown): HttpResult {
  return {
    status: 200,
    url,
    headers: { 'content-type': 'application/json' },
    body: Buffer.from(JSON.stringify(json)),
    truncated: false,
    redirects: 0,
  };
}

const FORECAST = {
  timezone: 'America/Chicago',
  daily: {
    time: ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'],
    weather_code: [0, 3, 61, null, 95],
    temperature_2m_max: [68.44, 70, 55.1, 60, 72],
    temperature_2m_min: [45, 50, 41, null, 58],
    precipitation_probability_max: [0, 10, 80, 20, 60],
  },
};

async function setup(httpGet: HttpGet, now: () => number = () => 1_000_000, signedIn = true) {
  return createTestApp({
    signedIn,
    features: [{ name: 'weather', register: createWeatherFeature({ httpGet, now }) }],
  });
}

describe('GET /api/weather/forecast', () => {
  it('maps the daily forecast, rounds coordinates and caches', async () => {
    const calls: string[] = [];
    const { app } = await setup(async (o) => {
      calls.push(o.url);
      return ok(o.url, FORECAST);
    });
    const r = await app.request('/api/weather/forecast?lat=30.26715&lon=-97.74306&unit=fahrenheit');
    expect(r.status).toBe(200);
    const body = (await r.json()) as any;
    expect(body.unit).toBe('fahrenheit');
    expect(body.stale).toBe(false);
    expect(body.timezone).toBe('America/Chicago');
    expect(body.days).toHaveLength(5);
    expect(body.days[0]).toEqual({
      date: '2026-12-06',
      code: 0,
      max: 68.4,
      min: 45,
      precipitation: 0,
    });
    expect(body.days[3]).toMatchObject({ code: null, min: null });
    const u = new URL(calls[0]!);
    expect(u.host).toBe('api.open-meteo.com');
    expect(u.searchParams.get('latitude')).toBe('30.27');
    expect(u.searchParams.get('longitude')).toBe('-97.74');
    expect(u.searchParams.get('temperature_unit')).toBe('fahrenheit');
    await app.request('/api/weather/forecast?lat=30.2701&lon=-97.7399&unit=fahrenheit');
    expect(calls).toHaveLength(1); // same rounded key: cached
  });

  it('refetches after the fresh window and serves a stale copy when the upstream fails', async () => {
    let t = 1_000_000;
    let fail = false;
    let n = 0;
    const { app } = await setup(
      async (o) => {
        n++;
        if (fail) throw new Error('down');
        return ok(o.url, FORECAST);
      },
      () => t,
    );
    const url = '/api/weather/forecast?lat=1&lon=2';
    expect((await app.request(url)).status).toBe(200);
    t += FRESH_MS + 1;
    fail = true;
    const r = await app.request(url);
    expect(r.status).toBe(200);
    expect(((await r.json()) as any).stale).toBe(true);
    expect(n).toBe(2);
    t += STALE_MS;
    const gone = await app.request(url);
    expect(gone.status).toBe(502);
    expect(((await gone.json()) as any).error.code).toBe('weather_unavailable');
  });

  it('validates coordinates and requires a session', async () => {
    const { app } = await setup(async (o) => ok(o.url, FORECAST));
    expect((await app.request('/api/weather/forecast?lat=91&lon=0')).status).toBe(400);
    expect((await app.request('/api/weather/forecast?lat=1&lon=2&unit=kelvin')).status).toBe(400);
    const anon = await setup(async (o) => ok(o.url, FORECAST), undefined, false);
    expect((await anon.app.request('/api/weather/forecast?lat=1&lon=2')).status).toBe(401);
  });
});

describe('GET /api/weather/geocode', () => {
  it('returns places with a readable detail line', async () => {
    const calls: string[] = [];
    const { app } = await setup(async (o) => {
      calls.push(o.url);
      return ok(o.url, {
        results: [
          {
            name: 'Austin',
            latitude: 30.26715,
            longitude: -97.74306,
            country: 'United States',
            admin1: 'Texas',
          },
          { name: 'Monaco', latitude: 43.73, longitude: 7.42, country: 'Monaco' },
        ],
      });
    });
    const r = await app.request('/api/weather/geocode?q=' + encodeURIComponent('Austin, TX'));
    expect(r.status).toBe(200);
    expect(((await r.json()) as any).results).toEqual([
      { name: 'Austin', detail: 'Texas, United States', latitude: 30.2672, longitude: -97.7431 },
      { name: 'Monaco', detail: '', latitude: 43.73, longitude: 7.42 },
    ]);
    const u = new URL(calls[0]!);
    expect(u.host).toBe('geocoding-api.open-meteo.com');
    expect(u.searchParams.get('name')).toBe('Austin, TX');
  });

  it('handles no matches, short queries and upstream errors', async () => {
    let fail = false;
    const { app } = await setup(async (o) => {
      if (fail) return { ...ok(o.url, {}), status: 500 };
      return ok(o.url, {});
    });
    expect(
      ((await (await app.request('/api/weather/geocode?q=zzzz')).json()) as any).results,
    ).toEqual([]);
    expect((await app.request('/api/weather/geocode?q=a')).status).toBe(400);
    fail = true;
    expect((await app.request('/api/weather/geocode?q=Paris')).status).toBe(502);
  });
});

/* -------------------------------------------------------------------- alerts */

const AUSTIN = { name: 'Austin', detail: 'Texas', latitude: 30.26715, longitude: -97.74306 };

function nws(id: string, extra: Record<string, unknown> = {}) {
  return {
    properties: {
      id,
      event: 'Tornado Warning',
      headline: 'Tornado Warning issued for Travis County',
      severity: 'Extreme',
      urgency: 'Immediate',
      status: 'Actual',
      messageType: 'Alert',
      instruction: 'Take cover now.',
      onset: '2026-12-06T18:00:00Z',
      ends: '2026-12-06T19:00:00Z',
      expires: '2026-12-06T19:00:00Z',
      references: [],
      ...extra,
    },
  };
}

async function alertsSetup(features: unknown[], status = 200) {
  const t = Date.parse('2026-12-06T18:10:00Z');
  const calls: string[] = [];
  let payload: unknown = { features };
  let code = status;
  const { app, ctx } = await createTestApp({
    signedIn: true,
    features: [
      { name: 'sync', register: syncRegister },
      {
        name: 'weather',
        register: createWeatherFeature({
          autoStart: false,
          now: () => t,
          httpGet: async (o) => {
            calls.push(o.url);
            return { ...ok(o.url, payload), status: code };
          },
        }),
      },
    ],
  });
  const pushes: Array<{ title: string; priority: number; message: string }> = [];
  ctx.events.on('notify.push', (m) => pushes.push(m));
  const setSetting = (id: string, value: unknown) =>
    ctx.records.writeAsServer('settings', [{ id, fields: { value: value as never } }]);
  return {
    app,
    ctx,
    calls,
    pushes,
    setSetting,
    setPayload: (p: unknown, c = 200) => {
      payload = p;
      code = c;
    },
  };
}

const getAlerts = async (app: { request: (u: string) => Response | Promise<Response> }) =>
  (await (await app.request('/api/weather/alerts')).json()) as any;

describe('GET /api/weather/alerts', () => {
  it('is off until a level and a location are set', async () => {
    const s = await alertsSetup([nws('a1')]);
    expect(await getAlerts(s.app)).toEqual({ status: 'off', alerts: [], checkedAt: null });
    s.setSetting('weather.alerts', 'severe');
    expect((await getAlerts(s.app)).status).toBe('off');
    expect(s.calls).toHaveLength(0);
  });

  it('returns matching alerts, notifies each once and remembers them across restarts', async () => {
    const s = await alertsSetup([
      nws('a1'),
      nws('a2', { severity: 'Moderate', event: 'Flood Watch' }),
      nws('a3', { status: 'Test' }),
      nws('a4', { ends: '2026-12-06T18:00:00Z', expires: '2026-12-06T18:00:00Z' }),
    ]);
    s.setSetting('weather.location', AUSTIN);
    s.setSetting('weather.alerts', 'severe');
    const body = await getAlerts(s.app);
    expect(body.status).toBe('ok');
    expect(body.alerts.map((a: { id: string }) => a.id)).toEqual(['a1']);
    expect(body.alerts[0].ends).toBe('2026-12-06T19:00:00.000Z');
    expect(new URL(s.calls[0]!).searchParams.get('point')).toBe('30.2672,-97.7431');
    expect(s.pushes).toHaveLength(1);
    expect(s.pushes[0]).toMatchObject({ title: 'Tornado Warning · Austin', priority: 1 });
    expect(s.pushes[0]!.message).toContain('Take cover now.');

    // Moderate level: the flood watch is new, the warning is not repeated.
    s.setSetting('weather.alerts', 'moderate');
    const more = await getAlerts(s.app);
    expect(more.alerts.map((a: { id: string }) => a.id)).toEqual(['a1', 'a2']);
    expect(s.pushes.map((p) => p.title)).toEqual([
      'Tornado Warning · Austin',
      'Flood Watch · Austin',
    ]);
    expect(s.pushes[1]!.priority).toBe(0);
    expect(
      s.ctx.db.get<{ value: string }>('SELECT value FROM meta WHERE key = ?', ALERTS_SEEN_KEY),
    ).toBeTruthy();
  });

  it('does not re-notify an update of an alert already sent', async () => {
    const s = await alertsSetup([nws('a1')]);
    s.setSetting('weather.location', AUSTIN);
    s.setSetting('weather.alerts', 'severe');
    await getAlerts(s.app);
    s.setPayload({
      features: [nws('a1-upd', { messageType: 'Update', references: [{ identifier: 'a1' }] })],
    });
    s.setSetting('weather.location', { ...AUSTIN, latitude: 30.3 }); // new key → fresh check
    const body = await getAlerts(s.app);
    expect(body.alerts.map((a: { id: string }) => a.id)).toEqual(['a1-upd']);
    expect(s.pushes).toHaveLength(1);
  });

  it('summarises beyond the per-check limit', async () => {
    const s = await alertsSetup(['b1', 'b2', 'b3', 'b4', 'b5'].map((id) => nws(id)));
    s.setSetting('weather.location', AUSTIN);
    s.setSetting('weather.alerts', 'severe');
    await getAlerts(s.app);
    expect(s.pushes).toHaveLength(4);
    expect(s.pushes[3]!.title).toBe('2 more weather alerts · Austin');
  });

  it('reports locations outside NWS coverage and upstream failures', async () => {
    const s = await alertsSetup([], 404);
    s.setSetting('weather.location', {
      name: 'Berlin',
      detail: '',
      latitude: 52.5,
      longitude: 13.4,
    });
    s.setSetting('weather.alerts', 'severe');
    expect((await getAlerts(s.app)).status).toBe('unsupported');
    s.setPayload({}, 503);
    s.setSetting('weather.alerts', 'moderate');
    expect((await getAlerts(s.app)).status).toBe('unavailable');
    expect(s.pushes).toHaveLength(0);
  });
});
