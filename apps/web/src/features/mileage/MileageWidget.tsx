import { Car } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { currentMonth, localToday, periodLabel } from '@/lib/periods';
import { Button, Field, Input, Panel, Select, Skeleton, Switch, useToast } from '@/ui';
import { useRoutes, useTrips } from './hooks';
import {
  formatMiles,
  purposeSuggestions,
  routeOptionLabel,
  sumMiles,
  tripsInPeriod,
} from './logic';
import { deleteTrip, logFromRoute, type MileageRoute } from './store';

/** The route last logged from the widget on this device (preselected next time). */
export const LAST_ROUTE_KEY = 'wf.mileage.widgetRoute';

function lastRoute(): string {
  try {
    return localStorage.getItem(LAST_ROUTE_KEY) ?? '';
  } catch {
    return '';
  }
}

/**
 * Dashboard widget: this month's miles and a quick "log for today" form: pick a saved route
 * from a dropdown (scales to dozens of routes), optionally type the purpose (the route's
 * default purpose is the placeholder), round trip, Log. Undo and Edit in the toast.
 */
export default function MileageWidget() {
  const routes = useRoutes();
  const trips = useTrips();
  const { toast, dismiss } = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [routeId, setRouteId] = useState(lastRoute);
  const [purpose, setPurpose] = useState('');
  const [roundTrip, setRoundTrip] = useState(false);
  const month = currentMonth();
  const monthMiles = sumMiles(tripsInPeriod(trips ?? [], month));
  const list = routes ?? [];
  const route = list.find((r) => r.id === routeId) ?? list[0];

  const log = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !route) return;
    setBusy(true);
    try {
      const trip = await logFromRoute(route, localToday(), roundTrip, purpose);
      try {
        localStorage.setItem(LAST_ROUTE_KEY, route.id);
      } catch {
        // ignore
      }
      setPurpose('');
      setRoundTrip(false);
      const id: number = toast({
        title: `Logged ${route.name}, ${formatMiles(trip.miles)} mi`,
        description: (
          <button
            type="button"
            className="text-accent-text underline-offset-2 hover:underline"
            onClick={() => {
              dismiss(id);
              void navigate(`/mileage?edit=${encodeURIComponent(trip.id)}`);
            }}
          >
            Edit trip
          </button>
        ),
        action: { label: 'Undo', onClick: () => void deleteTrip(trip.id) },
      });
    } finally {
      setBusy(false);
    }
  };

  const loading = routes === undefined || trips === undefined;

  return (
    <Panel
      title="Mileage"
      icon={<Car className="size-3.5" aria-hidden />}
      actions={
        <Link to="/mileage" className="px-1 text-xs text-accent-text hover:underline">
          Mileage
        </Link>
      }
    >
      {loading ? (
        <div className="flex flex-col gap-1.5 p-2">
          <Skeleton className="h-4" />
          <Skeleton className="h-6" />
        </div>
      ) : (
        <div className="flex flex-col gap-1.5 px-2 py-1.5 max-sm:px-3">
          <p className="text-xs text-fg-2">
            {periodLabel(month)}:{' '}
            <span className="font-semibold text-fg tabular-nums" data-testid="mileage-month-miles">
              {formatMiles(monthMiles)} mi
            </span>
          </p>
          {list.length === 0 || !route ? (
            <p className="text-xs text-fg-3">
              Save a route on the{' '}
              <Link to="/mileage" className="text-accent-text hover:underline">
                Mileage page
              </Link>{' '}
              to log trips here quickly.
            </p>
          ) : (
            <form
              onSubmit={(e) => void log(e)}
              aria-label="Log a trip for today"
              className="flex flex-col gap-1.5"
            >
              <Field label="Route">
                {(p) => (
                  <Select {...p} value={route.id} onChange={(e) => setRouteId(e.target.value)}>
                    {list.map((r) => (
                      <option key={r.id} value={r.id}>
                        {routeOptionLabel(r)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Purpose">
                {(p) => (
                  <Input
                    {...p}
                    value={purpose}
                    onChange={(e) => setPurpose(e.target.value)}
                    placeholder={route.defaultPurpose || 'Optional'}
                    list="mileage-widget-purposes"
                    autoComplete="off"
                  />
                )}
              </Field>
              <datalist id="mileage-widget-purposes">
                {purposeSuggestions(trips ?? [], list).map((x) => (
                  <option key={x} value={x} />
                ))}
              </datalist>
              <div className="flex items-center justify-between gap-2">
                <Switch checked={roundTrip} onCheckedChange={setRoundTrip} label="Round trip" />
                <Button type="submit" variant="primary" size="sm" disabled={busy}>
                  Log for today
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </Panel>
  );
}
