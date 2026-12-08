import { Receipt } from 'lucide-react';
import { reader } from '@/data';
import { isFinanceUnlocked } from '@/lib/financeLock';
import { formatCents } from '@/lib/money';
import { localToday } from '@/lib/periods';
import type { SearchProvider, SearchResult } from '../../types';
import { compareNewestFirst, fold, formatDay, type Expense } from './logic';

/** How well `query` matches one expense: 1 for "what", less for the other fields; 0 = no match. */
export function scoreExpense(e: Expense, query: string): number {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return 0;
  const fields: [string, number][] = [
    [fold(e.what), 1],
    [fold(e.where), 0.7],
    [fold(e.category), 0.6],
    [fold(e.purpose), 0.6],
    [fold(e.notes), 0.4],
  ];
  let score = 0;
  for (const w of words) {
    let best = 0;
    for (const [text, weight] of fields) {
      if (!text.includes(w)) continue;
      const s = text.startsWith(w) ? weight : weight * 0.8;
      if (s > best) best = s;
    }
    if (best === 0) return 0;
    score += best;
  }
  return score / words.length;
}

/**
 * Search over expenses. Returns nothing while Finance is locked (checked before AND after the
 * read, so a lock during the query still hides results). Never throws.
 */
export const expensesSearchProvider: SearchProvider = {
  id: 'finance',
  label: 'Finance',
  async search(query, limit): Promise<SearchResult[]> {
    try {
      if (!isFinanceUnlocked()) return [];
      const q = query.trim();
      if (!q) return [];
      const all = await reader.list('expenses');
      if (!isFinanceUnlocked()) return [];
      const today = localToday();
      return all
        .map((e) => ({ e, s: scoreExpense(e, q) }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s || compareNewestFirst(a.e, b.e))
        .slice(0, Math.max(0, limit))
        .map(({ e, s }) => ({
          id: e.id,
          title: e.what,
          subtitle: `${formatDay(e.date, today)} · ${formatCents(e.amountCents)}`,
          href: '/finance',
          score: s,
          icon: Receipt,
        }));
    } catch {
      return [];
    }
  },
};
