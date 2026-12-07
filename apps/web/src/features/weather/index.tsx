import { lazy } from 'react';
import { defineFeature } from '../types';

/**
 * Feature: weather. A 5-day forecast drawn inside the calendar's Today widget (WeatherStrip) and
 * a settings panel to turn it on, pick the place and the units. Data comes from Open-Meteo via
 * the server's /api/weather proxy.
 */
const WeatherSettings = lazy(() => import('./WeatherSettings'));

export default defineFeature({
  id: 'weather',
  routes: [],
  settingsPanels: [{ id: 'weather', title: 'Weather', order: 45, component: WeatherSettings }],
});
