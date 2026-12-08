import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from './csv';
import { centsToDecimal, formatCents, parseCents } from './money';
import {
  inPeriod,
  localToday,
  periodLabel,
  periodOf,
  periodRange,
  periodSlug,
  shiftPeriod,
} from './periods';
import { isFinanceUnlocked, lockFinance, subscribeFinanceLock, unlockFinance } from './financeLock';

describe('csv', () => {
  it('quotes, doubles quotes and keeps numbers numeric', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell(-12.5)).toBe('-12.5');
    expect(csvCell(true)).toBe('Yes');
    expect(csvCell(null)).toBe('');
    expect(csvCell(Number.NaN)).toBe('');
  });

  it('neutralises formula-looking text cells', () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe('"\'=HYPERLINK(""http://x"")"');
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('-2')).toBe('-2');
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('\tcmd')).toBe("'\tcmd");
    expect(csvCell('-4.50')).toBe('-4.50');
    expect(csvCell('\n=1+1')).toBe('"\'\n=1+1"');
    expect(csvCell('-4.50+1')).toBe("'-4.50+1");
    expect(csvCell('-1e5')).toBe("'-1e5");
  });

  it('writes BOM, header and CRLF rows', () => {
    expect(
      toCsv(
        ['A', 'B'],
        [
          ['x', 1],
          ['ü', null],
        ],
      ),
    ).toBe('﻿A,B\r\nx,1\r\nü,\r\n');
  });
});

describe('money', () => {
  it('parses typed amounts into cents', () => {
    expect(parseCents('12')).toBe(1200);
    expect(parseCents('12.3')).toBe(1230);
    expect(parseCents('$1,234.56')).toBe(123456);
    expect(parseCents('-4.50')).toBe(-450);
    expect(parseCents('-$4.50')).toBe(-450);
    expect(parseCents('$-4.50')).toBe(-450);
    expect(parseCents('(4.50)')).toBe(-450);
    expect(parseCents('.99')).toBe(99);
    expect(parseCents('0.105')).toBe(11);
    expect(parseCents('')).toBeNull();
    expect(parseCents('abc')).toBeNull();
    expect(parseCents('1.2345')).toBeNull();
    expect(parseCents('1e5')).toBeNull();
    expect(parseCents('1,23')).toBeNull();
    expect(parseCents('12 34')).toBeNull();
    expect(parseCents('--5')).toBeNull();
    expect(parseCents('(-5)')).toBeNull();
    expect(parseCents('-$-5')).toBeNull();
    expect(parseCents('1,234,567.89')).toBe(123456789);
    expect(parseCents('$ 12.00')).toBe(1200);
    expect(Object.is(parseCents('-0'), 0)).toBe(true);
    expect(parseCents('-')).toBeNull();
    expect(parseCents('.')).toBeNull();
  });

  it('formats cents', () => {
    expect(formatCents(123456)).toBe('$1,234.56');
    expect(formatCents(-450)).toBe('-$4.50');
    expect(centsToDecimal(123456)).toBe('1234.56');
    expect(centsToDecimal(-5)).toBe('-0.05');
    expect(centsToDecimal(0)).toBe('0.00');
  });
});

describe('periods', () => {
  it('computes ranges, shifts across years and labels', () => {
    const feb = { kind: 'month', year: 2028, month: 2 } as const;
    expect(periodRange(feb)).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(periodRange({ kind: 'year', year: 2026 })).toEqual({
      from: '2026-01-01',
      to: '2026-12-31',
    });
    expect(shiftPeriod({ kind: 'month', year: 2026, month: 12 }, 1)).toEqual({
      kind: 'month',
      year: 2027,
      month: 1,
    });
    expect(shiftPeriod({ kind: 'month', year: 2026, month: 1 }, -1)).toEqual({
      kind: 'month',
      year: 2025,
      month: 12,
    });
    expect(shiftPeriod({ kind: 'year', year: 2026 }, -1)).toEqual({ kind: 'year', year: 2025 });
    expect(periodSlug(feb)).toBe('2028-02');
    expect(periodSlug({ kind: 'year', year: 2026 })).toBe('2026');
    expect(periodLabel({ kind: 'year', year: 2026 })).toBe('2026');
    expect(periodLabel(feb)).toMatch(/2028/);
    expect(periodOf('2026-12-07', 'month')).toEqual({ kind: 'month', year: 2026, month: 12 });
    expect(inPeriod('2026-12-31', { kind: 'month', year: 2026, month: 12 })).toBe(true);
    expect(inPeriod('2027-01-01', { kind: 'month', year: 2026, month: 12 })).toBe(false);
    expect(localToday(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});

describe('finance lock state', () => {
  it('starts locked, unlocks and locks with notifications', () => {
    const seen: boolean[] = [];
    const off = subscribeFinanceLock(() => seen.push(isFinanceUnlocked()));
    expect(isFinanceUnlocked()).toBe(false);
    unlockFinance();
    lockFinance();
    lockFinance();
    off();
    expect(seen).toEqual([true, false]);
  });
});
