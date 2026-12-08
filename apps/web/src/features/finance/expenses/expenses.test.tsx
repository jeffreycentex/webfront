// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearLocalData, put, reader } from '@/data';
import { isFinanceUnlocked, lockFinance, unlockFinance } from '@/lib/financeLock';
import { localToday, periodLabel, currentMonth, shiftPeriod, periodRange } from '@/lib/periods';
import { ToastProvider } from '@/ui';
import { expenseCommands } from './commands';
import { ExpensesPage } from './ExpensesPage';
import { formatDay } from './logic';
import { expensesSearchProvider } from './search';

const downloads = vi.hoisted(() => [] as { filename: string; text: string }[]);
vi.mock('@/lib/csv', async (orig) => ({
  ...(await orig<typeof import('@/lib/csv')>()),
  downloadCsv: (filename: string, text: string) => downloads.push({ filename, text }),
}));

function renderPage(path = '/finance') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ToastProvider>
        <ExpensesPage />
      </ToastProvider>
    </MemoryRouter>,
  );
}

const today = localToday();
const expenses = () => reader.list('expenses');

beforeEach(async () => {
  localStorage.clear();
  downloads.length = 0;
  await clearLocalData();
  unlockFinance();
});
afterEach(() => {
  cleanup();
  lockFinance();
});

