import {
  ALL_DAYS,
  DAY_BITS,
  DAY_LABELS,
  HABIT_KINDS,
  type Habit,
  type HabitCreate,
  type HabitKind,
  type HabitPatch,
  type TargetDirection,
} from '@webfront/shared';
import { useState, type FormEvent } from 'react';
import { Button, ColourPicker, Field, Input, Modal, Select, Textarea, cx } from '@/ui';
import { localToday } from './dates';

export const KIND_LABELS: Record<HabitKind, string> = {
  check: 'Checkbox',
  number: 'Number',
  scale: 'Scale (e.g. mood 1–5)',
  event: 'Event (each time, with the time)',
};

const KIND_HINTS: Record<HabitKind, string> = {
  check: 'Done or not done. No entry means not done.',
  number: 'A number per day, with − and + buttons (cups of water).',
  scale: 'Pick one step per day (mood, energy, pain).',
  event: 'Log each occurrence with its time and an optional note; the day count is added up.',
};

/** "Every day", "Weekdays", "Mon, Wed, Fri". */
export function daysLabel(days: number): string {
  if (days === ALL_DAYS) return 'Every day';
  if (days === 31) return 'Weekdays';
  if (days === 96) return 'Weekends';
  return DAY_LABELS.filter((_, i) => days & DAY_BITS[i]!).join(', ');
}

const num = (s: string): number | null => {
  const t = s.trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};

