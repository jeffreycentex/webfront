import {
  notificationConfigResponseSchema,
  type AlertLevel,
  type WeatherLocation,
} from '@webfront/shared';
import { MapPin } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '@/lib/api';
import { Button, Field, Input, Select, Spinner, Switch, useOnline } from '@/ui';
import { useSetting } from '../settings/useSetting';
import { searchPlaces } from './api';
import { localeUnit, weatherSettings } from './settings';

/** Settings panel: turn the dashboard forecast on or off, pick the place and the units. */
export default function WeatherSettings() {
  const [enabled, setEnabled] = useSetting(weatherSettings.enabled);
  const [location, setLocation] = useSetting(weatherSettings.location);
  const [units, setUnits] = useSetting(weatherSettings.units);
  const [alertLevel, setAlertLevel] = useSetting(weatherSettings.alerts);
  const [pushover, setPushover] = useState<'unknown' | 'on' | 'off'>('unknown');
  const online = useOnline();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<WeatherLocation[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Whether Pushover alerts are on (Settings, Notifications); only used for a hint.
  useEffect(() => {
    if (alertLevel === 'off' || !online) return;
    let live = true;
    apiFetch('/api/services/notifications', { schema: notificationConfigResponseSchema }).then(
      (c) => live && setPushover(c.enabled && c.configured && !c.delivery.paused ? 'on' : 'off'),
      () => live && setPushover('unknown'),
    );
    return () => {
      live = false;
    };
  }, [alertLevel, online]);

  const search = async (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (q.length < 2) return setError('Type at least 2 letters.');
    setBusy(true);
    setError(null);
    try {
      const found = await searchPlaces(q);
      setResults(found);
      if (found.length === 0) setError('No places found. Try a city name or a postal code.');
    } catch {
      setResults(null);
      setError('Could not search right now. Check that the server is reachable.');
    } finally {
      setBusy(false);
    }
  };

  const pick = async (loc: WeatherLocation) => {
    await setLocation(loc);
    if (!enabled) await setEnabled(true);
    setResults(null);
    setQuery('');
  };

  const auto = localeUnit() === 'fahrenheit' ? '°F' : '°C';

  return (
    <div className="flex max-w-xl flex-col gap-2 text-sm">
      <Switch
        checked={enabled}
        onCheckedChange={(v) => void setEnabled(v)}
        label="Show a 5-day forecast in Today on the home page"
      />
      <p className="flex items-center gap-1.5 text-xs text-fg-2">
        <MapPin className="size-3.5 shrink-0" aria-hidden />
        {location ? (
          <span>
            <span className="font-medium text-fg">{location.name}</span>
            {location.detail && <span className="text-fg-3">, {location.detail}</span>}
          </span>
        ) : (
          <span className="text-fg-3">No location chosen yet.</span>
        )}
      </p>
      <form onSubmit={(e) => void search(e)} className="flex items-end gap-2">
        <Field label={location ? 'Change location' : 'Location'} className="flex-1" error={error}>
          {(p) => (
            <Input
              {...p}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="City or postal code, e.g. Austin, TX"
              autoComplete="off"
            />
          )}
        </Field>
        <Button type="submit" disabled={busy || !online}>
          {busy ? <Spinner label="Searching" /> : 'Search'}
        </Button>
      </form>
      {!online && <p className="text-xs text-fg-3">Searching needs a connection to the server.</p>}
      {results && results.length > 0 && (
        <ul
          aria-label="Matching places"
          className="divide-y divide-line overflow-hidden rounded-md border border-line"
        >
          {results.map((r) => (
            <li key={`${r.latitude},${r.longitude}`}>
              <button
                type="button"
                onClick={() => void pick(r)}
                className="flex w-full items-baseline gap-2 px-2 py-1 text-left hover:bg-surface-2 focus-visible:bg-surface-2"
              >
                <span className="font-medium">{r.name}</span>
                <span className="truncate text-xs text-fg-3">{r.detail}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Field label="Temperature units">
        {(p) => (
          <Select
            {...p}
            value={units}
            onChange={(e) => void setUnits(e.target.value as typeof units)}
          >
            <option value="auto">Automatic for this device ({auto})</option>
            <option value="fahrenheit">Fahrenheit (°F)</option>
            <option value="celsius">Celsius (°C)</option>
          </Select>
        )}
      </Field>
      <Field
        label="Severe weather alerts (US only)"
        hint="From the National Weather Service: shown at the top of Today and sent to your phone through Pushover."
      >
        {(p) => (
          <Select
            {...p}
            value={alertLevel}
            onChange={(e) => void setAlertLevel(e.target.value as AlertLevel)}
          >
            <option value="off">Off</option>
            <option value="severe">Severe and extreme</option>
            <option value="moderate">Moderate, severe and extreme</option>
          </Select>
        )}
      </Field>
      {alertLevel !== 'off' && !location && (
        <p className="text-xs text-warn-text">Choose a location above to receive alerts.</p>
      )}
      {alertLevel !== 'off' && pushover === 'off' && (
        <p className="text-xs text-fg-2">
          Phone alerts are off: turn on Pushover in{' '}
          <a href="#notifications" className="text-accent-text hover:underline">
            Notifications
          </a>
          . Alerts still show in Today.
        </p>
      )}
      <p className="text-xs text-fg-3">
        Forecasts come from Open-Meteo through your Webfront server; only the rounded coordinates
        are sent. Location search uses GeoNames data via Open-Meteo.
      </p>
    </div>
  );
}
