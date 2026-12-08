import { Car } from 'lucide-react';
import { reader } from '@/data';
import type { SearchProvider, SearchResult } from '../types';
import { formatMiles, formatTripDate, matchScore } from './logic';

const where = (from: string, to: string) => (from && to ? `${from} → ${to}` : from || to);

/** Search saved routes (name, from, to) and logged trips (purpose, from, to). Never throws. */
export const mileageSearchProvider: SearchProvider = {
  id: 'mileage',
  label: 'Mileage',
  async search(query, limit): Promise<SearchResult[]> {
    try {
      const q = query.trim();
      if (!q || limit <= 0) return [];
      const [routes, trips] = await Promise.all([
        reader.list('mileageRoutes'),
        reader.list('mileageTrips'),
      ]);
      const results: SearchResult[] = [];
      for (const r of routes) {
        const s = Math.max(
          matchScore(r.name, q),
          matchScore(r.from, q) * 0.8,
          matchScore(r.to, q) * 0.8,
        );
        if (s > 0)
          results.push({
            id: `route:${r.id}`,
            title: r.name,
            subtitle: `Saved route · ${formatMiles(r.miles)} mi`,
            href: '/mileage',
            score: s,
            icon: Car,
          });
      }
      // Trips: newest first, so ties favour recent ones.
      const sorted = [...trips].sort(
        (a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id),
      );
      for (const t of sorted) {
        const s = Math.max(
          matchScore(t.purpose, q) * 0.7,
          matchScore(t.from, q) * 0.6,
          matchScore(t.to, q) * 0.6,
        );
        if (s > 0)
          results.push({
            id: `trip:${t.id}`,
            title: where(t.from, t.to) || 'Trip',
            subtitle: [formatTripDate(t.date, true), t.purpose, `${formatMiles(t.miles)} mi`]
              .filter(Boolean)
              .join(' · '),
            href: '/mileage',
            score: s,
            icon: Car,
          });
      }
      // Stable sort keeps routes before trips and newer trips first on equal scores.
      return results.sort((a, b) => b.score - a.score).slice(0, limit);
    } catch {
      return [];
    }
  },
};
