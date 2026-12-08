import { describe, expect, it } from 'vitest';
import {
  buildExpenseCsv,
  csvFilename,
  expenseCsvRows,
  filterExpenses,
  formatDay,
  isValidDate,
  suggestions,
  totals,
  type Expense,
} from './logic';
import { amountError, parseDraft } from './store';

let seq = 0;
function exp(over: Partial<Expense>): Expense {
  seq++;
  return {
    id: `id-${String(seq).padStart(4, '0')}`,
    createdAt: `2026-12-01T00:00:${String(seq % 60).padStart(2, '0')}.000Z`,
    updatedAt: '2026-12-01T00:00:00.000Z',
    deleted: false,
    clocks: {},
    date: '2026-12-01',
    what: 'Thing',
    where: '',
    amountCents: 100,
    purpose: '',
    business: false,
    category: '',
    notes: '',
    ...over,
  } as Expense;
}

const dec: { kind: 'month'; year: number; month: number } = {
  kind: 'month',
  year: 2026,
  month: 12,
};

describe('CSV rows', () => {
  it('sorts oldest first, writes numbers, Yes/No, and escapes text safely', () => {
    const list = [
      exp({ date: '2026-12-05', what: 'Refund', amountCents: -450, business: true }),
      exp({
        date: '2026-12-02',
        what: '=cmd|calc',
        where: 'Café Olé, Austin',
        amountCents: 123456,
        purpose: '@SUM(A1)',
        category: '+Meals',
        notes: 'line one\nline "two"',
      }),
    ];
    const rows = expenseCsvRows(list);
    expect(rows).toEqual([
      [
        '2026-12-02',
        '=cmd|calc',
        'Café Olé, Austin',
        '1234.56',
        '@SUM(A1)',
        false,
        '+Meals',
        'line one\nline "two"',
      ],
      ['2026-12-05', 'Refund', '', '-4.50', '', true, '', ''],
    ]);

    const { text, filename, count } = buildExpenseCsv(list, dec, false);
    expect(filename).toBe('expenses-2026-12.csv');
    expect(count).toBe(2);
    expect(text.startsWith('﻿')).toBe(true);
    const lines = text.slice(1).split('\r\n');
    expect(lines[0]).toBe('Date,What,Where,Amount (USD),Purpose,Business expense,Category,Notes');
    expect(lines[1]).toBe(
      `2026-12-02,'=cmd|calc,"Café Olé, Austin",1234.56,'@SUM(A1),No,'+Meals,"line one\nline ""two"""`,
    );
    // Negative amounts stay numeric (no quote prefix).
    expect(lines[2]).toBe('2026-12-05,Refund,,-4.50,,Yes,,');
    expect(lines[3]).toBe('');
  });

  it('filters by period and business only, but never by the page text filter', () => {
    const list = [
      exp({ date: '2026-11-30', what: 'Nov' }),
      exp({ date: '2026-12-01', what: 'Personal' }),
      exp({ date: '2026-12-31', what: 'Work', business: true }),
      exp({ date: '2027-01-01', what: 'Next year', business: true }),
    ];
    const biz = buildExpenseCsv(list, dec, true);
    expect(biz.filename).toBe('expenses-business-2026-12.csv');
    expect(biz.count).toBe(1);
    expect(biz.text).toContain('Work');
    const year = buildExpenseCsv(list, { kind: 'year', year: 2026 }, false);
    expect(year.filename).toBe('expenses-2026.csv');
    expect(year.count).toBe(3);
    expect(csvFilename({ kind: 'year', year: 2026 }, true)).toBe('expenses-business-2026.csv');
  });
});

describe('filters and totals', () => {
  const list = [
    exp({
      date: '2026-12-03',
      what: 'Printer paper',
      where: 'Office Depot',
      amountCents: 1299,
      business: true,
    }),
    exp({ date: '2026-12-07', what: 'Lunch', category: 'Meals', amountCents: 1550 }),
    exp({
      date: '2026-12-07',
      what: 'Returned toner',
      amountCents: -2000,
      business: true,
      notes: 'café receipt',
    }),
    exp({ date: '2026-11-07', what: 'Old', amountCents: 999 }),
  ];

  it('shows the period newest first', () => {
    const shown = filterExpenses(list, { period: dec, businessOnly: false, text: '' });
    expect(shown.map((e) => e.what)).toEqual(['Returned toner', 'Lunch', 'Printer paper']);
    expect(totals(shown)).toEqual({ count: 3, totalCents: 849, businessCents: -701 });
  });

  it('business only and text (accent-insensitive, any field) narrow the list and totals', () => {
    const biz = filterExpenses(list, { period: dec, businessOnly: true, text: '' });
    expect(biz.map((e) => e.what)).toEqual(['Returned toner', 'Printer paper']);
    const txt = filterExpenses(list, { period: dec, businessOnly: false, text: 'CAFE' });
    expect(txt.map((e) => e.what)).toEqual(['Returned toner']);
    const two = filterExpenses(list, { period: dec, businessOnly: false, text: 'office paper' });
    expect(two.map((e) => e.what)).toEqual(['Printer paper']);
    expect(totals(txt)).toEqual({ count: 1, totalCents: -2000, businessCents: -2000 });
  });

  it('suggests distinct earlier values, most recent first', () => {
    const s = suggestions(
      [
        exp({ date: '2026-12-01', category: 'Meals' }),
        exp({ date: '2026-12-05', category: 'meals ' }),
        exp({ date: '2026-12-03', category: 'Supplies' }),
        exp({ date: '2026-12-04', category: '' }),
      ],
      'category',
    );
    expect(s).toEqual(['meals', 'Supplies']);
  });
});

describe('form parsing', () => {
  it('accepts $ and commas, negatives for refunds, and reports problems', () => {
    const base = {
      date: '2026-12-07',
      what: ' Paper ',
      where: '',
      amount: '$1,234.5',
      purpose: '',
      business: true,
      category: '',
      notes: '',
    };
    expect(parseDraft(base)).toStrictEqual({
      ok: true,
      value: {
        date: '2026-12-07',
        what: 'Paper',
        where: '',
        amountCents: 123450,
        purpose: '',
        business: true,
        category: '',
        notes: '',
      },
    });
    const refund = parseDraft({ ...base, amount: '-4.50' });
    expect(refund.ok && refund.value.amountCents).toBe(-450);
    expect(parseDraft({ ...base, what: ' ', amount: 'abc', date: '2026-02-30' })).toEqual({
      ok: false,
      errors: {
        what: 'What did you buy?',
        amount: 'Enter an amount like 12.34',
        date: 'Pick a date',
      },
    });
    expect(parseDraft({ ...base, amount: '' })).toMatchObject({
      ok: false,
      errors: { amount: 'Enter an amount' },
    });
    expect(amountError('')).toBeNull();
    expect(amountError('12.34')).toBeNull();
    expect(amountError('99999999999')).toBe('Amount is too large');
  });

  it('formats days and validates dates', () => {
    expect(formatDay('2026-12-07', '2026-12-07')).toBe('Dec 7');
    expect(formatDay('2025-01-31', '2026-12-07')).toBe('Jan 31, 2025');
    expect(isValidDate('2024-02-29')).toBe(true);
    expect(isValidDate('2026-02-29')).toBe(false);
    expect(isValidDate('')).toBe(false);
  });
});
