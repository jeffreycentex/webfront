import { marsSettings } from '@webfront/shared';
import { Radio } from 'lucide-react';
import { lazy } from 'react';
import { defineFeature } from '../types';
import { marsCommands } from './commands';
import { marsSearchProvider } from './search';

/**
 * Feature: mars — MARS net check-in log (Start / Pause / End, UTC, hours rounded up to 0.1,
 * monthly UTC totals and CSV). Optional: OFF until switched on in Settings > MARS net log.
 */
const MarsSettings = lazy(() => import('./MarsSettings'));

export default defineFeature({
  id: 'mars',
  enabledBy: marsSettings.enabled,
  routes: [
    {
      path: 'mars',
      lazy: async () => ({ Component: (await import('./MarsPage')).MarsPage }),
    },
  ],
  nav: { label: 'MARS', icon: Radio, path: '/mars', order: 78, shortcut: 'g n' },
  searchProvider: marsSearchProvider,
  settingsPanels: [{ id: 'mars', title: 'MARS net log', order: 68, component: MarsSettings }],
  commands: marsCommands,
});
