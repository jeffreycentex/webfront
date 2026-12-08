import { ChevronLeft, ChevronRight } from 'lucide-react';
import { currentMonth, periodLabel, shiftPeriod, type Period } from '../lib/periods';
import { cx } from '../lib/cx';
import { Button, IconButton } from './Button';

export interface PeriodNavProps {
  value: Period;
  onChange: (next: Period) => void;
  className?: string;
}

/**
 * Month / year switcher for Finance and Mileage: previous, label, next, "This month", and a
 * Month | Year toggle. Keyboard: the buttons are ordinary buttons.
 */
export function PeriodNav({ value, onChange, className }: PeriodNavProps) {
  const now = currentMonth();
  const isCurrent =
    value.kind === 'month'
      ? value.year === now.year && value.month === now.month
      : value.year === now.year;
  const toKind = (kind: Period['kind']) => {
    if (kind === value.kind) return;
    onChange(
      kind === 'year'
        ? { kind: 'year', year: value.year }
        : { kind: 'month', year: value.year, month: value.year === now.year ? now.month : 1 },
    );
  };
  return (
    <div className={cx('flex flex-wrap items-center gap-1', className)}>
      <IconButton
        label={value.kind === 'month' ? 'Previous month' : 'Previous year'}
        icon={<ChevronLeft className="size-4" aria-hidden />}
        onClick={() => onChange(shiftPeriod(value, -1))}
      />
      <span className="min-w-32 text-center text-sm font-semibold tabular-nums" aria-live="polite">
        {periodLabel(value)}
      </span>
      <IconButton
        label={value.kind === 'month' ? 'Next month' : 'Next year'}
        icon={<ChevronRight className="size-4" aria-hidden />}
        onClick={() => onChange(shiftPeriod(value, 1))}
      />
      {!isCurrent && (
        <Button
          size="sm"
          onClick={() => onChange(value.kind === 'year' ? { kind: 'year', year: now.year } : now)}
        >
          {value.kind === 'year' ? 'This year' : 'This month'}
        </Button>
      )}
      <div
        role="radiogroup"
        aria-label="Show"
        className="ml-1 inline-flex rounded-md border border-line p-0.5"
      >
        {(
          [
            ['month', 'Month'],
            ['year', 'Year'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={value.kind === k}
            onClick={() => toKind(k)}
            className={cx(
              'rounded-sm px-2 py-0.5 text-xs',
              value.kind === k ? 'bg-accent text-accent-fg' : 'text-fg-2 hover:bg-surface-2',
            )}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
