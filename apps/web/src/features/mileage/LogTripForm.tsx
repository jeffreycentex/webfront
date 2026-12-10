import { useState, type FormEvent } from 'react';
import { localToday } from '@/lib/periods';
import { Button, Checkbox, Field, Input, Panel, Select, useToast } from '@/ui';
import { defaultRouteName, entryMiles, formatMiles, parseMiles, routeOptionLabel } from './logic';
import { addRoute, addTrip, deleteTrip, type MileageRoute } from './store';
import {
  TripFields,
  hasErrors,
  tripDraftErrors,
  type TripDraft,
  type TripDraftErrors,
  draftOneWayMiles,
} from './TripFields';

const empty = (date: string): TripDraft => ({
  date,
  from: '',
  to: '',
  miles: '',
  roundTrip: false,
  purpose: '',
  notes: '',
});

/**
 * "Log a trip": tap a saved route to fill the form (from, to, miles, purpose), or type one and
 * optionally save it as a route. Enter submits.
 */
export function LogTripForm({
  routes,
  purposes,
}: {
  routes: readonly MileageRoute[];
  purposes: readonly string[];
}) {
  const { toast } = useToast();
  const [draft, setDraft] = useState<TripDraft>(() => empty(localToday()));
  const [routeId, setRouteId] = useState<string | null>(null);
  const [saveAsRoute, setSaveAsRoute] = useState(false);
  const [routeName, setRouteName] = useState('');
  const [errors, setErrors] = useState<TripDraftErrors>({});
  const [busy, setBusy] = useState(false);

  const pick = (r: MileageRoute) => {
    setRouteId(r.id);
    setSaveAsRoute(false);
    setErrors({});
    setDraft((d) => ({
      ...d,
      from: r.from,
      to: r.to,
      miles: String(entryMiles(r.miles, d.roundTrip)),
      oneWay: d.roundTrip ? r.miles : null,
      purpose: r.defaultPurpose,
    }));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const errs = tripDraftErrors(draft, routeId === null);
    setErrors(errs);
    if (hasErrors(errs)) return;
    const miles = parseMiles(draft.miles)!;
    setBusy(true);
    try {
      const trip = await addTrip({ ...draft, miles, routeId });
      let savedRoute = '';
      if (routeId === null && saveAsRoute) {
        const name = routeName.trim() || defaultRouteName(draft.from, draft.to);
        await addRoute({
          name,
          from: draft.from,
          to: draft.to,
          miles: draftOneWayMiles(draft, miles),
          defaultPurpose: draft.purpose,
        });
        savedRoute = name;
      }
      toast({
        title: `Logged ${formatMiles(miles)} mi`,
        description: savedRoute ? `Saved route: ${savedRoute}` : undefined,
        action: { label: 'Undo', onClick: () => void deleteTrip(trip.id) },
      });
      setDraft((d) => ({ ...empty(d.date) }));
      setRouteId(null);
      setSaveAsRoute(false);
      setRouteName('');
      setErrors({});
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="Log a trip" flush={false}>
      <form onSubmit={submit} aria-label="Log a trip" className="flex flex-col gap-2">
        {routes.length > 0 && (
          <Field label="Saved route" className="max-w-xl">
            {(p) => (
              <Select
                {...p}
                value={routeId ?? ''}
                onChange={(e) => {
                  const r = routes.find((x) => x.id === e.target.value);
                  if (r) pick(r);
                  else setRouteId(null);
                }}
              >
                <option value="">None (type the trip below)</option>
                {routes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {routeOptionLabel(r)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <TripFields
          draft={draft}
          onChange={setDraft}
          errors={errors}
          purposes={purposes}
          onPlaceEdited={() => setRouteId(null)}
        />
        <div className="flex flex-wrap items-end gap-2">
          {routeId === null && (
            <>
              <Checkbox
                label="Save as route"
                checked={saveAsRoute}
                onChange={(e) => setSaveAsRoute(e.target.checked)}
              />
              {saveAsRoute && (
                <Field label="Route name" className="min-w-48 flex-1">
                  {(p) => (
                    <Input
                      {...p}
                      maxLength={200}
                      value={routeName}
                      placeholder={defaultRouteName(draft.from, draft.to)}
                      onChange={(e) => setRouteName(e.target.value)}
                    />
                  )}
                </Field>
              )}
            </>
          )}
          <Button type="submit" variant="primary" disabled={busy} className="ml-auto">
            Log trip
          </Button>
        </div>
      </form>
    </Panel>
  );
}
