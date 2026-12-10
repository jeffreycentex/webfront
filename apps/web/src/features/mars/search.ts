import { Radio } from 'lucide-react';
import { reader } from '@/data';
import type { SearchProvider, SearchResult } from '../types';
import { activeMs, formatTenths, matchScore, tenthsOf, utcDate, utcTime } from './logic';

/** Search logged check-ins by net, frequency and comment. Never throws. */
export const marsSearchProvider: SearchProvider = {
  id: 'mars',
  label: 'MARS',
  async search(query, limit): Promise<SearchResult[]> {
    try {
      const q = query.trim();
      if (!q || limit <= 0) return [];
      const all = (await reader.list('marsCheckins')).filter((c) => c.endedAt !== null);
      all.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
      const results: SearchResult[] = [];
      for (const c of all) {
        const s = Math.max(
          matchScore(c.net, q) * 0.8,
          matchScore(c.freq, q) * 0.6,
          matchScore(c.comment, q) * 0.5,
        );
        if (s > 0)
          results.push({
            id: c.id,
            title: c.net || 'Net check-in',
            subtitle: [
              `${utcDate(c.startedAt)} ${utcTime(c.startedAt)}Z`,
              `${formatTenths(tenthsOf(activeMs(c)))} h`,
              c.comment,
            ]
              .filter(Boolean)
              .join(' · '),
            href: `/mars?edit=${encodeURIComponent(c.id)}`,
            score: s,
            icon: Radio,
          });
      }
      return results.sort((a, b) => b.score - a.score).slice(0, limit);
    } catch {
      return [];
    }
  },
};
