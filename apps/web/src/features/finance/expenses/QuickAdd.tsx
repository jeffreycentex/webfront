import { Plus } from 'lucide-react';
import { useId, useState, type Ref } from 'react';
import { put } from '@/data';
import { inPeriod, localToday, periodLabel, periodOf, type Period } from '@/lib/periods';
import { Button, Checkbox, cx, Input, useIsPhone } from '@/ui';
import {
  amountError,
  parseDraft,
  readLastBusiness,
  writeLastBusiness,
  type DraftErrors,
} from './store';

export interface QuickAddProps {
  /** The period on screen (for the "saves under another month" hint). */
  period: Period;
  suggest: { where: string[]; purpose: string[]; category: string[] };
  whatRef?: Ref<HTMLInputElement>;
  /** Focus "What" (after a successful add). */
  focusWhat: () => void;
  className?: string;
}

/**
 * Quick add row built for fast typing: Tab through the fields, Enter saves from any of them,
 * focus returns to "What". Date (today) and Business (last choice on this device) are kept.
 */
export function QuickAdd({ period, suggest, whatRef, focusWhat, className }: QuickAddProps) {
  const phone = useIsPhone();
  const ids = useId();
  const [date, setDate] = useState(() => localToday());
  const [what, setWhat] = useState('');
  const [where, setWhere] = useState('');
  const [amount, setAmount] = useState('');
  const [purpose, setPurpose] = useState('');
  const [category, setCategory] = useState('');
  const [business, setBusiness] = useState(() => readLastBusiness());
  const [errors, setErrors] = useState<DraftErrors>({});
  const [saving, setSaving] = useState(false);

  const liveAmountError = amountError(amount);
  const amountMsg = liveAmountError ?? errors.amount;
  const outside = date && /^\d{4}-\d{2}-\d{2}$/.test(date) && !inPeriod(date, period);

  const submit = async () => {
    if (saving) return;
    const r = parseDraft({ date, what, where, amount, purpose, business, category, notes: '' });
    if (!r.ok) {
      setErrors(r.errors);
      const first = r.errors.what ? 'what' : r.errors.amount ? 'amount' : 'date';
      document.getElementById(`${ids}-${first}`)?.focus();
      return;
    }
    setSaving(true);
    try {
      await put('expenses', r.value);
      setWhat('');
      setWhere('');
      setAmount('');
      setPurpose('');
      setCategory('');
      setErrors({});
      focusWhat();
    } finally {
      setSaving(false);
    }
  };

  const field = phone ? 'h-[44px] text-base' : '';

  return (
    <form
      aria-label="Add expense"
      className={cx('flex flex-col gap-1', className)}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-[9rem_minmax(0,2fr)_minmax(0,1.5fr)_7rem]">
        <Input
          id={`${ids}-date`}
          type="date"
          aria-label="Date"
          value={date}
          required
          invalid={Boolean(errors.date)}
          onChange={(e) => setDate(e.target.value)}
          className={cx('max-sm:col-span-2', field)}
        />
        <Input
          id={`${ids}-what`}
          ref={whatRef}
          aria-label="What"
          placeholder="What"
          value={what}
          maxLength={200}
          autoComplete="off"
          invalid={Boolean(errors.what)}
          aria-describedby={errors.what ? `${ids}-what-err` : undefined}
          onChange={(e) => {
            setWhat(e.target.value);
            if (errors.what) setErrors((x) => ({ ...x, what: undefined }));
          }}
          className={cx('max-sm:col-span-2', field)}
        />
        <Input
          aria-label="Where"
          placeholder="Where"
          value={where}
          list={`${ids}-where-list`}
          maxLength={200}
          autoComplete="off"
          onChange={(e) => setWhere(e.target.value)}
          className={field}
        />
        <Input
          id={`${ids}-amount`}
          aria-label="Amount"
          placeholder="0.00"
          inputMode="decimal"
          value={amount}
          autoComplete="off"
          invalid={Boolean(amountMsg)}
          aria-describedby={amountMsg ? `${ids}-amount-err` : undefined}
          onChange={(e) => {
            setAmount(e.target.value);
            if (errors.amount) setErrors((x) => ({ ...x, amount: undefined }));
          }}
          className={cx('text-right tabular-nums', field)}
        />
      </div>
      <div className="grid grid-cols-2 items-center gap-1.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_auto_auto]">
        <Input
          aria-label="Purpose"
          placeholder="Purpose"
          value={purpose}
          list={`${ids}-purpose-list`}
          maxLength={200}
          autoComplete="off"
          onChange={(e) => setPurpose(e.target.value)}
          className={field}
        />
        <Input
          aria-label="Category"
          placeholder="Category"
          value={category}
          list={`${ids}-category-list`}
          maxLength={200}
          autoComplete="off"
          onChange={(e) => setCategory(e.target.value)}
          className={field}
        />
        <Checkbox
          label="Business"
          checked={business}
          onChange={(e) => {
            setBusiness(e.target.checked);
            writeLastBusiness(e.target.checked);
          }}
          onKeyDown={(e) => {
            // A checkbox does not submit its form on Enter by itself.
            if (e.key === 'Enter') {
              e.preventDefault();
              void submit();
            }
          }}
          className="px-1"
        />
        <Button type="submit" variant="primary" disabled={saving} className={field}>
          <Plus className="size-3.5" aria-hidden /> Add
        </Button>
      </div>
      {(errors.what || amountMsg || errors.date || outside) && (
        <div className="flex flex-col gap-0.5 px-0.5 text-xs">
          {errors.date && (
            <p className="text-bad-text" role="alert">
              {errors.date}
            </p>
          )}
          {errors.what && (
            <p id={`${ids}-what-err`} className="text-bad-text" role="alert">
              {errors.what}
            </p>
          )}
          {amountMsg && (
            <p id={`${ids}-amount-err`} className="text-bad-text" role="alert">
              {amountMsg}
            </p>
          )}
          {outside && (
            <p className="text-fg-3" data-testid="other-period-hint">
              Saves under {periodLabel(periodOf(date, period.kind))}, not the period shown.
            </p>
          )}
        </div>
      )}
      <Suggestions id={`${ids}-where-list`} values={suggest.where} />
      <Suggestions id={`${ids}-purpose-list`} values={suggest.purpose} />
      <Suggestions id={`${ids}-category-list`} values={suggest.category} />
    </form>
  );
}

/** Native suggestions for a text box (`<input list>`): works with keyboard, touch and readers. */
export function Suggestions({ id, values }: { id: string; values: readonly string[] }) {
  return (
    <datalist id={id}>
      {values.map((v) => (
        <option key={v} value={v} />
      ))}
    </datalist>
  );
}
