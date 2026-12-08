import { Car } from 'lucide-react';
import { lazy } from 'react';
import { defineFeature } from '../types';
import { mileageCommands } from './commands';
import { mileageSearchProvider } from './search';

/**
 * Feature: mileage — saved routes and logged trips, monthly / yearly CSV. Not locked.
 * Folder owner: mileage workstream; this file belongs to the coordinator.
 */
const MileageSettings = lazy(() => import('./MileageSettings'));
const MileageWidget = lazy(() => import('./MileageWidget'));

export default defineFeature({
  id: 'mileage',
  routes: [
    {
      path: 'mileage',
      lazy: async () => ({ Component: (await import('./MileagePage')).MileagePage }),
    },
  ],
  nav: { label: 'Mileage', icon: Car, path: '/mileage', order: 75, shortcut: 'g m' },
  dashboardWidgets: [{ id: 'mileage', title: 'Mileage', order: 55, component: MileageWidget }],
  searchProvider: mileageSearchProvider,
  settingsPanels: [{ id: 'mileage', title: 'Mileage', order: 65, component: MileageSettings }],
  commands: mileageCommands,
});
