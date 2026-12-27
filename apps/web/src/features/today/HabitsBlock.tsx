import type { Habit, HabitDayEntry, HabitEvent } from '@webfront/shared';
import { Minus, Plus, Settings2, StickyNote, WifiOff } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  Badge,
  Button,
  buttonClasses,
  Checkbox,
  ColourDot,
  DropdownMenu,
  EmptyState,
  Field,
  IconButton,
  Input,
  Modal,
  Panel,
  Skeleton,
  Textarea,
  cx,
} from '@/ui';
import { displayTime, localToday, nowTime, timeOf, withOffset } from './dates';
import type { HabitDay } from './useHabitDay';

/** The habits half of the Today page: one row per habit, the control depends on its kind. */
export function HabitsBlock({
  date,
  day,
  allHabits,
}: {
  date: string;
  day: HabitDay;
  /** Every active habit, for "Log another habit". */
  allHabits: Habit[] | null;
}) {
  const [noteFor, setNoteFor] = useState<Habit | null>(null);
  const [eventFor, setEventFor] = useState<{ habit: Habit; event: HabitEvent | null } | null>(null);

  const others = (allHabits ?? []).filter(
    (h) => !h.archivedAt && !day.habits.some((s) => s.id === h.id),
  );

  const actions = (
    <>
      {others.length > 0 && (
        <DropdownMenu
          label="Log another habit"
          trigger={
            <Button size="sm" variant="ghost">
              <Plus aria-hidden className="size-3.5" /> Other
            </Button>
          }
          items={others.map((h) => ({ label: h.name, onSelect: () => day.showExtra(h) }))}
        />
      )}
      <Link
        to="/settings#panel-habits"
        aria-label="Set up habits"
        title="Set up habits"
        className={buttonClasses('ghost', 'sm')}
      >
        <Settings2 aria-hidden className="size-3.5" />
      </Link>
    </>
  );

  return (
    <Panel title="Habits" actions={actions}>
      {day.status === 'offline' ? (
        <EmptyState title="Habits need a connection" className="py-6">
          <WifiOff aria-hidden className="mx-auto mb-1 size-4 text-fg-3" />
          They are kept on the server only. The journal below still works offline.
        </EmptyState>
      ) : day.status === 'error' ? (
        <EmptyState title="Could not load habits" className="py-6">
          <Button size="sm" onClick={day.reload}>
            Try again
          </Button>
        </EmptyState>
      ) : day.status === 'loading' ? (
        <div className="flex flex-col gap-1.5 p-2">
          <Skeleton className="h-7" />
          <Skeleton className="h-7" />
          <Skeleton className="h-7" />
        </div>
      ) : day.habits.length === 0 ? (
        <EmptyState title="No habits for this day" className="py-6">
          <Link
            to="/settings#panel-habits"
            className="text-accent-text underline-offset-2 hover:underline"
          >
            Set up habits in Settings
          </Link>
        </EmptyState>
      ) : (
        <ul className="divide-y divide-line" aria-label="Habits">
          {day.habits.map((h) => (
            <HabitRow
              key={h.id}
              habit={h}
              entry={day.entries.get(h.id)!}
              day={day}
              onNote={() => setNoteFor(h)}
              onEvent={(event) => setEventFor({ habit: h, event })}
            />
          ))}
        </ul>
      )}
      {noteFor && (
        <NoteDialog
          habit={noteFor}
          note={day.entries.get(noteFor.id)?.note ?? null}
          onClose={() => setNoteFor(null)}
          onSave={(note) => {
            const cur = day.entries.get(noteFor.id);
            void day.setValue(noteFor, cur?.value ?? null, note);
            setNoteFor(null);
          }}
        />
      )}
      {eventFor && (
        <EventDialog
          date={date}
          habit={eventFor.habit}
          event={eventFor.event}
          onClose={() => setEventFor(null)}
          onSave={(input) => {
            if (eventFor.event) void day.patchEvent(eventFor.habit, eventFor.event.id, input);
            else void day.addEvent(eventFor.habit, input);
            setEventFor(null);
          }}
          onDelete={
            eventFor.event
              ? () => {
                  void day.removeEvent(eventFor.habit, eventFor.event!.id);
                  setEventFor(null);
                }
              : undefined
          }
        />
      )}
    </Panel>
  );
}

