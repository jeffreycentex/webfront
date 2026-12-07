import { z } from 'zod';
import { defineSetting } from '../collections/settings.js';

/**
 * Weather (Open-Meteo, proxied by the server so the web app's CSP can stay `connect-src 'self'`).
 *
 *   GET /api/weather/geocode?q=<place>                    → GeocodeResponse
 *   GET /api/weather/forecast?lat=&lon=&unit=             → ForecastResponse
 *   GET /api/weather/alerts                               → WeatherAlertsResponse
 *
 * Severe-weather alerts come from the US National Weather Service (api.weather.gov); the
 * server polls them for the saved location and sends new ones through Pushover.
 */

export const TEMPERATURE_UNITS = ['fahrenheit', 'celsius'] as const;
export const temperatureUnitSchema = z.enum(TEMPERATURE_UNITS);
export type TemperatureUnit = z.infer<typeof temperatureUnitSchema>;

/** Number of days the forecast covers (today first). */
export const FORECAST_DAYS = 5;

/** A place picked in Settings; stored in the synced `weather.location` setting. */
export const weatherLocationSchema = z.object({
  /** Short name shown on the dashboard ("Austin"). */
  name: z.string().min(1).max(200),
  /** Disambiguating detail shown in Settings ("Texas, United States"). */
  detail: z.string().max(300).default(''),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
export type WeatherLocation = z.infer<typeof weatherLocationSchema>;

export const geocodeQuerySchema = z.object({ q: z.string().trim().min(2).max(100) });
export const geocodeResponseSchema = z.object({ results: z.array(weatherLocationSchema) });
export type GeocodeResponse = z.infer<typeof geocodeResponseSchema>;

export const forecastQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
  unit: temperatureUnitSchema.default('celsius'),
});

export const forecastDaySchema = z.object({
  /** Local date at the location, YYYY-MM-DD. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** WMO weather interpretation code; null when the model gave none. */
  code: z.int().nullable(),
  max: z.number().nullable(),
  min: z.number().nullable(),
  /** Highest hourly precipitation probability, percent. */
  precipitation: z.number().nullable(),
});
export type ForecastDay = z.infer<typeof forecastDaySchema>;

export const forecastResponseSchema = z.object({
  unit: temperatureUnitSchema,
  /** IANA zone of the location (Open-Meteo `timezone=auto`). */
  timezone: z.string(),
  /** When the server fetched this from Open-Meteo (ISO). */
  fetchedAt: z.string(),
  /** True when the upstream failed and an older cached copy was returned. */
  stale: z.boolean(),
  days: z.array(forecastDaySchema),
});
export type ForecastResponse = z.infer<typeof forecastResponseSchema>;

/* ------------------------------------------------------------------ alerts (US, NWS) */

export const ALERT_LEVELS = ['off', 'severe', 'moderate'] as const;
export const alertLevelSchema = z.enum(ALERT_LEVELS);
/** off; `severe` = Severe and Extreme; `moderate` = Moderate, Severe and Extreme. */
export type AlertLevel = z.infer<typeof alertLevelSchema>;

export const NWS_SEVERITIES = ['Extreme', 'Severe', 'Moderate', 'Minor', 'Unknown'] as const;

/** Severities included at each level. */
export function severitiesFor(level: AlertLevel): readonly string[] {
  if (level === 'severe') return ['Extreme', 'Severe'];
  if (level === 'moderate') return ['Extreme', 'Severe', 'Moderate'];
  return [];
}

export const weatherAlertSchema = z.object({
  id: z.string().max(300),
  /** "Tornado Warning". */
  event: z.string().max(200),
  headline: z.string().max(500),
  severity: z.string().max(20),
  /** When it ends (or expires), ISO; null when the service gives neither. */
  ends: z.string().nullable(),
});
export type WeatherAlert = z.infer<typeof weatherAlertSchema>;

export const weatherAlertsResponseSchema = z.object({
  /** `unsupported`: the location is outside NWS coverage (not in the US). */
  status: z.enum(['off', 'ok', 'unsupported', 'unavailable']),
  /** Active alerts at the configured level, most severe first. */
  alerts: z.array(weatherAlertSchema),
  checkedAt: z.string().nullable(),
});
export type WeatherAlertsResponse = z.infer<typeof weatherAlertsResponseSchema>;

/* ------------------------------------------------------------------------- settings */

/** Synced weather settings (every device; the server reads location and alerts). */
export const weatherSettings = {
  /** Show the 5-day forecast at the top of the dashboard's Today panel. Off until turned on. */
  enabled: defineSetting('weather.enabled', z.boolean(), false),
  location: defineSetting('weather.location', weatherLocationSchema.nullable(), null),
  /** 'auto' follows each device's locale (°F for the US and a few others, °C elsewhere). */
  units: defineSetting(
    'weather.units',
    z.enum(['auto', 'fahrenheit', 'celsius']),
    'auto' as 'auto' | TemperatureUnit,
  ),
  /** Severe-weather alerts (US only) through Pushover, and shown in Today. */
  alerts: defineSetting('weather.alerts', alertLevelSchema, 'off' as AlertLevel),
} as const;
