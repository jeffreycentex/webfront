import type { SearchProvider } from '../../types';

/**
 * PHASE 0 STUB (owner: expenses workstream). Must return [] whenever `isFinanceUnlocked()`
 * (from `@/lib/financeLock`) is false.
 */
export const expensesSearchProvider: SearchProvider = {
  id: 'finance',
  label: 'Finance',
  search: async () => [],
};
