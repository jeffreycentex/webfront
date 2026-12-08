import { Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useRecord } from '@/data';
import { Button, Sheet, useIsPhone } from '@/ui';
import { milesInputText, parseMiles } from './logic';
import { updateTrip, type MileageTrip } from './store';
import {
  TripFields,
  hasErrors,
  tripDraftErrors,
  type TripDraft,
  type TripDraftErrors,
} from './TripFields';

/** Edit a logged trip. Reads the live record, so remote edits show up. */
export function TripSheet({
  tripId,
  purposes,
  onClose,
  onDelete,
}: {
  tripId: string | null;
  purposes: readonly string[];
  onClose: () => void;
  onDelete: (trip: MileageTrip) => void;
}) {
  const trip = useRecord('mileageTrips', tripId);
  const phone = useIsPhone();
  return (
    <Sheet
      open={tripId !== null && Boolean(trip)}
      onClose={onClose}
      title="Edit trip"
      side={phone ? 'bottom' : 'right'}
      width="max-w-[480px]"
    >
      {trip && (
        <EditTripForm
          key={trip.id}
          trip={trip}
          purposes={purposes}
          onClose={onClose}
          onDelete={onDelete}
        />
      )}
    </Sheet>
  );
}

function EditTripForm({
  trip,
  purposes,
  onClose,
  onDelete,
}: {
  trip: MileageTrip;
  purposes: readonly string[];
  onClose: () => void;
  onDelete: (trip: MileageTrip) => void;
}) {
  const [draft, setDraft] = useState<TripDraft>({
    date: trip.date,
    from: trip.from,
    to: trip.to,
    miles: milesInputText(trip.miles),
    roundTrip: trip.roundTrip,
    purpose: trip.purpose,
    notes: trip.notes,
  });
  const [errors, setErrors] = useState<TripDraftErrors>({});

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const errs = tripDraftErrors(draft, false);
    setErrors(errs);
    if (hasErrors(errs)) return;
    await updateTrip(trip.id, { ...draft, miles: parseMiles(draft.miles)! });
    onClose();
  };

  return (
    <form onSubmit={save} aria-label="Edit trip" className="flex flex-col gap-3">
      <TripFields
        draft={draft}
        onChange={setDraft}
        errors={errors}
        purposes={purposes}
        autoFocusFrom
        narrow
      />
      <div className="flex items-center justify-between gap-2 pt-1">
        <Button
          variant="danger"
          onClick={() => {
            onDelete(trip);
            onClose();
          }}
        >
          <Trash2 aria-hidden className="size-3.5" /> Delete
        </Button>
        <div className="flex gap-1.5">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary">
            Save
          </Button>
        </div>
      </div>
    </form>
  );
}
