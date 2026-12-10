import { Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useRecord } from '@/data';
import { Button, Field, Input, Sheet, Switch, Textarea, useIsPhone } from '@/ui';
import {
  activeMs,
  draftFrom,
  draftInstants,
  entryErrors,
  fieldsFromDraft,
  formatTenths,
  hasErrors,
  netForExercise,
  tenthsOf,
  type EntryDraft,
  type EntryErrors,
  type NetPreset,
} from './logic';
import { addEntry, updateEntry, type MarsCheckin } from './store';

/** `entryId`: 'new' adds an entry by hand; an id edits that entry; null = closed. */
export function EntrySheet({
  entryId,
  presets,
  netNames,
  onClose,
  onDelete,
}: {
  entryId: string | null;
  presets: readonly NetPreset[];
  netNames: readonly string[];
  onClose: () => void;
  onDelete: (c: MarsCheckin) => void;
}) {
  const isNew = entryId === 'new';
  const entry = useRecord('marsCheckins', isNew ? null : entryId);
  const phone = useIsPhone();
  const open = isNew || (entryId !== null && Boolean(entry) && entry?.endedAt !== null);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={isNew ? 'Add check-in' : 'Edit check-in'}
      side={phone ? 'bottom' : 'right'}
      width="max-w-[480px]"
    >
      {open && (
        <EntryForm
          key={entry?.id ?? 'new'}
          entry={isNew ? null : (entry ?? null)}
          presets={presets}
          netNames={netNames}
          onClose={onClose}
          onDelete={onDelete}
        />
      )}
    </Sheet>
  );
}

function EntryForm({
  entry,
  presets,
  netNames,
  onClose,
  onDelete,
}: {
  entry: MarsCheckin | null;
  presets: readonly NetPreset[];
  netNames: readonly string[];
  onClose: () => void;
  onDelete: (c: MarsCheckin) => void;
}) {
  const [d, setD] = useState<EntryDraft>(() => draftFrom(entry));
  const [errors, setErrors] = useState<EntryErrors>({});
  const [tried, setTried] = useState(false);
  const set = (patch: Partial<EntryDraft>) => {
    const next = { ...d, ...patch };
    setD(next);
    if (tried) setErrors(entryErrors(next));
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    const errs = entryErrors(d);
    setErrors(errs);
    if (hasErrors(errs)) return;
    if (entry) await updateEntry(entry.id, d);
    else await addEntry(d);
    onClose();
  };

  const inst = draftInstants(d);
  const preview =
    inst && !hasErrors(entryErrors(d))
      ? formatTenths(tenthsOf(activeMs(fieldsFromDraft(d))))
      : null;
  const listId = 'mars-entry-nets';

  return (
    <form
      onSubmit={save}
      aria-label={entry ? 'Edit check-in' : 'Add check-in'}
      className="flex flex-col gap-3"
    >
      <Field label="Net">
        {(p) => (
          <>
            <Input
              {...p}
              list={listId}
              autoComplete="off"
              maxLength={200}
              value={d.net}
              onChange={(e) => set({ net: e.target.value })}
            />
            <datalist id={listId}>
              {netNames.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </>
        )}
      </Field>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Date (UTC)" error={errors.date}>
          {(p) => (
            <Input
              {...p}
              type="date"
              value={d.date}
              onChange={(e) => set({ date: e.target.value })}
            />
          )}
        </Field>
        <Field label="Start (UTC)" error={errors.start}>
          {(p) => (
            <Input
              {...p}
              type="time"
              value={d.start}
              onChange={(e) => set({ start: e.target.value })}
            />
          )}
        </Field>
        <Field
          label="End (UTC)"
          error={errors.end}
          hint={inst?.nextDay && !errors.end ? 'Next day' : undefined}
        >
          {(p) => (
            <Input
              {...p}
              type="time"
              value={d.end}
              onChange={(e) => set({ end: e.target.value })}
            />
          )}
        </Field>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Paused (min)" error={errors.pausedMin}>
          {(p) => (
            <Input
              {...p}
              inputMode="numeric"
              value={d.pausedMin}
              placeholder="0"
              onChange={(e) => set({ pausedMin: e.target.value })}
            />
          )}
        </Field>
        <Field label="Messages" error={errors.messages}>
          {(p) => (
            <Input
              {...p}
              inputMode="numeric"
              value={d.messages}
              placeholder="0"
              onChange={(e) => set({ messages: e.target.value })}
            />
          )}
        </Field>
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-2">Hours</span>
          <span
            className="flex min-h-(--control-h) items-center font-semibold tabular-nums"
            aria-live="polite"
          >
            {preview ?? '—'}
          </span>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <Switch
          checked={d.exercise}
          label="Exercise"
          onCheckedChange={(v) => set({ exercise: v, net: netForExercise(d.net, v, presets) })}
        />
        <Switch checked={d.ncs} label="NCS" onCheckedChange={(v) => set({ ncs: v })} />
        <Switch checked={d.ancs} label="ANCS" onCheckedChange={(v) => set({ ancs: v })} />
      </div>
      <Field label="Freq (optional)">
        {(p) => (
          <Input
            {...p}
            maxLength={200}
            value={d.freq}
            onChange={(e) => set({ freq: e.target.value })}
          />
        )}
      </Field>
      <Field label="Comment (optional)">
        {(p) => (
          <Textarea
            {...p}
            rows={2}
            value={d.comment}
            onChange={(e) => set({ comment: e.target.value })}
          />
        )}
      </Field>
      <div className="flex items-center justify-between gap-2 pt-1">
        {entry ? (
          <Button
            variant="danger"
            onClick={() => {
              onDelete(entry);
              onClose();
            }}
          >
            <Trash2 aria-hidden className="size-3.5" /> Delete
          </Button>
        ) : (
          <span />
        )}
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