/** Add or edit a habit. The kind is chosen once, when adding. */
export function HabitForm({
  habit,
  onClose,
  onSubmit,
}: {
  habit: Habit | null;
  onClose(): void;
  onSubmit(body: HabitCreate | HabitPatch): Promise<void>;
}) {
  const [kind, setKind] = useState<HabitKind>(habit?.kind ?? 'check');
  const [name, setName] = useState(habit?.name ?? '');
  const [description, setDescription] = useState(habit?.description ?? '');
  const [colour, setColour] = useState(habit?.colour ?? null);
  const [unit, setUnit] = useState(habit?.unit ?? '');
  const [target, setTarget] = useState(habit?.target == null ? '' : String(habit.target));
  const [direction, setDirection] = useState<TargetDirection>(habit?.targetDirection ?? 'at_least');
  const [scaleMin, setScaleMin] = useState(String(habit?.scaleMin ?? 1));
  const [scaleMax, setScaleMax] = useState(String(habit?.scaleMax ?? 5));
  const [labels, setLabels] = useState((habit?.scaleLabels ?? []).join(', '));
  const [eventLabel, setEventLabel] = useState(habit?.eventValueLabel ?? '');
  const [eventMin, setEventMin] = useState(
    habit?.eventValueMin == null ? '' : String(habit.eventValueMin),
  );
  const [eventMax, setEventMax] = useState(
    habit?.eventValueMax == null ? '' : String(habit.eventValueMax),
  );
  const [days, setDays] = useState(habit?.days ?? ALL_DAYS);
  const [startDate, setStartDate] = useState(habit?.startDate ?? localToday());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const toggleDay = (bit: number) => {
    const next = days ^ bit;
    if (next !== 0) setDays(next);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError('Give the habit a name.');
    const t = num(target);
    if (Number.isNaN(t) || (t !== null && t < 0)) return setError('The target must be a number.');
    const body: HabitPatch & { kind?: HabitKind } = {
      name: name.trim(),
      description,
      colour,
      days,
      startDate,
    };
    if (kind === 'number' || kind === 'event') body.unit = unit;
    if (kind !== 'check') {
      body.target = t;
      body.targetDirection = direction;
    }
    if (kind === 'scale') {
      const lo = Number(scaleMin);
      const hi = Number(scaleMax);
      if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < 0 || hi > 10 || lo >= hi) {
        return setError('The scale runs between two whole numbers from 0 to 10, low first.');
      }
      body.scaleMin = lo;
      body.scaleMax = hi;
      const list = labels
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (list.length > 0 && list.length !== hi - lo + 1) {
        return setError(`Give ${hi - lo + 1} labels (one per step), or none.`);
      }
      body.scaleLabels = list.length > 0 ? list : null;
    }
    if (kind === 'event') {
      const lo = num(eventMin);
      const hi = num(eventMax);
      if (Number.isNaN(lo) || Number.isNaN(hi)) return setError('The value range must be numbers.');
      if (lo !== null && hi !== null && lo >= hi) return setError('The value range is reversed.');
      body.eventValueLabel = eventLabel;
      body.eventValueMin = lo;
      body.eventValueMax = hi;
    }
    if (!habit) body.kind = kind;
    setBusy(true);
    try {
      await onSubmit(body as HabitCreate);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={habit ? `Edit habit: ${habit.name}` : 'Add a habit'}>
      <form onSubmit={submit} className="flex flex-col gap-3" aria-label="Habit">
        <Field label="Name">
          {(p) => (
            <Input
              {...p}
              data-autofocus
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <Field label="Kind" hint={habit ? 'Fixed once the habit exists.' : KIND_HINTS[kind]}>
          {(p) => (
            <Select
              {...p}
              value={kind}
              disabled={!!habit}
              onChange={(e) => setKind(e.target.value as HabitKind)}
            >
              {HABIT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABELS[k]}
                </option>
              ))}
            </Select>
          )}
        </Field>

        {(kind === 'number' || kind === 'event') && (
          <Field label="Unit" hint="Optional, e.g. cups">
            {(p) => (
              <Input {...p} maxLength={30} value={unit} onChange={(e) => setUnit(e.target.value)} />
            )}
          </Field>
        )}

        {kind === 'scale' && (
          <div className="grid grid-cols-2 gap-2">
            <Field label="Lowest">
              {(p) => (
                <Input
                  {...p}
                  inputMode="numeric"
                  value={scaleMin}
                  onChange={(e) => setScaleMin(e.target.value)}
                />
              )}
            </Field>
            <Field label="Highest">
              {(p) => (
                <Input
                  {...p}
                  inputMode="numeric"
                  value={scaleMax}
                  onChange={(e) => setScaleMax(e.target.value)}
                />
              )}
            </Field>
            <Field
              label="Step labels"
              hint="Optional, comma separated, low to high (Awful, Poor, OK, Good, Great)"
              className="col-span-2"
            >
              {(p) => <Input {...p} value={labels} onChange={(e) => setLabels(e.target.value)} />}
            </Field>
          </div>
        )}

        {kind === 'event' && (
          <div className="grid grid-cols-3 gap-2">
            <Field
              label="Value per event"
              hint="Optional, e.g. Bristol type"
              className="col-span-3"
            >
              {(p) => (
                <Input
                  {...p}
                  maxLength={40}
                  value={eventLabel}
                  onChange={(e) => setEventLabel(e.target.value)}
                />
              )}
            </Field>
            {eventLabel.trim() && (
              <>
                <Field label="From">
                  {(p) => (
                    <Input
                      {...p}
                      inputMode="numeric"
                      value={eventMin}
                      onChange={(e) => setEventMin(e.target.value)}
                    />
                  )}
                </Field>
                <Field label="To">
                  {(p) => (
                    <Input
                      {...p}
                      inputMode="numeric"
                      value={eventMax}
                      onChange={(e) => setEventMax(e.target.value)}
                    />
                  )}
                </Field>
              </>
            )}
          </div>
        )}

        {kind !== 'check' && (
          <div className="grid grid-cols-2 gap-2">
            <Field label="Daily target" hint="Optional">
              {(p) => (
                <Input
                  {...p}
                  inputMode="decimal"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                />
              )}
            </Field>
            <Field label="Target means">
              {(p) => (
                <Select
                  {...p}
                  value={direction}
                  onChange={(e) => setDirection(e.target.value as TargetDirection)}
                >
                  <option value="at_least">At least</option>
                  <option value="at_most">At most</option>
                </Select>
              )}
            </Field>
          </div>
        )}

        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-xs font-medium text-fg-2">Days</legend>
          <div className="flex flex-wrap gap-1">
            {DAY_LABELS.map((label, i) => {
              const bit = DAY_BITS[i]!;
              const on = (days & bit) !== 0;
              return (
                <button
                  key={label}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleDay(bit)}
                  className={cx(
                    'h-(--control-h) min-w-10 rounded-sm border px-2 text-sm',
                    on
                      ? 'border-accent bg-accent text-accent-fg'
                      : 'border-line bg-surface text-fg-2 hover:border-line-strong',
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-fg-3">
            {daysLabel(days)}. Other days do not count against the habit.
          </p>
        </fieldset>

        <Field label="Tracking starts" hint="Days before this never count as missed.">
          {(p) => (
            <Input
              {...p}
              type="date"
              value={startDate}
              onChange={(e) => e.target.value && setStartDate(e.target.value)}
            />
          )}
        </Field>

        <Field label="Description" hint="Optional">
          {(p) => (
            <Textarea
              {...p}
              rows={2}
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          )}
        </Field>

        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-2">Colour</span>
          <ColourPicker value={colour} onChange={setColour} allowNone label="Habit colour" />
        </div>

        {error && (
          <p role="alert" className="text-xs text-bad">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {habit ? 'Save' : 'Add habit'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
