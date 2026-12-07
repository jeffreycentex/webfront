import {
  forecastResponseSchema,
  geocodeResponseSchema,
  type ForecastResponse,
  type WeatherAlertsResponse,
  weatherAlertsResponseSchema,
  type TemperatureUnit,
  type WeatherLocation,
} from '@webfront/shared';
import { useEffect, useRef, useState } from 'react';
import { useOnline } from '@/ui';
import { apiFetch } from '@/lib/api';
import { useSetting } from '../settings/useSetting';
import { resolveUnit, weatherSettings } from './settings';

/** Server-only actions; the server proxies Open-Meteo. */

export function searchPlaces(q: string, signal?: AbortSignal): Promise<WeatherLocation[]> {
  return apiFetch(`/api/weather/geocode?q=${encodeURIComponent(q)}`, {
    schema: geocodeResponseSchema,
    ...(signal ? { signal } : {}),
  }).then((r) => r.results);
}

export function fetchForecast(
  loc: Pick<WeatherLocation, 'latitude' | 'longitude'>,
  unit: TemperatureUnit,
  signal?: AbortSignal,
): Promise<ForecastResponse> {
  const q = new URLSearchParams({
    lat: String(loc.latitude),
    lon: String(loc.longitude),
    unit,
  });
  return apiFetch(`/api/weather/forecast?${q}`, {
    schema: forecastResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

/** Re-fetch this often while the dashboard is open (the server caches for the same time). */
export const REFRESH_MS = 30 * 60_000;
const CACHE_KEY = 'wf.weather.last';

interface CachedForecast {
  key: string;
  data: ForecastResponse;
}

function readCache(key: string): ForecastResponse | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedForecast;
    if (parsed.key !== key) return null;
    const data = forecastResponseSchema.safeParse(parsed.data);
    return data.success ? data.data : null;
  } catch {
    return null;
  }
}

function writeCache(key: string, data: ForecastResponse) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ key, data } satisfies CachedForecast));
  } catch {
    // Storage full or unavailable: the forecast just is not kept for offline use.
  }
}

export type ForecastState =
  | { status: 'off' }
  | { status: 'no-location' }
  | {
      status: 'loading' | 'ready' | 'error';
      location: WeatherLocation;
      unit: TemperatureUnit;
      /** Last good forecast (possibly from this device's cache while offline). */
      data: ForecastResponse | null;
    };

/** The forecast for the configured location, refreshed every REFRESH_MS and when back online. */
export function useForecast(): ForecastState {
  const [enabled] = useSetting(weatherSettings.enabled);
  const [location] = useSetting(weatherSettings.location);
  const [unitSetting] = useSetting(weatherSettings.units);
  const unit = resolveUnit(unitSetting);
  const online = useOnline();
  const key = location ? `${location.latitude},${location.longitude},${unit}` : '';
  const [data, setData] = useState<ForecastResponse | null>(() => (key ? readCache(key) : null));
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const keyRef = useRef(key);

  useEffect(() => {
    keyRef.current = key;
    if (!enabled || !location) return;
    setData(readCache(key));
    setStatus('loading');
    if (!online) {
      setStatus('error');
      return;
    }
    const ctrl = new AbortController();
    const load = () => {
      fetchForecast(location, unit, ctrl.signal).then(
        (res) => {
          if (keyRef.current !== key) return;
          setData(res);
          setStatus('ready');
          writeCache(key, res);
        },
        (err: unknown) => {
          if ((err as Error)?.name === 'AbortError' || keyRef.current !== key) return;
          setStatus('error');
        },
      );
    };
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => {
      ctrl.abort();
      clearInterval(t);
    };
    // location is identified by `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, key, online]);

  if (!enabled) return { status: 'off' };
  if (!location) return { status: 'no-location' };
  return { status, location, unit, data };
}

export function fetchAlerts(signal?: AbortSignal): Promise<WeatherAlertsResponse> {
  return apiFetch('/api/weather/alerts', {
    schema: weatherAlertsResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

/** How often the dashboard asks the server for alerts (the server polls NWS on its own). */
export const ALERTS_REFRESH_MS = 5 * 60_000;

/** Active severe-weather alerts while alerts are on; [] when off, offline or unsupported. */
export function useWeatherAlerts(): WeatherAlertsResponse['alerts'] {
  const [level] = useSetting(weatherSettings.alerts);
  const [location] = useSetting(weatherSettings.location);
  const online = useOnline();
  const [list, setList] = useState<WeatherAlertsResponse['alerts']>([]);
  const key =
    level !== 'off' && location ? `${location.latitude},${location.longitude},${level}` : '';

  useEffect(() => {
    if (!key) {
      setList([]);
      return;
    }
    if (!online) return;
    const ctrl = new AbortController();
    const load = () =>
      fetchAlerts(ctrl.signal).then(
        (r) => setList(r.alerts),
        () => {
          // Keep what was shown; the next refresh tries again.
        },
      );
    void load();
    const t = setInterval(() => void load(), ALERTS_REFRESH_MS);
    return () => {
      ctrl.abort();
      clearInterval(t);
    };
  }, [key, online]);

  return key ? list : [];
}
