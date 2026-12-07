// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { put, reader } from '@/data';
import { describeWeather } from './codes';
import { localeUnit, resolveUnit, weatherSettings } from './settings';
import { WeatherStrip, localYmd } from './WeatherStrip';
import WeatherSettings from './WeatherSettings';

const AUSTIN = {
  name: 'Austin',
  detail: 'Texas, United States',
  latitude: 30.27,
  longitude: -97.74,
};
const NOW = Date.parse('2026-12-06T18:00:00Z');

const FORECAST = {
  unit: 'fahrenheit',
  timezone: 'America/Chicago',
  fetchedAt: '2026-12-06T17:55:00.000Z',
  stale: false,
  days: [
    { date: '2026-12-06', code: 0, max: 68.4, min: 45, precipitation: 0 },
    { date: '2026-12-07', code: 3, max: 70, min: 50, precipitation: 10 },
    { date: '2026-12-08', code: 61, max: 55.1, min: 41, precipitation: 80 },
    { date: '2026-12-09', code: null, max: 60, min: null, precipitation: 20 },
    { date: '2026-12-10', code: 95, max: 72, min: 58, precipitation: 60 },
  ],
};

const ALERTS = {
  status: 'ok',
  checkedAt: '2026-12-06T18:00:00.000Z',
  alerts: [
    {
      id: 'a1',
      event: 'Tornado Warning',
      headline: 'Tornado Warning for Travis County',
      severity: 'Extreme',
      ends: '2026-12-06T19:00:00.000Z',
    },
  ],
};

const set = (key: string, value: unknown) =>
  put('settings', { value: value as never }, { id: key });

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(async () => {
  localStorage.clear();
  fetchMock = vi.fn(async (url: string) => {
    if (url.startsWith('/api/weather/forecast')) return json(FORECAST);
    if (url.startsWith('/api/weather/geocode')) return json({ results: [AUSTIN] });
    if (url.startsWith('/api/weather/alerts')) return json(ALERTS);
    if (url.startsWith('/api/services/notifications')) return json({}, 404);
    return json({}, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  await set(weatherSettings.enabled.key, false);
  await set(weatherSettings.location.key, null);
  await set(weatherSettings.units.key, 'auto');
  await set(weatherSettings.alerts.key, 'off');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const strip = () =>
  render(
    <MemoryRouter>
      <WeatherStrip now={NOW} />
    </MemoryRouter>,
  );

describe('units and codes', () => {
  it('picks Fahrenheit for US locales and Celsius elsewhere', () => {
    expect(localeUnit('en-US')).toBe('fahrenheit');
    expect(localeUnit('en-GB')).toBe('celsius');
    expect(localeUnit('de')).toBe('celsius');
    expect(resolveUnit('celsius', 'en-US')).toBe('celsius');
    expect(resolveUnit('auto', 'es-US')).toBe('fahrenheit');
  });

  it('describes WMO codes, with a fallback', () => {
    expect(describeWeather(0).label).toBe('Clear');
    expect(describeWeather(63).label).toBe('Rain');
    expect(describeWeather(95).label).toBe('Thunderstorm');
    expect(describeWeather(null).label).toBe('Unknown');
    expect(describeWeather(12345).label).toBe('Unknown');
  });

  it('computes the local date in the forecast zone', () => {
    expect(localYmd(Date.parse('2026-12-07T03:00:00Z'), 'America/Chicago')).toBe('2026-12-06');
    expect(localYmd(Date.parse('2026-12-07T03:00:00Z'), 'Europe/Berlin')).toBe('2026-12-07');
  });
});

describe('WeatherStrip', () => {
  it('renders nothing while weather is off', async () => {
    const { container } = strip();
    await new Promise((r) => setTimeout(r, 50));
    expect(container).toBeEmptyDOMElement();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('asks for a location when on without one', async () => {
    await set(weatherSettings.enabled.key, true);
    strip();
    expect(await screen.findByRole('link', { name: 'Choose a location' })).toHaveAttribute(
      'href',
      '/settings#panel-weather',
    );
  });

  it('shows five days from the server and caches them', async () => {
    await set(weatherSettings.enabled.key, true);
    await set(weatherSettings.location.key, AUSTIN);
    await set(weatherSettings.units.key, 'fahrenheit');
    strip();
    const region = await screen.findByRole('region', { name: 'Weather for Austin' });
    await waitFor(() => expect(region.querySelectorAll('li')).toHaveLength(5));
    expect(
      screen.getByLabelText('Today: Clear, high 68°, low 45°, 0% chance of precipitation'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Light rain, high 55°, low 41°, 80% chance/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Unknown, high 60°, low –/)).toBeInTheDocument();
    const url = String(fetchMock.mock.calls[0]![0]);
    expect(url).toContain('lat=30.27');
    expect(url).toContain('unit=fahrenheit');
    expect(localStorage.getItem('wf.weather.last')).toContain('America/Chicago');
  });

  it('says so when the forecast cannot be loaded and nothing is cached', async () => {
    fetchMock.mockImplementation(async () =>
      json({ error: { code: 'weather_unavailable', message: 'x' } }, 502),
    );
    await set(weatherSettings.enabled.key, true);
    await set(weatherSettings.location.key, AUSTIN);
    strip();
    expect(await screen.findByText(/Weather for Austin is unavailable/)).toBeInTheDocument();
  });
});

describe('weather alerts in Today', () => {
  it('shows active alerts when alerts are on, even with the forecast off', async () => {
    await set(weatherSettings.location.key, AUSTIN);
    await set(weatherSettings.alerts.key, 'severe');
    strip();
    const list = await screen.findByRole('list', { name: 'Weather alerts' });
    expect(list).toHaveTextContent('Tornado Warning');
    expect(list).toHaveTextContent(/until/);
    expect(screen.getByTitle('Tornado Warning for Travis County')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith('/api/weather/forecast'))).toBe(
      false,
    );
  });

  it('does not ask the server while alerts are off', async () => {
    await set(weatherSettings.location.key, AUSTIN);
    strip();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('list', { name: 'Weather alerts' })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('WeatherSettings', () => {
  it('searches, picks a place and turns weather on', async () => {
    const user = userEvent.setup();
    render(<WeatherSettings />);
    expect(await screen.findByText('No location chosen yet.')).toBeInTheDocument();
    await user.type(screen.getByRole('textbox'), 'Austin');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await user.click(await screen.findByRole('button', { name: /Austin\s*Texas, United States/ }));
    await waitFor(async () => {
      expect((await reader.get('settings', weatherSettings.location.key))?.value).toEqual(AUSTIN);
      expect((await reader.get('settings', weatherSettings.enabled.key))?.value).toBe(true);
    });
    expect(await screen.findByRole('switch')).toHaveAttribute('aria-checked', 'true');
  });
});
