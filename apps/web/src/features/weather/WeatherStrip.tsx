import type { ForecastDay } from '@webfront/shared';
import { Droplets, MapPin, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';
import { Skeleton, colourVar, cx } from '@/ui';
import { useForecast, useWeatherAlerts } from './api';
import { describeWeather } from './codes';

/** Precipitation chance shown from this value up. */
const SHOW_PRECIP_FROM = 20;

/** YYYY-MM-DD for `now` in `zone` (the forecast location's zone), or the device's zone. */
export function localYmd(now: number, zone?: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return new Intl.DateTimeFormat('en-CA').format(now);
  }
}

function dayLabel(date: string, today: string): string {
  if (date === today) return 'Today';
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, {
    weekday: 'short',
    timeZone: 'UTC',
  });
}

const deg = (n: number | null) => (n == null ? '–' : `${Math.round(n)}°`);

/**
 * Compact 5-day forecast drawn at the top of the dashboard's Today panel. Renders nothing when
 * weather is turned off in Settings.
 */
export function WeatherStrip({ now = Date.now() }: { now?: number }) {
  const alerts = useWeatherAlerts();
  return (
    <>
      <AlertBanner alerts={alerts} />
      <Forecast now={now} />
    </>
  );
}

function AlertBanner({ alerts }: { alerts: ReturnType<typeof useWeatherAlerts> }) {
  if (alerts.length === 0) return null;
  return (
    <ul aria-label="Weather alerts" className="divide-y divide-line border-b border-line">
      {alerts.map((a) => (
        <li
          key={a.id}
          title={a.headline}
          className={cx(
            'flex items-center gap-1.5 px-2 py-1 text-xs max-sm:px-3',
            a.severity === 'Extreme' || a.severity === 'Severe'
              ? 'bg-bad-soft text-bad-text'
              : 'bg-surface-2 text-fg-2',
          )}
        >
          <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate font-semibold">{a.event}</span>
          {a.ends && (
            <span className="ml-auto shrink-0 font-normal">
              until{' '}
              {new Date(a.ends).toLocaleString(undefined, {
                weekday: 'short',
                hour: 'numeric',
                minute: '2-digit',
              })}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function Forecast({ now }: { now: number }) {
  const state = useForecast();
  if (state.status === 'off') return null;
  if (state.status === 'no-location') {
    return (
      <p className="border-b border-line px-2 py-1 text-xs text-fg-3 max-sm:px-3">
        Weather is on.{' '}
        <Link to="/settings#panel-weather" className="text-accent-text hover:underline">
          Choose a location
        </Link>
      </p>
    );
  }
  const { data, location, status } = state;
  if (!data) {
    return (
      <div className="border-b border-line px-2 py-1.5 max-sm:px-3">
        {status === 'loading' ? (
          <Skeleton className="h-10" />
        ) : (
          <p className="text-xs text-fg-3">Weather for {location.name} is unavailable right now.</p>
        )}
      </div>
    );
  }
  const today = localYmd(now, data.timezone);
  const days = data.days.filter((d) => d.date >= today).slice(0, 5);
  const fetched = new Date(data.fetchedAt);
  const old = data.stale || status === 'error';
  const unitLabel = data.unit === 'fahrenheit' ? '°F' : '°C';

  return (
    <section aria-label={`Weather for ${location.name}`} className="border-b border-line">
      <div className="flex items-center gap-1 px-2 pt-1 text-2xs text-fg-3 max-sm:px-3">
        <MapPin className="size-3" aria-hidden />
        <span className="truncate">{location.name}</span>
        <span>· {unitLabel}</span>
        {old && (
          <span
            className="ml-auto shrink-0"
            title="The latest forecast could not be loaded; showing the last one received."
          >
            as of {fetched.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
          </span>
        )}
      </div>
      <ol className="grid grid-cols-5 gap-0.5 px-1 pb-1.5 pt-0.5">
        {days.map((d) => (
          <DayCell
            key={d.date}
            day={d}
            label={dayLabel(d.date, today)}
            isToday={d.date === today}
          />
        ))}
      </ol>
    </section>
  );
}

function DayCell({ day, label, isToday }: { day: ForecastDay; label: string; isToday: boolean }) {
  const look = describeWeather(day.code);
  const Icon = look.icon;
  const rain = day.precipitation != null && day.precipitation >= SHOW_PRECIP_FROM;
  const summary = [
    `${label}: ${look.label}`,
    `high ${deg(day.max)}, low ${deg(day.min)}`,
    day.precipitation != null ? `${Math.round(day.precipitation)}% chance of precipitation` : null,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <li
      title={summary}
      aria-label={summary}
      className={cx(
        'flex min-w-0 flex-col items-center gap-0.5 rounded-sm px-0.5 py-1 text-center',
        isToday && 'bg-accent-soft',
      )}
    >
      <span
        className={cx('text-2xs font-medium', isToday ? 'text-accent-text' : 'text-fg-2')}
        aria-hidden
      >
        {label}
      </span>
      <Icon
        className="size-5"
        strokeWidth={1.75}
        aria-hidden
        style={{ color: colourVar(look.colour) }}
      />
      <span className="text-xs tabular-nums" aria-hidden>
        <span className="font-semibold text-fg">{deg(day.max)}</span>{' '}
        <span className="text-fg-3">{deg(day.min)}</span>
      </span>
      <span
        className={cx(
          'flex h-3.5 items-center gap-0.5 text-2xs tabular-nums text-fg-3',
          !rain && 'invisible',
        )}
        aria-hidden
      >
        <Droplets className="size-2.5" aria-hidden />
        {rain ? `${Math.round(day.precipitation!)}%` : '0%'}
      </span>
    </li>
  );
}