describe('quick add', () => {
  it('validates the amount inline, saves on Enter, keeps date and business, refocuses What', async () => {
    const user = userEvent.setup();
    renderPage();
    const form = await screen.findByRole('form', { name: 'Add expense' });
    const f = within(form);
    expect(f.getByLabelText('Date')).toHaveValue(today);
    expect(await screen.findByText(/No expenses in/)).toBeInTheDocument();

    await user.type(f.getByLabelText('What'), 'Printer paper');
    await user.type(f.getByLabelText('Where'), 'Office Depot');
    await user.type(f.getByLabelText('Amount'), '12.3x');
    expect(f.getByRole('alert')).toHaveTextContent('Enter an amount like 12.34');
    await user.keyboard('{Enter}');
    expect(await expenses()).toHaveLength(0);

    await user.clear(f.getByLabelText('Amount'));
    await user.type(f.getByLabelText('Amount'), '$12.34');
    expect(f.queryByRole('alert')).toBeNull();
    await user.type(f.getByLabelText('Purpose'), 'Client report');
    await user.type(f.getByLabelText('Category'), 'Supplies');
    await user.click(f.getByLabelText('Business'));
    await user.click(f.getByLabelText('Category'));
    await user.keyboard('{Enter}');

    await waitFor(async () => expect(await expenses()).toHaveLength(1));
    expect((await expenses())[0]).toMatchObject({
      date: today,
      what: 'Printer paper',
      where: 'Office Depot',
      amountCents: 1234,
      purpose: 'Client report',
      business: true,
      category: 'Supplies',
      notes: '',
    });
    await waitFor(() => expect(f.getByLabelText('What')).toHaveFocus());
    expect(f.getByLabelText('What')).toHaveValue('');
    expect(f.getByLabelText('Amount')).toHaveValue('');
    expect(f.getByLabelText('Business')).toBeChecked();
    expect(localStorage.getItem('webfront.finance.lastBusiness')).toBe('1');

    // Row is listed; the business choice is remembered on the next visit.
    const table = await screen.findByRole('table', { name: 'Expenses' });
    expect(within(table).getByText('Printer paper')).toBeInTheDocument();
    expect(within(table).getByText('$12.34')).toBeInTheDocument();
    expect(within(table).getByText('Business', { selector: 'td span' })).toBeInTheDocument();
    cleanup();
    renderPage();
    const again = within(await screen.findByRole('form', { name: 'Add expense' }));
    expect(again.getByLabelText('Business')).toBeChecked();
  });

  it('requires What and suggests earlier Where / Purpose / Category values', async () => {
    const user = userEvent.setup();
    await put('expenses', {
      date: today,
      what: 'Coffee',
      where: 'Café Olé',
      amountCents: 450,
      purpose: 'Meeting',
      category: 'Meals',
    });
    renderPage();
    const f = within(await screen.findByRole('form', { name: 'Add expense' }));
    await waitFor(() =>
      expect(document.querySelector('datalist option[value="Café Olé"]')).not.toBeNull(),
    );
    expect(document.querySelector('datalist option[value="Meeting"]')).not.toBeNull();
    expect(document.querySelector('datalist option[value="Meals"]')).not.toBeNull();
    expect(f.getByLabelText('Where')).toHaveAttribute('list');

    await user.type(f.getByLabelText('Amount'), '5');
    await user.keyboard('{Enter}');
    expect(await f.findByText('What did you buy?')).toBeInTheDocument();
    expect(f.getByLabelText('What')).toHaveFocus();
    expect(await expenses()).toHaveLength(1);
  });

  it('hints when the date is outside the period shown', async () => {
    const user = userEvent.setup();
    renderPage();
    const f = within(await screen.findByRole('form', { name: 'Add expense' }));
    expect(screen.queryByTestId('other-period-hint')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(await screen.findByTestId('other-period-hint')).toHaveTextContent(
      periodLabel(currentMonth()),
    );
    expect(f.getByLabelText('Date')).toHaveValue(today);
  });
});

describe('list, edit, delete', () => {
  it('edits every field in the sheet, then deletes with Undo', async () => {
    const user = userEvent.setup();
    const rec = await put('expenses', { date: today, what: 'Toner', amountCents: 5000 });
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Toner' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit expense' });
    const d = within(dialog);
    expect(d.getByLabelText('Amount')).toHaveValue('50.00');
    await user.clear(d.getByLabelText('Amount'));
    await user.type(d.getByLabelText('Amount'), '-20');
    await user.clear(d.getByLabelText('What'));
    await user.type(d.getByLabelText('What'), 'Toner (returned)');
    await user.type(d.getByLabelText('Where'), 'Staples');
    await user.type(d.getByLabelText('Purpose'), 'Office');
    await user.type(d.getByLabelText('Category'), 'Supplies');
    await user.click(d.getByLabelText('Business expense'));
    await user.type(d.getByLabelText('Notes'), 'Store credit,\nkept receipt');
    await user.click(d.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(async () =>
      expect(await reader.get('expenses', rec.id)).toMatchObject({
        what: 'Toner (returned)',
        amountCents: -2000,
        where: 'Staples',
        purpose: 'Office',
        category: 'Supplies',
        business: true,
        notes: 'Store credit,\nkept receipt',
      }),
    );
    expect(await screen.findByText('-$20.00', { selector: '[data-testid=expense-amount]' }));

    // Enter on the row's button opens the sheet too.
    screen.getByRole('button', { name: 'Toner (returned)' }).focus();
    await user.keyboard('{Enter}');
    const again = await screen.findByRole('dialog', { name: 'Edit expense' });
    await user.click(within(again).getByRole('button', { name: 'Delete' }));
    await waitFor(async () => expect(await expenses()).toHaveLength(0));
    expect(await screen.findByText(/No expenses in/)).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await expenses()).toHaveLength(1));
    expect(await screen.findByRole('button', { name: 'Toner (returned)' })).toBeInTheDocument();
  });

  it('keeps invalid edits in the sheet with an error', async () => {
    const user = userEvent.setup();
    const rec = await put('expenses', { date: today, what: 'Ink', amountCents: 100 });
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Ink' }));
    const d = within(await screen.findByRole('dialog', { name: 'Edit expense' }));
    await user.clear(d.getByLabelText('Amount'));
    await user.click(d.getByRole('button', { name: 'Save' }));
    expect(await d.findByText('Enter an amount')).toBeInTheDocument();
    expect((await reader.get('expenses', rec.id))?.amountCents).toBe(100);
  });
});

