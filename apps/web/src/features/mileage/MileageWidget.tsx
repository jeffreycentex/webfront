import { Car } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { currentMonth, localToday, periodLabel } from '@/lib/periods';
import { Button, Panel, Skeleton, useToast } from '@/ui';
import { useRoutes, useTrips } from './hooks';
import { formatMiles, sumMiles, tripsInPeriod } from './logic';
import { deleteTrip, logFromRoute, type MileageRoute } from './store';

/** Most saved routes shown as one-tap buttons. */
export const WIDGET_ROUTES = 6;

/**
 * Dashboard widget: this month's miles and one-tap buttons for the first saved routes. A tap
 * logs the route for today (one way, the route's purpose) with Undo and Edit in the toast.
 */
export default function MileageWidget() {
  const routes = useRoutes();
  const trips = useTrips();
  const { toast, dismiss } = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  const month = currentMonth();
  const monthMiles = sumMiles(tripsInPeriod(trips ?? [], month));

  const log = async (r: MileageRoute) => {
    if (busy) return;
    setBusy(r.id);
    try {
      const trip = await logFromRoute(r, localToday());
      const id: number = toast({
        title: `Logged ${r.name}, ${formatMiles(trip.miles)} mi`,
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
      setBusy(null);
    }
  };

  const loading = routes === undefined || trips === undefined;
  const shown = (routes ?? []).slice(0, WIDGET_ROUTES);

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
          {shown.length === 0 ? (
            <p className="text-xs text-fg-3">
              Save a route on the{' '}
              <Link to="/mileage" className="text-accent-text hover:underline">
                Mileage page
              </Link>{' '}
              to log trips here with one tap.
            </p>
          ) : (
            <div role="group" aria-label="Log a trip for today" className="flex flex-wrap gap-1">
              {shown.map((r) => (
                <Button
                  key={r.id}
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => void log(r)}
                  aria-label={`Log ${r.name}, ${formatMiles(r.miles)} mi`}
                  className="max-w-full"
                >
                  <span className="truncate">{r.name}</span>
                  <span className="shrink-0 text-fg-3 tabular-nums">{formatMiles(r.miles)} mi</span>
                </Button>
              ))}
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}