function HabitRow({
  habit: h,
  entry,
  day,
  onNote,
  onEvent,
}: {
  habit: Habit;
  entry: HabitDayEntry;
  day: HabitDay;
  onNote(): void;
  onEvent(event: HabitEvent | null): void;
}) {
  const done = h.kind === 'scale' ? entry.value !== null : (entry.value ?? 0) > 0;
  return (
    <li className="flex flex-col gap-1 px-2.5 py-1.5" data-habit={h.id}>
      <div className="flex min-h-7 items-center gap-2">
        {h.kind === 'check' ? (
          <Checkbox
            checked={done}
            onChange={(e) => void day.setValue(h, e.target.checked ? 1 : 0)}
            label={<HabitName habit={h} />}
            className="min-w-0 flex-1"
          />
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <HabitName habit={h} />
          </div>
        )}
        {!entry.scheduled && <Badge>Not scheduled</Badge>}
        {h.kind === 'number' && <NumberControl habit={h} entry={entry} day={day} />}
        {h.kind === 'scale' && <ScaleControl habit={h} entry={entry} day={day} />}
        {h.kind === 'event' && (
          <>
            <span className="text-sm tabular-nums text-fg-2" aria-label={`${h.name} count`}>
              {entry.events.length}
              {h.target !== null && <span className="text-fg-3"> / {h.target}</span>}
            </span>
            <Button size="sm" onClick={() => onEvent(null)}>
              <Plus aria-hidden className="size-3.5" /> Add event
            </Button>
          </>
        )}
        {h.kind !== 'event' && (
          <IconButton
            size="sm"
            label={entry.note ? `Edit note for ${h.name}` : `Add a note for ${h.name}`}
            icon={<StickyNote className={cx(entry.note && 'text-accent-text')} />}
            onClick={onNote}
          />
        )}
      </div>
      {entry.note && h.kind !== 'event' && (
        <p className="pl-6 text-xs text-fg-2 whitespace-pre-wrap">{entry.note}</p>
      )}
      {h.kind === 'event' && entry.events.length > 0 && (
        <ul className="flex flex-wrap gap-1 pl-1" aria-label={`${h.name} events`}>
          {entry.events.map((ev) => (
            <li key={ev.id}>
              <button
                type="button"
                onClick={() => onEvent(ev)}
                className="rounded-sm border border-line bg-surface-2 px-1.5 py-0.5 text-xs text-fg-2 hover:border-line-strong hover:text-fg"
                aria-label={`Edit event at ${displayTime(timeOf(ev.occurredAt))}`}
              >
                <span className="tabular-nums">{displayTime(timeOf(ev.occurredAt))}</span>
                {ev.value !== null && (
                  <span className="text-fg-3">
                    {' '}
                    · {h.eventValueLabel ? `${h.eventValueLabel} ` : ''}
                    {ev.value}
                  </span>
                )}
                {ev.note && <span className="text-fg-3"> · {ev.note}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function HabitName({ habit: h }: { habit: Habit }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {h.colour && <ColourDot colour={h.colour} />}
      <span className="truncate">{h.name}</span>
      {h.unit && h.kind !== 'check' && <span className="text-xs text-fg-3">{h.unit}</span>}
    </span>
  );
}

function NumberControl({
  habit: h,
  entry,
  day,
}: {
  habit: Habit;
  entry: HabitDayEntry;
  day: HabitDay;
}) {
  const [draft, setDraft] = useState(entry.value === null ? '' : String(entry.value));
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setDraft(entry.value === null ? '' : String(entry.value));
  }, [entry.value, editing]);

  const commit = () => {
    setEditing(false);
    const t = draft.trim();
    const n = t === '' ? null : Number(t);
    if (n !== null && (!Number.isFinite(n) || n < 0)) {
      setDraft(entry.value === null ? '' : String(entry.value));
      return;
    }
    if (n !== entry.value) void day.setValue(h, n);
  };

  return (
    <div className="flex items-center gap-1">
      <IconButton
        size="sm"
        label={`One less ${h.name}`}
        icon={<Minus />}
        disabled={(entry.value ?? 0) <= 0}
        onClick={() => void day.increment(h, -1)}
      />
      <Input
        inputMode="decimal"
        aria-label={h.name}
        className="!w-14 text-center tabular-nums"
        value={draft}
        placeholder="0"
        onFocus={() => setEditing(true)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
      <IconButton
        size="sm"
        label={`One more ${h.name}`}
        icon={<Plus />}
        onClick={() => void day.increment(h, 1)}
      />
      {h.target !== null && (
        <span className="w-10 text-xs tabular-nums text-fg-3">
          {h.targetDirection === 'at_most' ? '≤' : '/'} {h.target}
        </span>
      )}
    </div>
  );
}

function ScaleControl({
  habit: h,
  entry,
  day,
}: {
  habit: Habit;
  entry: HabitDayEntry;
  day: HabitDay;
}) {
  const steps: number[] = [];
  for (let n = h.scaleMin; n <= h.scaleMax; n++) steps.push(n);
  return (
    <div role="group" aria-label={h.name} className="flex items-center gap-0.5">
      {steps.map((n, i) => {
        const label = h.scaleLabels?.[i];
        const on = entry.value === n;
        return (
          <button
            key={n}
            type="button"
            aria-pressed={on}
            aria-label={label ? `${n}: ${label}` : String(n)}
            title={label}
            onClick={() => void day.setValue(h, on ? null : n)}
            className={cx(
              'h-(--control-h) min-w-7 rounded-sm border px-1.5 text-sm tabular-nums touch:min-w-9',
              on
                ? 'border-accent bg-accent text-accent-fg'
                : 'border-line bg-surface text-fg-2 hover:border-line-strong hover:text-fg',
            )}
          >
            {n}
          </button>
        );
      })}
    </div>
  );
}

function NoteDialog({
  habit,
  note,
  onClose,
  onSave,
}: {
  habit: Habit;
  note: string | null;
  onClose(): void;
  onSave(note: string): void;
}) {
  const [text, setText] = useState(note ?? '');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave(text.trim());
  };
  return (
    <Modal open onClose={onClose} title={`Note: ${habit.name}`} size="sm">
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Field label="Note">
          {(p) => (
            <Textarea
              {...p}
              data-autofocus
              rows={3}
              maxLength={1000}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          )}
        </Field>
        <div className="flex justify-end gap-2">
          {note && (
            <Button type="button" variant="ghost" onClick={() => onSave('')}>
              Clear
            </Button>
          )}
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary">
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function EventDialog({
  date,
  habit: h,
  event,
  onClose,
  onSave,
  onDelete,
}: {
  date: string;
  habit: Habit;
  event: HabitEvent | null;
  onClose(): void;
  onSave(input: {
    date: string;
    occurredAt: string;
    value: number | null;
    note: string | null;
  }): void;
  onDelete?: () => void;
}) {
  const [time, setTime] = useState(() =>
    event ? timeOf(event.occurredAt) : date === localToday() ? nowTime() : '12:00',
  );
  const [value, setValue] = useState(event?.value == null ? '' : String(event.value));
  const [note, setNote] = useState(event?.note ?? '');
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{2}:\d{2}$/.test(time)) {
      setError('Enter a time.');
      return;
    }
    const v = value.trim() === '' ? null : Number(value);
    if (v !== null && !Number.isFinite(v)) {
      setError('The value must be a number.');
      return;
    }
    if (v !== null && h.eventValueMin !== null && v < h.eventValueMin) {
      setError(`The value must be at least ${h.eventValueMin}.`);
      return;
    }
    if (v !== null && h.eventValueMax !== null && v > h.eventValueMax) {
      setError(`The value must be at most ${h.eventValueMax}.`);
      return;
    }
    onSave({ date, occurredAt: withOffset(date, time), value: v, note: note.trim() || null });
  };

  return (
    <Modal open onClose={onClose} title={event ? `Edit: ${h.name}` : `Add: ${h.name}`} size="sm">
      <form onSubmit={submit} className="flex flex-col gap-3" aria-label="Event">
        <Field label="Time">
          {(p) => (
            <Input
              {...p}
              type="time"
              data-autofocus
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          )}
        </Field>
        {h.eventValueLabel && (
          <Field
            label={h.eventValueLabel}
            hint={
              h.eventValueMin !== null && h.eventValueMax !== null
                ? `${h.eventValueMin} to ${h.eventValueMax}, optional`
                : 'Optional'
            }
          >
            {(p) => (
              <Input
                {...p}
                inputMode="decimal"
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            )}
          </Field>
        )}
        <Field label="Note" hint="Optional">
          {(p) => (
            <Textarea
              {...p}
              rows={2}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </Field>
        {error && (
          <p role="alert" className="text-xs text-bad">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          {onDelete && (
            <Button type="button" variant="ghost" className="mr-auto" onClick={onDelete}>
              Delete
            </Button>
          )}
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary">
            {event ? 'Save' : 'Add'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
