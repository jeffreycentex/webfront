import { Car, Download, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { downloadCsv, toCsv } from '@/lib/csv';
import { formatCents } from '@/lib/money';
import { currentMonth, periodLabel, type Period } from '@/lib/periods';
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  PageHeader,
  Panel,
  PeriodNav,
  Skeleton,
  useToast,
} from '@/ui';
import { usePurposes, useRates, useRoutes, useTrips } from './hooks';
import { LogTripForm } from './LogTripForm';
import {
  buildCsvRows,
  csvFilename,
  formatMiles,
  formatRate,
  formatTripDate,
  periodTotals,
  tripsInPeriod,
} from './logic';
import { RoutesManager } from './RoutesManager';
import { deleteTrip, restoreTrip, type MileageTrip } from './store';
import { TripSheet } from './TripSheet';

/** /mileage: log trips (from saved routes or typed), the period's trips and totals, CSV export. */
export function MileagePage() {
  const routes = useRoutes();
  const trips = useTrips();
  const [rates] = useRates();
  const purposes = usePurposes(trips, routes);
  const [period, setPeriod] = useState<Period>(() => currentMonth());
  const [params, setParams] = useSearchParams();
  const editId = params.get('edit');
  const { toast } = useToast();

  const shown = useMemo(() => tripsInPeriod(trips ?? [], period), [trips, period]);
  const totals = useMemo(() => periodTotals(shown, period, rates), [shown, period, rates]);

  const openEdit = (id: string | null) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (id) next.set('edit', id);
        else next.delete('edit');
        return next;
      },
      { replace: true },
    );

  const del = (t: MileageTrip) => {
    void deleteTrip(t.id);
    toast({
      title: 'Trip deleted',
      description: `${formatTripDate(t.date)}, ${formatMiles(t.miles)} mi`,
      action: { label: 'Undo', onClick: () => void restoreTrip(t.id) },
    });
  };

  const exportCsv = () => {
    const { header, rows } = buildCsvRows(trips ?? [], period, rates);
    downloadCsv(csvFilename(period), toCsv(header, rows));
  };

  const loading = routes === undefined || trips === undefined;

  return (
    <div className="wf-page mx-auto flex w-full max-w-6xl flex-col gap-3">
      <PageHeader
        title="Mileage"
        icon={<Car aria-hidden />}
        actions={
          <Button size="sm" onClick={exportCsv} disabled={loading}>
            <Download aria-hidden className="size-3.5" /> Export CSV
          </Button>
        }
      >
        <PeriodNav value={period} onChange={setPeriod} />
      </PageHeader>

      {loading ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-24" />
          <Skeleton className="h-32" />
        </div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex min-w-0 flex-col gap-3">
            <LogTripForm routes={routes} purposes={purposes} />
            <Panel title={`Trips: ${periodLabel(period)}`}>
              <dl
                aria-label="Totals"
                className="flex flex-wrap items-center gap-x-4 gap-y-0.5 border-b border-line bg-surface-2 px-2 py-1 text-xs tabular-nums max-sm:px-3"
              >
                <div className="flex gap-1">
                  <dt className="text-fg-3">Trips</dt>
                  <dd className="font-semibold">{totals.count}</dd>
                </div>
                <div className="flex gap-1">
                  <dt className="text-fg-3">Miles</dt>
                  <dd className="font-semibold">{formatMiles(totals.miles)}</dd>
                </div>
                {totals.amountCents !== null && totals.rate !== null && (
                  <div className="flex gap-1">
                    <dt className="text-fg-3">Amount</dt>
                    <dd>
                      <span className="font-semibold">{formatCents(totals.amountCents)}</span>
                      <span className="text-fg-3"> at {formatRate(totals.rate)}/mi</span>
                    </dd>
                  </div>
                )}
              </dl>
              {shown.length === 0 ? (
                <EmptyState title="No trips" className="py-4">
                  Nothing logged for {periodLabel(period)}.
                </EmptyState>
              ) : (
                <ul className="divide-y divide-line" aria-label="Trips">
                  {shown.map((t) => (
                    <TripRow key={t.id} trip={t} onEdit={() => openEdit(t.id)} onDelete={del} />
                  ))}
                </ul>
              )}
            </Panel>
          </div>
          <RoutesManager routes={routes} purposes={purposes} />
        </div>
      )}
      <TripSheet
        tripId={editId}
        purposes={purposes}
        onClose={() => openEdit(null)}
        onDelete={del}
      />
    </div>
  );
}

function TripRow({
  trip,
  onEdit,
  onDelete,
}: {
  trip: MileageTrip;
  onEdit: () => void;
  onDelete: (t: MileageTrip) => void;
}) {
  const where = trip.from && trip.to ? `${trip.from} → ${trip.to}` : trip.from || trip.to || '—';
  return (
    <li className="group/row flex min-h-(--row-h) items-center gap-1 px-2 text-sm hover:bg-surface-2 max-sm:px-3">
      <button
        type="button"
        onClick={onEdit}
        aria-label={`Edit trip ${where}, ${formatTripDate(trip.date, true)}`}
        className="flex min-h-[inherit] min-w-0 flex-1 items-center gap-2 py-0.5 text-left max-sm:flex-wrap max-sm:gap-x-2 max-sm:gap-y-0"
      >
        <span className="w-20 shrink-0 text-xs text-fg-2 tabular-nums">
          {formatTripDate(trip.date)}
        </span>
        <span className="min-w-0 flex-1 truncate">
          {where}
          {trip.purpose && <span className="text-fg-3"> · {trip.purpose}</span>}
        </span>
        {trip.roundTrip && <Badge>Round trip</Badge>}
        <span className="w-16 shrink-0 text-right font-medium tabular-nums">
          {formatMiles(trip.miles)} mi
        </span>
      </button>
      <IconButton
        size="sm"
        label={`Delete trip ${where}, ${formatTripDate(trip.date, true)}`}
        icon={<Trash2 />}
        onClick={() => onDelete(trip)}
      />
    </li>
  );
}
