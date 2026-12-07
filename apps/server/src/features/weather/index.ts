import {
  FORECAST_DAYS,
  readSetting,
  severitiesFor,
  weatherAlertsResponseSchema,
  weatherSettings,
  type WeatherAlert,
  type WeatherAlertsResponse,
  forecastQuerySchema,
  forecastResponseSchema,
  geocodeQuerySchema,
  geocodeResponseSchema,
  type ForecastDay,
  type ForecastResponse,
  type TemperatureUnit,
  type WeatherLocation,
} from '@webfront/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import type { App, AppContext, AppEnv } from '../../context.js';
import { AppError } from '../../http/errors.js';
import { parseQuery } from '../../http/validate.js';
import { httpGet, type HttpGet } from '../favicons/httpClient.js';

/**
 * Feature: weather. A small proxy in front of Open-Meteo (no API key, non-commercial use), so the
 * web app's CSP can keep `connect-src 'self'` and every device shares one cache.
 *
 * GET /api/weather/geocode?q=<place>          places matching the text (for Settings)
 * GET /api/weather/forecast?lat=&lon=&unit=   the next FORECAST_DAYS days
 * GET /api/weather/alerts                     active NWS alerts for the saved location
 *
 * Severe-weather alerts (US only): while the synced `weather.alerts` setting is not `off`, the
 * server polls api.weather.gov for the saved location every ALERT_INTERVAL_MS (and soon after a
 * settings change), and emits `notify.push` once per new alert; the services feature's
 * Pushover notifier delivers it when Pushover alerts are on. Alert ids already notified are kept
 * in `meta` (key ALERTS_SEEN_KEY) so a restart does not repeat them.
 *
 * Only the two fixed Open-Meteo hosts are ever contacted; the client supplies nothing but
 * numbers, a unit and an encoded search string. The coordinates are rounded to 2 decimals
 * (about 1 km) before leaving the server, which also makes the cache effective.
 */

export const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
export const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
export const NWS_ALERTS_URL = 'https://api.weather.gov/alerts/active';
export const ALERT_INTERVAL_MS = 5 * 60_000;
export const ALERTS_SEEN_KEY = 'weather.alerts.seen';
/** At most this many alerts are sent one by one per check; the rest are summarised. */
export const MAX_ALERT_MESSAGES = 3;

/** A cached forecast is served without asking Open-Meteo again for this long. */
export const FRESH_MS = 30 * 60_000;
/** If Open-Meteo fails, an older copy is still returned (marked stale) up to this age. */
export const STALE_MS = 24 * 3600_000;
const MAX_CACHE_ENTRIES = 50;
const TIMEOUT_MS = 8_000;
const MAX_BYTES = 256 * 1024;

export interface WeatherFeatureOptions {
  httpGet?: HttpGet;
  now?: () => number;
  /** Poll alerts on a timer (default: on, except when NODE_ENV is test). */
  autoStart?: boolean;
  alertIntervalMs?: number;
  /** Delay before re-checking after a settings change. */
  settingsDebounceMs?: number;
}

const nums = z.array(z.number().nullable());
const upstreamForecast = z.object({
  timezone: z.string(),
  daily: z.object({
    time: z.array(z.string()),
    weather_code: nums,
    temperature_2m_max: nums,
    temperature_2m_min: nums,
    precipitation_probability_max: nums.optional(),
  }),
});

const upstreamGeocode = z.object({
  results: z
    .array(
      z.object({
        name: z.string(),
        latitude: z.number(),
        longitude: z.number(),
        country: z.string().optional(),
        admin1: z.string().optional(),
      }),
    )
    .optional(),
});

const upstreamAlerts = z.object({
  features: z.array(
    z.object({
      properties: z.object({
        id: z.string(),
        event: z.string().default('Weather alert'),
        headline: z.string().nullable().default(null),
        severity: z.string().default('Unknown'),
        urgency: z.string().default('Unknown'),
        status: z.string().default('Actual'),
        messageType: z.string().default('Alert'),
        areaDesc: z.string().nullable().default(null),
        instruction: z.string().nullable().default(null),
        sent: z.string().nullable().default(null),
        onset: z.string().nullable().default(null),
        ends: z.string().nullable().default(null),
        expires: z.string().nullable().default(null),
        references: z
          .array(z.object({ identifier: z.string() }))
          .nullable()
          .default([]),
      }),
    }),
  ),
});
type NwsAlert = z.infer<typeof upstreamAlerts>['features'][number]['properties'];

