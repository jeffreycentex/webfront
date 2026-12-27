import { Download, Lock, Receipt, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { remove, restore, useCollection } from '@/data';
import { downloadCsv } from '@/lib/csv';
import { lockFinance } from '@/lib/financeLock';
import { formatCents } from '@/lib/money';
import { currentMonth, localToday, periodLabel, type Period } from '@/lib/periods';
import {
  Button,
  EmptyState,
  IconButton,
  Input,
  PageHeader,
  PeriodNav,
  Skeleton,
  Switch,
  useHotkeys,
  useIsPhone,
  useToast,
} from '@/ui';
import { EditExpenseSheet } from './EditExpenseSheet';
import { ExpenseList } from './ExpenseList';
import {
  buildExpenseCsv,
  filterExpenses,
  inPeriodCount,
  suggestions,
  totals,
  type Expense,
} from './logic';
import { QuickAdd } from './QuickAdd';

/** /finance (inside FinanceGate): receipts typed in by hand, per month or year, with CSV export. */
export function ExpensesPage() {
  const all = useCollection('expenses');
  const phone = useIsPhone();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const whatRef = useRef<HTMLInputElement>(null);
  const [period, setPeriod] = useState<Period>(() => currentMonth());
  const [businessOnly, setBusinessOnly] = useState(false);
  const [text, setText] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const today = localToday();

  const focusWhat = useCallback(() => whatRef.current?.focus(), []);

  // Deep link from the "Add expense" command: /finance?add=1. Consumed once.
  const addParam = params.get('add');
  useEffect(() => {
    if (!addParam) return;
    focusWhat();
    setParams({}, { replace: true });
  }, [addParam, focusWhat, setParams]);

  useHotkeys({
    n: (e) => {
      e.preventDefault();
      focusWhat();
    },
  });

  const list = useMemo(
    () => filterExpenses(all ?? [], { period, businessOnly, text }),
    [all, period, businessOnly, text],
  );
  const sum = useMemo(() => totals(list), [list]);
  const anyInPeriod = useMemo(() => inPeriodCount(all ?? [], period) > 0, [all, period]);
  const suggest = useMemo(
    () => ({
      where: suggestions(all ?? [], 'where'),
      purpose: suggestions(all ?? [], 'purpose'),
      category: suggestions(all ?? [], 'category'),
    }),
    [all],
  );

  const del = useCallback(
    (e: Expense) => {
      void remove('expenses', e.id).then(() =>
        toast({
          // No details: toasts outlive the Finance lock (they live outside the gate).
          title: 'Expense deleted',
          action: { label: 'Undo', onClick: () => void restore('expenses', e.id) },
        }),
      );
    },
    [toast],
  );

  const exportCsv = () => {
    const { filename, text: csv, count } = buildExpenseCsv(all ?? [], period, businessOnly);
    if (!count) {
      toast({ title: 'Nothing to export', description: periodLabel(period) });
      return;
    }
    downloadCsv(filename, csv);
  };

  const label = periodLabel(period);

  return (
    <div className="wf-page mx-auto flex max-w-5xl flex-col gap-2 p-3 max-sm:p-0 max-sm:pb-4">
      <PageHeader
        title="Finance"
        icon={<Receipt />}
        className="max-sm:px-3 max-sm:pt-2"
        actions={
          <>
            <Button onClick={exportCsv}>
              <Download className="size-3.5" aria-hidden /> Export CSV
            </Button>
            <IconButton label="Lock" icon={<Lock />} onClick={() => lockFinance()} />
          </>
        }
      />
      <PeriodNav value={period} onChange={setPeriod} className="max-sm:px-3" />
      <QuickAdd
        period={period}
        suggest={suggest}
        whatRef={whatRef}
        focusWhat={focusWhat}
        className="max-sm:px-3"
      />

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 max-sm:px-3">
        <Switch checked={businessOnly} onCheckedChange={setBusinessOnly} label="Business only" />
        <div className="relative min-w-40 flex-1 sm:max-w-64">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-fg-3"
          />
          <Input
            type="search"
            aria-label="Filter expenses"
            placeholder="Filter"
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="pl-7"
          />
        </div>
        <dl
          aria-label="Totals"
          className="ml-auto flex flex-wrap items-baseline gap-x-3 text-xs text-fg-2"
        >
          <div className="flex gap-1">
            <dt>Entries</dt>
            <dd className="font-semibold text-fg tabular-nums" data-testid="total-count">
              {sum.count}
            </dd>
          </div>
          <div className="flex gap-1">
            <dt>Total</dt>
            <dd className="font-semibold text-fg tabular-nums" data-testid="total-all">
              {formatCents(sum.totalCents)}
            </dd>
          </div>
          <div className="flex gap-1">
            <dt>Business</dt>
            <dd className="font-semibold text-fg tabular-nums" data-testid="total-business">
              {formatCents(sum.businessCents)}
            </dd>
          </div>
        </dl>
      </div>

      <section
        aria-label={`Expenses, ${label}`}
        className="overflow-hidden rounded-md border border-line bg-surface shadow-sm max-sm:rounded-none max-sm:border-x-0"
      >
        {all === undefined ? (
          <div className="flex flex-col gap-1 p-2" aria-busy>
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-4/5" />
          </div>
        ) : !anyInPeriod ? (
          <EmptyState title={`No expenses in ${label}`} icon={<Receipt />}>
            Type one above and press Enter. Amounts like 12.34 or $12.34; a minus sign for a refund.
          </EmptyState>
        ) : list.length === 0 ? (
          <EmptyState title="No matches" icon={<Search />}>
            Nothing in {label} matches the filters.
          </EmptyState>
        ) : (
          <ExpenseList
            expenses={list}
            today={today}
            phone={phone}
            onOpen={(e) => setEditingId(e.id)}
          />
        )}
      </section>
      <p className="hidden px-1 text-xs text-fg-3 sm:block">
        n new · Enter saves · click a row to edit
      </p>

      <EditExpenseSheet
        expenseId={editingId}
        suggest={suggest}
        onClose={() => setEditingId(null)}
        onDelete={del}
      />
    </div>
  );
}
