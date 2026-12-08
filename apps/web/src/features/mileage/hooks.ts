import { compareBySortKey, mileageSettings } from '@webfront/shared';
import { useMemo } from 'react';
import { useCollection } from '@/data';
import { useSetting } from '../settings/useSetting';
import { purposeSuggestions } from './logic';
import type { MileageRoute, MileageTrip } from './store';

/** Saved routes in sortKey order (undefined while loading). */
export function useRoutes(): MileageRoute[] | undefined {
  const routes = useCollection('mileageRoutes');
  return useMemo(() => routes && [...routes].sort(compareBySortKey), [routes]);
}

/** All logged trips (undefined while loading). */
export function useTrips(): MileageTrip[] | undefined {
  return useCollection('mileageTrips');
}

/** Earlier purposes, for the purpose field's suggestions. */
export function usePurposes(
  trips: readonly MileageTrip[] | undefined,
  routes: readonly MileageRoute[] | undefined,
): string[] {
  return useMemo(() => purposeSuggestions(trips ?? [], routes ?? []), [trips, routes]);
}

/** The per-year rates setting (dollars per mile). */
export function useRates() {
  return useSetting(mileageSettings.rates);
}