const SEVERITY_RANK: Record<string, number> = { Extreme: 0, Severe: 1, Moderate: 2, Minor: 3 };
const parseMs = (iso: string | null) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : null;
};

interface AlertsState extends WeatherAlertsResponse {
  key: string;
  at: number;
}

interface CacheEntry {
  fetchedAt: number;
  value: Omit<ForecastResponse, 'stale'>;
}

const unavailable = () =>
  new AppError(502, 'weather_unavailable', 'The weather service could not be reached');

const round = (n: number, places: number) => {
  const f = 10 ** places;
  return Math.round(n * f) / f;
};

export function createWeatherFeature(options: WeatherFeatureOptions = {}) {
  return (app: App, ctx: AppContext): void => {
    const get = options.httpGet ?? httpGet;
    const now = options.now ?? Date.now;
    const log = ctx.logger.child({ feature: 'weather' });
    const cache = new Map<string, CacheEntry>();
    const inflight = new Map<string, Promise<CacheEntry>>();

    async function fetchJson(url: string): Promise<unknown> {
      const res = await get({
        url,
        timeoutMs: TIMEOUT_MS,
        maxBytes: MAX_BYTES,
        maxRedirects: 2,
        accept: 'application/json',
      });
      if (res.status !== 200 || res.truncated) {
        throw new Error(`upstream status ${res.status}${res.truncated ? ' (truncated)' : ''}`);
      }
      return JSON.parse(res.body.toString('utf8'));
    }

    async function fetchForecast(
      lat: number,
      lon: number,
      unit: TemperatureUnit,
    ): Promise<CacheEntry> {
      const u = new URL(FORECAST_URL);
      u.searchParams.set('latitude', String(lat));
      u.searchParams.set('longitude', String(lon));
      u.searchParams.set(
        'daily',
        'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
      );
      u.searchParams.set('timezone', 'auto');
      u.searchParams.set('forecast_days', String(FORECAST_DAYS));
      u.searchParams.set('temperature_unit', unit);
      const data = upstreamForecast.parse(await fetchJson(u.href));
      const d = data.daily;
      const days: ForecastDay[] = d.time.slice(0, FORECAST_DAYS).map((date, i) => {
        const code = d.weather_code[i];
        const at = (a: (number | null)[] | undefined) => {
          const v = a?.[i];
          return typeof v === 'number' && Number.isFinite(v) ? round(v, 1) : null;
        };
        return {
          date: date.slice(0, 10),
          code: typeof code === 'number' && Number.isInteger(code) ? code : null,
          max: at(d.temperature_2m_max),
          min: at(d.temperature_2m_min),
          precipitation: at(d.precipitation_probability_max),
        };
      });
      const fetchedAt = now();
      return {
        fetchedAt,
        value: {
          unit,
          timezone: data.timezone,
          fetchedAt: new Date(fetchedAt).toISOString(),
          days,
        },
      };
    }

    function remember(key: string, entry: CacheEntry) {
      cache.delete(key);
      cache.set(key, entry);
      while (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
    }

    /* ------------------------------------------------------------------ alerts */

    const alertIntervalMs = options.alertIntervalMs ?? ALERT_INTERVAL_MS;
    let alerts: AlertsState = { key: '', at: 0, status: 'off', alerts: [], checkedAt: null };
    let checking: Promise<AlertsState> | null = null;

    const setting = <T>(def: { key: string; schema: z.ZodType<T>; defaultValue: T }): T => {
      try {
        return readSetting(def, ctx.records.get('settings', def.key)?.value);
      } catch {
        return def.defaultValue; // record store not installed (tests without sync)
      }
    };

    const loadSeen = (): Record<string, number> => {
      try {
        const row = ctx.db.get<{ value: string }>(
          'SELECT value FROM meta WHERE key = ?',
          ALERTS_SEEN_KEY,
        );
        const parsed: unknown = row ? JSON.parse(row.value) : {};
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
      } catch {
        return {};
      }
    };
    const saveSeen = (seen: Record<string, number>) => {
      ctx.db.run(
        'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        ALERTS_SEEN_KEY,
        JSON.stringify(seen),
      );
    };

    function notifyNew(found: NwsAlert[], place: WeatherLocation, lat: number, lon: number) {
      const t = now();
      const seen = loadSeen();
      for (const [id, until] of Object.entries(seen)) if (until < t) delete seen[id];
      const fresh: NwsAlert[] = [];
      for (const a of found) {
        if (seen[a.id] !== undefined) continue;
        // An update to an alert already sent is not news; just remember it.
        const isFollowUp =
          a.messageType === 'Update' &&
          (a.references ?? []).some((r) => seen[r.identifier] !== undefined);
        if (!isFollowUp) fresh.push(a);
      }
      for (const a of found) {
        seen[a.id] = (parseMs(a.ends) ?? parseMs(a.expires) ?? t + 2 * 86_400_000) + 86_400_000;
      }
      saveSeen(seen);
      const link = `https://forecast.weather.gov/MapClick.php?lat=${lat}&lon=${lon}`;
      for (const a of fresh.slice(0, MAX_ALERT_MESSAGES)) {
        const urgent =
          a.severity === 'Extreme' || (a.severity === 'Severe' && a.urgency === 'Immediate');
        const body = [a.headline ?? a.event, a.instruction?.replace(/\s+/g, ' ').trim()]
          .filter(Boolean)
          .join('\n\n');
        const at = parseMs(a.onset) ?? parseMs(a.sent);
        ctx.events.emit('notify.push', {
          title: `${a.event} · ${place.name}`,
          message: body.length > 900 ? `${body.slice(0, 899)}…` : body,
          priority: urgent ? 1 : 0,
          url: link,
          urlTitle: 'National Weather Service',
          timestamp: at === null ? null : Math.floor(at / 1000),
        });
      }
      const rest = fresh.length - MAX_ALERT_MESSAGES;
      if (rest > 0) {
        ctx.events.emit('notify.push', {
          title: `${rest} more weather alert${rest === 1 ? '' : 's'} · ${place.name}`,
          message: fresh
            .slice(MAX_ALERT_MESSAGES)
            .map((a) => a.event)
            .join(', '),
          priority: 0,
          url: link,
          urlTitle: 'National Weather Service',
        });
      }
    }

    async function runAlertCheck(): Promise<AlertsState> {
      const level = setting(weatherSettings.alerts);
      const place = setting(weatherSettings.location);
      const t = now();
      if (level === 'off' || !place) {
        alerts = { key: '', at: t, status: 'off', alerts: [], checkedAt: null };
        return alerts;
      }
      const lat = round(place.latitude, 4);
      const lon = round(place.longitude, 4);
      const key = `${lat},${lon},${level}`;
      const u = new URL(NWS_ALERTS_URL);
      u.searchParams.set('point', `${lat},${lon}`);
      let res;
      try {
        res = await get({
          url: u.href,
          timeoutMs: TIMEOUT_MS,
          maxBytes: 2 * 1024 * 1024,
          maxRedirects: 2,
          accept: 'application/geo+json',
        });
      } catch (err) {
        log.warn('alerts check failed', { err: err instanceof Error ? err.message : String(err) });
        res = null;
      }
      const checkedAt = new Date(t).toISOString();
      if (res && (res.status === 400 || res.status === 404)) {
        alerts = { key, at: t, status: 'unsupported', alerts: [], checkedAt };
        return alerts;
      }
      let parsed: z.infer<typeof upstreamAlerts> | null = null;
      if (res && res.status === 200 && !res.truncated) {
        try {
          parsed = upstreamAlerts.parse(JSON.parse(res.body.toString('utf8')));
        } catch (err) {
          log.warn('alerts response invalid', {
            err: err instanceof Error ? err.message : String(err),
          });
        }
      } else if (res) {
        log.warn('alerts check failed', { status: res.status, truncated: res.truncated });
      }
      if (!parsed) {
        // Keep showing what was last known for this place.
        const keep = alerts.key === key ? alerts.alerts : [];
        alerts = { key, at: t, status: 'unavailable', alerts: keep, checkedAt: alerts.checkedAt };
        return alerts;
      }
      const wanted = severitiesFor(level);
      const active = parsed.features
        .map((f) => f.properties)
        .filter(
          (a) =>
            a.status === 'Actual' &&
            a.messageType !== 'Cancel' &&
            wanted.includes(a.severity) &&
            (parseMs(a.ends) ?? parseMs(a.expires) ?? Infinity) > t,
        )
        .sort(
          (a, b) =>
            (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9) ||
            (parseMs(a.onset) ?? 0) - (parseMs(b.onset) ?? 0),
        );
      notifyNew(active, place, lat, lon);
      const list: WeatherAlert[] = active.map((a) => {
        const end = parseMs(a.ends) ?? parseMs(a.expires);
        return {
          id: a.id.slice(0, 300),
          event: a.event.slice(0, 200),
          headline: (a.headline ?? a.event).slice(0, 500),
          severity: a.severity.slice(0, 20),
          ends: end === null ? null : new Date(end).toISOString(),
        };
      });
      alerts = { key, at: t, status: 'ok', alerts: list, checkedAt };
      return alerts;
    }

    const checkAlerts = (): Promise<AlertsState> => {
      checking ??= runAlertCheck()
        .catch((err: unknown) => {
          log.error('alerts check crashed', { err });
          return alerts;
        })
        .finally(() => {
          checking = null;
        });
      return checking;
    };

    const autoStart = options.autoStart ?? ctx.config.env !== 'test';
    if (autoStart) {
      const timer = setInterval(() => void checkAlerts(), alertIntervalMs);
      timer.unref?.();
      const first = setTimeout(() => void checkAlerts(), 10_000);
      first.unref?.();
      let debounce: ReturnType<typeof setTimeout> | null = null;
      const off = ctx.events.on('records.changed', ({ collections }) => {
        if (!collections.includes('settings')) return;
        if (debounce) clearTimeout(debounce);
        debounce = setTimeout(() => void checkAlerts(), options.settingsDebounceMs ?? 2_000);
        debounce.unref?.();
      });
      ctx.onClose(() => {
        clearInterval(timer);
        clearTimeout(first);
        if (debounce) clearTimeout(debounce);
        off();
      });
    }

    /* ------------------------------------------------------------------ routes */

    const r = new Hono<AppEnv>();
    r.use('*', ctx.requireAuth);

    r.get('/alerts', async (c) => {
      const level = setting(weatherSettings.alerts);
      const place = setting(weatherSettings.location);
      let state = alerts;
      const key = place ? `${round(place.latitude, 4)},${round(place.longitude, 4)},${level}` : '';
      const off = level === 'off' || !place;
      if (!off && (state.key !== key || now() - state.at >= alertIntervalMs)) {
        state = await checkAlerts();
      }
      c.header('Cache-Control', 'no-store');
      if (off)
        return c.json(
          weatherAlertsResponseSchema.parse({ status: 'off', alerts: [], checkedAt: null }),
        );
      const { status, alerts: list, checkedAt } = state;
      return c.json(weatherAlertsResponseSchema.parse({ status, alerts: list, checkedAt }));
    });

    r.get('/geocode', async (c) => {
      const { q } = parseQuery(c, geocodeQuerySchema);
      const u = new URL(GEOCODE_URL);
      u.searchParams.set('name', q);
      u.searchParams.set('count', '8');
      u.searchParams.set('language', 'en');
      u.searchParams.set('format', 'json');
      let data: z.infer<typeof upstreamGeocode>;
      try {
        data = upstreamGeocode.parse(await fetchJson(u.href));
      } catch (err) {
        log.warn('geocode failed', { err: err instanceof Error ? err.message : String(err) });
        throw unavailable();
      }
      const results: WeatherLocation[] = (data.results ?? []).map((p) => ({
        name: p.name,
        detail: [p.admin1, p.country].filter((s) => s && s !== p.name).join(', '),
        latitude: round(p.latitude, 4),
        longitude: round(p.longitude, 4),
      }));
      c.header('Cache-Control', 'no-store');
      return c.json(geocodeResponseSchema.parse({ results }));
    });

    r.get('/forecast', async (c) => {
      const q = parseQuery(c, forecastQuerySchema);
      const lat = round(q.lat, 2);
      const lon = round(q.lon, 2);
      const key = `${lat},${lon},${q.unit}`;
      const cached = cache.get(key);
      const t = now();
      c.header('Cache-Control', 'no-store');
      if (cached && t - cached.fetchedAt < FRESH_MS) {
        return c.json(forecastResponseSchema.parse({ ...cached.value, stale: false }));
      }
      let p = inflight.get(key);
      if (!p) {
        p = fetchForecast(lat, lon, q.unit).finally(() => inflight.delete(key));
        inflight.set(key, p);
      }
      try {
        const entry = await p;
        remember(key, entry);
        return c.json(forecastResponseSchema.parse({ ...entry.value, stale: false }));
      } catch (err) {
        log.warn('forecast failed', { err: err instanceof Error ? err.message : String(err) });
        if (cached && t - cached.fetchedAt < STALE_MS) {
          return c.json(forecastResponseSchema.parse({ ...cached.value, stale: true }));
        }
        throw unavailable();
      }
    });

    app.route('/api/weather', r);
  };
}

export const register = createWeatherFeature();
