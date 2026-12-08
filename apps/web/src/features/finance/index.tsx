import { Receipt } from 'lucide-react';
import { lazy } from 'react';
import { defineFeature } from '../types';
import { expenseCommands } from './expenses/commands';
import { expensesSearchProvider } from './expenses/search';

/**
 * Feature: finance — expenses (receipts typed in by hand) behind the Finance screen lock.
 *
 * Folder ownership: `lock/` (FinanceGate, unlock UI, lock settings; the lock STATE lives in
 * `@/lib/financeLock` so other features can check it), `expenses/` (page, forms, CSV, search,
 * commands). This file and FinancePage.tsx belong to the coordinator.
 *
 * While locked, nothing from Finance may appear outside the gate: the search provider returns
 * [] and commands only navigate to /finance (the gate asks to unlock).
 */
const FinanceLockSettings = lazy(() => import('./lock/FinanceLockSettings'));

export default defineFeature({
  id: 'finance',
  routes: [
    {
      path: 'finance',
      lazy: async () => ({ Component: (await import('./FinancePage')).FinancePage }),
    },
  ],
  nav: { label: 'Finance', icon: Receipt, path: '/finance', order: 70, shortcut: 'g f' },
  searchProvider: expensesSearchProvider,
  settingsPanels: [
    { id: 'finance', title: 'Finance lock', order: 60, component: FinanceLockSettings },
  ],
  commands: expenseCommands,
});
