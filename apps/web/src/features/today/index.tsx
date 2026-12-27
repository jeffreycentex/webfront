import { todaySettings } from '@webfront/shared';
import { CalendarCheck } from 'lucide-react';
import { lazy } from 'react';
import { defineFeature } from '../types';

/**
 * Feature: today — the day's habits (server-only habit tracker) and its journal entry (a wiki
 * page). Optional: OFF until switched on in Settings > Today. See
 * docs/PLAN-2026-12-journal-habits.md.
 */
const TodaySettings = lazy(() => import('./TodaySettings'));
const HabitsSettings = lazy(() => import('./HabitsSettings'));

export default defineFeature({
  id: 'today',
  enabledBy: todaySettings.enabled,
  routes: [
    {
      path: 'today',
      lazy: async () => ({ Component: (await import('./TodayPage')).TodayPage }),
    },
    {
      path: 'today/trends',
      lazy: async () => ({ Component: (await import('./TrendsPage')).TrendsPage }),
    },
  ],
  nav: { label: 'Today', icon: CalendarCheck, path: '/today', order: 55, shortcut: 'g d' },
  settingsPanels: [
    { id: 'today', title: 'Today', order: 66, component: TodaySettings },
    { id: 'habits', title: 'Habits', order: 67, component: HabitsSettings },
  ],
  commands: [
    {
      id: 'today.yesterday',
      title: 'Yesterday: habits and journal',
      keywords: ['yesterday', 'habits', 'journal'],
      run: ({ navigate }) => {
        const d = new Date();
        d.setDate(d.getDate() - 1);
        const pad = (n: number) => String(n).padStart(2, '0');
        void navigate(
          `/today?date=${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
        );
      },
    },
    {
      id: 'today.trends',
      title: 'Habit trends',
      keywords: ['habits', 'trends', 'streak', 'chart', 'stats'],
      run: ({ navigate }) => void navigate('/today/trends'),
    },
  ],
});