describe('filters, totals, export', () => {
  async function seed() {
    const { from } = periodRange(currentMonth());
    await put('expenses', { date: from, what: 'Paper', amountCents: 1299, business: true });
    await put('expenses', { date: today, what: 'Lunch', notes: 'with Ana', amountCents: 1550 });
    await put('expenses', {
      date: today,
      what: 'Refund',
      where: 'Office Depot',
      amountCents: -500,
      business: true,
    });
    const prev = periodRange(shiftPeriod(currentMonth(), -1)).from;
    await put('expenses', { date: prev, what: 'Last month', amountCents: 999, business: true });
  }

  it('shows totals for the period that follow the filters', async () => {
    const user = userEvent.setup();
    await seed();
    renderPage();
    await waitFor(() => expect(screen.getByTestId('total-count')).toHaveTextContent('3'));
    expect(screen.getByTestId('total-all')).toHaveTextContent('$23.49');
    expect(screen.getByTestId('total-business')).toHaveTextContent('$7.99');

    await user.click(screen.getByRole('switch', { name: 'Business only' }));
    await waitFor(() => expect(screen.getByTestId('total-count')).toHaveTextContent('2'));
    expect(screen.queryByText('Lunch')).toBeNull();
    expect(screen.getByTestId('total-all')).toHaveTextContent('$7.99');
    await user.click(screen.getByRole('switch', { name: 'Business only' }));

    await user.type(screen.getByLabelText('Filter expenses'), 'ana');
    await waitFor(() => expect(screen.getByTestId('total-count')).toHaveTextContent('1'));
    expect(screen.getByText('Lunch')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Filter expenses'));
    await user.type(screen.getByLabelText('Filter expenses'), 'zzz');
    expect(await screen.findByText('No matches')).toBeInTheDocument();
    expect(screen.getByTestId('total-all')).toHaveTextContent('$0.00');

    // Year view includes last month too (unless last month is in the previous year).
    await user.clear(screen.getByLabelText('Filter expenses'));
    await user.click(screen.getByRole('radio', { name: 'Year' }));
    const sameYear = currentMonth().month > 1;
    await waitFor(() =>
      expect(screen.getByTestId('total-count')).toHaveTextContent(sameYear ? '4' : '3'),
    );
  });

  it('exports the period as CSV, honouring Business only but not the text filter', async () => {
    const user = userEvent.setup();
    await seed();
    renderPage();
    await screen.findByText('Lunch');
    await user.type(screen.getByLabelText('Filter expenses'), 'lunch');
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(downloads).toHaveLength(1);
    const slug = periodRange(currentMonth()).from.slice(0, 7);
    expect(downloads[0]!.filename).toBe(`expenses-${slug}.csv`);
    const lines = downloads[0]!.text.replace(/^﻿/, '').trim().split('\r\n');
    expect(lines[0]).toBe('Date,What,Where,Amount (USD),Purpose,Business expense,Category,Notes');
    expect(lines).toHaveLength(4);
    expect(lines.some((l) => l.includes(',Refund,Office Depot,-5.00,,Yes,,'))).toBe(true);

    await user.click(screen.getByRole('switch', { name: 'Business only' }));
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(downloads[1]!.filename).toBe(`expenses-business-${slug}.csv`);
    expect(downloads[1]!.text).not.toContain('Lunch');
    expect(downloads[1]!.text.trim().split('\r\n')).toHaveLength(3);
  });

  it('Lock locks Finance; ?add=1 focuses What', async () => {
    const user = userEvent.setup();
    renderPage('/finance?add=1');
    const f = within(await screen.findByRole('form', { name: 'Add expense' }));
    await waitFor(() => expect(f.getByLabelText('What')).toHaveFocus());
    await user.click(screen.getByRole('button', { name: 'Lock' }));
    expect(isFinanceUnlocked()).toBe(false);
  });
});

describe('search provider and commands', () => {
  it('returns nothing while locked, and matches every text field when unlocked', async () => {
    await put('expenses', {
      date: today,
      what: 'Printer paper',
      where: 'Office Depot',
      amountCents: 1234,
      purpose: 'Client',
      category: 'Supplies',
      notes: 'blue folder',
    });
    await put('expenses', { date: today, what: 'Other', amountCents: 1 });
    lockFinance();
    expect(await expensesSearchProvider.search('paper', 5)).toEqual([]);
    unlockFinance();
    for (const q of ['paper', 'depot', 'client', 'supplies', 'folder']) {
      const r = await expensesSearchProvider.search(q, 5);
      expect(r.map((x) => x.title)).toEqual(['Printer paper']);
    }
    const [hit] = await expensesSearchProvider.search('paper', 5);
    expect(hit).toMatchObject({
      href: '/finance',
      subtitle: `${formatDay(today, today)} · $12.34`,
    });
    expect(await expensesSearchProvider.search('  ', 5)).toEqual([]);
    expect(await expensesSearchProvider.search('nothing', 5)).toEqual([]);
  });

  it('commands navigate only, with data-free titles', async () => {
    const navigate = vi.fn();
    const titles = expenseCommands.map((c) => c.title);
    expect(titles).toEqual(['Open Finance', 'Add expense']);
    await expenseCommands[1]!.run({ navigate } as never);
    expect(navigate).toHaveBeenCalledWith('/finance?add=1');
  });
});
