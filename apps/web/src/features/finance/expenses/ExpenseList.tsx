import { formatCents } from '@/lib/money';
import { Badge, cx } from '@/ui';
import { formatDay, type Expense } from './logic';

export interface ExpenseListProps {
  expenses: readonly Expense[];
  today: string;
  phone: boolean;
  onOpen: (e: Expense) => void;
}

function Amount({ cents, className }: { cents: number; className?: string }) {
  return (
    <span
      className={cx('whitespace-nowrap tabular-nums', cents < 0 && 'text-ok-text', className)}
      data-testid="expense-amount"
    >
      {formatCents(cents)}
    </span>
  );
}

/**
 * The period's entries, newest first. Desktop: a dense table (click a row, or Tab to its
 * "What" button and press Enter, to edit). Phones: stacked rows that are buttons.
 */
export function ExpenseList({ expenses, today, phone, onOpen }: ExpenseListProps) {
  if (phone) {
    return (
      <ul aria-label="Expenses" className="divide-y divide-line">
        {expenses.map((e) => (
          <li key={e.id} data-expense-id={e.id}>
            <button
              type="button"
              onClick={() => onOpen(e)}
              className="flex min-h-[44px] w-full flex-col gap-0.5 px-3 py-1.5 text-left hover:bg-surface-2 focus-visible:bg-surface-2"
            >
              <span className="flex w-full items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate text-base font-medium">{e.what}</span>
                <Amount cents={e.amountCents} className="text-base" />
              </span>
              <span className="flex w-full items-center gap-1.5 text-xs text-fg-3">
                <span className="whitespace-nowrap">{formatDay(e.date, today)}</span>
                {e.where && <span className="min-w-0 truncate">· {e.where}</span>}
                {e.category && <span className="min-w-0 truncate">· {e.category}</span>}
                {e.business && (
                  <Badge tone="accent" className="ml-auto">
                    Business
                  </Badge>
                )}
              </span>
              {e.purpose && <span className="truncate text-xs text-fg-2">{e.purpose}</span>}
            </button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <table className="w-full table-fixed border-collapse text-sm" aria-label="Expenses">
      <colgroup>
        <col className="w-24" />
        <col />
        <col className="w-[18%]" />
        <col className="w-[18%]" />
        <col className="w-[13%]" />
        <col className="w-20" />
        <col className="w-28" />
      </colgroup>
      <thead>
        <tr className="label-caps border-b border-line bg-surface-2 text-left text-fg-2">
          <th scope="col" className="px-2 py-1 font-medium">
            Date
          </th>
          <th scope="col" className="px-2 py-1 font-medium">
            What
          </th>
          <th scope="col" className="px-2 py-1 font-medium">
            Where
          </th>
          <th scope="col" className="px-2 py-1 font-medium">
            Purpose
          </th>
          <th scope="col" className="px-2 py-1 font-medium">
            Category
          </th>
          <th scope="col" className="px-2 py-1 font-medium">
            <span className="sr-only">Business</span>
          </th>
          <th scope="col" className="px-2 py-1 text-right font-medium">
            Amount
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {expenses.map((e) => (
          <tr
            key={e.id}
            data-expense-id={e.id}
            onClick={() => onOpen(e)}
            className="h-(--row-h) cursor-pointer hover:bg-surface-2 focus-within:bg-surface-2"
          >
            <td className="whitespace-nowrap px-2 text-fg-2 tabular-nums">
              {formatDay(e.date, today)}
            </td>
            <td className="truncate px-2">
              <button
                type="button"
                onClick={(ev) => {
                  ev.stopPropagation();
                  onOpen(e);
                }}
                className="max-w-full truncate rounded-sm text-left font-medium text-fg hover:underline focus-visible:outline-2 focus-visible:outline-accent"
              >
                {e.what}
              </button>
            </td>
            <td className="truncate px-2 text-fg-2" title={e.where || undefined}>
              {e.where}
            </td>
            <td className="truncate px-2 text-fg-2" title={e.purpose || undefined}>
              {e.purpose}
            </td>
            <td className="truncate px-2 text-fg-2" title={e.category || undefined}>
              {e.category}
            </td>
            <td className="px-2">{e.business && <Badge tone="accent">Business</Badge>}</td>
            <td className="px-2 text-right">
              <Amount cents={e.amountCents} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
