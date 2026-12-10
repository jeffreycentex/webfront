import { ArrowDown, ArrowUp, Pencil, Plus, Route as RouteIcon, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  Button,
  EmptyState,
  Field,
  IconButton,
  Input,
  Panel,
  Sheet,
  useIsPhone,
  useToast,
} from '@/ui';
import {
  defaultRouteName,
  formatMiles,
  matchScore,
  milesError,
  milesInputText,
  parseMiles,
} from './logic';
import {
  addRoute,
  deleteRoute,
  moveRoute,
  restoreRoute,
  updateRoute,
  type MileageRoute,
} from './store';

/** A filter box is shown above the list once there are more routes than this. */
export const FILTER_FROM = 8;

/**
 * Saved routes: add, edit, delete (Undo), reorder (the order of the dropdowns) and filter.
 * Editing never changes logged trips. Reordering is off while a filter is applied.
 */
export function RoutesManager({
  routes,
  purposes,
}: {
  routes: readonly MileageRoute[];
  purposes: readonly string[];
}) {
  const { toast } = useToast();
  // null: closed; 'new': adding; otherwise the route being edited.
  const [editing, setEditing] = useState<MileageRoute | 'new' | null>(null);
  const [filter, setFilter] = useState('');
  const q = filter.trim();
  const shown = q
    ? routes.filter((r) =>
        [r.name, r.from, r.to, r.defaultPurpose].some((t) => matchScore(t, q) > 0),
      )
    : routes;

  const del = (r: MileageRoute) => {
    void deleteRoute(r.id);
    toast({
      title: `Deleted route ${r.name}`,
      description: 'Trips already logged are kept.',
      action: { label: 'Undo', onClick: () => void restoreRoute(r.id) },
    });
  };

  return (
    <Panel
      title="Saved routes"
      icon={<RouteIcon className="size-3.5" aria-hidden />}
      actions={
        <Button size="sm" variant="ghost" onClick={() => setEditing('new')}>
          <Plus aria-hidden className="size-3.5" /> Add route
        </Button>
      }
    >
      {routes.length === 0 ? (
        <EmptyState title="No saved routes" className="py-3">
          Save trips you make often, like home to the office, to log them with one tap.
        </EmptyState>
      ) : (
        <>
          {routes.length > FILTER_FROM && (
            <div className="border-b border-line px-2 py-1.5 max-sm:px-3">
              <Input
                type="search"
                aria-label="Filter saved routes"
                placeholder={`Filter ${routes.length} routes`}
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </div>
          )}
          {shown.length === 0 && (
            <p className="px-3 py-2 text-xs text-fg-3">No routes match “{q}”.</p>
          )}
          <ul className="divide-y divide-line" aria-label="Saved routes">
            {shown.map((r) => {
              const i = routes.indexOf(r);
              return (
                <li
                  key={r.id}
                  className="flex min-h-(--row-h) items-center gap-1 px-2 py-0.5 text-sm max-sm:px-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{r.name}</p>
                    <p className="truncate text-xs text-fg-3">
                      {[r.from && r.to ? `${r.from} → ${r.to}` : r.from || r.to, r.defaultPurpose]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-fg-2 tabular-nums">
                    {formatMiles(r.miles)} mi
                  </span>
                  <IconButton
                    size="sm"
                    label={`Move ${r.name} up`}
                    icon={<ArrowUp />}
                    disabled={i === 0 || q !== ''}
                    onClick={() => void moveRoute(routes, r.id, -1)}
                  />
                  <IconButton
                    size="sm"
                    label={`Move ${r.name} down`}
                    icon={<ArrowDown />}
                    disabled={i === routes.length - 1 || q !== ''}
                    onClick={() => void moveRoute(routes, r.id, 1)}
                  />
                  <IconButton
                    size="sm"
                    label={`Edit ${r.name}`}
                    icon={<Pencil />}
                    onClick={() => setEditing(r)}
                  />
                  <IconButton
                    size="sm"
                    label={`Delete ${r.name}`}
                    icon={<Trash2 />}
                    onClick={() => del(r)}
                  />
                </li>
              );
            })}
          </ul>
        </>
      )}
      <RouteSheet editing={editing} purposes={purposes} onClose={() => setEditing(null)} />
    </Panel>
  );
}

function RouteSheet({
  editing,
  purposes,
  onClose,
}: {
  editing: MileageRoute | 'new' | null;
  purposes: readonly string[];
  onClose: () => void;
}) {
  const phone = useIsPhone();
  return (
    <Sheet
      open={editing !== null}
      onClose={onClose}
      title={editing === 'new' ? 'Add route' : 'Edit route'}
      side={phone ? 'bottom' : 'right'}
    >
      {editing !== null && (
        <RouteForm
          key={editing === 'new' ? 'new' : editing.id}
          route={editing === 'new' ? null : editing}
          purposes={purposes}
          onClose={onClose}
        />
      )}
    </Sheet>
  );
}

function RouteForm({
  route,
  purposes,
  onClose,
}: {
  route: MileageRoute | null;
  purposes: readonly string[];
  onClose: () => void;
}) {
  const [name, setName] = useState(route?.name ?? '');
  const [from, setFrom] = useState(route?.from ?? '');
  const [to, setTo] = useState(route?.to ?? '');
  const [miles, setMiles] = useState(route ? milesInputText(route.miles) : '');
  const [purpose, setPurpose] = useState(route?.defaultPurpose ?? '');
  const [errors, setErrors] = useState<{ miles?: string }>({});

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const m = milesError(miles);
    setErrors(m ? { miles: m } : {});
    if (m) return;
    const input = {
      name: name.trim() || defaultRouteName(from, to),
      from,
      to,
      miles: parseMiles(miles)!,
      defaultPurpose: purpose,
    };
    if (route) await updateRoute(route.id, input);
    else await addRoute(input);
    onClose();
  };

  return (
    <form
      onSubmit={save}
      aria-label={route ? 'Edit route' : 'Add route'}
      className="flex flex-col gap-3"
    >
      <Field label="Name" hint={`Leave empty for "${defaultRouteName(from, to)}".`}>
        {(p) => (
          <Input
            {...p}
            maxLength={200}
            value={name}
            data-autofocus
            onChange={(e) => setName(e.target.value)}
          />
        )}
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="From">
          {(p) => (
            <Input {...p} maxLength={200} value={from} onChange={(e) => setFrom(e.target.value)} />
          )}
        </Field>
        <Field label="To">
          {(p) => (
            <Input {...p} maxLength={200} value={to} onChange={(e) => setTo(e.target.value)} />
          )}
        </Field>
      </div>
      <Field label="Miles one way" error={errors.miles}>
        {(p) => (
          <Input
            {...p}
            inputMode="decimal"
            autoComplete="off"
            value={miles}
            onChange={(e) => setMiles(e.target.value)}
          />
        )}
      </Field>
      <Field label="Default purpose">
        {(p) => (
          <>
            <Input
              {...p}
              list="mileage-route-purposes"
              maxLength={200}
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
            />
            <datalist id="mileage-route-purposes">
              {purposes.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </>
        )}
      </Field>
      {route && <p className="text-xs text-fg-3">Trips already logged keep their own details.</p>}
      <div className="flex justify-end gap-1.5">
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary">
          Save
        </Button>
      </div>
    </form>
  );
}
