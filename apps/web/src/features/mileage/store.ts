import { compareBySortKey, roundMiles, sortKeyAfter, sortKeyBetween } from '@webfront/shared';
import { patch, put, reader, remove, restore, type RecordOf } from '@/data';
import { tripFromRoute } from './logic';

/** Data writes for mileage. Miles always pass through `roundMiles`. */

export type MileageRoute = RecordOf<'mileageRoutes'>;
export type MileageTrip = RecordOf<'mileageTrips'>;

export interface TripInput {
  date: string;
  from: string;
  to: string;
  miles: number;
  purpose: string;
  roundTrip: boolean;
  notes: string;
  routeId: string | null;
}

export function addTrip(input: TripInput): Promise<MileageTrip> {
  return put('mileageTrips', {
    date: input.date,
    from: input.from.trim(),
    to: input.to.trim(),
    miles: roundMiles(input.miles),
    purpose: input.purpose.trim(),
    roundTrip: input.roundTrip,
    notes: input.notes.trim(),
    routeId: input.routeId,
  });
}

export function updateTrip(id: string, input: Omit<TripInput, 'routeId'>): Promise<MileageTrip> {
  return patch('mileageTrips', id, {
    date: input.date,
    from: input.from.trim(),
    to: input.to.trim(),
    miles: roundMiles(input.miles),
    purpose: input.purpose.trim(),
    roundTrip: input.roundTrip,
    notes: input.notes.trim(),
  });
}

/** Log a trip from a saved route (fields copied; see `tripFromRoute`). */
export function logFromRoute(
  route: MileageRoute,
  date: string,
  roundTrip = false,
  purpose?: string,
): Promise<MileageTrip> {
  const trip = tripFromRoute(route, date, roundTrip);
  return addTrip(purpose?.trim() ? { ...trip, purpose } : trip);
}

export const deleteTrip = (id: string) => remove('mileageTrips', id);
export const restoreTrip = (id: string) => restore('mileageTrips', id);

export interface RouteInput {
  name: string;
  from: string;
  to: string;
  /** One-way miles. */
  miles: number;
  defaultPurpose: string;
}

async function sortedRoutes(): Promise<MileageRoute[]> {
  return (await reader.list('mileageRoutes')).sort(compareBySortKey);
}

/** Add a route at the end of the list. */
export async function addRoute(input: RouteInput): Promise<MileageRoute> {
  const routes = await sortedRoutes();
  return put('mileageRoutes', {
    name: input.name.trim(),
    from: input.from.trim(),
    to: input.to.trim(),
    miles: roundMiles(input.miles),
    defaultPurpose: input.defaultPurpose.trim(),
    sortKey: sortKeyAfter(routes.at(-1)?.sortKey),
  });
}

/** Change a route. Past trips keep their own copies of from, to, miles and purpose. */
export function updateRoute(id: string, input: RouteInput): Promise<MileageRoute> {
  return patch('mileageRoutes', id, {
    name: input.name.trim(),
    from: input.from.trim(),
    to: input.to.trim(),
    miles: roundMiles(input.miles),
    defaultPurpose: input.defaultPurpose.trim(),
  });
}

export const deleteRoute = (id: string) => remove('mileageRoutes', id);
export const restoreRoute = (id: string) => restore('mileageRoutes', id);

/** Move a route one place up (-1) or down (+1) in `sorted` (the list in sortKey order). */
export async function moveRoute(
  sorted: readonly MileageRoute[],
  id: string,
  dir: -1 | 1,
): Promise<void> {
  const i = sorted.findIndex((r) => r.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= sorted.length) return;
  // Place between the neighbour we pass and the one after it.
  const before = dir === -1 ? (sorted[j - 1]?.sortKey ?? null) : sorted[j]!.sortKey;
  const after = dir === -1 ? sorted[j]!.sortKey : (sorted[j + 1]?.sortKey ?? null);
  await patch('mileageRoutes', id, { sortKey: sortKeyBetween(before, after) });
}
