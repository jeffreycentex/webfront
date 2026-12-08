import { Trash2 } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { patch, useRecord } from '@/data';
import { centsToDecimal } from '@/lib/money';
import { Button, Checkbox, Drawer, Field, Input, Textarea, useIsPhone } from '@/ui';
import type { Expense } from './logic';
import { Suggestions } from './QuickAdd';
import { amountError, parseDraft, type DraftErrors } from './store';

export interface EditExpenseSheetProps {
  expenseId: string | null;
  suggest: { where: string[]; purpose: string[]; category: string[] };
  onClose: () => void;
  onDelete: (e: Expense) => void;
}

/** Edit every field of an expense. Reads the live record, so remote edits show up. */
export function EditExpenseSheet({ expenseId, suggest, onClose, onDelete }: EditExpenseSheetProps) {
  const expense = useRecord('expenses', expenseId);
  const phone = useIsPhone();
  const open = expenseId !== null && Boolean(expense);
  return (
    <Drawer open={open} onClose={onClose} title="Edit expense" side={phone ? 'bottom' : 'right'}>
      {expense && (
        <EditForm
          key={expense.id}
          expense={expense}
          suggest={suggest}
          onClose={onClose}
          onDelete={onDelete}
        />
      )}
    </Drawer>
  );
}

function EditForm({
  expense,
  suggest,
  onClose,
  onDelete,
}: {
  expense: Expense;
  suggest: EditExpenseSheetProps['suggest'];
  onClose: () => void;
  onDelete: (e: Expense) => void;
}) {
  const ids = useId();
  const [date, setDate] = useState(expense.date);
  const [what, setWhat] = useState(expense.what);
  const [where, setWhere] = useState(expense.where);
  const [amount, setAmount] = useState(centsToDecimal(expense.amountCents));
  const [purpose, setPurpose] = useState(expense.purpose);
  const [business, setBusiness] = useState(expense.business);
  const [category, setCategory] = useState(expense.category);
  const [notes, setNotes] = useState(expense.notes);
  const [errors, setErrors] = useState<DraftErrors>({});

  const save = (e: FormEvent) => {
    e.preventDefault();
    const r = parseDraft({ date, what, where, amount, purpose, business, category, notes });
    if (!r.ok) {
      setErrors(r.errors);
      return;
    }
    void patch('expenses', expense.id, r.value);
    onClose();
  };

  return (
    <form onSubmit={save} className="flex flex-col gap-3" aria-label="Expense details">
      <div className="grid grid-cols-2 gap-2">
        <Field label="Date" error={errors.date}>
          {(p) => (
            <Input {...p} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          )}
        </Field>
        <Field label="Amount" error={amountError(amount) ?? errors.amount}>
          {(p) => (
            <Input
              {...p}
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="text-right tabular-nums"
            />
          )}
        </Field>
      </div>
      <Field label="What" error={errors.what}>
        {(p) => (
          <Input
            {...p}
            value={what}
            maxLength={200}
            autoComplete="off"
            onChange={(e) => setWhat(e.target.value)}
            data-autofocus
          />
        )}
      </Field>
      <Field label="Where">
        {(p) => (
          <Input
            {...p}
            value={where}
            maxLength={200}
            autoComplete="off"
            list={`${ids}-where`}
            onChange={(e) => setWhere(e.target.value)}
          />
        )}
      </Field>
      <Field label="Purpose">
        {(p) => (
          <Input
            {...p}
            value={purpose}
            maxLength={200}
            autoComplete="off"
            list={`${ids}-purpose`}
            onChange={(e) => setPurpose(e.target.value)}
          />
        )}
      </Field>
      <Field label="Category">
        {(p) => (
          <Input
            {...p}
            value={category}
            maxLength={200}
            autoComplete="off"
            list={`${ids}-category`}
            onChange={(e) => setCategory(e.target.value)}
          />
        )}
      </Field>
      <Checkbox
        label="Business expense"
        checked={business}
        onChange={(e) => setBusiness(e.target.checked)}
      />
      <Field label="Notes">
        {(p) => <Textarea {...p} value={notes} onChange={(e) => setNotes(e.target.value)} />}
      </Field>
      <Suggestions id={`${ids}-where`} values={suggest.where} />
      <Suggestions id={`${ids}-purpose`} values={suggest.purpose} />
      <Suggestions id={`${ids}-category`} values={suggest.category} />
      <div className="flex items-center justify-between gap-2 pt-1">
        <Button
          variant="danger"
          onClick={() => {
            onDelete(expense);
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
