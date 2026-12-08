import { useId } from 'react';
import { Field, Input, Switch, cx } from '@/ui';
import { milesError, milesInputText, oneWayMiles, parseMiles } from './logic';

/** Editable state of a trip form (log form and edit sheet share it). */
export interface TripDraft {
  date: string;
  from: string;
  to: string;
  /** Total miles as typed (already doubled for a round trip). */
  miles: string;
  roundTrip: boolean;
  purpose: string;
  notes: string;
  /**
   * The one-way miles the round trip was doubled from, so turning "Round trip" off (or saving
   * the trip as a route) gives back exactly that distance instead of a rounded half
   * (12.3 → 24.6 → 12.3, not 12.3 → 6.2 → 12.4 for odd tenths). Cleared when miles are typed.
   */
  oneWay?: number | null;
}

export interface TripDraftErrors {
  date?: string;
  from?: string;
  to?: string;
  miles?: string;
}

/** Validate a draft. Places are required only for a hand-typed trip. */
export function tripDraftErrors(d: TripDraft, requirePlaces: boolean): TripDraftErrors {
  const e: TripDraftErrors = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) e.date = 'Pick a date.';
  if (requirePlaces && !d.from.trim()) e.from = 'Enter where you started.';
  if (requirePlaces && !d.to.trim()) e.to = 'Enter where you went.';
  const m = milesError(d.miles);
  if (m) e.miles = m;
  return e;
}

export const hasErrors = (e: TripDraftErrors) => Object.keys(e).length > 0;

/** The new draft after flipping "Round trip": the miles shown double or halve. */
export function toggleRoundTrip(d: TripDraft, roundTrip: boolean): TripDraft {
  const m = parseMiles(d.miles);
  if (m === null || roundTrip === d.roundTrip) return { ...d, roundTrip };
  if (roundTrip) return { ...d, roundTrip, oneWay: m, miles: milesInputText(m * 2) };
  const back = d.oneWay ?? m / 2;
  return { ...d, roundTrip, oneWay: null, miles: milesInputText(back) };
}

/** One-way miles of a draft: the remembered distance when the total was not retyped. */
export function draftOneWayMiles(d: TripDraft, total: number): number {
  return d.roundTrip ? (d.oneWay ?? oneWayMiles(total, true)) : total;
}

/**
 * Date, From, To, Miles, Round trip, Purpose and Notes. `onPlaceEdited` fires when From or To
 * is typed into (the log form then forgets the picked route).
 */
export function TripFields({
  draft,
  onChange,
  errors,
  purposes,
  onPlaceEdited,
  autoFocusFrom,
  narrow = false,
}: {
  draft: TripDraft;
  onChange: (next: TripDraft) => void;
  errors: TripDraftErrors;
  purposes: readonly string[];
  onPlaceEdited?: () => void;
  autoFocusFrom?: boolean;
  /** Two columns at every width (for a side sheet). */
  narrow?: boolean;
}) {
  const one = narrow ? 'col-span-2' : 'col-span-2 sm:col-span-1';
  const listId = useId();
  const set = <K extends keyof TripDraft>(key: K, value: TripDraft[K]) =>
    onChange({ ...draft, [key]: value });
  return (
    <div className={cx('grid grid-cols-2 gap-2', !narrow && 'sm:grid-cols-4')}>
      <Field label="Date" error={errors.date} className={one}>
        {(p) => (
          <Input
            {...p}
            type="date"
            required
            value={draft.date}
            onChange={(e) => set('date', e.target.value)}
          />
        )}
      </Field>
      <Field label="From" error={errors.from} className={one}>
        {(p) => (
          <Input
            {...p}
            value={draft.from}
            maxLength={200}
            autoComplete="off"
            data-autofocus={autoFocusFrom || undefined}
            onChange={(e) => {
              set('from', e.target.value);
              onPlaceEdited?.();
            }}
          />
        )}
      </Field>
      <Field label="To" error={errors.to} className={one}>
        {(p) => (
          <Input
            {...p}
            value={draft.to}
            maxLength={200}
            autoComplete="off"
            onChange={(e) => {
              set('to', e.target.value);
              onPlaceEdited?.();
            }}
          />
        )}
      </Field>
      <Field
        label="Miles"
        error={errors.miles}
        hint={draft.roundTrip ? 'Total there and back.' : undefined}
      >
        {(p) => (
          <Input
            {...p}
            inputMode="decimal"
            autoComplete="off"
            placeholder="32.5"
            value={draft.miles}
            onChange={(e) => onChange({ ...draft, miles: e.target.value, oneWay: null })}
          />
        )}
      </Field>
      <div className="flex items-end pb-0.5">
        <Switch
          checked={draft.roundTrip}
          onCheckedChange={(v) => onChange(toggleRoundTrip(draft, v))}
          label="Round trip"
        />
      </div>
      <Field label="Purpose" className="col-span-2">
        {(p) => (
          <>
            <Input
              {...p}
              list={`${listId}-purposes`}
              maxLength={200}
              autoComplete="off"
              value={draft.purpose}
              onChange={(e) => set('purpose', e.target.value)}
            />
            <datalist id={`${listId}-purposes`}>
              {purposes.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </>
        )}
      </Field>
      <Field label="Notes" className={narrow ? 'col-span-2' : 'col-span-2 sm:col-span-4'}>
        {(p) => (
          <Input
            {...p}
            maxLength={2000}
            value={draft.notes}
            onChange={(e) => set('notes', e.target.value)}
          />
        )}
      </Field>
    </div>
  );
}
